import React, { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { App } from "antd";
import dayjs from "dayjs";
import { salesOrderAPI, customerAPI, productAPI } from "../services/api";
import { downloadExcelCsv } from "../utils/exportCsv";
import ProformaInvoiceTemplate from "../components/ProformaInvoiceTemplate";
import { UPVC_WINDOW_DESIGNS, WINDOW_DESIGN_CATEGORIES } from "../data/windowDesigns";

function orderStatusPill(s) {
  const x = (s || "").toLowerCase();
  let c = /delivered|completed/.test(x)
    ? "green"
    : /ready|dispatched/.test(x)
    ? "blue"
    : /in-production|production/.test(x)
    ? "purple"
    : /cancelled/.test(x)
    ? "red"
    : "amber";
  return <span className={`pill ${c}`}>{s ? s.replace("-", " ").toUpperCase() : "CONFIRMED"}</span>;
}

function fulfillmentMeasurementPill(m) {
  const val = (m || "tentative").toLowerCase();
  if (val === "final") {
    return <span className="pill green">FINAL</span>;
  }
  return <span className="pill amber">TENTATIVE</span>;
}

function parseArrayField(val) {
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

function getOrderCustomerDisplay(order) {
  const liveCust = order?.customer && typeof order.customer === "object" ? order.customer : null;
  const snap = order?.customerSnapshot || null;
  const name = liveCust?.companyName || liveCust?.name || snap?.companyName || snap?.name || "Client";
  const sub = liveCust?.phone || snap?.phone || liveCust?.email || snap?.email || snap?.contactPerson || "";
  return { name, sub };
}

export default function SalesOrders() {
  const { message } = App.useApp();
  const location = useLocation();
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  // In-Page View Mode: "list" (register table) or "form" (dedicated full-page editor/viewer)
  const [viewMode, setViewMode] = useState("list");
  const [editingOrder, setEditingOrder] = useState(null);
  const [activeTemplateOrder, setActiveTemplateOrder] = useState(null);

  // Quick category filters for windows and raw materials
  const [windowCategoryFilter, setWindowCategoryFilter] = useState("All Categories");
  const [rawCategoryFilter, setRawCategoryFilter] = useState("All");

  const [form, setForm] = useState({
    customerId: "",
    projectName: "",
    location: "",
    orderDate: dayjs().format("YYYY-MM-DD"),
    deliveryDate: dayjs().add(30, "day").format("YYYY-MM-DD"),
    status: "confirmed",
    fulfillmentMeasurement: "tentative",
    advancePaid: "",
    paymentsReceived: [],
    discountPercentage: "",
    taxPercentage: 18,
    notes: "",
    lineItems: [
      {
        productId: "",
        productCode: "",
        windowType: "",
        description: "",
        width: "",
        height: "",
        sqFt: "",
        quantity: 1,
        rate: "",
        unitPrice: "",
        total: 0,
      },
    ],
    rawMaterials: [],
  });

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const res = await salesOrderAPI.list({ limit: 500 });
      setOrders(res.data?.orders || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const fetchCustomers = async () => {
    try {
      const res = await customerAPI.list({ limit: 500 });
      setCustomers(res.data?.customers || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchProducts = async () => {
    try {
      const res = await productAPI.list({ limit: 300 });
      setProducts(res.data?.products || []);
    } catch (err) {
      console.error("Failed to load products catalogue", err);
    }
  };

  useEffect(() => {
    fetchOrders();
    fetchCustomers();
    fetchProducts();
  }, []);

  useEffect(() => {
    const openId = location.state?.openId;
    if (!openId || orders.length === 0) return;
    const match = orders.find((o) => (o._id || o.id) === openId);
    if (match) {
      handleOpenEdit(match);
      window.history.replaceState({}, document.title);
    }
  }, [location.state, orders]);

  const handleOpenCreate = () => {
    setEditingOrder(null);
    setWindowCategoryFilter("All Categories");
    setRawCategoryFilter("All");
    setForm({
      customerId: customers[0]?._id || customers[0]?.id || "",
      projectName: "Villa Window Installation",
      location: "",
      orderDate: dayjs().format("YYYY-MM-DD"),
      deliveryDate: dayjs().add(30, "day").format("YYYY-MM-DD"),
      status: "confirmed",
      fulfillmentMeasurement: "tentative",
      advancePaid: "",
      paymentsReceived: [],
      discountPercentage: "",
      taxPercentage: 18,
      notes: "Fabrication according to verified Prominance uPVC specifications. FOR delivery basis.",
      lineItems: [
        {
          productId: "",
          productCode: "",
          windowType: "",
          description: "",
          width: "",
          height: "",
          sqFt: "",
          quantity: 1,
          rate: "",
          unitPrice: "",
          total: 0,
        },
      ],
      rawMaterials: [],
    });
    setViewMode("form");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleOpenEdit = (order) => {
    setEditingOrder(order);
    setWindowCategoryFilter("All Categories");
    setRawCategoryFilter("All");

    const orderItems = parseArrayField(order.items);
    const orderLineItems = parseArrayField(order.lineItems);
    const rawItems = orderItems.length > 0 ? orderItems : orderLineItems;

    const mappedItems = rawItems.map((it) => {
      const w = Number(it.width) || 0;
      const h = Number(it.height) || 0;
      let baseWindowType = it.windowType || "";
      const baseDesc = it.description || "";

      if (!baseWindowType && baseDesc) {
        baseWindowType = baseDesc.replace(/\s*\(\d+x\d+mm\)\s*$/, "");
      }

      const computedSqFt = w > 0 && h > 0 ? Math.round(((w * h) / 90900) * 100) / 100 : Number(it.sqFt || 0);
      const hasRate = it.unitPrice !== undefined && it.unitPrice !== null && it.unitPrice !== ""
        ? Number(it.unitPrice)
        : it.rate !== undefined && it.rate !== null && it.rate !== ""
        ? Number(it.rate)
        : "";
      const qty = Number(it.quantity) || 1;
      const numRate = Number(hasRate) || 0;
      const total = computedSqFt > 0 ? Math.round(computedSqFt * numRate * qty * 10) / 10 : Number(it.total || numRate * qty);

      return {
        productId: it.productId || "",
        productCode: it.productCode || "",
        windowType: baseWindowType || baseDesc || "",
        description: baseDesc || baseWindowType || "",
        width: w > 0 ? w : "",
        height: h > 0 ? h : "",
        sqFt: computedSqFt > 0 ? computedSqFt : "",
        quantity: qty,
        rate: hasRate !== "" && numRate >= 0 ? hasRate : "",
        unitPrice: hasRate !== "" && numRate >= 0 ? hasRate : "",
        total,
      };
    });

    const mappedRaw = parseArrayField(order.rawMaterials).map((rm) => {
      const rmRate = rm.rate !== undefined && rm.rate !== null && rm.rate !== ""
        ? Number(rm.rate)
        : rm.unitPrice !== undefined && rm.unitPrice !== null && rm.unitPrice !== ""
        ? Number(rm.unitPrice)
        : "";
      return {
        productId: rm.productId || "",
        productCode: rm.productCode || "",
        description: rm.description || "",
        meter: rm.meter !== undefined && rm.meter !== null && Number(rm.meter) > 0 ? Number(rm.meter) : "",
        length: rm.length !== undefined && rm.length !== null ? rm.length : "",
        packing: rm.packing !== undefined && rm.packing !== null ? rm.packing : "",
        quantity: rm.quantity !== undefined && rm.quantity !== null ? Number(rm.quantity) || 1 : 1,
        rate: rmRate,
        total: Number(rm.total) || 0,
      };
    });

    const grossFromOrder =
      Math.round(mappedItems.reduce((acc, it) => acc + (Number(it.total) || 0), 0)) +
      Math.round(mappedRaw.reduce((acc, rm) => acc + (Number(rm.total) || 0), 0));

    let resolvedDiscount = "";
    if (order.discountPercentage !== undefined && order.discountPercentage !== null && order.discountPercentage !== "") {
      const numDisc = Number(order.discountPercentage);
      if (numDisc > 0) {
        resolvedDiscount = numDisc;
      } else if (Number(order.discountAmount) > 0 && grossFromOrder > 0) {
        resolvedDiscount = Math.round((Number(order.discountAmount) / grossFromOrder) * 1000) / 10;
      }
    } else if (Number(order.discountAmount) > 0 && grossFromOrder > 0) {
      resolvedDiscount = Math.round((Number(order.discountAmount) / grossFromOrder) * 1000) / 10;
    } else if (order.subtotal !== undefined && order.subtotal !== null && grossFromOrder > Number(order.subtotal) && grossFromOrder - Number(order.subtotal) >= 1) {
      resolvedDiscount = Math.round(((grossFromOrder - Number(order.subtotal)) / grossFromOrder) * 1000) / 10;
    }

    let resolvedTax = 18;
    if (order.taxPercentage !== undefined && order.taxPercentage !== null && order.taxPercentage !== "") {
      resolvedTax = Number(order.taxPercentage);
    } else if (Number(order.subtotal) > 0 && order.taxAmount !== undefined && order.taxAmount !== null) {
      resolvedTax = Math.round((Number(order.taxAmount) / Number(order.subtotal)) * 1000) / 10;
    }

    setForm({
      customerId: order.customer?._id || order.customer?.id || order.customer || "",
      projectName: order.projectName || "",
      location: order.location || "",
      orderDate: order.orderDate ? dayjs(order.orderDate).format("YYYY-MM-DD") : dayjs().format("YYYY-MM-DD"),
      deliveryDate: order.deliveryDate ? dayjs(order.deliveryDate).format("YYYY-MM-DD") : dayjs().add(30, "day").format("YYYY-MM-DD"),
      status: order.status || "confirmed",
      fulfillmentMeasurement: order.fulfillmentMeasurement || "tentative",
      advancePaid: order.advancePaid !== undefined && order.advancePaid !== null && Number(order.advancePaid) > 0 ? Number(order.advancePaid) : "",
      paymentsReceived: parseArrayField(order.paymentsReceived).map((p) => ({
        amount: p.amount !== undefined && p.amount !== null ? p.amount : "",
        note: p.note || "",
        date: p.date ? dayjs(p.date).format("YYYY-MM-DD") : dayjs().format("YYYY-MM-DD"),
      })),
      discountPercentage: resolvedDiscount,
      taxPercentage: resolvedTax,
      notes: order.notes || "",
      lineItems: mappedItems,
      rawMaterials: mappedRaw,
    });
    setViewMode("form");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Handlers for Window & Door Measurement Grid
  const handleWindowSelect = (idx, designId) => {
    const updated = [...form.lineItems];
    const item = { ...updated[idx] };

    if (designId === "OTHER") {
      item.productId = "OTHER";
      item.productCode = "CUSTOM";
      item.windowType = "";
      item.description = "";
      updated[idx] = item;
      setForm({ ...form, lineItems: updated });
      return;
    }

    if (!designId) {
      item.productId = "";
      item.productCode = "";
      item.windowType = "";
      item.description = "";
      item.rate = "";
      item.unitPrice = "";
      item.total = 0;
      updated[idx] = item;
      setForm({ ...form, lineItems: updated });
      return;
    }

    const design = UPVC_WINDOW_DESIGNS.find((d) => d.id === designId);
    if (!design) return;

    item.productId = design.id;
    item.productCode = design.id;
    item.windowType = design.name;
    item.description = design.name;
    item.rate = Number(design.defaultRate) || 690;
    item.unitPrice = Number(design.defaultRate) || 690;

    const w = Number(item.width) || 0;
    const h = Number(item.height) || 0;
    if (w > 0 && h > 0) {
      item.sqFt = Math.round(((w * h) / 90900) * 100) / 100;
      item.total = Math.round(item.sqFt * Number(item.rate) * (Number(item.quantity) || 1) * 10) / 10;
    } else {
      item.total = Math.round(Number(item.rate) * (Number(item.quantity) || 1));
    }

    updated[idx] = item;
    setForm({ ...form, lineItems: updated });
  };

  const handleLineChange = (idx, field, val) => {
    const updated = [...form.lineItems];
    const item = { ...updated[idx], [field]: val };

    const w = Number(field === "width" ? val : item.width) || 0;
    const h = Number(field === "height" ? val : item.height) || 0;
    const rate = Number(field === "rate" || field === "unitPrice" ? val : item.rate || item.unitPrice) || 0;
    const qty = Number(field === "quantity" ? val : item.quantity) || 1;

    if (field === "rate") {
      item.unitPrice = val;
    } else if (field === "unitPrice") {
      item.rate = val;
    }

    if (field === "windowType") {
      item.description = val;
    } else if (field === "description") {
      item.windowType = val;
    }

    if (field === "width" || field === "height") {
      if (w > 0 && h > 0) {
        item.sqFt = Math.round(((w * h) / 90900) * 100) / 100;
      }
    }

    const sqFt = Number(field === "sqFt" ? val : item.sqFt) || 0;

    if (sqFt > 0) {
      item.total = Math.round(sqFt * rate * qty * 10) / 10;
    } else {
      item.total = Math.round(rate * qty);
    }

    updated[idx] = item;
    setForm({ ...form, lineItems: updated });
  };

  const handleAddLine = () => {
    setForm({
      ...form,
      lineItems: [
        ...form.lineItems,
        {
          productId: "",
          productCode: "",
          windowType: "",
          description: "",
          width: "",
          height: "",
          sqFt: "",
          quantity: 1,
          rate: "",
          unitPrice: "",
          total: 0,
        },
      ],
    });
  };

  const handleRemoveLine = (idx) => {
    if (form.lineItems.length === 1 && (!form.rawMaterials || form.rawMaterials.length === 0)) {
      message.warning("Sales order must contain at least one line item or raw material.");
      return;
    }
    setForm({
      ...form,
      lineItems: form.lineItems.filter((_, i) => i !== idx),
    });
  };

  // Handlers for Raw Materials Grid (Meter, Sq. Ft & Qty Columns)
  const handleRawMaterialSelect = (idx, prodId) => {
    const updated = [...(form.rawMaterials || [])];
    const item = { ...updated[idx] };

    if (prodId === "OTHER") {
      item.productId = "OTHER";
      item.productCode = "CUSTOM";
      item.description = "";
      updated[idx] = item;
      setForm({ ...form, rawMaterials: updated });
      return;
    }

    if (!prodId) {
      item.productId = "";
      item.productCode = "";
      item.description = "";
      item.meter = "";
      item.length = "";
      item.packing = "";
      item.rate = "";
      item.total = 0;
      updated[idx] = item;
      setForm({ ...form, rawMaterials: updated });
      return;
    }

    const prod = products.find((p) => (p._id || p.id) === prodId);
    if (!prod) return;

    item.productId = prod._id || prod.id;
    item.productCode = prod.productCode || "";
    item.description = `${prod.name} ${prod.productCode ? `(${prod.productCode})` : ""}`;

    const rate = Number(prod.pricePerMeter) > 0 ? Number(prod.pricePerMeter) : Number(prod.pricePerPiece) || 0;
    item.rate = rate;
    const lenVal = Number(item.length) > 0 ? Number(item.length) : Number(prod.profileLength) || 5.8;
    item.length = lenVal;
    const qty = Number(item.quantity) || 1;
    const meter = Math.round(lenVal * qty * 100) / 100;
    item.meter = meter;
    item.total = meter > 0 ? Math.round(meter * rate * 10) / 10 : Math.round(rate * qty * 10) / 10;
    updated[idx] = item;
    setForm({ ...form, rawMaterials: updated });
  };

  const handleRawMaterialChange = (idx, field, val) => {
    const updated = [...(form.rawMaterials || [])];
    const item = { ...updated[idx], [field]: val };
    const qty = Number(field === "quantity" ? val : item.quantity) || 1;

    if (field === "length" || field === "quantity") {
      const lenNum = Number(field === "length" ? val : item.length) || 0;
      if (lenNum > 0) {
        item.meter = Math.round(lenNum * qty * 100) / 100;
      }
    }

    const meter = Number(field === "meter" ? val : item.meter) || 0;
    const rate = Number(field === "rate" ? val : item.rate) || 0;

    item.total = meter > 0 ? Math.round(meter * rate * 10) / 10 : Math.round(rate * qty * 10) / 10;
    updated[idx] = item;
    setForm({ ...form, rawMaterials: updated });
  };

  const handleAddRawMaterial = () => {
    setForm({
      ...form,
      rawMaterials: [
        ...(form.rawMaterials || []),
        {
          productId: "",
          productCode: "",
          description: "",
          meter: "",
          length: "",
          packing: "",
          quantity: 1,
          rate: "",
          total: 0,
        },
      ],
    });
  };

  const handleRemoveRawMaterial = (idx) => {
    setForm({
      ...form,
      rawMaterials: (form.rawMaterials || []).filter((_, i) => i !== idx),
    });
  };

  // Filter valid lines
  const validWindowLines = form.lineItems.filter(
    (it) => (it.windowType && it.windowType.trim() && it.windowType !== "Custom Window") ||
            (it.description && it.description.trim() && it.description !== "Window Unit") ||
            Number(it.total) > 0 ||
            Number(it.rate || it.unitPrice) > 0 ||
            (Number(it.width) > 0 && Number(it.height) > 0)
  );

  const validRawLines = (form.rawMaterials || []).filter(
    (rm) => (rm.description && rm.description.trim()) ||
            Number(rm.total) > 0 ||
            Number(rm.rate) > 0 ||
            Number(rm.meter) > 0 ||
            Number(rm.sqFt) > 0
  );

  const windowSubtotal = Math.round(validWindowLines.reduce((acc, it) => acc + (Number(it.total) || 0), 0));
  const rawMaterialSubtotal = Math.round(validRawLines.reduce((acc, it) => acc + (Number(it.total) || 0), 0));
  const grossSubtotal = windowSubtotal + rawMaterialSubtotal;
  const discountPercent = Math.min(100, Math.max(0, Number(form.discountPercentage) || 0));
  const discountAmount = Math.round((grossSubtotal * discountPercent) / 100);
  const subtotal = Math.max(0, grossSubtotal - discountAmount);
  const gstPercent =
    form.taxPercentage === ""
      ? 0
      : form.taxPercentage === undefined || form.taxPercentage === null
      ? 18
      : Math.min(100, Math.max(0, Number(form.taxPercentage) || 0));
  const tax = Math.round((subtotal * gstPercent) / 100);
  const totalAmount = subtotal + tax;
  const advancePaid = Number(form.advancePaid) || 0;
  const validPaymentsReceived = (form.paymentsReceived || []).filter(
    (p) => Number(p.amount) > 0 || (p.note && p.note.trim())
  );
  const extraPaymentsTotal = validPaymentsReceived.reduce(
    (acc, p) => acc + (Number(p.amount) || 0),
    0
  );
  const totalPaid = advancePaid + extraPaymentsTotal;
  const balanceDue = Math.max(0, totalAmount - totalPaid);

  const handleAddPaymentReceived = () => {
    setForm({
      ...form,
      paymentsReceived: [
        ...(form.paymentsReceived || []),
        { amount: "", note: "", date: dayjs().format("YYYY-MM-DD") },
      ],
    });
  };

  const handlePaymentReceivedChange = (idx, field, val) => {
    const updated = [...(form.paymentsReceived || [])];
    updated[idx] = { ...updated[idx], [field]: val };
    setForm({ ...form, paymentsReceived: updated });
  };

  const handleRemovePaymentReceived = (idx) => {
    const updated = [...(form.paymentsReceived || [])];
    updated.splice(idx, 1);
    setForm({ ...form, paymentsReceived: updated });
  };

  const totalSqFt = validWindowLines.reduce(
    (acc, it) => acc + (Number(it.sqFt) || 0) * (Number(it.quantity) || 1),
    0
  );
  const totalRawMeters = validRawLines.reduce((acc, it) => acc + (Number(it.meter) || 0), 0);
  const totalRawSqFt = validRawLines.reduce(
    (acc, it) => acc + (Number(it.sqFt) || 0) * (Number(it.quantity) || 1),
    0
  );
  const totalRawQty = validRawLines.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0);

  // Distinct categories for the 34 Raw Materials catalogue
  const distinctRawCategories = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));

  const handleSaveOrder = async () => {
    if (!form.customerId) {
      message.error("Please select a customer.");
      return;
    }

    if (validWindowLines.length === 0 && validRawLines.length === 0) {
      message.error("Please add at least one window item or raw material before saving.");
      return;
    }

    try {
      const selectedCust = customers.find((c) => (c._id || c.id) === form.customerId);
      const payload = {
        customer: form.customerId,
        ...(selectedCust
          ? {
              customerSnapshot: {
                name: selectedCust.name || selectedCust.companyName || "",
                companyName: selectedCust.companyName || selectedCust.name || "",
                contactPerson: selectedCust.contactPerson || "",
                email: selectedCust.email || "",
                phone: selectedCust.phone || "",
                gstNumber: selectedCust.gstNumber || selectedCust.taxNumber || "",
                billingAddress: selectedCust.billingAddress || selectedCust.address || "",
              },
            }
          : {}),
        projectName: form.projectName,
        location: form.location || "",
        orderDate: form.orderDate,
        deliveryDate: form.deliveryDate,
        status: form.status,
        fulfillmentMeasurement: form.fulfillmentMeasurement || "tentative",
        advancePaid,
        paymentsReceived: validPaymentsReceived.map((p) => ({
          amount: Number(p.amount) || 0,
          note: (p.note || "").trim(),
          date: p.date || dayjs().format("YYYY-MM-DD"),
        })),
        balanceDue,
        notes: form.notes,
        items: validWindowLines.map((it) => ({
          productId: it.productId,
          productCode: it.productCode,
          description: it.width && it.height ? `${it.windowType || it.description} (${it.width}x${it.height}mm)` : it.windowType || it.description || "Window Unit",
          windowType: it.windowType || it.description,
          width: Number(it.width) || 0,
          height: Number(it.height) || 0,
          sqFt: Number(it.sqFt) || 0,
          quantity: Number(it.quantity) || 1,
          unitPrice: Number(it.rate || it.unitPrice) || 0,
          rate: Number(it.rate || it.unitPrice) || 0,
          total: Number(it.total) || 0,
        })),
        rawMaterials: validRawLines.map((rm) => ({
          productId: rm.productId,
          productCode: rm.productCode,
          description: rm.description,
          meter: Number(rm.meter) || 0,
          length: rm.length || "",
          packing: rm.packing || "",
          quantity: Number(rm.quantity) || 1,
          unitPrice: Number(rm.rate) || 0,
          rate: Number(rm.rate) || 0,
          total: Number(rm.total) || 0,
        })),
        subtotal,
        discountPercentage: discountPercent,
        discountAmount,
        taxPercentage: gstPercent,
        taxAmount: tax,
        totalAmount,
      };

      if (editingOrder) {
        await salesOrderAPI.update(editingOrder._id || editingOrder.id, payload);
        message.success("Sales order updated successfully.");
      } else {
        await salesOrderAPI.create(payload);
        message.success("Sales order confirmed successfully.");
      }
      await fetchOrders();
      setViewMode("list");
    } catch (err) {
      message.error(err.response?.data?.message || "Failed to save sales order.");
    }
  };

  const handleDeleteOrder = async () => {
    if (!editingOrder) return;
    if (!window.confirm("Are you sure you want to delete this sales order?")) return;
    try {
      await salesOrderAPI.delete(editingOrder._id || editingOrder.id);
      message.success("Sales order deleted.");
      await fetchOrders();
      setViewMode("list");
    } catch (err) {
      message.error("Failed to delete sales order.");
    }
  };

  const filteredOrders = orders.filter((o) => {
    const custName = getOrderCustomerDisplay(o).name;
    const matches =
      custName.toLowerCase().includes(search.toLowerCase()) ||
      (o.orderNumber || "").toLowerCase().includes(search.toLowerCase()) ||
      (o.projectName || "").toLowerCase().includes(search.toLowerCase());
    if (!matches) return false;
    if (statusFilter === "All") return true;

    // Filter by fulfillment measurement if selected
    const sFilter = statusFilter.toLowerCase();
    if (sFilter === "final" || sFilter === "tentative") {
      const measurement = (o.fulfillmentMeasurement || "tentative").toLowerCase();
      return measurement === sFilter;
    }

    return (o.status || "").toLowerCase() === sFilter;
  });

  const nonCancelledOrders = orders.filter((o) => (o.status || "").toLowerCase() !== "cancelled");
  const totalPipeline = nonCancelledOrders.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);
  const confirmedCount = orders.filter((o) => (o.status || "").toLowerCase() === "confirmed").length;
  const activeProductionCount = orders.filter((o) => (o.status || "").toLowerCase() === "in-production").length;
  const deliveredCount = orders.filter((o) => (o.status || "").toLowerCase() === "delivered").length;

  // Extract unique categories for dropdown filter
  const distinctCategories = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));

  // If in "form" mode, render the full page dedicated editor (NO OVERLAY MODAL)
  if (viewMode === "form") {
    return (
      <div style={{ maxWidth: 1200, margin: "0 auto", paddingBottom: 40 }}>
        {/* Navigation Breadcrumb & Back Bar */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div className="crumb" style={{ marginBottom: 0 }}>
            DD UPVC <span style={{ margin: "0 6px" }}>/</span> SALES ORDERS <span style={{ margin: "0 6px" }}>/</span>{" "}
            <b>{editingOrder ? `EDIT ${editingOrder.orderNumber}` : "NEW ORDER"}</b>
          </div>
          <button
            className="btn"
            style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}
            onClick={() => setViewMode("list")}
          >
            ← Back to Orders Register
          </button>
        </div>

        {/* Page Head */}
        <div className="pagehead" style={{ marginBottom: 20 }}>
          <div>
            <h1>{editingOrder ? `Sales Order: ${editingOrder.orderNumber}` : "Create Confirmed Sales Order"}</h1>
            <p>
              Fabrication order booking with Prominance uPVC profiles, hardware accessories &amp; automatic Sq. Ft measurement engine.
            </p>
          </div>
          <div className="actions">
            {editingOrder && (
              <button className="btn" style={{ color: "var(--red)", borderColor: "#fca5a5" }} onClick={handleDeleteOrder}>
                🗑 Delete Order
              </button>
            )}
            <button className="btn" onClick={() => setViewMode("list")}>
              Cancel
            </button>
            <button className="btn primary" onClick={handleSaveOrder} style={{ background: "#103567", borderColor: "#103567" }}>
              💾 {editingOrder ? "Save Changes" : "Confirm Sales Order"}
            </button>
          </div>
        </div>

        {/* Section 1: Customer & Schedule Details Card */}
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
            <div>
              <h3 style={{ margin: 0, color: "#103567" }}>1. Client &amp; Order Scheduling</h3>
              <small className="muted">Primary order contact, delivery milestones and fulfillment status.</small>
            </div>
            <div>{orderStatusPill(form.status)}</div>
          </div>
          <div className="cardbody">
            <div className="formgrid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <div className="field">
                <label>Customer *</label>
                <select value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
                  <option value="">Select Customer...</option>
                  {customers.map((c) => (
                    <option key={c._id || c.id} value={c._id || c.id}>
                      {c.companyName || c.name} {c.phone ? `(${c.phone})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Project / Site Name</label>
                <input
                  value={form.projectName}
                  onChange={(e) => setForm({ ...form, projectName: e.target.value })}
                  placeholder="e.g. Abhishek Jain Villa, Shahdol"
                />
              </div>
              <div className="field">
                <label>Location</label>
                <input
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="e.g. Shahdol / Jabalpur"
                />
              </div>
              <div className="field">
                <label>Order Booking Date</label>
                <input type="date" value={form.orderDate} onChange={(e) => setForm({ ...form, orderDate: e.target.value })} />
              </div>
              <div className="field">
                <label>Target Delivery Date</label>
                <input type="date" value={form.deliveryDate} onChange={(e) => setForm({ ...form, deliveryDate: e.target.value })} />
              </div>
              <div className="field">
                <label>Fulfillment Status</label>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="confirmed">Confirmed</option>
                  <option value="in-production">In Production</option>
                  <option value="ready">Ready for Dispatch</option>
                  <option value="dispatched">Dispatched</option>
                  <option value="delivered">Delivered / Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <div className="field">
                <label>Fulfillment Measurement</label>
                <select
                  value={form.fulfillmentMeasurement || "tentative"}
                  onChange={(e) => setForm({ ...form, fulfillmentMeasurement: e.target.value })}
                >
                  <option value="tentative">Tentative</option>
                  <option value="final">Final</option>
                </select>
              </div>
              <div className="field">
                <label>Advance Payment Received (₹)</label>
                <input
                  type="number"
                  value={form.advancePaid !== undefined && form.advancePaid !== null ? form.advancePaid : ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm({ ...form, advancePaid: val === "" ? "" : Number(val) });
                  }}
                  onWheel={(e) => e.target.blur()}
                  placeholder="₹ 0"
                />
              </div>
              <div className="field">
                <label>Per Sq. Ft Rate on Template</label>
                <select
                  value={form.showPerSqFtRate === false ? "unshow" : "show"}
                  onChange={(e) => setForm({ ...form, showPerSqFtRate: e.target.value !== "unshow" })}
                >
                  <option value="show">Show</option>
                  <option value="unshow">Unshow</option>
                </select>
              </div>
            </div>

            {/* Multiple Payments Received with Notes */}
            <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <div>
                  <h4 style={{ margin: 0, color: "#103567", fontSize: 13 }}>Payments Received (Installments &amp; Notes)</h4>
                  <small className="muted">Add multiple payments received over time with manual notes. All amounts are deducted from Balance Due.</small>
                </div>
                <button
                  type="button"
                  className="btn primary"
                  style={{ fontSize: 12 }}
                  onClick={handleAddPaymentReceived}
                >
                  ＋ Add Payment Received
                </button>
              </div>

              {form.paymentsReceived && form.paymentsReceived.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {form.paymentsReceived.map((p, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "150px 150px 1fr 38px",
                        gap: 8,
                        alignItems: "center",
                        background: "#f8fafc",
                        padding: 8,
                        borderRadius: 6,
                        border: "1px solid #e2e8f0",
                      }}
                    >
                      <input
                        type="number"
                        min="0"
                        placeholder="Amount (₹)"
                        value={p.amount !== undefined && p.amount !== null ? p.amount : ""}
                        onChange={(e) => handlePaymentReceivedChange(idx, "amount", e.target.value)}
                        onWheel={(e) => e.target.blur()}
                        style={{ fontSize: 12, padding: "6px 8px" }}
                      />
                      <input
                        type="date"
                        value={p.date || dayjs().format("YYYY-MM-DD")}
                        onChange={(e) => handlePaymentReceivedChange(idx, "date", e.target.value)}
                        style={{ fontSize: 12, padding: "6px 8px" }}
                      />
                      <input
                        type="text"
                        placeholder="Payment note (e.g. 2nd installment via UPI, Cheque #1234)"
                        value={p.note || ""}
                        onChange={(e) => handlePaymentReceivedChange(idx, "note", e.target.value)}
                        style={{ fontSize: 12, padding: "6px 8px" }}
                      />
                      <button
                        type="button"
                        className="btn"
                        style={{ color: "var(--red)", padding: "5px 8px", fontSize: 12 }}
                        onClick={() => handleRemovePaymentReceived(idx)}
                        title="Remove payment"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 12, color: "#64748b", padding: "6px 0" }}>
                  No additional payments recorded yet. Click <b>"＋ Add Payment Received"</b> when the customer pays another installment.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Section 2: Window & Door Measurement Grid */}
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
            <div>
              <h3 style={{ margin: 0, color: "#103567" }}>2. Window &amp; Door Measurement Grid</h3>
              <small className="muted">
                Select from 59 UPVC Window &amp; Door Master Designs or choose <b>"➕ Other / Custom Window"</b> to enter manually.
              </small>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <select
                className="btn"
                style={{ fontSize: 12, padding: "5px 10px" }}
                value={windowCategoryFilter}
                onChange={(e) => setWindowCategoryFilter(e.target.value)}
              >
                {WINDOW_DESIGN_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <button className="btn primary" style={{ fontSize: 12 }} onClick={handleAddLine}>
                ＋ Add Window / Door
              </button>
            </div>
          </div>

          <div className="tablewrap" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#f8fafc" }}>
                  <th style={{ width: 40, textAlign: "center" }}>#</th>
                  <th style={{ minWidth: 260 }}>Select UPVC Window / Door Design</th>
                  <th style={{ minWidth: 180 }}>Window Description</th>
                  <th style={{ width: 90 }}>Width (mm)</th>
                  <th style={{ width: 90 }}>Height (mm)</th>
                  <th style={{ width: 85 }}>Sq. Ft</th>
                  <th style={{ width: 85, textAlign: "center" }}>Qty</th>
                  <th style={{ width: 100 }}>Rate (₹/sqft)</th>
                  <th style={{ width: 110, textAlign: "right" }}>Amount (₹)</th>
                  <th style={{ width: 40, textAlign: "center" }}>✕</th>
                </tr>
              </thead>
              <tbody>
                {form.lineItems && form.lineItems.length > 0 ? (
                  form.lineItems.map((item, idx) => (
                    <tr key={idx}>
                      <td style={{ textAlign: "center", fontWeight: 600 }}>{idx + 1}</td>
                      <td>
                        <select
                          style={{ width: "100%", fontSize: 12, padding: "6px 8px" }}
                          value={item.productId || ""}
                          onChange={(e) => handleWindowSelect(idx, e.target.value)}
                        >
                          <option value="">-- Select Window / Door Design --</option>
                          <option value="OTHER" style={{ fontWeight: 700, color: "#103567" }}>
                            ➕ Other / Custom Window (Enter Manually)
                          </option>
                          {WINDOW_DESIGN_CATEGORIES.filter((c) => c !== "All Categories")
                            .filter((cat) => windowCategoryFilter === "All Categories" || cat === windowCategoryFilter)
                            .map((cat) => (
                              <optgroup key={cat} label={`🪟 ${cat}`}>
                                {UPVC_WINDOW_DESIGNS.filter((w) => w.category === cat).map((w) => (
                                  <option key={w.id} value={w.id}>
                                    {w.name} (₹{w.defaultRate}/sqft)
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                        </select>
                      </td>
                      <td>
                        <input
                          style={{ width: "100%", fontSize: 12, padding: "5px 8px" }}
                          placeholder={item.productId === "OTHER" ? "Enter custom window name..." : "e.g. 3 Track Sliding Window"}
                          value={item.windowType || item.description || ""}
                          onChange={(e) => handleLineChange(idx, "windowType", e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          style={{ width: "100%", fontSize: 12, padding: "5px 6px" }}
                          placeholder="W (mm)"
                          value={item.width !== undefined ? item.width : ""}
                          onChange={(e) => handleLineChange(idx, "width", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          style={{ width: "100%", fontSize: 12, padding: "5px 6px" }}
                          placeholder="H (mm)"
                          value={item.height !== undefined ? item.height : ""}
                          onChange={(e) => handleLineChange(idx, "height", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          style={{ width: "100%", fontSize: 12, padding: "5px 6px", background: "#f8fafc", fontWeight: 600 }}
                          value={item.sqFt !== undefined ? item.sqFt : ""}
                          onChange={(e) => handleLineChange(idx, "sqFt", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                          placeholder="Sq. Ft"
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="1"
                          style={{ width: "100%", minWidth: 65, fontSize: 12, padding: "5px 6px", textAlign: "center" }}
                          value={item.quantity !== undefined ? item.quantity : 1}
                          onChange={(e) => handleLineChange(idx, "quantity", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                          placeholder="Qty"
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          style={{ width: "100%", fontSize: 12, padding: "5px 6px" }}
                          value={item.rate !== undefined ? item.rate : item.unitPrice !== undefined ? item.unitPrice : ""}
                          onChange={(e) => handleLineChange(idx, "rate", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                          placeholder="₹ Rate"
                        />
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 700, color: "#103567", fontSize: 13 }}>
                        ₹{Number(item.total || 0).toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ color: "var(--red)", padding: "2px 6px", fontSize: 11 }}
                          onClick={() => handleRemoveLine(idx)}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={10} style={{ textAlign: "center", padding: "16px", color: "#64748b" }}>
                      No window or door items added. Click <b>"＋ Add Window / Door"</b> above if this order includes windows or doors.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr style={{ background: "#f8fafc", fontWeight: 700, borderTop: "2px solid #cbd5e1" }}>
                  <td colSpan={5} style={{ textAlign: "right", padding: "10px" }}>
                    TOTAL WINDOW FABRICATION AREA:
                  </td>
                  <td style={{ padding: "10px", color: "#103567" }}>{totalSqFt.toFixed(2)} Sq. Ft</td>
                  <td style={{ padding: "10px", textAlign: "right" }} colSpan={2}>
                    WINDOW SUBTOTAL:
                  </td>
                  <td style={{ textAlign: "right", padding: "10px", color: "#103567", fontSize: 14 }}>
                    ₹{windowSubtotal.toLocaleString("en-IN")}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Section 3: Raw Materials & Profiles Grid */}
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
            <div>
              <h3 style={{ margin: 0, color: "#103567" }}>3. Raw Materials &amp; Profiles Grid</h3>
              <small className="muted">
                Select from Prominance raw materials catalogue or choose <b>"➕ Other / Custom Raw Material"</b> to enter manually with <b>Meter (m)</b>, <b>Sq. Ft</b>, and <b>Qty</b>.
              </small>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <select
                className="btn"
                style={{ fontSize: 12, padding: "5px 10px" }}
                value={rawCategoryFilter}
                onChange={(e) => setRawCategoryFilter(e.target.value)}
              >
                <option value="All">All Raw Material Categories</option>
                {distinctRawCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <button className="btn primary" style={{ fontSize: 12 }} onClick={handleAddRawMaterial}>
                ＋ Add Raw Material
              </button>
            </div>
          </div>

          <div className="tablewrap" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#f8fafc" }}>
                  <th style={{ width: 40, textAlign: "center" }}>#</th>
                  <th style={{ minWidth: 260 }}>Select Prominance Raw Material</th>
                  <th style={{ minWidth: 180 }}>Profile / Item Description</th>
                  <th style={{ width: 95 }}>Meter (m)</th>
                  <th style={{ width: 95 }}>Length</th>
                  <th style={{ width: 95 }}>Packing</th>
                  <th style={{ width: 85, textAlign: "center" }}>Qty</th>
                  <th style={{ width: 95 }}>Rate (₹)</th>
                  <th style={{ width: 110, textAlign: "right" }}>Amount (₹)</th>
                  <th style={{ width: 40, textAlign: "center" }}>✕</th>
                </tr>
              </thead>
              <tbody>
                {form.rawMaterials && form.rawMaterials.length > 0 ? (
                  form.rawMaterials.map((rm, idx) => (
                    <tr key={idx}>
                      <td style={{ textAlign: "center", fontWeight: 600 }}>{idx + 1}</td>
                      <td>
                        <select
                          style={{ width: "100%", fontSize: 12, padding: "6px 8px" }}
                          value={rm.productId || ""}
                          onChange={(e) => handleRawMaterialSelect(idx, e.target.value)}
                        >
                          <option value="">-- Select Raw Material --</option>
                          <option value="OTHER" style={{ fontWeight: 700, color: "#103567" }}>
                            ➕ Other / Custom Raw Material (Enter Manually)
                          </option>
                          {distinctRawCategories
                            .filter((cat) => rawCategoryFilter === "All" || cat === rawCategoryFilter)
                            .map((cat) => (
                              <optgroup key={cat} label={`📦 ${cat}`}>
                                {products
                                  .filter((p) => p.category === cat)
                                  .map((p) => {
                                    const rateVal = p.pricePerMeter > 0 ? p.pricePerMeter : p.pricePerPiece || 0;
                                    return (
                                      <option key={p._id || p.id} value={p._id || p.id}>
                                        {p.name} {p.productCode ? `(${p.productCode})` : ""} - ₹{rateVal}/m
                                      </option>
                                    );
                                  })}
                              </optgroup>
                            ))}
                        </select>
                      </td>
                      <td>
                        <input
                          style={{ width: "100%", fontSize: 12, padding: "5px 8px" }}
                          placeholder={rm.productId === "OTHER" ? "Enter custom raw material description..." : "Profile / Item Description"}
                          value={rm.description}
                          onChange={(e) => handleRawMaterialChange(idx, "description", e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          style={{ width: "100%", fontSize: 12, padding: "5px 6px" }}
                          placeholder="Meters (m)"
                          value={rm.meter !== undefined ? rm.meter : ""}
                          onChange={(e) => handleRawMaterialChange(idx, "meter", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          style={{ width: "100%", fontSize: 12, padding: "5px 6px" }}
                          placeholder="Length"
                          value={rm.length !== undefined ? rm.length : ""}
                          onChange={(e) => handleRawMaterialChange(idx, "length", e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          style={{ width: "100%", fontSize: 12, padding: "5px 6px" }}
                          placeholder="Packing"
                          value={rm.packing !== undefined ? rm.packing : ""}
                          onChange={(e) => handleRawMaterialChange(idx, "packing", e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="1"
                          style={{ width: "100%", minWidth: 65, fontSize: 12, padding: "5px 6px", textAlign: "center" }}
                          placeholder="Qty"
                          value={rm.quantity !== undefined ? rm.quantity : 1}
                          onChange={(e) => handleRawMaterialChange(idx, "quantity", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          style={{ width: "100%", fontSize: 12, padding: "5px 6px" }}
                          placeholder="Rate ₹"
                          value={rm.rate !== undefined ? rm.rate : ""}
                          onChange={(e) => handleRawMaterialChange(idx, "rate", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                        />
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 700, color: "#103567", fontSize: 13 }}>
                        ₹{Number(rm.total || 0).toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ color: "var(--red)", padding: "2px 6px", fontSize: 11 }}
                          onClick={() => handleRemoveRawMaterial(idx)}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={10} style={{ textAlign: "center", padding: "16px", color: "#64748b" }}>
                      No raw materials added yet. Click <b>"＋ Add Raw Material"</b> above if this quotation includes separate profile raw materials.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr style={{ background: "#f8fafc", fontWeight: 700, borderTop: "2px solid #cbd5e1" }}>
                  <td colSpan={3} style={{ textAlign: "right", padding: "10px" }}>
                    TOTAL RAW MATERIALS:
                  </td>
                  <td style={{ padding: "10px", color: "#103567" }}>{totalRawMeters.toFixed(2)} m</td>
                  <td colSpan={2}></td>
                  <td style={{ padding: "10px", color: "#103567" }}>{totalRawQty} Qty</td>
                  <td style={{ padding: "10px", textAlign: "right" }}>SUBTOTAL:</td>
                  <td style={{ textAlign: "right", padding: "10px", color: "#103567", fontSize: 14 }}>
                    ₹{rawMaterialSubtotal.toLocaleString("en-IN")}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Section 3: Commercial Notes & Financial Summary */}
        <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 20 }}>
          <div className="card">
            <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
              <h3 style={{ margin: 0, color: "#103567" }}>3. Production &amp; Delivery Instructions</h3>
            </div>
            <div className="cardbody">
              <div className="field">
                <label>Commercial Notes, Site Handling &amp; Transporter Terms</label>
                <textarea
                  rows={6}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="e.g. Glass thickness: 10mm clear toughened glass. Hardware: SS 304 friction stays and touch locks. FOR site delivery."
                />
              </div>
            </div>
          </div>

          <div className="card">
            <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
              <h3 style={{ margin: 0, color: "#103567" }}>4. Financial Breakdown</h3>
            </div>
            <div className="cardbody">
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
                <span className="muted">Fabrication Subtotal:</span>
                <b>₹{grossSubtotal.toLocaleString("en-IN")}</b>
              </div>
              <div
                style={{
                  background: "#f8fafc",
                  border: "1px solid #cbd5e1",
                  borderRadius: 6,
                  padding: "8px 12px",
                  marginBottom: 10,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label style={{ fontSize: 13, fontWeight: 600, color: "#0f172a", margin: 0 }}>
                    Discount % (Optional):
                  </label>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      onWheel={(e) => e.target.blur()}
                      style={{ width: 75, padding: "4px 8px", fontSize: 13, textAlign: "right", borderRadius: 4 }}
                      value={form.discountPercentage !== undefined ? form.discountPercentage : ""}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          discountPercentage: e.target.value === "" ? "" : Math.max(0, Math.min(100, Number(e.target.value))),
                        })
                      }
                      placeholder="0"
                    />
                    <span style={{ fontWeight: 600, color: "#475569" }}>%</span>
                  </div>
                </div>
                {discountAmount > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 12, color: "#dc2626" }}>
                    <span>Discount Deduction:</span>
                    <b>- ₹{discountAmount.toLocaleString("en-IN")} ({discountPercent}%)</b>
                  </div>
                )}
              </div>
              <div
                style={{
                  background: "#fff",
                  border: "1px solid #cbd5e1",
                  borderRadius: 6,
                  padding: "8px 12px",
                  marginBottom: 10,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label style={{ fontSize: 13, fontWeight: 600, color: "#0f172a", margin: 0 }}>
                    GST %:
                  </label>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      onWheel={(e) => e.target.blur()}
                      style={{ width: 75, padding: "4px 8px", fontSize: 13, textAlign: "right", borderRadius: 4 }}
                      value={form.taxPercentage !== undefined && form.taxPercentage !== null ? form.taxPercentage : 18}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          taxPercentage: e.target.value === "" ? "" : Math.max(0, Math.min(100, Number(e.target.value))),
                        })
                      }
                      placeholder="18"
                    />
                    <span style={{ fontWeight: 600, color: "#475569" }}>%</span>
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 12 }}>
                  <span className="muted">GST ({gstPercent}%):</span>
                  <b>₹{tax.toLocaleString("en-IN")}</b>
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginBottom: 10,
                  fontSize: 16,
                  paddingTop: 8,
                  borderTop: "1px solid var(--line)",
                }}
              >
                <span>Grand Total:</span>
                <strong style={{ color: "#103567" }}>₹{totalAmount.toLocaleString("en-IN")}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10, color: "var(--green)" }}>
                <span>Advance Paid:</span>
                <b>₹{advancePaid.toLocaleString("en-IN")}</b>
              </div>
              {validPaymentsReceived.length > 0 && (
                <div
                  style={{
                    background: "#f0fdf4",
                    border: "1px solid #bbf7d0",
                    borderRadius: 6,
                    padding: "8px 10px",
                    marginBottom: 10,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#166534", marginBottom: 6 }}>
                    Payments Received ({validPaymentsReceived.length})
                  </div>
                  {validPaymentsReceived.map((p, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: 8,
                        fontSize: 12,
                        color: "#15803d",
                        marginBottom: idx === validPaymentsReceived.length - 1 ? 0 : 4,
                      }}
                    >
                      <span style={{ flex: 1 }}>
                        {p.note?.trim() ? p.note.trim() : `Payment #${idx + 1}`}
                        {p.date ? ` (${dayjs(p.date).format("DD MMM YYYY")})` : ""}
                      </span>
                      <b style={{ whiteSpace: "nowrap" }}>- ₹{(Number(p.amount) || 0).toLocaleString("en-IN")}</b>
                    </div>
                  ))}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      marginTop: 6,
                      paddingTop: 6,
                      borderTop: "1px dashed #86efac",
                      fontSize: 12.5,
                      color: "#166534",
                    }}
                  >
                    <span>Total Paid (Advance + Received):</span>
                    <b>₹{totalPaid.toLocaleString("en-IN")}</b>
                  </div>
                </div>
              )}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 18,
                  paddingTop: 10,
                  borderTop: "2px solid #cbd5e1",
                  marginTop: 6,
                }}
              >
                <span>Balance Due:</span>
                <strong style={{ color: balanceDue > 0 ? "var(--red)" : "var(--green)" }}>
                  ₹{balanceDue.toLocaleString("en-IN")}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Actions Bar */}
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 24, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
          <button className="btn" onClick={() => setViewMode("list")}>
            ← Back to Orders Register
          </button>
          <div style={{ display: "flex", gap: 10 }}>
            <button className="btn" onClick={() => setViewMode("list")}>
              Cancel
            </button>
            <button className="btn primary" onClick={handleSaveOrder} style={{ background: "#103567", borderColor: "#103567" }}>
              💾 {editingOrder ? "Save Changes" : "Confirm Sales Order"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // List View (Default Register Table)
  const handleExportExcel = () => {
    const rowsToExport = filteredOrders.length > 0 ? filteredOrders : orders;
    if (rowsToExport.length === 0) {
      message.warning("No sales orders available to export.");
      return;
    }
    const headers = [
      "Order #",
      "Client",
      "Contact / Phone",
      "Project / Site",
      "Order Date",
      "Target Delivery",
      "Subtotal (INR)",
      "Discount %",
      "GST %",
      "GST Amount (INR)",
      "Total Value (INR)",
      "Advance Paid (INR)",
      "Balance Due (INR)",
      "Status",
      "Fulfillment Measurement",
    ];
    const rows = rowsToExport.map((r, i) => {
      const custDisplay = getOrderCustomerDisplay(r);
      const totalVal = Number(r.totalAmount || 0);
      const adv = Number(r.advancePaid || 0);
      const bal = Number(r.balanceDue ?? Math.max(0, totalVal - adv));
      return [
        r.orderNumber || `SO-2026-${String(i + 1).padStart(4, "0")}`,
        custDisplay.name,
        custDisplay.sub,
        r.projectName || "General Installation",
        r.orderDate ? dayjs(r.orderDate).format("DD MMM YYYY") : "",
        r.deliveryDate ? dayjs(r.deliveryDate).format("DD MMM YYYY") : "",
        Number(r.subtotal || 0),
        Number(r.discountPercentage || 0),
        Number(r.taxPercentage ?? 18),
        Number(r.taxAmount || 0),
        totalVal,
        adv,
        bal,
        r.status || "confirmed",
        r.fulfillmentMeasurement || "tentative",
      ];
    });
    downloadExcelCsv(`sales-orders-export-${dayjs().format("YYYY-MM-DD")}.csv`, headers, rows);
    message.success(`Exported ${rowsToExport.length} sales order(s) to Excel CSV.`);
  };

  return (
    <>
      <div className="crumb">
        DD UPVC <span style={{ margin: "0 6px" }}>/</span> SALES ORDERS
      </div>
      <div className="pagehead">
        <div>
          <h1>Sales Orders</h1>
          <p>Fabrication work orders, glass specifications, fulfillment milestones &amp; customer billing.</p>
        </div>
        <div className="actions">
          <button className="btn" onClick={handleExportExcel}>
            ⬇ Export Excel
          </button>
          <button className="btn primary" onClick={handleOpenCreate}>
            ＋ Create sales order
          </button>
        </div>
      </div>

      {/* KPI Stats */}
      <div className="grid stats">
        <div className="card stat">
          <div className="statrow">
            <span>Orders Pipeline</span>
            <span className="staticon">▧</span>
          </div>
          <strong>₹{totalPipeline.toLocaleString("en-IN")}</strong>
          <span className="trend">{confirmedCount} confirmed · {nonCancelledOrders.length} active orders</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Active in Production</span>
            <span className="staticon">⚙</span>
          </div>
          <strong style={{ color: "var(--purple)" }}>{activeProductionCount}</strong>
          <span className="trend">Fabrication in shop floor</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Delivered / Completed</span>
            <span className="staticon">✓</span>
          </div>
          <strong style={{ color: "var(--green)" }}>{deliveredCount}</strong>
          <span className="trend">Successfully handed over</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Catalogue Profiles Loaded</span>
            <span className="staticon">🪟</span>
          </div>
          <strong style={{ color: "var(--blue)" }}>{products.length}</strong>
          <span className="trend">Across {distinctCategories.length} Prominance series</span>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="card">
        <div className="cardhead">
          <div>
            <h2>Orders Register</h2>
            <small className="muted">Live fabrication queues, dispatch dates and fulfillment tracking.</small>
          </div>
          <div className="actions">
            <input
              type="text"
              placeholder="Search order #, client, project…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: 250 }}
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="btn"
              style={{ padding: "6px 10px" }}
            >
              <option value="All">All statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="in-production">In Production</option>
              <option value="ready">Ready</option>
              <option value="dispatched">Dispatched</option>
              <option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
              <option value="final">Final</option>
              <option value="tentative">Tentative</option>
            </select>
          </div>
        </div>

        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Order #</th>
                <th>Client</th>
                <th>Project / Site</th>
                <th>Location</th>
                <th>Order Date</th>
                <th>Target Delivery</th>
                <th>Total Value</th>
                <th>Advance / Balance</th>
                <th>Status</th>
                <th>Fulfillment Measurement</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.length > 0 ? (
                filteredOrders.map((r, i) => {
                  const custDisplay = getOrderCustomerDisplay(r);
                  return (
                  <tr key={r._id || r.id || i}>
                    <td>
                      <b>{r.orderNumber || `SO-2026-${String(i + 1).padStart(4, "0")}`}</b>
                    </td>
                    <td>
                      <div className="customer">
                        <div className="miniavatar">
                          {(custDisplay.name || "C").slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <b>{custDisplay.name}</b>
                          <small>{custDisplay.sub}</small>
                        </div>
                      </div>
                    </td>
                    <td>{r.projectName || "General Installation"}</td>
                    <td>{r.location || "—"}</td>
                    <td>{r.orderDate ? dayjs(r.orderDate).format("DD MMM YYYY") : "Today"}</td>
                    <td>{r.deliveryDate ? dayjs(r.deliveryDate).format("DD MMM YYYY") : "30 Days"}</td>
                    <td>
                      <b>₹{Number(r.totalAmount || 0).toLocaleString("en-IN")}</b>
                    </td>
                    <td>
                      {(() => {
                        const rowExtra = parseArrayField(r.paymentsReceived).reduce(
                          (s, p) => s + (Number(p.amount) || 0),
                          0
                        );
                        const rowPaid = Number(r.advancePaid || 0) + rowExtra;
                        const rowDue = Math.max(0, Number(r.totalAmount || 0) - rowPaid);
                        return (
                          <>
                            <small style={{ color: "var(--green)", display: "block" }}>
                              Paid: ₹{rowPaid.toLocaleString("en-IN")}
                            </small>
                            <small style={{ color: rowDue > 0 ? "var(--red)" : "#64748b" }}>
                              Due: ₹{rowDue.toLocaleString("en-IN")}
                            </small>
                          </>
                        );
                      })()}
                    </td>
                    <td>{orderStatusPill(r.status)}</td>
                    <td>{fulfillmentMeasurementPill(r.fulfillmentMeasurement)}</td>
                    <td>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button
                          className="btn primary"
                          style={{ padding: "5px 10px", fontSize: 12, background: "#103567", borderColor: "#103567" }}
                          onClick={() => setActiveTemplateOrder(r)}
                          title="Open exact DD UPVC Printable & Downloadable Template"
                        >
                          👁 View Template
                        </button>
                        <button
                          className="btn"
                          style={{ padding: "5px 10px", fontSize: 12, fontWeight: 600, color: "var(--navy)" }}
                          onClick={() => handleOpenEdit(r)}
                        >
                          View / Edit ↗
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="11">
                    <div className="emptyhint">
                      <b>No sales orders found</b>
                      {loading ? "Loading orders..." : "Click '+ Create sales order' to start a fabrication order."}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ padding: "12px 16px", color: "#8390a2", fontSize: 11, borderTop: "1px solid var(--line)" }}>
          Showing {filteredOrders.length} sales orders · DD UPVC Order Fulfillment Pipeline
        </div>
      </div>

      {activeTemplateOrder && (
        <ProformaInvoiceTemplate
          order={activeTemplateOrder}
          type="sales"
          onClose={() => setActiveTemplateOrder(null)}
          onRefresh={fetchOrders}
        />
      )}
    </>
  );
}
