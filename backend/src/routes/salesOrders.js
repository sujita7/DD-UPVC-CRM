import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { SalesOrder, Customer, Quotation } from "../models/index.js";
import { generateNextCode } from "../utils/generateCode.js";
import { syncMissingApprovedQuotationsToSalesOrders } from "../utils/syncQuotationSalesOrder.js";

const router = Router();

// GET /api/sales-orders - List sales orders
router.get("/api/sales-orders", requireAuth, async (req, res, next) => {
  try {
    await syncMissingApprovedQuotationsToSalesOrders(req.admin?._id);

    const { page = 1, limit = 100, status, customer, search } = req.query;
    const skip = (page - 1) * limit;

    const filter = {};
    if (status && status !== "All") {
      const norm = String(status).toLowerCase().replace(/[-_]/g, " ").trim();
      if (norm === "in production" || norm === "production") {
        filter.status = { $in: ["in-production", "in_production", "in production", "production", "In Production"] };
      } else {
        filter.status = status;
      }
    }
    if (customer) filter.customer = customer;

    if (search) {
      filter.$or = [
        { orderNumber: { $regex: search, $options: "i" } },
        { projectName: { $regex: search, $options: "i" } },
      ];
    }

    const [orders, total] = await Promise.all([
      SalesOrder.find(filter)
        .sort({ orderDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .populate("customer", "name companyName email phone customerId")
        .lean(),
      SalesOrder.countDocuments(filter),
    ]);

    return res.json({
      ok: true,
      orders,
      pagination: { total, page: Number(page), limit: Number(limit), pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/sales-orders/:id
router.get("/api/sales-orders/:id", requireAuth, async (req, res, next) => {
  try {
    const order = await SalesOrder.findById(req.params.id)
      .populate("customer", "name companyName email phone gstNumber billingAddress")
      .populate("createdBy", "name email")
      .lean();
    if (!order) return res.status(404).json({ error: "NOT_FOUND", message: "Sales order not found." });
    return res.json({ ok: true, order });
  } catch (error) {
    return next(error);
  }
});

// POST /api/sales-orders
router.post("/api/sales-orders", requireAuth, async (req, res, next) => {
  try {
    const { customer: customerId, ...rest } = req.body || {};

    if (!customerId) {
      return res.status(400).json({ error: "VALIDATION_ERROR", message: "Customer is required." });
    }

    const customer = await Customer.findById(customerId).lean();
    if (!customer) return res.status(404).json({ error: "NOT_FOUND", message: "Customer not found." });

    const orderNumber =
      rest.orderNumber ||
      (await generateNextCode(SalesOrder, "orderNumber", `SO-${new Date().getFullYear()}-`, 4));

    const order = new SalesOrder({
      ...rest,
      orderNumber,
      customer: customerId,
      customerSnapshot: {
        name: customer.name || customer.companyName,
        companyName: customer.companyName || customer.name,
        contactPerson: customer.contactPerson || "",
        email: customer.email || "",
        phone: customer.phone || "",
        gstNumber: customer.gstNumber || customer.taxNumber || "",
        billingAddress: customer.billingAddress || customer.address || "",
      },
      orderDate: rest.orderDate ? new Date(rest.orderDate) : new Date(),
      deliveryDate: rest.deliveryDate ? new Date(rest.deliveryDate) : new Date(Date.now() + 30 * 86400000),
      createdBy: req.admin._id,
    });

    await order.save();
    return res.status(201).json({ ok: true, order });
  } catch (error) {
    return next(error);
  }
});

// PUT /api/sales-orders/:id
router.put("/api/sales-orders/:id", requireAuth, async (req, res, next) => {
  try {
    const order = await SalesOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ error: "NOT_FOUND", message: "Sales order not found." });

    const { _id, id, ...updates } = req.body || {};
    Object.assign(order, updates);

    if (updates.orderDate) {
      order.orderDate = new Date(updates.orderDate);
    }
    if (updates.deliveryDate) {
      order.deliveryDate = new Date(updates.deliveryDate);
    }

    const targetCustomerId =
      typeof order.customer === "object" && order.customer !== null
        ? order.customer._id || order.customer.id
        : order.customer;

    if (targetCustomerId) {
      const cust = await Customer.findById(targetCustomerId).lean();
      if (cust) {
        order.customer = targetCustomerId;
        order.customerSnapshot = {
          name: cust.name || cust.companyName,
          companyName: cust.companyName || cust.name,
          contactPerson: cust.contactPerson || "",
          email: cust.email || "",
          phone: cust.phone || "",
          gstNumber: cust.gstNumber || cust.taxNumber || "",
          billingAddress: cust.billingAddress || cust.address || "",
        };
      }
    }

    await order.save();

    const updatedOrder = await SalesOrder.findById(order.id || order._id)
      .populate("customer", "name companyName email phone customerId")
      .lean();

    return res.json({ ok: true, order: updatedOrder || order });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/sales-orders/:id
router.delete("/api/sales-orders/:id", requireAuth, async (req, res, next) => {
  try {
    const order = await SalesOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ error: "NOT_FOUND", message: "Sales order not found." });

    await order.deleteOne();
    return res.json({ ok: true, message: "Sales order deleted." });
  } catch (error) {
    return next(error);
  }
});

export default router;

