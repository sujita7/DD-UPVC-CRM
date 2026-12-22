import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import dayjs from "dayjs";
import { App } from "antd";
import { customerAPI, quotationAPI, invoiceAPI, salesOrderAPI } from "../services/api";
import ProformaInvoiceTemplate from "../components/ProformaInvoiceTemplate";

function statusPill(s) {
  const x = (s || "").toLowerCase();
  let c = /active|paid|approved/.test(x) ? "green" : /inactive|overdue/.test(x) ? "red" : "amber";
  return <span className={`pill ${c}`}>{s ? s.charAt(0).toUpperCase() + s.slice(1) : "Active"}</span>;
}

export default function Customers() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("All statuses");

  // Customer Detail View State
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [customerDetails, setCustomerDetails] = useState({
    quotations: [],
    proformas: [],
    orders: [],
    invoices: [],
  });
  const [previewDoc, setPreviewDoc] = useState(null);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [form, setForm] = useState({
    companyName: "",
    contactPerson: "",
    email: "",
    phone: "",
    taxNumber: "",
    paymentTerms: 30,
    creditLimit: 500000,
    street: "",
    city: "",
    state: "",
    zipCode: "",
    status: "active",
  });

  const fetchCustomers = async () => {
    setLoading(true);
    try {
      const res = await customerAPI.list({ limit: 100 });
      setCustomers(res.data?.customers || res.data?.data?.customers || []);
    } catch (err) {
      console.error("Failed to load customers:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, []);

  const openCustomerDetail = async (cust) => {
    const cid = cust._id || cust.id;
    setSelectedCustomer(cust);
    setDetailLoading(true);
    try {
      const [qRes, invRes, oRes] = await Promise.all([
        quotationAPI.list({ customer: cid, limit: 200 }),
        invoiceAPI.list({ customer: cid, limit: 200 }),
        salesOrderAPI.list({ customer: cid, limit: 200 }),
      ]);
      const quotations = qRes.data?.quotations || [];
      const allCustInvoices = invRes.data?.invoices || [];
      const proformas = allCustInvoices.filter(
        (x) => (x.invoiceType || "").toLowerCase() === "proforma"
      );
      const orders = oRes.data?.orders || [];
      const invoices = allCustInvoices.filter(
        (x) => !["proforma", "dispatch"].includes((x.invoiceType || "").toLowerCase())
      );
      setCustomerDetails({ quotations, proformas, orders, invoices });
    } catch (err) {
      console.error("Failed to load customer records:", err);
      message.error("Failed to load customer documents.");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleOpenModal = (customer = null) => {
    setEditingCustomer(customer);
    if (customer) {
      setForm({
        companyName: customer.companyName || "",
        contactPerson: customer.contactPerson || "",
        email: customer.email || "",
        phone: customer.phone || "",
        taxNumber: customer.taxNumber || "",
        paymentTerms: customer.paymentTerms || 30,
        creditLimit: customer.creditLimit || 500000,
        street: customer.address?.street || "",
        city: customer.address?.city || "",
        state: customer.address?.state || "",
        zipCode: customer.address?.zipCode || "",
        status: customer.status || "active",
      });
    } else {
      setForm({
        companyName: "",
        contactPerson: "",
        email: "",
        phone: "",
        taxNumber: "",
        paymentTerms: 30,
        creditLimit: 500000,
        street: "",
        city: "",
        state: "",
        zipCode: "",
        status: "active",
      });
    }
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.companyName.trim()) {
      message.error("Company / Customer name is required.");
      return;
    }
    const trimmedPhone = form.phone.trim();
    if (!/^\d{10}$/.test(trimmedPhone)) {
      message.error("Phone number is required and must be exactly 10 digits.");
      return;
    }
    try {
      const payload = {
        companyName: form.companyName.trim(),
        contactPerson: form.contactPerson.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        taxNumber: form.taxNumber.trim(),
        paymentTerms: Number(form.paymentTerms) || 30,
        creditLimit: Number(form.creditLimit) || 0,
        status: form.status,
        address: {
          street: form.street,
          city: form.city,
          state: form.state,
          zipCode: form.zipCode,
          country: "India",
        },
      };

      if (editingCustomer) {
        await customerAPI.update(editingCustomer._id, payload);
        message.success("Customer updated successfully.");
      } else {
        await customerAPI.create(payload);
        message.success("Customer created successfully.");
      }
      setIsModalOpen(false);
      fetchCustomers();
    } catch (err) {
      message.error(err.response?.data?.message || "Failed to save customer.");
    }
  };

  const handleToggleStatus = async (customer) => {
    const custId = customer?._id || customer?.id;
    if (!custId) return;
    const isCurrentlyActive = (customer.status || "active").toLowerCase() === "active";
    const nextStatus = isCurrentlyActive ? "inactive" : "active";
    try {
      await customerAPI.update(custId, { status: nextStatus });
      message.success(
        `Customer "${customer.companyName || customer.name}" marked as ${nextStatus}.`
      );
      fetchCustomers();
    } catch (err) {
      message.error(err.response?.data?.message || "Failed to update customer status.");
    }
  };

  const filteredCustomers = customers.filter((c) => {
    const matches =
      (c.companyName || "").toLowerCase().includes(search.toLowerCase()) ||
      (c.contactPerson || "").toLowerCase().includes(search.toLowerCase()) ||
      (c.email || "").toLowerCase().includes(search.toLowerCase()) ||
      (c.phone || "").includes(search);
    if (!matches) return false;
    if (filterStatus === "All statuses") return true;
    if (selectedCustomer) {
    const custName = selectedCustomer.companyName || selectedCustomer.name || "Customer";
    const custCode = selectedCustomer.customerId || "CUST";
    const activeInvoices = customerDetails.invoices.filter(
      (inv) =>
        (inv.status || "").toLowerCase() !== "cancelled" &&
        (inv.paymentStatus || "").toLowerCase() !== "cancelled"
    );
    const custTotalInvoiced = activeInvoices.reduce(
      (s, inv) => s + (Number(inv.totalAmount || inv.grandTotal) || 0),
      0
    );
    const custTotalCollected = activeInvoices.reduce((s, inv) => {
      const ps = (inv.paymentStatus || inv.status || "").toLowerCase();
      const tot = Number(inv.totalAmount || inv.grandTotal) || 0;
      if (ps === "paid" || ps === "settle" || ps === "settled") return s + tot;
      let pr = inv.paymentsReceived;
      if (typeof pr === "string") {
        try { pr = JSON.parse(pr); } catch { pr = []; }
      }
      const prSum = Array.isArray(pr)
        ? pr.reduce((acc, p) => acc + (Number(p.amount) || 0), 0)
        : 0;
      return s + Math.min(tot, Math.max(Number(inv.paidAmount) || 0, prSum));
    }, 0);
    const custTotalOutstanding = Math.max(0, custTotalInvoiced - custTotalCollected);
    const custTotalSqFt = activeInvoices.reduce((sum, inv) => {
      let items = inv.items || inv.lineItems || [];
      if (typeof items === "string") {
        try {
          items = JSON.parse(items);
        } catch {
          items = [];
        }
      }
      if (!Array.isArray(items)) return sum;
      const invSqFt = items.reduce((acc, it) => {
        const s = Number(
          it.sqFt ||
            it.area ||
            (it.width && it.height ? (Number(it.width) * Number(it.height)) / 90900 : 0)
        );
        return acc + (Number.isFinite(s) ? s : 0) * (Number(it.quantity) || 1);
      }, 0);
      return sum + invSqFt;
    }, 0);

    const sections = [
      {
        title: "Quotations",
        templateType: "quotation",
        items: customerDetails.quotations,
        emptyText: "No quotations found for this customer.",
        getNumber: (it) => it.quotationNumber || "QT",
        getDate: (it) => it.quotationDate || it.createdAt,
        getAmount: (it) => Number(it.totalAmount || it.grandTotal || 0),
        getStatus: (it) => it.status || "draft",
        onClick: (it) => navigate("/quotations", { state: { openId: it._id || it.id } }),
      },
      {
        title: "Proforma Invoices",
        templateType: "proforma",
        items: customerDetails.proformas,
        emptyText: "No proforma invoices found for this customer.",
        getNumber: (it) => it.invoiceNumber || "PI",
        getDate: (it) => it.invoiceDate || it.createdAt,
        getAmount: (it) => Number(it.totalAmount || it.grandTotal || 0),
        getStatus: (it) => it.status || "draft",
        onClick: (it) => navigate("/proforma", { state: { openId: it._id || it.id } }),
      },
      {
        title: "Sales Orders",
        templateType: "sales",
        items: customerDetails.orders,
        emptyText: "No sales orders found for this customer.",
        getNumber: (it) => it.orderNumber || "SO",
        getDate: (it) => it.orderDate || it.createdAt,
        getAmount: (it) => Number(it.totalAmount || 0),
        getStatus: (it) => it.status || "confirmed",
        onClick: (it) => navigate("/sales", { state: { openId: it._id || it.id } }),
      },
      {
        title: "Tax Invoices",
        templateType: "invoice",
        items: customerDetails.invoices,
        emptyText: "No tax invoices found for this customer.",
        getNumber: (it) => it.invoiceNumber || "INV",
        getDate: (it) => it.invoiceDate || it.createdAt,
        getAmount: (it) => Number(it.totalAmount || it.grandTotal || 0),
        getStatus: (it) => it.paymentStatus || it.status || "due",
        onClick: (it) => navigate("/invoices", { state: { openId: it._id || it.id } }),
      },
    ];

    return (
      <>
        <div className="crumb">
          DD UPVC <span style={{ margin: "0 6px" }}>/</span> CRM &amp; CUSTOMERS{" "}
          <span style={{ margin: "0 6px" }}>/</span> {custCode}
        </div>

        <div className="pagehead" style={{ alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <button
              className="btn"
              onClick={() => setSelectedCustomer(null)}
              style={{ fontWeight: 700 }}
            >
              ← Back to Customers
            </button>
            <div>
              <h1 style={{ marginBottom: 2 }}>{custName}</h1>
              <p style={{ margin: 0 }}>
                <b>{custCode}</b>
                {selectedCustomer.contactPerson ? ` · Contact: ${selectedCustomer.contactPerson}` : ""}
                {selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ""}
                {selectedCustomer.email ? ` · ${selectedCustomer.email}` : ""}
              </p>
            </div>
          </div>
          <div>{statusPill(selectedCustomer.status || "active")}</div>
        </div>

        {/* Customer Financial Summary */}
        <div className="grid stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <div className="card stat">
            <div className="statrow">
              <span>Total Invoiced</span>
              <span className="staticon">▧</span>
            </div>
            <strong style={{ color: "var(--navy)" }}>
              ₹{custTotalInvoiced.toLocaleString("en-IN")}
            </strong>
            <span className="trend">{activeInvoices.length} tax invoice(s)</span>
          </div>
          <div className="card stat">
            <div className="statrow">
              <span>Total Collected</span>
              <span className="staticon">✓</span>
            </div>
            <strong style={{ color: "var(--green)" }}>
              ₹{custTotalCollected.toLocaleString("en-IN")}
            </strong>
            <span className="trend">Payments received</span>
          </div>
          <div className="card stat">
            <div className="statrow">
              <span>Total Outstanding Dues</span>
              <span className="staticon">₹</span>
            </div>
            <strong style={{ color: custTotalOutstanding > 0 ? "var(--red)" : "var(--green)" }}>
              ₹{custTotalOutstanding.toLocaleString("en-IN")}
            </strong>
            <span className="trend">Pending collection</span>
          </div>
          <div className="card stat">
            <div className="statrow">
              <span>Total Sq. Ft</span>
              <span className="staticon">⊞</span>
            </div>
            <strong style={{ color: "var(--blue)" }}>
              {Number(custTotalSqFt.toFixed(2)).toLocaleString("en-IN")}
            </strong>
            <span className="trend">Windows &amp; doors grid area</span>
          </div>
        </div>

        {detailLoading ? (
          <div className="card" style={{ padding: 32, textAlign: "center", color: "#64748b" }}>
            Loading customer quotations, proformas, orders &amp; invoices...
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {sections.map((sec) => (
              <div className="card" key={sec.title}>
                <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
                  <h2 style={{ margin: 0 }}>
                    {sec.title}{" "}
                    <span className="muted" style={{ fontWeight: 400 }}>
                      ({sec.items.length})
                    </span>
                  </h2>
                </div>
                <div className="cardbody">
                  {sec.items.length > 0 ? (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
                        gap: 12,
                      }}
                    >
                      {sec.items.map((it, idx) => (
                        <div
                          key={it._id || it.id || idx}
                          onClick={() => sec.onClick(it)}
                          style={{
                            border: "1px solid #cbd5e1",
                            borderRadius: 8,
                            padding: "12px 14px",
                            background: "#f8fafc",
                            cursor: "pointer",
                            display: "flex",
                            flexDirection: "column",
                            gap: 6,
                            transition: "border-color 0.15s, background 0.15s",
                          }}
                          title={`Open ${sec.getNumber(it)}`}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <b style={{ color: "#103567", fontSize: 13.5 }}>{sec.getNumber(it)}</b>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                              {statusPill(sec.getStatus(it))}
                              <button
                                type="button"
                                title={`View ${sec.getNumber(it)} template`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPreviewDoc({ doc: it, type: sec.templateType });
                                }}
                                style={{
                                  background: "#ffffff",
                                  border: "1px solid #cbd5e1",
                                  borderRadius: 6,
                                  padding: "2px 6px",
                                  cursor: "pointer",
                                  fontSize: 13,
                                  lineHeight: 1.2,
                                  color: "#103567",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                👁
                              </button>
                            </div>
                          </div>
                          <div style={{ fontSize: 12, color: "#334155" }}>
                            {it.projectName || "—"}
                            {it.location ? ` · ${it.location}` : ""}
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 2 }}>
                            <small className="muted">
                              {sec.getDate(it) ? dayjs(sec.getDate(it)).format("DD MMM YYYY") : "—"}
                            </small>
                            <b style={{ color: "#0f172a", fontSize: 13.5 }}>
                              ₹{sec.getAmount(it).toLocaleString("en-IN")}
                            </b>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: 13, color: "#64748b", padding: "6px 0" }}>
                      {sec.emptyText}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {previewDoc && (
          <ProformaInvoiceTemplate
            quotation={previewDoc.type === "quotation" ? previewDoc.doc : undefined}
            proforma={previewDoc.type === "proforma" ? previewDoc.doc : undefined}
            order={previewDoc.type === "sales" ? previewDoc.doc : undefined}
            invoice={previewDoc.type === "invoice" ? previewDoc.doc : undefined}
            type={previewDoc.type}
            onClose={() => setPreviewDoc(null)}
            onRefresh={() => openCustomerDetail(selectedCustomer)}
          />
        )}
      </>
    );
  }

  return (c.status || "active").toLowerCase() === filterStatus.toLowerCase();
  });

  const totalInvoiced = customers.reduce((acc, c) => acc + (c.financialSummary?.totalInvoiced || 0), 0);
  const totalOutstanding = customers.reduce((acc, c) => acc + (c.financialSummary?.outstandingBalance || 0), 0);
  const activeCount = customers.filter((c) => (c.status || "active") === "active").length;

  const handleExportExcel = () => {
    const rowsToExport = filteredCustomers.length > 0 ? filteredCustomers : customers;
    if (rowsToExport.length === 0) {
      message.warning("No customers available to export.");
      return;
    }

    const escapeCsv = (val) => {
      const str = val === null || val === undefined ? "" : String(val);
      return `"${str.replace(/"/g, '""')}"`;
    };

    const headers = [
      "Customer ID",
      "Company / Customer Name",
      "Contact Person",
      "Billing Email",
      "Phone Number",
      "GST / Tax ID",
      "Street Address",
      "City",
      "State",
      "Total Invoiced (INR)",
      "Total Paid (INR)",
      "Outstanding Dues (INR)",
      "Status",
    ];

    const csvRows = [
      headers.map(escapeCsv).join(","),
      ...rowsToExport.map((c, idx) =>
        [
          c.customerId || `CUS-${1000 + idx}`,
          c.companyName || c.name || "",
          c.contactPerson || "",
          c.email || "",
          c.phone || "",
          c.taxNumber || c.gstNumber || "",
          c.address?.street || "",
          c.address?.city || "",
          c.address?.state || "",
          Number(c.financialSummary?.totalInvoiced) || 0,
          Number(c.financialSummary?.totalPaid) || 0,
          Number(c.financialSummary?.outstandingBalance) || 0,
          c.status || "active",
        ]
          .map(escapeCsv)
          .join(",")
      ),
    ];

    const blob = new Blob(["\uFEFF" + csvRows.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `customers-export-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    message.success(`Exported ${rowsToExport.length} customer(s) to Excel CSV.`);
  };

  if (selectedCustomer) {
    const custName = selectedCustomer.companyName || selectedCustomer.name || "Customer";
    const custCode = selectedCustomer.customerId || "CUST";
    const activeInvoices = customerDetails.invoices.filter(
      (inv) =>
        (inv.status || "").toLowerCase() !== "cancelled" &&
        (inv.paymentStatus || "").toLowerCase() !== "cancelled"
    );
    const custTotalInvoiced = activeInvoices.reduce(
      (s, inv) => s + (Number(inv.totalAmount || inv.grandTotal) || 0),
      0
    );
    const custTotalCollected = activeInvoices.reduce((s, inv) => {
      const ps = (inv.paymentStatus || inv.status || "").toLowerCase();
      const tot = Number(inv.totalAmount || inv.grandTotal) || 0;
      if (ps === "paid" || ps === "settle" || ps === "settled") return s + tot;
      let pr = inv.paymentsReceived;
      if (typeof pr === "string") {
        try { pr = JSON.parse(pr); } catch { pr = []; }
      }
      const prSum = Array.isArray(pr)
        ? pr.reduce((acc, p) => acc + (Number(p.amount) || 0), 0)
        : 0;
      return s + Math.min(tot, Math.max(Number(inv.paidAmount) || 0, prSum));
    }, 0);
    const custTotalOutstanding = Math.max(0, custTotalInvoiced - custTotalCollected);
    const custTotalSqFt = activeInvoices.reduce((sum, inv) => {
      let items = inv.items || inv.lineItems || [];
      if (typeof items === "string") {
        try {
          items = JSON.parse(items);
        } catch {
          items = [];
        }
      }
      if (!Array.isArray(items)) return sum;
      const invSqFt = items.reduce((acc, it) => {
        const s = Number(
          it.sqFt ||
            it.area ||
            (it.width && it.height ? (Number(it.width) * Number(it.height)) / 90900 : 0)
        );
        return acc + (Number.isFinite(s) ? s : 0) * (Number(it.quantity) || 1);
      }, 0);
      return sum + invSqFt;
    }, 0);

    const sections = [
      {
        title: "Quotations",
        templateType: "quotation",
        items: customerDetails.quotations,
        emptyText: "No quotations found for this customer.",
        getNumber: (it) => it.quotationNumber || "QT",
        getDate: (it) => it.quotationDate || it.createdAt,
        getAmount: (it) => Number(it.totalAmount || it.grandTotal || 0),
        getStatus: (it) => it.status || "draft",
        onClick: (it) => navigate("/quotations", { state: { openId: it._id || it.id } }),
      },
      {
        title: "Proforma Invoices",
        templateType: "proforma",
        items: customerDetails.proformas,
        emptyText: "No proforma invoices found for this customer.",
        getNumber: (it) => it.invoiceNumber || "PI",
        getDate: (it) => it.invoiceDate || it.createdAt,
        getAmount: (it) => Number(it.totalAmount || it.grandTotal || 0),
        getStatus: (it) => it.status || "draft",
        onClick: (it) => navigate("/proforma", { state: { openId: it._id || it.id } }),
      },
      {
        title: "Sales Orders",
        templateType: "sales",
        items: customerDetails.orders,
        emptyText: "No sales orders found for this customer.",
        getNumber: (it) => it.orderNumber || "SO",
        getDate: (it) => it.orderDate || it.createdAt,
        getAmount: (it) => Number(it.totalAmount || 0),
        getStatus: (it) => it.status || "confirmed",
        onClick: (it) => navigate("/sales", { state: { openId: it._id || it.id } }),
      },
      {
        title: "Tax Invoices",
        templateType: "invoice",
        items: customerDetails.invoices,
        emptyText: "No tax invoices found for this customer.",
        getNumber: (it) => it.invoiceNumber || "INV",
        getDate: (it) => it.invoiceDate || it.createdAt,
        getAmount: (it) => Number(it.totalAmount || it.grandTotal || 0),
        getStatus: (it) => it.paymentStatus || it.status || "due",
        onClick: (it) => navigate("/invoices", { state: { openId: it._id || it.id } }),
      },
    ];

    return (
      <>
        <div className="crumb">
          DD UPVC <span style={{ margin: "0 6px" }}>/</span> CRM &amp; CUSTOMERS{" "}
          <span style={{ margin: "0 6px" }}>/</span> {custCode}
        </div>

        <div className="pagehead" style={{ alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <button
              className="btn"
              onClick={() => setSelectedCustomer(null)}
              style={{ fontWeight: 700 }}
            >
              ← Back to Customers
            </button>
            <div>
              <h1 style={{ marginBottom: 2 }}>{custName}</h1>
              <p style={{ margin: 0 }}>
                <b>{custCode}</b>
                {selectedCustomer.contactPerson ? ` · Contact: ${selectedCustomer.contactPerson}` : ""}
                {selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ""}
                {selectedCustomer.email ? ` · ${selectedCustomer.email}` : ""}
              </p>
            </div>
          </div>
          <div>{statusPill(selectedCustomer.status || "active")}</div>
        </div>

        {/* Customer Financial Summary */}
        <div className="grid stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <div className="card stat">
            <div className="statrow">
              <span>Total Invoiced</span>
              <span className="staticon">▧</span>
            </div>
            <strong style={{ color: "var(--navy)" }}>
              ₹{custTotalInvoiced.toLocaleString("en-IN")}
            </strong>
            <span className="trend">{activeInvoices.length} tax invoice(s)</span>
          </div>
          <div className="card stat">
            <div className="statrow">
              <span>Total Collected</span>
              <span className="staticon">✓</span>
            </div>
            <strong style={{ color: "var(--green)" }}>
              ₹{custTotalCollected.toLocaleString("en-IN")}
            </strong>
            <span className="trend">Payments received</span>
          </div>
          <div className="card stat">
            <div className="statrow">
              <span>Total Outstanding Dues</span>
              <span className="staticon">₹</span>
            </div>
            <strong style={{ color: custTotalOutstanding > 0 ? "var(--red)" : "var(--green)" }}>
              ₹{custTotalOutstanding.toLocaleString("en-IN")}
            </strong>
            <span className="trend">Pending collection</span>
          </div>
          <div className="card stat">
            <div className="statrow">
              <span>Total Sq. Ft</span>
              <span className="staticon">⊞</span>
            </div>
            <strong style={{ color: "var(--blue)" }}>
              {Number(custTotalSqFt.toFixed(2)).toLocaleString("en-IN")}
            </strong>
            <span className="trend">Windows &amp; doors grid area</span>
          </div>
        </div>

        {detailLoading ? (
          <div className="card" style={{ padding: 32, textAlign: "center", color: "#64748b" }}>
            Loading customer quotations, proformas, orders &amp; invoices...
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {sections.map((sec) => (
              <div className="card" key={sec.title}>
                <div className="cardhead" style={{ borderBottom: "1px solid var(--line)" }}>
                  <h2 style={{ margin: 0 }}>
                    {sec.title}{" "}
                    <span className="muted" style={{ fontWeight: 400 }}>
                      ({sec.items.length})
                    </span>
                  </h2>
                </div>
                <div className="cardbody">
                  {sec.items.length > 0 ? (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
                        gap: 12,
                      }}
                    >
                      {sec.items.map((it, idx) => (
                        <div
                          key={it._id || it.id || idx}
                          onClick={() => sec.onClick(it)}
                          style={{
                            border: "1px solid #cbd5e1",
                            borderRadius: 8,
                            padding: "12px 14px",
                            background: "#f8fafc",
                            cursor: "pointer",
                            display: "flex",
                            flexDirection: "column",
                            gap: 6,
                            transition: "border-color 0.15s, background 0.15s",
                          }}
                          title={`Open ${sec.getNumber(it)}`}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <b style={{ color: "#103567", fontSize: 13.5 }}>{sec.getNumber(it)}</b>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                              {statusPill(sec.getStatus(it))}
                              <button
                                type="button"
                                title={`View ${sec.getNumber(it)} template`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPreviewDoc({ doc: it, type: sec.templateType });
                                }}
                                style={{
                                  background: "#ffffff",
                                  border: "1px solid #cbd5e1",
                                  borderRadius: 6,
                                  padding: "2px 6px",
                                  cursor: "pointer",
                                  fontSize: 13,
                                  lineHeight: 1.2,
                                  color: "#103567",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                👁
                              </button>
                            </div>
                          </div>
                          <div style={{ fontSize: 12, color: "#334155" }}>
                            {it.projectName || "—"}
                            {it.location ? ` · ${it.location}` : ""}
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 2 }}>
                            <small className="muted">
                              {sec.getDate(it) ? dayjs(sec.getDate(it)).format("DD MMM YYYY") : "—"}
                            </small>
                            <b style={{ color: "#0f172a", fontSize: 13.5 }}>
                              ₹{sec.getAmount(it).toLocaleString("en-IN")}
                            </b>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: 13, color: "#64748b", padding: "6px 0" }}>
                      {sec.emptyText}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {previewDoc && (
          <ProformaInvoiceTemplate
            quotation={previewDoc.type === "quotation" ? previewDoc.doc : undefined}
            proforma={previewDoc.type === "proforma" ? previewDoc.doc : undefined}
            order={previewDoc.type === "sales" ? previewDoc.doc : undefined}
            invoice={previewDoc.type === "invoice" ? previewDoc.doc : undefined}
            type={previewDoc.type}
            onClose={() => setPreviewDoc(null)}
            onRefresh={() => openCustomerDetail(selectedCustomer)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <div className="crumb">
        DD UPVC <span style={{ margin: "0 6px" }}>/</span> CRM &amp; CUSTOMERS
      </div>
      <div className="pagehead">
        <div>
          <h1>CRM &amp; Customers</h1>
          <p>Manage leads, customer profiles, site visits, invoices and receivables ledger.</p>
        </div>
        <div className="actions">
          <button className="btn" onClick={handleExportExcel}>
            ⬇ Export Excel
          </button>
          <button className="btn primary" onClick={() => handleOpenModal()}>
            ＋ Add customer
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid stats">
        <div className="card stat">
          <div className="statrow">
            <span>Total customers</span>
            <span className="staticon">♙</span>
          </div>
          <strong>{customers.length}</strong>
          <span className="trend">Commercial client accounts</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Active accounts</span>
            <span className="staticon">✓</span>
          </div>
          <strong>{activeCount}</strong>
          <span className="trend">Verified buyers</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Total invoiced</span>
            <span className="staticon">▧</span>
          </div>
          <strong>₹{totalInvoiced.toLocaleString("en-IN")}</strong>
          <span className="trend">Cumulative billed</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Outstanding dues</span>
            <span className="staticon">₹</span>
          </div>
          <strong>₹{totalOutstanding.toLocaleString("en-IN")}</strong>
          <span className="trend">Pending collections</span>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="card">
        <div className="cardhead">
          <h2>
            CRM &amp; Customers <span className="muted" style={{ fontWeight: 400 }}>({filteredCustomers.length})</span>
          </h2>
          <button className="btn" onClick={() => message.info("Filter panel ready.")}>
            ☷ Filters
          </button>
        </div>

        <div className="toolbar" style={{ padding: "14px 16px 0", marginBottom: 0 }}>
          <input
            placeholder="Search customers by company, person, phone, email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
            <option>All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Customer ID</th>
                <th>Customer / Company</th>
                <th>Contact Info</th>
                <th>City / State</th>
                <th>Outstanding</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredCustomers.length > 0 ? (
                filteredCustomers.map((r, i) => (
                  <tr key={r._id || i}>
                    <td>
                      <button
                        type="button"
                        onClick={() => openCustomerDetail(r)}
                        style={{
                          background: "none",
                          border: "none",
                          padding: 0,
                          cursor: "pointer",
                          color: "#103567",
                          fontWeight: 700,
                          textDecoration: "underline",
                        }}
                        title="View customer quotations, proformas, orders & invoices"
                      >
                        {r.customerId || `CUS-${1000 + i}`}
                      </button>
                    </td>
                    <td>
                      <div className="customer">
                        <div className="miniavatar">
                          {(r.companyName || r.contactPerson || "C")
                            .slice(0, 2)
                            .toUpperCase()}
                        </div>
                        <div>
                          <b>{r.companyName}</b>
                          <small>{r.contactPerson ? `Contact: ${r.contactPerson}` : r.email}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div>{r.email || "—"}</div>
                      <small className="muted">{r.phone || ""}</small>
                    </td>
                    <td>
                      {r.address?.city ? `${r.address.city}, ${r.address.state || ""}` : "—"}
                    </td>
                    <td>
                      <b style={{ color: (r.financialSummary?.outstandingBalance || 0) > 0 ? "var(--amber)" : "var(--green)" }}>
                        ₹{Number(r.financialSummary?.outstandingBalance || 0).toLocaleString("en-IN")}
                      </b>
                    </td>
                    <td>{statusPill(r.status || "active")}</td>
                    <td>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button className="btn" style={{ padding: "6px 9px" }} onClick={() => handleOpenModal(r)}>
                          Edit ↗
                        </button>
                        <button
                          className="btn"
                          style={{
                            padding: "6px 9px",
                            color: (r.status || "active").toLowerCase() === "active" ? "var(--amber)" : "var(--green)",
                          }}
                          title={
                            (r.status || "active").toLowerCase() === "active"
                              ? "Mark customer inactive (preserves sales orders & invoices)"
                              : "Activate customer"
                          }
                          onClick={() => handleToggleStatus(r)}
                        >
                          {(r.status || "active").toLowerCase() === "active" ? "Mark Inactive" : "Activate"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="7">
                    <div className="emptyhint">
                      <b>No customer accounts found</b>
                      {loading ? "Loading customers..." : "Click '+ Add customer' to create one."}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ padding: "12px 16px", color: "#8390a2", fontSize: 11, borderTop: "1px solid var(--line)" }}>
          Showing {filteredCustomers.length} records · DD UPVC Customer Ledger
        </div>
      </div>



      {/* Add / Edit Customer Modal */}
      {isModalOpen && (
        <div className="modal-overlay" onClick={() => setIsModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="cardhead">
              <h2>{editingCustomer ? "Edit Customer Details" : "Register New Customer"}</h2>
              <button className="btn" onClick={() => setIsModalOpen(false)}>
                ✕
              </button>
            </div>
            <div className="cardbody">
              <div className="formgrid">
                <div className="field">
                  <label>Company / Customer Name *</label>
                  <input
                    value={form.companyName}
                    onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                    placeholder="e.g. Rajesh Sharma / Global Infra"
                  />
                </div>
                <div className="field">
                  <label>Contact Person</label>
                  <input
                    value={form.contactPerson}
                    onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                    placeholder="e.g. Mr. Sharma"
                  />
                </div>
                <div className="field">
                  <label>Billing Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="billing@company.com"
                  />
                </div>
                <div className="field">
                  <label>Phone Number *</label>
                  <input
                    type="tel"
                    maxLength={10}
                    required
                    value={form.phone}
                    onChange={(e) => {
                      const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, 10);
                      setForm({ ...form, phone: digitsOnly });
                    }}
                    placeholder="10-digit mobile number"
                  />
                </div>
                <div className="field">
                  <label>GST / VAT / Tax ID</label>
                  <input
                    value={form.taxNumber}
                    onChange={(e) => setForm({ ...form, taxNumber: e.target.value })}
                    placeholder="GSTIN"
                  />
                </div>
                <div className="field">
                  <label>Account Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div className="field full">
                  <label>Site / Street Address</label>
                  <input
                    value={form.street}
                    onChange={(e) => setForm({ ...form, street: e.target.value })}
                    placeholder="Address, Sector, Area"
                  />
                </div>
                <div className="field">
                  <label>City</label>
                  <input
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="City"
                  />
                </div>
                <div className="field">
                  <label>State</label>
                  <input
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    placeholder="State"
                  />
                </div>
              </div>
            </div>
            <div className="modalfoot">
              <button className="btn" onClick={() => setIsModalOpen(false)}>
                Cancel
              </button>
              <button className="btn primary" onClick={handleSave}>
                {editingCustomer ? "Update Customer" : "Save Customer"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
