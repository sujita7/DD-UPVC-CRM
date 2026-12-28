import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { Customer, Invoice } from "../models/index.js";
import { generateNextCode } from "../utils/generateCode.js";

const router = Router();

// GET /api/customers
router.get("/api/customers", requireAuth, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, type, search, category } = req.query;
    const skip = (page - 1) * limit;

    const filter = {};
    if (status) filter.status = status;
    if (type) filter.type = type;
    if (category) filter.category = { $regex: category, $options: "i" };
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { companyName: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
        { customerId: { $regex: search, $options: "i" } },
        { gstNumber: { $regex: search, $options: "i" } },
      ];
    }

    const [customers, total, allInvoices] = await Promise.all([
      Customer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      Customer.countDocuments(filter),
      Invoice.find({}).lean(),
    ]);

    const statsMap = {};
    for (const inv of allInvoices) {
      const invType = (inv.invoiceType || "").toLowerCase();
      const status = (inv.status || "").toLowerCase();
      const payStatus = (inv.paymentStatus || "").toLowerCase();
      if (invType === "proforma" || invType === "dispatch" || status === "cancelled" || payStatus === "cancelled") continue;

      const custId = String(inv.customer?._id || inv.customer?.id || inv.customer || "");
      if (!custId) continue;

      const invTotal = Number(inv.totalAmount || inv.grandTotal) || 0;
      const isPaid = payStatus === "paid" || payStatus === "settle" || payStatus === "settled" || status === "paid" || status === "settle";
      let pr = inv.paymentsReceived;
      if (typeof pr === "string") {
        try { pr = JSON.parse(pr); } catch { pr = []; }
      }
      const prSum = Array.isArray(pr) ? pr.reduce((acc, p) => acc + (Number(p.amount) || 0), 0) : 0;
      const paid = isPaid ? invTotal : Math.min(invTotal, Math.max(Number(inv.paidAmount) || 0, prSum));
      const balance = Math.max(0, invTotal - paid);

      if (!statsMap[custId]) {
        statsMap[custId] = { totalInvoiced: 0, totalPaid: 0, outstandingBalance: 0 };
      }
      statsMap[custId].totalInvoiced += invTotal;
      statsMap[custId].totalPaid += paid;
      statsMap[custId].outstandingBalance += balance;
    }

    const enrichedCustomers = customers.map((c) => {
      const cid = String(c._id || c.id || "");
      return {
        ...c,
        financialSummary: statsMap[cid] || { totalInvoiced: 0, totalPaid: 0, outstandingBalance: 0 },
      };
    });

    return res.json({
      ok: true,
      customers: enrichedCustomers,
      pagination: { total, page: Number(page), limit: Number(limit), pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/customers/:id
router.get("/api/customers/:id", requireAuth, async (req, res, next) => {
  try {
    const customer = await Customer.findById(req.params.id).lean();
    if (!customer) return res.status(404).json({ error: "NOT_FOUND", message: "Customer not found." });
    return res.json({ ok: true, customer });
  } catch (error) {
    return next(error);
  }
});

// POST /api/customers
router.post("/api/customers", requireAuth, async (req, res, next) => {
  try {
    const data = { ...req.body, createdBy: req.admin._id };
    if (!data.name) {
      data.name = data.companyName || "Unnamed Customer";
    }
    if (!data.customerId) {
      data.customerId = await generateNextCode(Customer, "customerId", "CUST-", 4);
    }
    const customer = new Customer(data);
    await customer.save();
    return res.status(201).json({ ok: true, customer });
  } catch (error) {
    return next(error);
  }
});

// PUT /api/customers/:id
router.put("/api/customers/:id", requireAuth, async (req, res, next) => {
  try {
    const customer = await Customer.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { new: true, runValidators: true }
    ).lean();
    if (!customer) return res.status(404).json({ error: "NOT_FOUND", message: "Customer not found." });
    return res.json({ ok: true, customer });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/customers/:id
router.delete("/api/customers/:id", requireAuth, async (req, res) => {
  return res.status(403).json({
    error: "FORBIDDEN",
    message: "Customers cannot be deleted to preserve sales orders and invoices. Please mark the customer as inactive instead.",
  });
});

export default router;
