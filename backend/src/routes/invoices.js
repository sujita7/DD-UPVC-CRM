import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { Invoice, Customer, Payment, Quotation } from "../models/index.js";
import { generateNextCode } from "../utils/generateCode.js";
import { sendInvoiceEmail } from "../services/emailService.js";

const router = Router();

// GET /api/invoices
router.get("/api/invoices", requireAuth, async (req, res, next) => {
  try {
    const { page = 1, limit = 100, paymentStatus, status, customer, search, startDate, endDate, invoiceType } = req.query;
    const skip = (page - 1) * limit;

    const filter = {};
    if (invoiceType) filter.invoiceType = invoiceType;
    if (paymentStatus) filter.paymentStatus = paymentStatus;
    if (status) filter.status = status;
    if (customer) filter.customer = customer;
    if (search) {
      filter.$or = [
        { invoiceNumber: { $regex: search, $options: "i" } },
        { "customerSnapshot.name": { $regex: search, $options: "i" } },
        { "customerSnapshot.companyName": { $regex: search, $options: "i" } },
      ];
    }
    if (startDate || endDate) {
      filter.invoiceDate = {};
      if (startDate) filter.invoiceDate.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        filter.invoiceDate.$lte = end;
      }
    }

    const [invoices, total] = await Promise.all([
      Invoice.find(filter)
        .sort({ invoiceDate: -1 })
        .skip(skip)
        .limit(Number(limit))
        .populate("customer", "name companyName email phone customerId")
        .select("-lineItems")
        .lean(),
      Invoice.countDocuments(filter),
    ]);

    // Financial summary
    const summary = await Invoice.aggregate([
      { $match: filter },
      {
        $group: {
          _id: "$paymentStatus",
          total: { $sum: "$grandTotal" },
          count: { $sum: 1 },
        },
      },
    ]);

    return res.json({
      ok: true,
      invoices,
      summary,
      pagination: { total, page: Number(page), limit: Number(limit), pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/invoices/:id
router.get("/api/invoices/:id", requireAuth, async (req, res, next) => {
  try {
    const invoice = await Invoice.findById(req.params.id)
      .populate("customer", "name companyName email phone gstNumber panNumber billingAddress")
      .populate("createdBy", "name email")
      .populate("quotation", "quotationNumber")
      .lean();
    if (!invoice) return res.status(404).json({ error: "NOT_FOUND", message: "Invoice not found." });
    return res.json({ ok: true, invoice });
  } catch (error) {
    return next(error);
  }
});

// POST /api/invoices
router.post("/api/invoices", requireAuth, async (req, res, next) => {
  try {
    const { customer: customerId, ...rest } = req.body || {};

    if (!customerId) {
      return res.status(400).json({ error: "VALIDATION_ERROR", message: "Customer is required." });
    }

    const customer = await Customer.findById(customerId).lean();
    if (!customer) return res.status(404).json({ error: "NOT_FOUND", message: "Customer not found." });

    const prefix =
      rest.invoiceType === "proforma"
        ? "PI"
        : rest.invoiceType === "dispatch"
          ? "DP"
          : "INV";
    const invoiceNumber =
      rest.invoiceNumber ||
      (await generateNextCode(Invoice, "invoiceNumber", `${prefix}-${new Date().getFullYear()}-`, 4));

    const isSettled =
      rest.paymentStatus === "settle" ||
      rest.paymentStatus === "paid" ||
      rest.status === "settle" ||
      rest.status === "paid";

    const isPartiallyPaid =
      rest.paymentStatus === "partially-paid" ||
      rest.status === "partially-paid";

    const invTotal = Number(rest.totalAmount || rest.grandTotal || 0);
    const paymentsReceivedTotal = Array.isArray(rest.paymentsReceived)
      ? rest.paymentsReceived.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
      : 0;
    let resolvedPaid = 0;
    if (isSettled) {
      resolvedPaid = invTotal;
    } else if (isPartiallyPaid) {
      resolvedPaid = Math.max(Number(rest.paidAmount) || 0, paymentsReceivedTotal);
    } else if (paymentsReceivedTotal > 0) {
      resolvedPaid = paymentsReceivedTotal;
    } else {
      resolvedPaid = 0;
    }
    const resolvedBalance = Math.max(0, invTotal - resolvedPaid);

    const invoice = new Invoice({
      invoiceNumber,
      invoiceType: rest.invoiceType || "tax-invoice",
      customer: customerId,
      customerSnapshot: {
        name: customer.name,
        companyName: customer.companyName,
        email: customer.email,
        phone: customer.phone,
        gstNumber: customer.gstNumber,
        panNumber: customer.panNumber,
        billingAddress: customer.billingAddress,
      },
      invoiceDate: rest.invoiceDate ? new Date(rest.invoiceDate) : new Date(),
      dueDate: rest.dueDate ? new Date(rest.dueDate) : new Date(Date.now() + 30 * 86400000),
      createdBy: req.admin._id,
      ...rest,
      paidAmount: resolvedPaid,
      balanceAmount: resolvedBalance,
    });

    await invoice.save();

    // Update customer's total invoiced
    await Customer.findByIdAndUpdate(customerId, {
      $inc: { "financial.totalInvoiced": invoice.grandTotal },
    });

    return res.status(201).json({ ok: true, invoice });
  } catch (error) {
    return next(error);
  }
});

// PUT /api/invoices/:id
router.put("/api/invoices/:id", requireAuth, async (req, res, next) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ error: "NOT_FOUND", message: "Invoice not found." });

    const existingType = (invoice.invoiceType || "").toLowerCase();
    if (existingType === "proforma" || existingType === "dispatch") {
      let isLocked = (invoice.status || "").toLowerCase() === "converted";
      if (!isLocked && invoice.quotation) {
        const linkedQuote = await Quotation.findById(invoice.quotation).lean();
        if (linkedQuote && linkedQuote.status === "converted") {
          isLocked = true;
        }
      }
      if (isLocked) {
        return res.status(403).json({
          error: "FORBIDDEN",
          message: "Cannot modify a converted order. Unconvert it first if you need to make changes.",
        });
      }
    }

    const isSettled =
      req.body.paymentStatus === "settle" ||
      req.body.paymentStatus === "paid" ||
      req.body.status === "settle" ||
      req.body.status === "paid";

    const isPartiallyPaid =
      req.body.paymentStatus === "partially-paid" ||
      req.body.status === "partially-paid";

    const invTotal = Number(
      req.body.totalAmount !== undefined
        ? req.body.totalAmount
        : req.body.grandTotal !== undefined
        ? req.body.grandTotal
        : invoice.totalAmount || invoice.grandTotal || 0
    );

    const paymentsReceivedTotal = Array.isArray(req.body.paymentsReceived)
      ? req.body.paymentsReceived.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
      : null;

    if (isSettled) {
      req.body.paidAmount = invTotal;
      req.body.balanceAmount = 0;
    } else if (isPartiallyPaid) {
      const p =
        paymentsReceivedTotal !== null
          ? Math.max(Number(req.body.paidAmount) || 0, paymentsReceivedTotal)
          : Number(req.body.paidAmount) || 0;
      req.body.paidAmount = p;
      req.body.balanceAmount = Math.max(0, invTotal - p);
    } else if (paymentsReceivedTotal !== null && paymentsReceivedTotal > 0) {
      req.body.paidAmount = paymentsReceivedTotal;
      req.body.balanceAmount = Math.max(0, invTotal - paymentsReceivedTotal);
    } else if (req.body.paymentStatus === "due" || req.body.status === "due") {
      req.body.paidAmount = 0;
      req.body.balanceAmount = invTotal;
    }

    Object.assign(invoice, req.body);
    await invoice.save();

    return res.json({ ok: true, invoice });
  } catch (error) {
    return next(error);
  }
});

// POST /api/invoices/:id/record-payment - Record payment against invoice
router.post("/api/invoices/:id/record-payment", requireAuth, async (req, res, next) => {
  try {
    const { amount, paymentMethod, paymentDate, paymentReference, notes } = req.body || {};

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: "VALIDATION_ERROR", message: "Valid payment amount is required." });
    }

    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ error: "NOT_FOUND", message: "Invoice not found." });

    const existingType = (invoice.invoiceType || "").toLowerCase();
    if (existingType === "proforma" || existingType === "dispatch") {
      let isLocked = (invoice.status || "").toLowerCase() === "converted";
      if (!isLocked && invoice.quotation) {
        const linkedQuote = await Quotation.findById(invoice.quotation).lean();
        if (linkedQuote && linkedQuote.status === "converted") {
          isLocked = true;
        }
      }
      if (isLocked) {
        return res.status(403).json({
          error: "FORBIDDEN",
          message: "Cannot modify a converted order. Unconvert it first if you need to make changes.",
        });
      }
    }

    if (invoice.paymentStatus === "paid") {
      return res.status(409).json({ error: "CONFLICT", message: "Invoice is already fully paid." });
    }

    // Create payment record
    const payment = new Payment({
      paymentType: "received",
      partyType: "customer",
      customer: invoice.customer,
      partyName: invoice.customerSnapshot?.companyName || invoice.customerSnapshot?.name || "Customer",
      amount,
      paymentMethod,
      paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
      paymentReference,
      notes,
      invoice: invoice._id,
      status: "completed",
      createdBy: req.admin._id,
    });

    await payment.save();

    // Update invoice
    invoice.amountPaid = (invoice.amountPaid || 0) + amount;
    invoice.payments.push(payment._id);
    await invoice.save();

    return res.json({ ok: true, message: "Payment recorded.", payment, invoice });
  } catch (error) {
    return next(error);
  }
});

// POST /api/invoices/:id/send - Mark invoice as sent and dispatch email
router.post("/api/invoices/:id/send", requireAuth, async (req, res, next) => {
  try {
    const { emailTo } = req.body || {};
    const invoice = await Invoice.findById(req.params.id)
      .populate("customer", "name companyName email phone gstNumber billingAddress")
      .lean();
    if (!invoice) return res.status(404).json({ error: "NOT_FOUND", message: "Invoice not found." });

    const recipient = emailTo || invoice.customerSnapshot?.email || invoice.customer?.email;
    if (!recipient) {
      return res.status(400).json({ error: "VALIDATION_ERROR", message: "Customer email address is required to send document." });
    }

    const emailResult = await sendInvoiceEmail({
      emailTo: recipient,
      invoice,
      customer: invoice.customerSnapshot || invoice.customer,
    });

    const updated = await Invoice.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          status: "sent",
          emailSentTo: recipient,
          emailSentAt: new Date(),
        },
      },
      { new: true }
    );

    return res.json({
      ok: true,
      message: emailResult.sent
        ? `Invoice sent successfully to ${recipient}`
        : `Invoice marked as sent to ${recipient} (Email notification: ${emailResult.error || emailResult.reason || "SMTP check required"}).`,
      emailResult,
      invoice: updated,
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/invoices/:id/cancel
router.post("/api/invoices/:id/cancel", requireAuth, async (req, res, next) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ error: "NOT_FOUND", message: "Invoice not found." });

    const existingType = (invoice.invoiceType || "").toLowerCase();
    if (existingType === "proforma" || existingType === "dispatch") {
      let isLocked = (invoice.status || "").toLowerCase() === "converted";
      if (!isLocked && invoice.quotation) {
        const linkedQuote = await Quotation.findById(invoice.quotation).lean();
        if (linkedQuote && linkedQuote.status === "converted") {
          isLocked = true;
        }
      }
      if (isLocked) {
        return res.status(403).json({
          error: "FORBIDDEN",
          message: "Cannot modify a converted order. Unconvert it first if you need to make changes.",
        });
      }
    }

    if (invoice.paymentStatus === "paid") {
      return res.status(403).json({ error: "FORBIDDEN", message: "Cannot cancel a paid invoice." });
    }

    invoice.status = "cancelled";
    invoice.paymentStatus = "cancelled";
    await invoice.save();

    return res.json({ ok: true, message: "Invoice cancelled.", invoice });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/invoices/:id - Delete proforma or draft invoice
router.delete("/api/invoices/:id", requireAuth, async (req, res, next) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ error: "NOT_FOUND", message: "Invoice not found." });

    const existingType = (invoice.invoiceType || "").toLowerCase();
    if (existingType === "proforma" || existingType === "dispatch") {
      let isLocked = (invoice.status || "").toLowerCase() === "converted";
      if (!isLocked && invoice.quotation) {
        const linkedQuote = await Quotation.findById(invoice.quotation).lean();
        if (linkedQuote && linkedQuote.status === "converted") {
          isLocked = true;
        }
      }
      if (isLocked) {
        return res.status(403).json({
          error: "FORBIDDEN",
          message: "Cannot modify a converted order. Unconvert it first if you need to make changes.",
        });
      }
    }

    const invType = (invoice.invoiceType || "").toLowerCase();
    const isProforma = invType === "proforma";
    const isDispatch = invType === "dispatch";
    if ((isProforma || isDispatch) && (invoice.status || "").toLowerCase() === "converted") {
      return res.status(403).json({
        error: "FORBIDDEN",
        message: "Cannot delete a converted order. Unconvert it first.",
      });
    }
    if (!isProforma && !isDispatch && invoice.status !== "draft") {
      return res.status(403).json({ error: "FORBIDDEN", message: "Only draft invoices can be deleted." });
    }

    await invoice.deleteOne();
    return res.json({
      ok: true,
      message: isProforma ? "Proforma invoice deleted." : isDispatch ? "Dispatch deleted." : "Invoice deleted.",
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/invoices/:id/convert-to-invoice - Convert Proforma to Tax Invoice (preserving all details)
router.post("/api/invoices/:id/convert-to-invoice", requireAuth, async (req, res, next) => {
  try {
    const proforma = await Invoice.findById(req.params.id).lean();
    if (!proforma) return res.status(404).json({ error: "NOT_FOUND", message: "Proforma invoice not found." });

    if ((proforma.status || "").toLowerCase() === "converted" || proforma.convertedInvoiceId) {
      return res.status(409).json({
        error: "CONFLICT",
        message: `Proforma ${proforma.invoiceNumber} is already converted to an invoice.`,
      });
    }

    if (proforma.quotation) {
      const linkedQuote = await Quotation.findById(proforma.quotation).lean();
      if (linkedQuote && linkedQuote.status === "converted") {
        return res.status(409).json({
          error: "CONFLICT",
          message: `Quotation ${linkedQuote.quotationNumber || ""} has already been converted to an invoice.`,
        });
      }
      const existingTaxInv = await Invoice.findOne({
        quotation: proforma.quotation,
        invoiceType: "tax-invoice",
      }).lean();
      if (existingTaxInv) {
        return res.status(409).json({
          error: "CONFLICT",
          message: `An invoice (${existingTaxInv.invoiceNumber}) already exists for this quotation/proforma.`,
        });
      }
    }

    const invoiceNumber = await generateNextCode(
      Invoice,
      "invoiceNumber",
      `INV-${new Date().getFullYear()}-`,
      4
    );

    let paymentsReceived = proforma.paymentsReceived || [];
    if (typeof paymentsReceived === "string") {
      try { paymentsReceived = JSON.parse(paymentsReceived); } catch { paymentsReceived = []; }
    }
    if (!Array.isArray(paymentsReceived)) paymentsReceived = [];

    const totalAmt = Number(proforma.totalAmount || proforma.grandTotal) || 0;
    const prSum = paymentsReceived.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const paidAmt = Math.min(totalAmt, Math.max(Number(proforma.paidAmount) || 0, prSum));
    const balanceAmt = Math.max(0, totalAmt - paidAmt);
    const invPayStatus =
      totalAmt > 0 && balanceAmt === 0
        ? "paid"
        : paidAmt > 0
        ? "partially-paid"
        : "due";

    const { _id, id, createdAt, updatedAt, ...restFields } = proforma;
    const taxInvoice = new Invoice({
      ...restFields,
      invoiceNumber,
      invoiceType: "tax-invoice",
      paymentsReceived,
      paidAmount: paidAmt,
      balanceAmount: balanceAmt,
      status: invPayStatus,
      paymentStatus: invPayStatus,
      invoiceDate: new Date(),
      createdBy: req.admin?._id || proforma.createdBy || null,
    });

    await taxInvoice.save();
    const updatedProforma = await Invoice.findByIdAndUpdate(
      proforma._id,
      { $set: { status: "converted", convertedInvoiceId: taxInvoice._id } },
      { new: true }
    );

    if (proforma.quotation) {
      await Quotation.findByIdAndUpdate(proforma.quotation, {
        $set: { status: "converted", invoice: taxInvoice._id, convertedAt: new Date() },
      });
      const linkedDocs = await Invoice.find({ quotation: proforma.quotation }).lean();
      for (const doc of linkedDocs) {
        const t = (doc.invoiceType || "").toLowerCase();
        if (t === "proforma" || t === "dispatch") {
          await Invoice.findByIdAndUpdate(doc._id, {
            $set: { status: "converted", convertedInvoiceId: taxInvoice._id },
          });
        }
      }
    }

    return res.status(201).json({
      ok: true,
      message: `Converted ${proforma.invoiceNumber} to Tax Invoice ${invoiceNumber}.`,
      invoice: taxInvoice,
      proforma: updatedProforma,
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/invoices/:id/unconvert-from-invoice - Revert converted Proforma and remove linked Tax Invoice
router.post("/api/invoices/:id/unconvert-from-invoice", requireAuth, async (req, res, next) => {
  try {
    const proforma = await Invoice.findById(req.params.id).lean();
    if (!proforma) return res.status(404).json({ error: "NOT_FOUND", message: "Proforma invoice not found." });

    if ((proforma.status || "").toLowerCase() !== "converted" && !proforma.convertedInvoiceId) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "Proforma is not converted." });
    }

    if (proforma.convertedInvoiceId) {
      await Invoice.findByIdAndDelete(proforma.convertedInvoiceId);
    }

    const totalAmt = Number(proforma.totalAmount || proforma.grandTotal) || 0;
    const paidAmt = Number(proforma.paidAmount) || 0;
    const revertedStatus =
      totalAmt > 0 && paidAmt >= totalAmt
        ? "paid"
        : paidAmt > 0
        ? "partially-paid"
        : "draft";

    const updatedProforma = await Invoice.findByIdAndUpdate(
      proforma._id,
      { $set: { status: revertedStatus, convertedInvoiceId: null } },
      { new: true }
    );

    if (proforma.quotation) {
      await Quotation.findByIdAndUpdate(proforma.quotation, {
        $set: { status: "approved", invoice: null, convertedAt: null },
      });
    }

    return res.json({
      ok: true,
      message: `Unconverted ${proforma.invoiceNumber} from Tax Invoice.`,
      proforma: updatedProforma,
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/invoices/:id/send-to-dispatch - Create a Dispatch document from Proforma (once)
router.post("/api/invoices/:id/send-to-dispatch", requireAuth, async (req, res, next) => {
  try {
    const proforma = await Invoice.findById(req.params.id).lean();
    if (!proforma) return res.status(404).json({ error: "NOT_FOUND", message: "Proforma invoice not found." });

    if (proforma.dispatchedId) {
      return res.status(409).json({
        error: "CONFLICT",
        message: `Proforma ${proforma.invoiceNumber} has already been sent to Dispatch.`,
      });
    }

    const dispatchNumber = await generateNextCode(
      Invoice,
      "invoiceNumber",
      `DP-${new Date().getFullYear()}-`,
      4
    );

    const { _id, id, createdAt, updatedAt, convertedInvoiceId, dispatchedId, ...restFields } = proforma;
    const dispatchDoc = new Invoice({
      ...restFields,
      invoiceNumber: dispatchNumber,
      invoiceType: "dispatch",
      status: "draft",
      paymentStatus: "due",
      paidAmount: 0,
      balanceAmount: 0,
      paymentsReceived: [],
      invoiceDate: new Date(),
      createdBy: req.admin?._id || proforma.createdBy || null,
    });

    await dispatchDoc.save();
    const updatedProforma = await Invoice.findByIdAndUpdate(
      proforma._id,
      { $set: { dispatchedId: dispatchDoc._id } },
      { new: true }
    );

    return res.status(201).json({
      ok: true,
      message: `Sent ${proforma.invoiceNumber} to Dispatch (${dispatchNumber}).`,
      dispatch: dispatchDoc,
      proforma: updatedProforma,
    });
  } catch (error) {
    return next(error);
  }
});

// POST /api/invoices/:id/unsend-from-dispatch - Remove linked Dispatch document and revert Proforma
router.post("/api/invoices/:id/unsend-from-dispatch", requireAuth, async (req, res, next) => {
  try {
    const proforma = await Invoice.findById(req.params.id).lean();
    if (!proforma) return res.status(404).json({ error: "NOT_FOUND", message: "Proforma invoice not found." });

    if (!proforma.dispatchedId) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "Proforma has not been sent to Dispatch." });
    }

    await Invoice.findByIdAndDelete(proforma.dispatchedId);
    const updatedProforma = await Invoice.findByIdAndUpdate(
      proforma._id,
      { $set: { dispatchedId: null } },
      { new: true }
    );

    return res.json({
      ok: true,
      message: `Unsent ${proforma.invoiceNumber} from Dispatch.`,
      proforma: updatedProforma,
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
