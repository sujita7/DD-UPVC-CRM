import React, { useState, useEffect } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { BusyIndicator } from "@ui5/webcomponents-react/BusyIndicator";
import { Input as Ui5Input } from "@ui5/webcomponents-react/Input";
import { Button as Ui5Button } from "@ui5/webcomponents-react/Button";
import { MessageStrip as Ui5MessageStrip } from "@ui5/webcomponents-react/MessageStrip";
import { authAPI } from "../services/api";
import { useAuth } from "../context/AuthContext";

const TARGET_OTP_EMAIL = "ddupvcwindowssystems@gmail.com";

function maskEmail(email) {
  const [local = "", domain = ""] = String(email || "").split("@");
  if (!local || !domain) return email;
  if (local.length <= 4) return `${local.slice(0, 1)}***@${domain}`;
  return `${local.slice(0, 2)}${"*".repeat(local.length - 4)}${local.slice(-2)}@${domain}`;
}

const MASKED_OTP_EMAIL = maskEmail(TARGET_OTP_EMAIL);

export default function ForgotPassword() {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState("request"); // "request" | "otp" | "reset"
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleSendOtp = async (e) => {
    if (e) e.preventDefault();
    if (loading || cooldown > 0) return;
    setLoading(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await authAPI.forgotPassword({});
      setStep("otp");
      setCooldown(res.data?.cooldownSeconds || 60);
      setSuccessMsg(res.data?.message || `A 6-digit OTP has been sent to ${MASKED_OTP_EMAIL}.`);
    } catch (err) {
      const retryAfter = err.response?.data?.retryAfterSeconds;
      if (retryAfter) {
        setStep("otp");
        setCooldown(Number(retryAfter));
      }
      setErrorMsg(err.response?.data?.message || "Failed to send OTP. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleVerifyOtp = async (e) => {
    if (e) e.preventDefault();
    const trimmedOtp = otp.trim();
    if (!/^\d{6}$/.test(trimmedOtp)) {
      setErrorMsg("Please enter the 6-digit OTP sent to your email.");
      return;
    }

    setLoading(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await authAPI.verifyResetOtp({ otp: trimmedOtp });
      setResetToken(res.data?.resetToken || "");
      setSuccessMsg(res.data?.message || "OTP verified. Enter your new password.");
      setStep("reset");
    } catch (err) {
      setErrorMsg(err.response?.data?.message || "Invalid or expired OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    if (e) e.preventDefault();
    if (!newPassword || newPassword.length < 8) {
      setErrorMsg("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setLoading(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await authAPI.resetPassword({
        resetToken,
        newPassword,
      });
      setSuccessMsg(res.data?.message || "Password reset successfully!");
      setTimeout(() => {
        navigate("/login", { replace: true });
      }, 1500);
    } catch (err) {
      setErrorMsg(err.response?.data?.message || "Failed to reset password. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const stepTitle =
    step === "request"
      ? "Forgot Password"
      : step === "otp"
      ? "OTP Verification"
      : "Reset Password";
  const stepSubtitle =
    step === "request"
      ? `Send a 6-digit verification OTP to ${MASKED_OTP_EMAIL}`
      : step === "otp"
      ? `Enter the 6-digit OTP sent to ${MASKED_OTP_EMAIL}`
      : "Create a new password for your account";

  return (
    <main
      style={{
        minHeight: "100vh",
        width: "100vw",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#f5f6f7",
        padding: "1.5rem",
        boxSizing: "border-box",
        fontFamily: "'72', '72full', 'Inter', sans-serif",
      }}
    >
      <form
        onSubmit={step === "request" ? handleSendOtp : step === "otp" ? handleVerifyOtp : handleResetPassword}
        autoComplete="off"
        style={{
          position: "relative",
          width: "min(32rem, calc(100vw - 2rem))",
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#ffffff",
          border: "1px solid #e4e9ef",
          borderRadius: "0.75rem",
          boxShadow: "0 1.25rem 3rem rgba(26, 39, 52, 0.08)",
          overflow: "hidden",
          margin: "auto",
        }}
      >
        {loading && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 10,
              display: "grid",
              placeItems: "center",
              backgroundColor: "rgba(255, 255, 255, 0.8)",
            }}
          >
            <BusyIndicator active size="M" text="Please wait..." />
          </div>
        )}

        <div style={{ padding: "2.5rem 2.25rem 2rem", flex: 1, display: "flex", flexDirection: "column" }}>
          <div style={{ marginBottom: "1.75rem", textAlign: "center" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem", marginBottom: "0.75rem" }}>
              <span
                style={{
                  backgroundColor: "#0a6ed1",
                  color: "#fff",
                  fontWeight: 900,
                  fontSize: "0.85rem",
                  padding: "0.25rem 0.5rem",
                  borderRadius: "4px",
                }}
              >
                DD UPVC
              </span>
              <span style={{ fontSize: "1.1rem", fontWeight: 800, color: "#1d2d3e" }}>
                CRM
              </span>
            </div>
            <h1 style={{ margin: "0 0 0.25rem", fontSize: "1.5rem", fontWeight: 700, color: "#1d2d3e" }}>
              {stepTitle}
            </h1>
            <p style={{ margin: 0, fontSize: "0.85rem", color: "#5b738b" }}>
              {stepSubtitle}
            </p>
          </div>

          {errorMsg && (
            <div style={{ marginBottom: "1.25rem" }}>
              <Ui5MessageStrip design="Negative" onClose={() => setErrorMsg("")}>
                {errorMsg}
              </Ui5MessageStrip>
            </div>
          )}

          {successMsg && (
            <div style={{ marginBottom: "1.25rem" }}>
              <Ui5MessageStrip design="Positive" onClose={() => setSuccessMsg("")}>
                {successMsg}
              </Ui5MessageStrip>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            {step === "request" && (
              <>
                <div
                  style={{
                    backgroundColor: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    padding: "0.85rem 1rem",
                    fontSize: "0.85rem",
                    color: "#334155",
                    textAlign: "center",
                  }}
                >
                  Verification OTP will be sent to <b>{MASKED_OTP_EMAIL}</b>
                </div>
                <Ui5Button
                  design="Emphasized"
                  onClick={handleSendOtp}
                  disabled={loading}
                  style={{ width: "100%", height: "2.5rem", fontSize: "0.95rem", fontWeight: 600 }}
                >
                  Send OTP
                </Ui5Button>
              </>
            )}

            {step === "otp" && (
              <>
                <div>
                  <span style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#1d2d3e", marginBottom: "0.35rem" }}>
                    6-Digit OTP
                  </span>
                  <Ui5Input
                    value={otp}
                    maxlength={6}
                    onInput={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="Enter 6-digit OTP"
                    style={{ width: "100%" }}
                    required
                  />
                </div>
                <Ui5Button
                  design="Emphasized"
                  onClick={handleVerifyOtp}
                  disabled={loading}
                  style={{ width: "100%", height: "2.5rem", fontSize: "0.95rem", fontWeight: 600 }}
                >
                  Verify OTP
                </Ui5Button>
                <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", fontSize: "0.82rem" }}>
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={loading || cooldown > 0}
                    style={{
                      background: "none",
                      border: "none",
                      color: loading || cooldown > 0 ? "#94a3b8" : "#0a6ed1",
                      fontWeight: 600,
                      cursor: loading || cooldown > 0 ? "not-allowed" : "pointer",
                      padding: 0,
                    }}
                  >
                    {cooldown > 0 ? `Resend OTP (${cooldown}s)` : "Resend OTP"}
                  </button>
                </div>
              </>
            )}

            {step === "reset" && (
              <>
                <div>
                  <span style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#1d2d3e", marginBottom: "0.35rem" }}>
                    New Password
                  </span>
                  <Ui5Input
                    type="Password"
                    value={newPassword}
                    onInput={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    style={{ width: "100%" }}
                    required
                  />
                </div>
                <div>
                  <span style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#1d2d3e", marginBottom: "0.35rem" }}>
                    Confirm New Password
                  </span>
                  <Ui5Input
                    type="Password"
                    value={confirmPassword}
                    onInput={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    style={{ width: "100%" }}
                    required
                  />
                </div>
                <Ui5Button
                  design="Emphasized"
                  onClick={handleResetPassword}
                  disabled={loading}
                  style={{ width: "100%", height: "2.5rem", fontSize: "0.95rem", fontWeight: 600 }}
                >
                  Reset Password
                </Ui5Button>
              </>
            )}

            <div style={{ textAlign: "center", marginTop: "0.5rem" }}>
              <Link
                to="/login"
                style={{ fontSize: "0.85rem", fontWeight: 600, color: "#0a6ed1", textDecoration: "none" }}
              >
                ← Back to Sign In
              </Link>
            </div>
          </div>
        </div>
      </form>
    </main>
  );
}
