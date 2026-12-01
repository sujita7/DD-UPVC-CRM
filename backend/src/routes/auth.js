import crypto from "crypto";
import { Router } from "express";
import { env } from "../config/env.js";
import { requireAuth } from "../middleware/auth.js";
import { authRateLimit } from "../middleware/rateLimiter.js";
import {
  login,
  logout,
  logoutAll,
  refreshSession,
  changePassword,
} from "../services/authService.js";
import { sendPasswordResetOtpEmail } from "../services/emailService.js";
import { Admin, CompanySettings } from "../models/index.js";

const router = Router();
const passwordResetOtpStore = new Map();

function hashOtp(otp) {
  return crypto.createHash("sha256").update(String(otp)).digest("hex");
}

async function resolveResetTargetAdmin(email) {
  const activeAdmins = await Admin.find({ status: "active" }).lean();
  const direct = activeAdmins.find((a) => String(a.email || "").trim().toLowerCase() === email);
  if (direct) {
    return { adminId: direct._id || direct.id, name: direct.name, sendTo: email };
  }

  // Fallback: if the user enters the configured business / SMTP email (when default admin@crm.com is seeded)
  const allowedEmails = new Set();
  const smtpUser = String(process.env.SMTP_USER || env.smtpUser || "").trim().toLowerCase();
  if (smtpUser) allowedEmails.add(smtpUser);

  try {
    const settingsList = await CompanySettings.find({}).lean();
    for (const s of settingsList) {
      if (s.email) allowedEmails.add(String(s.email).trim().toLowerCase());
      if (s.businessEmail) allowedEmails.add(String(s.businessEmail).trim().toLowerCase());
    }
  } catch (e) {}

  if (allowedEmails.has(email) && activeAdmins.length > 0) {
    const primary = activeAdmins.find((a) => a.role === "superadmin") || activeAdmins[0];
    return { adminId: primary._id || primary.id, name: primary.name, sendTo: email };
  }

  return null;
}

// ──────────────────────────────────────────────────────────────────────────────
// Cookie Helpers
// ──────────────────────────────────────────────────────────────────────────────

function getRefreshCookie(req) {
  return req.cookies?.[`crm_refresh`] || "";
}

function isHttpsRequest(req) {
  return Boolean(req?.secure || req?.headers?.["x-forwarded-proto"] === "https");
}

function setRefreshCookie(res, token, remember, req) {
  res.cookie("crm_refresh", token, {
    httpOnly: true,
    secure: isHttpsRequest(req),
    sameSite: "lax",
    path: "/api/auth",
    ...(remember ? { maxAge: 30 * 24 * 60 * 60 * 1000 } : { maxAge: 7 * 24 * 60 * 60 * 1000 }),
  });
}

function clearRefreshCookie(res, req) {
  res.clearCookie("crm_refresh", {
    httpOnly: true,
    secure: isHttpsRequest(req),
    sameSite: "lax",
    path: "/api/auth",
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// Routes
// ──────────────────────────────────────────────────────────────────────────────

/**
 * POST /api/auth/login
 * Admin login - returns access token + sets refresh cookie
 */
router.post("/api/auth/login", authRateLimit, async (req, res, next) => {
  try {
    const { email, password, remember } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({
        error: "VALIDATION_ERROR",
        message: "Email and password are required.",
      });
    }

    const result = await login({
      email,
      password,
      remember: !!remember,
      ipAddress: req.ip,
      userAgent: req.get("user-agent") || "",
    });

    setRefreshCookie(res, result.refreshToken, result.session.remember, req);

    // Don't send refreshToken in response body
    const { refreshToken, ...safeResult } = result;
    return res.json({ ok: true, ...safeResult });
  } catch (error) {
    return next(error);
  }
});

/**
 * POST /api/auth/refresh
 * Refresh access token using refresh cookie
 */
router.post("/api/auth/refresh", async (req, res, next) => {
  try {
    const token = getRefreshCookie(req);

    const result = await refreshSession({
      refreshToken: token,
      ipAddress: req.ip,
      userAgent: req.get("user-agent") || "",
    });

    setRefreshCookie(res, result.refreshToken, result.session.remember, req);

    const { refreshToken, ...safeResult } = result;
    return res.json({ ok: true, ...safeResult });
  } catch (error) {
    clearRefreshCookie(res, req);
    return next(error);
  }
});

/**
 * POST /api/auth/logout
 * Logout current session
 */
router.post("/api/auth/logout", async (req, res, next) => {
  try {
    const token = getRefreshCookie(req);

    if (req.admin) {
      await logout({ adminId: req.admin._id, refreshToken: token });
    }

    clearRefreshCookie(res, req);
    return res.json({ ok: true, message: "Logged out successfully." });
  } catch (error) {
    clearRefreshCookie(res, req);
    return next(error);
  }
});

/**
 * POST /api/auth/logout-all
 * Logout from all devices (invalidate all sessions)
 */
router.post("/api/auth/logout-all", requireAuth, async (req, res, next) => {
  try {
    await logoutAll({ adminId: req.admin._id });
    clearRefreshCookie(res, req);
    return res.json({ ok: true, message: "Logged out from all devices." });
  } catch (error) {
    return next(error);
  }
});

/**
 * POST /api/auth/forgot-password
 * Send a 6-digit OTP to the admin's email address
 */
router.post("/api/auth/forgot-password", authRateLimit, async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ error: "VALIDATION_ERROR", message: "Email address is required." });
    }

    const target = await resolveResetTargetAdmin(email);
    if (!target) {
      return res.status(404).json({
        error: "NOT_FOUND",
        message: "No active account found with this email address.",
      });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    passwordResetOtpStore.set(email, {
      adminId: target.adminId,
      otpHash: hashOtp(otp),
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
      verified: false,
      resetToken: null,
      resetExpiresAt: 0,
    });

    const mailRes = await sendPasswordResetOtpEmail({
      emailTo: target.sendTo,
      name: target.name,
      otp,
    });

    if (!mailRes.sent) {
      passwordResetOtpStore.delete(email);
      return res.status(500).json({
        error: "EMAIL_FAILED",
        message:
          mailRes.reason === "SMTP_NOT_CONFIGURED"
            ? "SMTP email is not configured on the server."
            : "Failed to send OTP email. Please try again.",
      });
    }

    return res.json({
      ok: true,
      message: "A 6-digit OTP has been sent to your email address.",
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * POST /api/auth/verify-reset-otp
 * Verify the 6-digit OTP sent to email
 */
router.post("/api/auth/verify-reset-otp", authRateLimit, async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const otp = String(req.body?.otp || "").trim();

    if (!email || !otp) {
      return res.status(400).json({ error: "VALIDATION_ERROR", message: "Email and OTP are required." });
    }

    const entry = passwordResetOtpStore.get(email);
    if (!entry) {
      return res.status(400).json({ error: "INVALID_OTP", message: "No active OTP request found. Please request a new OTP." });
    }

    if (Date.now() > entry.expiresAt) {
      passwordResetOtpStore.delete(email);
      return res.status(400).json({ error: "OTP_EXPIRED", message: "OTP has expired. Please request a new OTP." });
    }

    if (entry.attempts >= 5) {
      passwordResetOtpStore.delete(email);
      return res.status(429).json({ error: "TOO_MANY_ATTEMPTS", message: "Too many invalid attempts. Please request a new OTP." });
    }

    if (hashOtp(otp) !== entry.otpHash) {
      entry.attempts += 1;
      return res.status(400).json({ error: "INVALID_OTP", message: "Invalid OTP. Please check and try again." });
    }

    const resetToken = crypto.randomBytes(24).toString("hex");
    entry.verified = true;
    entry.resetToken = resetToken;
    entry.resetExpiresAt = Date.now() + 10 * 60 * 1000;

    return res.json({
      ok: true,
      resetToken,
      message: "OTP verified successfully. You can now set a new password.",
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * POST /api/auth/reset-password
 * Reset password after OTP verification
 */
router.post("/api/auth/reset-password", authRateLimit, async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const resetToken = String(req.body?.resetToken || "").trim();
    const newPassword = String(req.body?.newPassword || "");

    if (!email || !resetToken || !newPassword) {
      return res.status(400).json({
        error: "VALIDATION_ERROR",
        message: "Email, verification token, and new password are required.",
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        error: "VALIDATION_ERROR",
        message: "New password must be at least 8 characters.",
      });
    }

    const entry = passwordResetOtpStore.get(email);
    if (!entry || !entry.verified || entry.resetToken !== resetToken || Date.now() > entry.resetExpiresAt) {
      return res.status(400).json({
        error: "INVALID_RESET_TOKEN",
        message: "OTP verification expired or invalid. Please request a new OTP.",
      });
    }

    const admin = entry.adminId
      ? await Admin.findById(entry.adminId)
      : await Admin.findOne({ email });
    if (!admin || admin.status !== "active") {
      return res.status(404).json({ error: "NOT_FOUND", message: "Admin account not found." });
    }

    admin.password = newPassword;
    admin.refreshTokens = [];
    admin.sessionVersion = (Number(admin.sessionVersion) || 1) + 1;
    admin.passwordChangedAt = new Date();
    await admin.save();

    passwordResetOtpStore.delete(email);

    return res.json({
      ok: true,
      message: "Password reset successfully. Please sign in with your new password.",
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * POST /api/auth/change-password
 * Change current admin's password
 */
router.post("/api/auth/change-password", requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const result = await changePassword({
      adminId: req.admin._id,
      currentPassword,
      newPassword,
    });
    clearRefreshCookie(res, req);
    return res.json({ ok: true, ...result });
  } catch (error) {
    return next(error);
  }
});

/**
 * GET /api/auth/session
 * Get current session info
 */
router.get("/api/auth/session", requireAuth, (req, res) => {
  res.json({
    ok: true,
    admin: {
      _id: req.admin._id,
      name: req.admin.name,
      email: req.admin.email,
      role: req.admin.role,
      permissions: req.admin.permissions,
      status: req.admin.status,
      avatar: req.admin.avatar,
      lastLogin: req.admin.lastLogin,
    },
    session: {
      id: req.tokenPayload?.sid,
      signedInAt: req.tokenPayload?.iat
        ? new Date(req.tokenPayload.iat * 1000).toISOString()
        : null,
    },
  });
});

/**
 * GET /api/me
 * Get full current admin profile
 */
router.get("/api/me", requireAuth, async (req, res, next) => {
  try {
    const admin = await Admin.findById(req.admin._id).lean();
    if (!admin) {
      return res.status(404).json({ error: "NOT_FOUND", message: "Admin not found." });
    }

    return res.json({
      ok: true,
      admin: {
        _id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        permissions: admin.permissions,
        status: admin.status,
        phone: admin.phone,
        avatar: admin.avatar,
        department: admin.department,
        designation: admin.designation,
        lastLogin: admin.lastLogin,
        createdAt: admin.createdAt,
      },
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * PUT /api/me
 * Update current admin profile
 */
router.put("/api/me", requireAuth, async (req, res, next) => {
  try {
    const { name, phone, avatar, department, designation } = req.body || {};

    const updated = await Admin.findByIdAndUpdate(
      req.admin._id,
      {
        $set: {
          ...(name && { name }),
          ...(phone !== undefined && { phone }),
          ...(avatar !== undefined && { avatar }),
          ...(department !== undefined && { department }),
          ...(designation !== undefined && { designation }),
        },
      },
      { new: true, runValidators: true }
    ).lean();

    return res.json({ ok: true, admin: updated });
  } catch (error) {
    return next(error);
  }
});

export default router;
