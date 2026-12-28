import React, { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { App } from "antd";
import dayjs from "dayjs";
import { invoiceAPI, customerAPI, productAPI } from "../services/api";
import { downloadExcelCsv } from "../utils/exportCsv";
import ProformaInvoiceTemplate from "../components/ProformaInvoiceTemplate";
import PaymentsReceivedSection from "../components/PaymentsReceivedSection";
import { UPVC_WINDOW_DESIGNS, WINDOW_DESIGN_CATEGORIES } from "../data/windowDesigns";

function proformaStatusPill(s) {
  const x = (s || "").toLowerCase();
  let c = /paid|converted|approved/.test(x)
    ? "green"
    : /sent/.test(x)
    ? "blue"
    : /cancelled|rejected/.test(x)
    ? "red"
    : "amber";
  return <span className={`pill ${c}`}>{s ? s.toUpperCase() : "DRAFT"}</span>;
}

export default function Proforma() {
  const { message } = App.useApp();
  const location = useLocation();
  const [proformas, setProformas] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  // Preview Template Modal State
  const [activeTemplateProforma, setActiveTemplateProforma] = useState(null);

  // Category filters for adding line items & raw materials
  const [windowCategoryFilter, setWindowCategoryFilter] = useState("All Categories");
  const [rawCategoryFilter, setRawCategoryFilter] = useState("All");

  // View Mode: 'list' | 'form'
  const [viewMode, setViewMode] = useState("list");
  const [editingProforma, setEditingProforma] = useState(null);
  const [form, setForm] = useState({
    customerId: "",
    projectName: "",
    location: "",
    invoiceNumber: "",
    invoiceDate: dayjs().format("YYYY-MM-DD"),
    dueDate: dayjs().add(15, "day").format("YYYY-MM-DD"),
    paymentTerms: "50% Advance, 30% After Dispatch, 20% After Installation",
    status: "draft",
    notes: "Installation work on FOR basis. Project duration 25 to 35 working days after advance payment.",
    specifications: {
      series: "INVENTA",
      glass: "10 MM CLEAR TUFF GLASS",
      sash: "79MM SLIDING SASH",
      mesh: "SS MESH 304G NATURAL",
    },
    perSqFtRate: 690,
    discountPercentage: "",
    taxPercentage: 18,
    lineItems: [
      {
        productId: "SW-02",
        productCode: "SW-02",
        windowType: "3 Track Sliding Window",
        description: "3 Track Sliding Window",
        width: 1785,
        height: 2018,
        sqFt: 39.63,
        rate: 690,
        quantity: 1,
        total: 27344.7,
      },
    ],
    rawMaterials: [],
    paymentsReceived: [],
  });

  const fetchProformas = async () => {
    setLoading(true);
    try {
      const res = await invoiceAPI.list({ invoiceType: "proforma", limit: 100 });
      setProformas(res.data?.invoices || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const fetchCustomers = async () => {
    try {
      const res = await customerAPI.list({ limit: 100 });
      setCustomers(res.data?.customers || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchProducts = async () => {
    try {
      const res = await productAPI.list({ limit: 200 });
      setProducts(res.data?.products || []);
    } catch (err) {
      console.error("Failed to load products catalogue", err);
    }
  };

  useEffect(() => {
    fetchProformas();
    fetchCustomers();
    fetchProducts();
  }, []);

  useEffect(() => {
    const openId = location.state?.openId;
    if (!openId || proformas.length === 0) return;
    const match = proformas.find((p) => (p._id || p.id) === openId);
    if (match) {
      handleOpenEditModal(match);
      window.history.replaceState({}, document.title);
    }
  }, [location.state, proformas]);

  const handleOpenCreateModal = () => {
    setEditingProforma(null);
    setForm({
      customerId: customers[0]?._id || "",
      invoiceNumber: "",
      invoiceDate: dayjs().format("YYYY-MM-DD"),
      dueDate: dayjs().add(15, "day").format("YYYY-MM-DD"),
      paymentTerms: "50% Advance, 30% After Dispatch, 20% After Installation",
      status: "draft",
      notes: "Installation work on FOR basis. Project duration 25 to 35 working days after advance payment.",
      specifications: {
        series: "INVENTA",
        glass: "10 MM CLEAR TUFF GLASS",
        sash: "79MM SLIDING SASH",
        mesh: "SS MESH 304G NATURAL",
      },
      perSqFtRate: 690,
      discountPercentage: "",
      taxPercentage: 18,
      lineItems: [
        {
          productId: "SW-02",
          productCode: "SW-02",
          windowType: "3 Track Sliding Window",
          description: "3 Track Sliding Window",
          width: 1785,
          height: 2018,
          sqFt: 39.63,
          rate: 690,
          quantity: 1,
          total: 27344.7,
        },
      ],
      rawMaterials: [],
      paymentsReceived: [],
    });
    setViewMode("form");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleOpenEditModal = (pi) => {
    setEditingProforma(pi);
    const rawItems = Array.isArray(pi.items) && pi.items.length > 0
      ? pi.items
      : Array.isArray(pi.lineItems) && pi.lineItems.length > 0
      ? pi.lineItems
      : [];

    const mappedItems = rawItems.length > 0 ? rawItems.map((it) => {
      const w = Number(it.width) || 0;
      const h = Number(it.height) || 0;
      const computedSqFt = w > 0 && h > 0 ? Math.round(((w * h) / 90900) * 100) / 100 : Number(it.sqFt || it.area || 0);
      const rate = Number(it.rate || it.unitPrice || pi.perSqFtRate || 690);
      const qty = Number(it.quantity) || 1;
      const total = computedSqFt > 0 ? Math.round(computedSqFt * rate * qty * 10) / 10 : Number(it.total || rate * qty);

      return {
        productId: it.productId || "",
        productCode: it.productCode || "",
        windowType: it.windowType || it.description || "Window Unit",
        description: it.description || it.windowType || "Window Unit",
        width: w > 0 ? w : "",
        height: h > 0 ? h : "",
        sqFt: computedSqFt > 0 ? computedSqFt : "",
        rate: rate > 0 ? rate : "",
        quantity: qty,
        total,
      };
    }) : [];

    const mappedRaw = Array.isArray(pi.rawMaterials) ? pi.rawMaterials : [];
    const specs = pi.specifications || {};

    setForm({
      customerId: pi.customer?._id || pi.customer || "",
      projectName: pi.projectName || "",
      location: pi.location || "",
      invoiceNumber: pi.invoiceNumber || "",
      invoiceDate: pi.invoiceDate ? dayjs(pi.invoiceDate).format("YYYY-MM-DD") : dayjs().format("YYYY-MM-DD"),
      dueDate: pi.dueDate ? dayjs(pi.dueDate).format("YYYY-MM-DD") : dayjs().add(15, "day").format("YYYY-MM-DD"),
      paymentTerms: pi.paymentTerms || "50% Advance, 30% After Dispatch, 20% After Installation",
      status: pi.status || "draft",
      notes: pi.notes || "",
      specifications: {
        series: specs.series || "INVENTA",
        glass: specs.glass || "10 MM CLEAR TUFF GLASS",
        sash: specs.sash || "79MM SLIDING SASH",
        mesh: specs.mesh || "SS MESH 304G NATURAL",
        showPerSqFtRate: specs.showPerSqFtRate !== false,
      },
      perSqFtRate: Number(pi.perSqFtRate) || 690,
      discountPercentage: pi.discountPercentage !== undefined && pi.discountPercentage !== null ? pi.discountPercentage : pi.discountValue !== undefined ? pi.discountValue : "",
      taxPercentage: pi.taxPercentage !== undefined && pi.taxPercentage !== null ? pi.taxPercentage : (pi.taxRate !== undefined && pi.taxRate !== null ? pi.taxRate : 18),
      lineItems: mappedItems,
      rawMaterials: mappedRaw.map((rm) => ({
        productId: rm.productId || "",
        productCode: rm.productCode || "",
        description: rm.description || "",
        meter: rm.meter !== undefined ? rm.meter : "",
        length: rm.length !== undefined ? rm.length : "",
        packing: rm.packing !== undefined ? rm.packing : "",
        quantity: rm.quantity !== undefined ? rm.quantity : 1,
        rate: rm.rate !== undefined ? rm.rate : rm.unitPrice !== undefined ? rm.unitPrice : "",
        total: Number(rm.total) || 0,
      })),
      paymentsReceived: (() => {
        let pr = pi.paymentsReceived;
        if (typeof pr === "string") {
          try { pr = JSON.parse(pr); } catch { pr = []; }
        }
        return Array.isArray(pr) ? pr : [];
      })(),
    });
    setViewMode("form");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const loadAbhishekJainSample = () => {
    const sampleItems = [
      { productId: "SW-02", productCode: "SW-02", windowType: "3 Track Sliding Window", description: "3 TRACK WINDOW", width: 1785, height: 2018, sqFt: 39.63, rate: 690, quantity: 1, total: 27344.7 },
      { productId: "SW-02", productCode: "SW-02", windowType: "3 Track Sliding Window", description: "3 TRACK WINDOW", width: 1778, height: 1988, sqFt: 38.88, rate: 690, quantity: 1, total: 26827.2 },
      { productId: "CW-20", productCode: "CW-20", windowType: "Side Hung Window", description: "OPENABLE WINDOW", width: 824, height: 859, sqFt: 7.79, rate: 690, quantity: 1, total: 5375.1 },
      { productId: "SW-02", productCode: "SW-02", windowType: "3 Track Sliding Window", description: "3 TRACK WINDOW", width: 2161, height: 2055, sqFt: 48.85, rate: 690, quantity: 1, total: 33706.5 },
      { productId: "CW-20", productCode: "CW-20", windowType: "Side Hung Window", description: "OPENABLE WINDOW", width: 938, height: 1578, sqFt: 16.28, rate: 690, quantity: 1, total: 11233.2 },
      { productId: "SW-02", productCode: "SW-02", windowType: "3 Track Sliding Window", description: "3 TRACK WINDOW", width: 1908, height: 1583, sqFt: 33.23, rate: 690, quantity: 1, total: 22928.7 },
      { productId: "SW-02", productCode: "SW-02", windowType: "3 Track Sliding Window", description: "3 TRACK WINDOW", width: 1912, height: 1581, sqFt: 33.25, rate: 690, quantity: 1, total: 22942.5 },
      { productId: "CW-20", productCode: "CW-20", windowType: "Side Hung Window", description: "OPENABLE WINDOW", width: 528, height: 2393, sqFt: 13.90, rate: 690, quantity: 1, total: 9591.0 },
      { productId: "CW-20", productCode: "CW-20", windowType: "Side Hung Window", description: "OPENABLE WINDOW", width: 1483, height: 1066, sqFt: 17.39, rate: 690, quantity: 1, total: 11999.1 },
    ];

    setForm((prev) => ({
      ...prev,
      specifications: {
        series: "INVENTA",
        glass: "10 MM CLEAR TUFF GLASS",
        sash: "79MM SLIDING SASH",
        mesh: "SS MESH 304G NATURAL",
      },
      perSqFtRate: 690,
      discountPercentage: "",
      taxPercentage: 18,
      lineItems: sampleItems,
    }));
    message.success("Loaded DD UPVC Windows / Abhishek Jain specifications & 9 sample window items!");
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
    item.rate = Number(design.defaultRate) || form.perSqFtRate || 690;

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
    const rate = Number(field === "rate" ? val : item.rate) || 0;
    const qty = Number(field === "quantity" ? val : item.quantity) || 1;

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
          rate: form.perSqFtRate || 690,
          quantity: 1,
          total: 0,
        },
      ],
    });
  };

  const handleRemoveLine = (idx) => {
    if (form.lineItems.length === 1 && (!form.rawMaterials || form.rawMaterials.length === 0)) {
      message.warning("Proforma invoice must have at least one line item or raw material.");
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
            Number(it.rate) > 0 ||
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
  const gstPercent = form.taxPercentage === "" ? 0 : Math.min(100, Math.max(0, Number(form.taxPercentage) || 0));
  const tax = Math.round((subtotal * gstPercent) / 100);
  const totalAmount = subtotal + tax;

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

  const handleSaveProforma = async () => {
    if (!form.customerId) {
      message.error("Please select a customer.");
      return;
    }

    if (validWindowLines.length === 0 && validRawLines.length === 0) {
      message.error("Please add at least one window item or raw material before saving.");
      return;
    }

    try {
      const payload = {
        invoiceType: "proforma",
        customer: form.customerId,
        projectName: form.projectName || "",
        location: form.location || "",
        invoiceNumber: form.invoiceNumber || undefined,
        invoiceDate: form.invoiceDate,
        dueDate: form.dueDate,
        paymentTerms: form.paymentTerms,
        status: form.status,
        notes: form.notes,
        specifications: form.specifications,
        perSqFtRate: Number(form.perSqFtRate) || 690,
        items: validWindowLines.map((it) => ({
          productId: it.productId,
          productCode: it.productCode,
          description: it.windowType || it.description || "Window Unit",
          windowType: it.windowType || it.description || "",
          width: Number(it.width) || 0,
          height: Number(it.height) || 0,
          sqFt: Number(it.sqFt) || 0,
          rate: Number(it.rate) || 0,
          unitPrice: Number(it.rate) || 0,
          quantity: Number(it.quantity) || 1,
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
        subtotal: grossSubtotal,
        discountType: "percentage",
        discountValue: discountPercent,
        discountPercentage: discountPercent,
        discountAmount,
        taxPercentage: gstPercent,
        taxAmount: tax,
        totalAmount,
        grandTotal: totalAmount,
        paymentsReceived: (form.paymentsReceived || [])
          .filter((p) => Number(p.amount) > 0 || (p.note && p.note.trim()))
          .map((p) => ({
            amount: Number(p.amount) || 0,
            note: (p.note || "").trim(),
            date: p.date || dayjs().format("YYYY-MM-DD"),
          })),
      };

      if (editingProforma) {
        await invoiceAPI.update(editingProforma._id, payload);
        message.success("Proforma invoice updated successfully.");
      } else {
        await invoiceAPI.create(payload);
        message.success("Proforma invoice created successfully.");
      }
      setViewMode("list");
      fetchProformas();
    } catch (err) {
      message.error(err.response?.data?.message || "Failed to save proforma invoice.");
    }
  };

  const handleConvertToTaxInvoice = async (pi) => {
    if (!pi) return;
    if ((pi.status || "").toLowerCase() === "converted") {
      if (!window.confirm(`Unconvert Proforma ${pi.invoiceNumber} from Invoice? This will remove the linked Tax Invoice.`)) return;
      try {
        const res = await invoiceAPI.unconvertFromInvoice(pi._id);
        const reverted = res.data?.proforma;
        message.success(res.data?.message || `Unconverted ${pi.invoiceNumber} from Tax Invoice.`);
        if (editingProforma && editingProforma._id === pi._id) {
          setEditingProforma(reverted || { ...editingProforma, status: "draft", convertedInvoiceId: null });
          setForm((prev) => ({ ...prev, status: reverted?.status || "draft" }));
        }
        fetchProformas();
      } catch (err) {
        message.error(err.response?.data?.message || "Failed to unconvert from invoice.");
      }
      return;
    }
    if (!window.confirm(`Convert Proforma ${pi.invoiceNumber} to official Tax Invoice?`)) return;
    try {
      const res = await invoiceAPI.convertToInvoice(pi._id);
      message.success(res.data?.message || `Converted ${pi.invoiceNumber} to Tax Invoice!`);
      if (editingProforma && editingProforma._id === pi._id) {
        setEditingProforma(res.data?.proforma || { ...editingProforma, status: "converted" });
        setForm((prev) => ({ ...prev, status: "converted" }));
      }
      fetchProformas();
    } catch (err) {
      if (err.response?.status === 409 || err.response?.data?.error === "CONFLICT") {
        message.warning(err.response?.data?.message || "This proforma is already converted to an invoice.");
        fetchProformas();
      } else {
        message.error(err.response?.data?.message || "Conversion failed.");
      }
    }
  };

  const handleSendToDispatch = async (pi) => {
    if (!pi) return;
    if (pi.dispatchedId) {
      if (!window.confirm(`Unsend Proforma ${pi.invoiceNumber} from Dispatch? This will remove the linked Dispatch document.`)) return;
      try {
        const res = await invoiceAPI.unsendFromDispatch(pi._id);
        message.success(res.data?.message || `Unsent ${pi.invoiceNumber} from Dispatch.`);
        if (editingProforma && editingProforma._id === pi._id) {
          setEditingProforma(res.data?.proforma || { ...editingProforma, dispatchedId: null });
        }
        fetchProformas();
      } catch (err) {
        message.error(err.response?.data?.message || "Failed to unsend from Dispatch.");
      }
      return;
    }
    if (!window.confirm(`Send Proforma ${pi.invoiceNumber} to Dispatch?`)) return;
    try {
      const res = await invoiceAPI.sendToDispatch(pi._id);
      message.success(res.data?.message || `Sent ${pi.invoiceNumber} to Dispatch!`);
      if (editingProforma && editingProforma._id === pi._id) {
        setEditingProforma(res.data?.proforma || { ...editingProforma, dispatchedId: res.data?.dispatch?._id });
      }
      fetchProformas();
    } catch (err) {
      if (err.response?.status === 409 || err.response?.data?.error === "CONFLICT") {
        message.warning(err.response?.data?.message || "Already sent to Dispatch.");
        fetchProformas();
      } else {
        message.error(err.response?.data?.message || "Failed to send to Dispatch.");
      }
    }
  };

  const handleDeleteProforma = async () => {
    if (!editingProforma) return;
    if (!window.confirm("Are you sure you want to delete this proforma invoice?")) return;
    try {
      await invoiceAPI.delete(editingProforma._id);
      message.success("Proforma invoice deleted.");
      setViewMode("list");
      fetchProformas();
    } catch (err) {
      message.error("Failed to delete proforma invoice.");
    }
  };

  const filteredProformas = proformas.filter((p) => {
    const custName = p.customerSnapshot?.companyName || p.customerSnapshot?.name || p.customer?.companyName || "";
    const matches =
      custName.toLowerCase().includes(search.toLowerCase()) ||
      (p.invoiceNumber || "").toLowerCase().includes(search.toLowerCase());
    if (!matches) return false;
    if (statusFilter === "All") return true;
    return (p.status || "").toLowerCase() === statusFilter.toLowerCase();
  });

  const totalProformaPipeline = proformas.reduce((acc, p) => acc + (Number(p.totalAmount || p.grandTotal) || 0), 0);
  const paidCount = proformas.filter((p) => p.status === "paid" || p.status === "converted").length;

  // ── IF IN FULL-PAGE FORM MODE (NO MODAL OVERLAY) ─────────────────────────────
  if (viewMode === "form") {
    const isConvertedLocked = (editingProforma?.status || "").toLowerCase() === "converted";
    return (
      <div style={{ maxWidth: 1200, margin: "0 auto", paddingBottom: 40 }}>
        {/* Navigation Breadcrumb & Back Bar */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div className="crumb" style={{ marginBottom: 0 }}>
            DD UPVC <span style={{ margin: "0 6px" }}>/</span> PROFORMA INVOICES <span style={{ margin: "0 6px" }}>/</span>{" "}
            <b>{editingProforma ? `EDIT ${editingProforma.invoiceNumber || ""}` : "NEW PROFORMA INVOICE"}</b>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button
              className="btn"
              style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}
              onClick={() => setViewMode("list")}
            >
              ← Back to Proforma Register
            </button>
          </div>
        </div>

        {/* Page Head */}
        <div className="pagehead" style={{ marginBottom: 20 }}>
          <div>
            <h1>{editingProforma ? `Proforma Invoice: ${editingProforma.invoiceNumber || ""}` : "Create DD UPVC Proforma Invoice"}</h1>
            <p>
              Automatic Sq. Ft calculation from mm dimensions with Prominance profile pricing.
            </p>
          </div>
          <div className="actions">
            {editingProforma && (
              <>
                {!isConvertedLocked && (
                  <button className="btn" style={{ color: "var(--red)", borderColor: "#fca5a5" }} onClick={handleDeleteProforma}>
                    🗑 Delete Proforma
                  </button>
                )}
                <button
                  className="btn"
                  style={{
                    color: editingProforma.status === "converted" ? "#b45309" : "var(--blue)",
                    borderColor: editingProforma.status === "converted" ? "#fde68a" : "#bfdbfe",
                    background: editingProforma.status === "converted" ? "#fffbeb" : "#eff6ff",
                  }}
                  onClick={() => handleConvertToTaxInvoice(editingProforma)}
                  title={editingProforma.status === "converted" ? "Click to unconvert from invoice" : "Convert to final Tax Invoice"}
                >
                  {editingProforma.status === "converted" ? "↺ Unconvert from Invoice" : "➔ Convert to Invoice"}
                </button>
                <button
                  className="btn"
                  style={{
                    color: editingProforma.dispatchedId ? "#b45309" : "#0f766e",
                    borderColor: editingProforma.dispatchedId ? "#fde68a" : "#99f6e4",
                    background: editingProforma.dispatchedId ? "#fffbeb" : "#f0fdfa",
                  }}
                  onClick={() => handleSendToDispatch(editingProforma)}
                  title={editingProforma.dispatchedId ? "Click to unsend from Dispatch" : "Send this Proforma to Dispatch page"}
                >
                  {editingProforma.dispatchedId ? "↺ Unsend from Dispatch" : "🚚 Send to Dispatch"}
                </button>
              </>
            )}
            <button className="btn" onClick={() => setViewMode("list")}>
              Cancel
            </button>
            {!isConvertedLocked && (
              <button className="btn primary" onClick={handleSaveProforma} style={{ background: "#103567", borderColor: "#103567" }}>
                💾 {editingProforma ? "Save Changes" : "Save Proforma Invoice"}
              </button>
            )}
          </div>
        </div>

        {isConvertedLocked && (
          <div style={{ background: "#fffbeb", border: "1px solid #fde68a", color: "#92400e", padding: "10px 14px", borderRadius: 8, marginBottom: 16, fontSize: 13, fontWeight: 600 }}>
            🔒 This proforma has been converted to an Invoice and is locked. Click <b>↺ Unconvert from Invoice</b> if you need to make changes.
          </div>
        )}

        <fieldset disabled={isConvertedLocked} style={{ border: "none", padding: 0, margin: 0, pointerEvents: isConvertedLocked ? "none" : "auto", opacity: isConvertedLocked ? 0.85 : 1 }}>

        {/* Customer and Dates Grid Card */}
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
            <div>
              <h3 style={{ margin: 0, color: "#103567" }}>1. Client &amp; Billing Schedule</h3>
              <small className="muted">Primary client details, billing date and valid until milestone.</small>
            </div>
            <div>{proformaStatusPill(form.status)}</div>
          </div>
          <div className="cardbody">
            <div className="formgrid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <div className="field">
                <label>Customer *</label>
                <select
                  value={form.customerId}
                  onChange={(e) => setForm({ ...form, customerId: e.target.value })}
                >
                  <option value="">Select Customer...</option>
                  {customers.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.companyName || c.name} {c.phone ? `(${c.phone})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Invoice Date</label>
                <input
                  type="date"
                  value={form.invoiceDate}
                  onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Valid Until / Due Date</label>
                <input
                  type="date"
                  value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Project / Site Name</label>
                <input
                  value={form.projectName || ""}
                  onChange={(e) => setForm({ ...form, projectName: e.target.value })}
                  placeholder="e.g. Green Valley Residence"
                />
              </div>
              <div className="field">
                <label>Location</label>
                <input
                  value={form.location || ""}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="e.g. Shahdol / Jabalpur"
                />
              </div>
            </div>
            <PaymentsReceivedSection
              paymentsReceived={form.paymentsReceived}
              onChange={(next) => setForm({ ...form, paymentsReceived: next })}
              totalAmount={totalAmount}
            />
          </div>
        </div>

        {/* Section 2: Window Specifications Banner */}
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
            <h3 style={{ margin: 0, color: "#103567" }}>2. Specification Details (Banner on PDF Proforma)</h3>
          </div>
          <div className="cardbody">
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: "#475569", display: "block", marginBottom: 4 }}>WINDOW SERIES</label>
                <input
                  style={{ width: "100%", fontSize: 12, padding: "7px 10px" }}
                  value={form.specifications.series}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      specifications: { ...form.specifications, series: e.target.value },
                    })
                  }
                  placeholder="e.g. INVENTA"
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: "#475569", display: "block", marginBottom: 4 }}>GLASS SPECIFICATION</label>
                <input
                  style={{ width: "100%", fontSize: 12, padding: "7px 10px" }}
                  value={form.specifications.glass}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      specifications: { ...form.specifications, glass: e.target.value },
                    })
                  }
                  placeholder="e.g. 10 MM CLEAR TUFF GLASS"
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: "#475569", display: "block", marginBottom: 4 }}>SASH SPECIFICATION</label>
                <input
                  style={{ width: "100%", fontSize: 12, padding: "7px 10px" }}
                  value={form.specifications.sash}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      specifications: { ...form.specifications, sash: e.target.value },
                    })
                  }
                  placeholder="e.g. 79MM SLIDING SASH"
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: "#475569", display: "block", marginBottom: 4 }}>MESH SPECIFICATION</label>
                <input
                  style={{ width: "100%", fontSize: 12, padding: "7px 10px" }}
                  value={form.specifications.mesh}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      specifications: { ...form.specifications, mesh: e.target.value },
                    })
                  }
                  placeholder="e.g. SS MESH 304G NATURAL"
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: "#475569", display: "block", marginBottom: 4 }}>PER SQ. FT RATE ON TEMPLATE</label>
                <select
                  style={{ width: "100%", fontSize: 12, padding: "7px 10px" }}
                  value={form.specifications?.showPerSqFtRate === false ? "unshow" : "show"}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      specifications: {
                        ...form.specifications,
                        showPerSqFtRate: e.target.value !== "unshow",
                      },
                    })
                  }
                >
                  <option value="show">Show</option>
                  <option value="unshow">Unshow</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Section 3: Window & Door Measurement Grid */}
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
            <div>
              <h3 style={{ margin: 0, color: "#103567" }}>3. Window &amp; Door Measurement Grid</h3>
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
              <button className="btn primary" style={{ fontSize: 12 }} type="button" onClick={handleAddLine}>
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
                {form.lineItems.map((item, idx) => (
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
                ))}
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

        {/* Section 4: Raw Materials & Profiles Grid */}
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
            <div>
              <h3 style={{ margin: 0, color: "#103567" }}>4. Raw Materials &amp; Profiles Grid</h3>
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
              <button className="btn primary" style={{ fontSize: 12 }} type="button" onClick={handleAddRawMaterial}>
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
                      No raw materials added yet. Click <b>"＋ Add Raw Material"</b> above if this proforma includes separate profile raw materials.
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

        {/* Section 5: Commercial Terms & Financial Highlight */}
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
            <h3 style={{ margin: 0, color: "#103567" }}>5. Commercial Notes &amp; Payment Terms</h3>
          </div>
          <div className="cardbody">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div className="field">
                <label>Payment Terms</label>
                <input
                  value={form.paymentTerms}
                  onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
                  placeholder="e.g. 50% Advance, 30% After Dispatch, 20% After Installation"
                />
              </div>
              <div className="field">
                <label>Proforma Status</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                >
                  <option value="draft">Draft</option>
                  <option value="sent">Sent to Customer</option>
                  <option value="paid">Advance Paid</option>
                  <option value="unpaid">Unpaid</option>
                  <option value="converted">Converted</option>
                </select>
              </div>
            </div>

            <div className="field" style={{ marginTop: 10 }}>
              <label>Commercial Notes &amp; Bank Details</label>
              <textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="DD UPVC WINDOWS SYSTEM bank terms, FOR delivery conditions, fabrication lead time..."
              />
            </div>

            {/* Discount & GST Controls */}
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", justifyContent: "flex-end", marginTop: 16 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: 6, padding: "6px 12px" }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, color: "#0f172a", margin: 0 }}>Discount %:</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  onWheel={(e) => e.target.blur()}
                  style={{ width: 70, padding: "4px 8px", fontSize: 13, textAlign: "right", borderRadius: 4 }}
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
              <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: 6, padding: "6px 12px" }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, color: "#0f172a", margin: 0 }}>GST %:</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  onWheel={(e) => e.target.blur()}
                  style={{ width: 70, padding: "4px 8px", fontSize: 13, textAlign: "right", borderRadius: 4 }}
                  value={form.taxPercentage !== undefined ? form.taxPercentage : 18}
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

            {/* Summary Highlight Box */}
            <div
              style={{
                background: "#103567",
                color: "#ffffff",
                padding: "14px 18px",
                borderRadius: 6,
                marginTop: 12,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ fontSize: 11, opacity: 0.8, textTransform: "uppercase" }}>DD UPVC Windows System Summary</div>
                <div style={{ fontSize: 13, marginTop: 4, display: "flex", gap: 16, flexWrap: "wrap" }}>
                  <span>Windows Sq. Ft: <b>{totalSqFt.toFixed(2)}</b> (₹{windowSubtotal.toLocaleString("en-IN")})</span>
                  {totalRawQty > 0 && (
                    <span>Raw Materials: <b>{totalRawQty} Qty</b> · <b>{totalRawMeters.toFixed(2)}m</b> (₹{rawMaterialSubtotal.toLocaleString("en-IN")})</span>
                  )}
                  {discountAmount > 0 && (
                    <span>Discount ({discountPercent}%): <b>−₹{discountAmount.toLocaleString("en-IN")}</b></span>
                  )}
                  <span>Taxable: <b>₹{subtotal.toLocaleString("en-IN")}</b></span>
                  <span>GST ({gstPercent}%): <b>₹{tax.toLocaleString("en-IN")}</b></span>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 11, opacity: 0.8, textTransform: "uppercase" }}>Grand Total Amount (Incl. GST)</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#38bdf8" }}>
                  ₹{totalAmount.toLocaleString("en-IN")}
                </div>
              </div>
            </div>
          </div>
        </div>

        </fieldset>

        {/* Bottom Action Footer */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 24 }}>
          <div>
            {editingProforma && !isConvertedLocked && (
              <button className="btn" style={{ color: "var(--red)", borderColor: "#fca5a5" }} onClick={handleDeleteProforma}>
                🗑 Delete Proforma
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {editingProforma && (
              <>
                <button
                  className="btn"
                  style={{
                    color: editingProforma.status === "converted" ? "#b45309" : "var(--blue)",
                    borderColor: editingProforma.status === "converted" ? "#fde68a" : "#bfdbfe",
                    background: editingProforma.status === "converted" ? "#fffbeb" : "#eff6ff",
                  }}
                  onClick={() => handleConvertToTaxInvoice(editingProforma)}
                  title={editingProforma.status === "converted" ? "Click to unconvert from invoice" : "Convert to final Tax Invoice"}
                >
                  {editingProforma.status === "converted" ? "↺ Unconvert from Invoice" : "➔ Convert to Invoice"}
                </button>
                <button
                  className="btn"
                  style={{
                    color: editingProforma.dispatchedId ? "#b45309" : "#0f766e",
                    borderColor: editingProforma.dispatchedId ? "#fde68a" : "#99f6e4",
                    background: editingProforma.dispatchedId ? "#fffbeb" : "#f0fdfa",
                  }}
                  onClick={() => handleSendToDispatch(editingProforma)}
                  title={editingProforma.dispatchedId ? "Click to unsend from Dispatch" : "Send this Proforma to Dispatch page"}
                >
                  {editingProforma.dispatchedId ? "↺ Unsend from Dispatch" : "🚚 Send to Dispatch"}
                </button>
              </>
            )}
            <button className="btn" onClick={() => setViewMode("list")}>
              Cancel
            </button>
            {!isConvertedLocked && (
              <button className="btn primary" onClick={handleSaveProforma} style={{ background: "#103567", borderColor: "#103567" }}>
                💾 {editingProforma ? "Save Changes" : "Save Proforma Invoice"}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const handleExportExcel = () => {
    const rowsToExport = filteredProformas.length > 0 ? filteredProformas : proformas;
    if (rowsToExport.length === 0) {
      message.warning("No proforma invoices available to export.");
      return;
    }
    const headers = [
      "Proforma No",
      "Client",
      "Phone / Email",
      "Issue Date",
      "Due Date",
      "Subtotal (INR)",
      "Discount %",
      "GST (INR)",
      "Total Amount (INR)",
      "Status",
    ];
    const rows = rowsToExport.map((r, i) => [
      r.invoiceNumber || `PI-${1001 + i}`,
      r.customerSnapshot?.companyName || r.customerSnapshot?.name || r.customer?.companyName || "Client",
      r.customerSnapshot?.phone || r.customerSnapshot?.email || r.customer?.email || "",
      r.invoiceDate ? dayjs(r.invoiceDate).format("DD MMM YYYY") : "",
      r.dueDate ? dayjs(r.dueDate).format("DD MMM YYYY") : "",
      Number(r.subtotal) || 0,
      Number(r.discountPercentage ?? r.discountValue) || 0,
      Number(r.taxAmount) || 0,
      Number(r.totalAmount || r.grandTotal) || 0,
      r.paymentStatus || r.status || "due",
    ]);
    downloadExcelCsv(`proforma-invoices-export-${dayjs().format("YYYY-MM-DD")}.csv`, headers, rows);
    message.success(`Exported ${rowsToExport.length} proforma invoice(s) to Excel CSV.`);
  };

  return (
    <>
      <div className="crumb">
        DD UPVC <span style={{ margin: "0 6px" }}>/</span> PROFORMA INVOICES
      </div>
      <div className="pagehead">
        <div>
          <h1>Proforma Invoices</h1>
          <p>DD UPVC Windows standard fabrication quotations, measurement calculations &amp; client proformas.</p>
        </div>
        <div className="actions">
          <button className="btn" onClick={handleExportExcel}>
            ⬇ Export Excel
          </button>
          <button className="btn primary" onClick={handleOpenCreateModal}>
            ＋ Create proforma
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid stats">
        <div className="card stat">
          <div className="statrow">
            <span>Total Proforma Pipeline</span>
            <span className="staticon">▧</span>
          </div>
          <strong>₹{totalProformaPipeline.toLocaleString("en-IN")}</strong>
          <span className="trend">{proformas.length} active documents</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Approved / Paid</span>
            <span className="staticon">✓</span>
          </div>
          <strong style={{ color: "var(--green)" }}>{paidCount}</strong>
          <span className="trend">Ready to convert to Tax Invoice</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Pending Client Advance</span>
            <span className="staticon">◷</span>
          </div>
          <strong>
            {
              proformas.filter((p) => {
                const st = (p.paymentStatus || p.status || "").toLowerCase();
                return !["paid", "settle", "settled", "cancelled"].includes(st);
              }).length
            }
          </strong>
          <span className="trend">Awaiting 50% commitment advance</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Catalogue Profiles Loaded</span>
            <span className="staticon">🪟</span>
          </div>
          <strong style={{ color: "var(--blue)" }}>{products.length}</strong>
          <span className="trend">Prominance uPVC &amp; Hardware items</span>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="card">
        <div className="cardhead">
          <div>
            <h2>Proforma Register</h2>
            <small className="muted">Live billing estimates, validity deadlines and conversion tracking.</small>
          </div>
          <div className="actions">
            <input
              type="text"
              placeholder="Search proforma #, client…"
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
              <option value="draft">Draft</option>
              <option value="sent">Sent</option>
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option>
              <option value="converted">Converted</option>
            </select>
          </div>
        </div>

        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Proforma #</th>
                <th>Client Details</th>
                <th>Project Name</th>
                <th>Location</th>
                <th>Issue Date</th>
                <th>Valid Until</th>
                <th>Window Series</th>
                <th>Total Value</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredProformas.length > 0 ? (
                filteredProformas.map((r, i) => {
                  const specs = r.specifications || {};
                  return (
                    <tr key={r._id || i}>
                      <td>
                        <b>{r.invoiceNumber || `PI-2026-${String(i + 1).padStart(4, "0")}`}</b>
                      </td>
                      <td>
                        <div className="customer">
                          <div className="miniavatar">
                            {(r.customerSnapshot?.companyName || r.customerSnapshot?.name || r.customer?.companyName || "C").slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <b>{r.customerSnapshot?.companyName || r.customerSnapshot?.name || r.customer?.companyName || "Client"}</b>
                            <small>{r.customerSnapshot?.contactPerson || r.customerSnapshot?.phone || r.customerSnapshot?.email || r.customer?.email}</small>
                          </div>
                        </div>
                      </td>
                      <td>{r.projectName || "—"}</td>
                      <td>{r.location || "—"}</td>
                      <td>{r.invoiceDate ? dayjs(r.invoiceDate).format("DD MMM YYYY") : "Today"}</td>
                      <td>{r.dueDate ? dayjs(r.dueDate).format("DD MMM YYYY") : "15 Days"}</td>
                      <td>
                        <span className="pill blue" style={{ fontSize: 11 }}>
                          {specs.series || "INVENTA"}
                        </span>
                      </td>
                      <td>
                        <b>₹{Number(r.totalAmount || r.grandTotal || 0).toLocaleString("en-IN")}</b>
                      </td>
                      <td>{proformaStatusPill(r.status)}</td>
                      <td>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <button
                            className="btn primary"
                            style={{ padding: "5px 10px", fontSize: 12, background: "#103567", borderColor: "#103567" }}
                            onClick={() => setActiveTemplateProforma(r)}
                            title="Open exact DD UPVC Printable & Downloadable Template"
                          >
                            👁 View Template
                          </button>
                          <button
                            className="btn"
                            style={{ padding: "5px 8px", fontSize: 12 }}
                            onClick={() => handleOpenEditModal(r)}
                            title="Edit Measurements & Line Items"
                          >
                            ✏ Edit
                          </button>
                          <button
                            className="btn"
                            style={{
                              padding: "5px 8px",
                              fontSize: 11,
                              color: r.status === "converted" ? "#b45309" : "var(--blue)",
                              borderColor: r.status === "converted" ? "#fde68a" : undefined,
                              background: r.status === "converted" ? "#fffbeb" : undefined,
                            }}
                            onClick={() => handleConvertToTaxInvoice(r)}
                            title={r.status === "converted" ? "Click to unconvert from invoice" : "Convert to final Tax Invoice"}
                          >
                            {r.status === "converted" ? "↺ Unconvert" : "➔ Convert to Invoice"}
                          </button>
                          <button
                            className="btn"
                            style={{
                              padding: "5px 8px",
                              fontSize: 11,
                              color: r.dispatchedId ? "#b45309" : "#0f766e",
                              borderColor: r.dispatchedId ? "#fde68a" : "#99f6e4",
                              background: r.dispatchedId ? "#fffbeb" : "#f0fdfa",
                            }}
                            onClick={() => handleSendToDispatch(r)}
                            title={r.dispatchedId ? "Click to unsend from Dispatch" : "Send this Proforma to Dispatch page"}
                          >
                            {r.dispatchedId ? "↺ Unsend Dispatch" : "🚚 Send to Dispatch"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="10">
                    <div className="emptyhint">
                      <b>No proforma invoices found</b>
                      {loading ? "Loading proforma invoices..." : "Click '+ Create proforma' to issue a new preliminary invoice."}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ padding: "12px 16px", color: "#8390a2", fontSize: 11, borderTop: "1px solid var(--line)" }}>
          Showing {filteredProformas.length} proforma invoices · DD UPVC Windows Fabrication Engine
        </div>
      </div>

      {/* Abhishek Jain Proforma Invoice Template Preview & Print/Email Modal */}
      {activeTemplateProforma && (
        <ProformaInvoiceTemplate
          proforma={activeTemplateProforma}
          onClose={() => setActiveTemplateProforma(null)}
          onRefresh={fetchProformas}
        />
      )}
    </>
  );
}
