import { SalesOrder, Customer, Quotation } from "../models/index.js";
import { generateNextCode } from "./generateCode.js";

function parseJsonArray(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function getId(val) {
  if (!val) return "";
  return typeof val === "object" ? val._id || val.id || "" : String(val);
}

/**
 * Ensures a SalesOrder exists (and stays in sync) whenever a quotation is approved.
 */
export async function ensureSalesOrderForApprovedQuotation(
  quotation,
  adminId = null,
  { syncIfExists = true } = {}
) {
  if (!quotation) return null;
  const status = String(quotation.status || "").toLowerCase().trim();
  if (status !== "approved") return null;

  const quotationId = getId(quotation);
  const customerId = getId(quotation.customer);
  if (!quotationId || !customerId) return null;

  let customerSnapshot = quotation.customerSnapshot;
  if (typeof customerSnapshot === "string") {
    try {
      customerSnapshot = JSON.parse(customerSnapshot);
    } catch {
      customerSnapshot = null;
    }
  }
  if (!customerSnapshot || (!customerSnapshot.name && !customerSnapshot.companyName)) {
    const cust = await Customer.findById(customerId).lean();
    if (cust) {
      customerSnapshot = {
        name: cust.name || cust.companyName || "",
        companyName: cust.companyName || cust.name || "",
        contactPerson: cust.contactPerson || "",
        email: cust.email || "",
        phone: cust.phone || "",
        gstNumber: cust.gstNumber || cust.taxNumber || "",
        billingAddress: cust.billingAddress || cust.address || "",
      };
    } else {
      customerSnapshot = {};
    }
  }

  const rawItems = parseJsonArray(quotation.items?.length ? quotation.items : quotation.lineItems);
  const items = rawItems.map((it) => ({
    productId: it.productId || "",
    productCode: it.productCode || "",
    windowType: it.windowType || it.description || "",
    description: it.description || it.windowType || "Window Unit",
    width: Number(it.width) || 0,
    height: Number(it.height) || 0,
    sqFt: Number(it.sqFt) || 0,
    quantity: Number(it.quantity) || 1,
    rate: Number(it.rate ?? it.unitPrice) || 0,
    unitPrice: Number(it.unitPrice ?? it.rate) || 0,
    total: Number(it.total ?? it.amount) || 0,
  }));

  const rawMaterials = parseJsonArray(quotation.rawMaterials).map((rm) => ({
    productId: rm.productId || "",
    productCode: rm.productCode || "",
    description: rm.description || "",
    meter: Number(rm.meter) || 0,
    length: rm.length || "",
    packing: rm.packing || "",
    sqFt: Number(rm.sqFt) || 0,
    quantity: Number(rm.quantity) || 1,
    rate: Number(rm.rate ?? rm.unitPrice) || 0,
    unitPrice: Number(rm.unitPrice ?? rm.rate) || 0,
    total: Number(rm.total ?? rm.amount) || 0,
  }));

  const subtotal = Number(quotation.subtotal) || 0;
  const discountPercentage = Number(quotation.discountPercentage) || 0;
  const discountAmount = Number(quotation.discountAmount) || 0;
  const taxPercentage = Number(quotation.taxPercentage) || 0;
  const taxAmount = Number(quotation.taxAmount) || 0;
  const totalAmount = Number(quotation.totalAmount || quotation.grandTotal) || 0;
  const projectName = quotation.projectName || quotation.subject || "";

  const existingOrder = await SalesOrder.findOne({ quotation: quotationId });
  if (existingOrder) {
    if (!syncIfExists) return existingOrder;

    const advancePaid = Number(existingOrder.advancePaid) || 0;
    const extraPayments = parseJsonArray(existingOrder.paymentsReceived).reduce(
      (sum, p) => sum + (Number(p.amount) || 0),
      0
    );
    existingOrder.customer = customerId;
    existingOrder.customerSnapshot = customerSnapshot;
    existingOrder.projectName = projectName;
    existingOrder.location = quotation.location || existingOrder.location || "";
    existingOrder.items = items;
    existingOrder.rawMaterials = rawMaterials;
    existingOrder.subtotal = subtotal;
    existingOrder.discountPercentage = discountPercentage;
    existingOrder.discountAmount = discountAmount;
    existingOrder.taxPercentage = taxPercentage;
    existingOrder.taxAmount = taxAmount;
    existingOrder.totalAmount = totalAmount;
    existingOrder.balanceDue = Math.max(0, totalAmount - (advancePaid + extraPayments));
    if (quotation.notes !== undefined) {
      existingOrder.notes = quotation.notes || "";
    }
    await existingOrder.save();
    return existingOrder;
  }

  const orderNumber = await generateNextCode(
    SalesOrder,
    "orderNumber",
    `SO-${new Date().getFullYear()}-`,
    4
  );

  const quotationPayments = parseJsonArray(quotation.paymentsReceived).map((p) => ({
    amount: Number(p.amount) || 0,
    note: (p.note || "").trim(),
    date: p.date || "",
  }));
  const quotationPaymentsTotal = quotationPayments.reduce((s, p) => s + p.amount, 0);

  const newOrder = new SalesOrder({
    orderNumber,
    customer: customerId,
    customerSnapshot,
    projectName,
    location: quotation.location || "",
    orderDate: new Date(),
    deliveryDate: quotation.validUntil
      ? new Date(quotation.validUntil)
      : new Date(Date.now() + 30 * 86400000),
    items,
    rawMaterials,
    subtotal,
    discountPercentage,
    discountAmount,
    taxPercentage,
    taxAmount,
    totalAmount,
    advancePaid: 0,
    paymentsReceived: quotationPayments,
    balanceDue: Math.max(0, totalAmount - quotationPaymentsTotal),
    status: "confirmed",
    fulfillmentMeasurement: "tentative",
    quotation: quotationId,
    notes: quotation.notes || "",
    createdBy: adminId || getId(quotation.createdBy) || null,
  });

  await newOrder.save();
  return newOrder;
}

/**
 * Backfills SalesOrders for any already-approved quotations that do not have one yet.
 */
export async function syncMissingApprovedQuotationsToSalesOrders(adminId = null) {
  const approvedQuotations = await Quotation.find({ status: "approved" }).lean();
  if (!approvedQuotations.length) return;

  for (const q of approvedQuotations) {
    await ensureSalesOrderForApprovedQuotation(q, adminId, { syncIfExists: false });
  }
}
