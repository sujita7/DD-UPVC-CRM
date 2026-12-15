import React from "react";
import dayjs from "dayjs";

/**
 * Reusable section for recording multiple customer payments received with dates and notes.
 */
export default function PaymentsReceivedSection({
  paymentsReceived = [],
  onChange,
  totalAmount = 0,
  alreadyPaid = 0,
}) {
  const list = Array.isArray(paymentsReceived) ? paymentsReceived : [];
  const totalReceived = list.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const totalPaid = (Number(alreadyPaid) || 0) + totalReceived;
  const balanceDue = Math.max(0, (Number(totalAmount) || 0) - totalPaid);

  const handleAdd = () => {
    onChange([
      ...list,
      { amount: "", note: "", date: dayjs().format("YYYY-MM-DD") },
    ]);
  };

  const handleItemChange = (idx, field, val) => {
    const updated = [...list];
    updated[idx] = { ...updated[idx], [field]: val };
    onChange(updated);
  };

  const handleRemove = (idx) => {
    const updated = [...list];
    updated.splice(idx, 1);
    onChange(updated);
  };

  return (
    <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 10,
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div>
          <h4 style={{ margin: 0, color: "#103567", fontSize: 13 }}>
            Payments Received (Installments &amp; Notes)
          </h4>
          <small className="muted">
            Add multiple payments received over time with manual notes. All amounts are deducted from Balance Due.
          </small>
        </div>
        <button
          type="button"
          className="btn primary"
          style={{ fontSize: 12 }}
          onClick={handleAdd}
        >
          ＋ Add Payment Received
        </button>
      </div>

      {list.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {list.map((p, idx) => (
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
                onChange={(e) => handleItemChange(idx, "amount", e.target.value)}
                onWheel={(e) => e.target.blur()}
                style={{ fontSize: 12, padding: "6px 8px" }}
              />
              <input
                type="date"
                value={p.date || dayjs().format("YYYY-MM-DD")}
                onChange={(e) => handleItemChange(idx, "date", e.target.value)}
                style={{ fontSize: 12, padding: "6px 8px" }}
              />
              <input
                type="text"
                placeholder="Payment note (e.g. 2nd installment via UPI, Cheque #1234)"
                value={p.note || ""}
                onChange={(e) => handleItemChange(idx, "note", e.target.value)}
                style={{ fontSize: 12, padding: "6px 8px" }}
              />
              <button
                type="button"
                className="btn"
                style={{ color: "var(--red)", padding: "5px 8px", fontSize: 12 }}
                onClick={() => handleRemove(idx)}
                title="Remove payment"
              >
                ✕
              </button>
            </div>
          ))}
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 18,
              fontSize: 12.5,
              paddingTop: 4,
            }}
          >
            <span style={{ color: "var(--green)" }}>
              Total Received: <b>₹{totalPaid.toLocaleString("en-IN")}</b>
            </span>
            <span style={{ color: balanceDue > 0 ? "var(--red)" : "var(--green)" }}>
              Balance Due: <b>₹{balanceDue.toLocaleString("en-IN")}</b>
            </span>
          </div>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: "#64748b", padding: "6px 0" }}>
          No additional payments recorded yet. Click <b>"＋ Add Payment Received"</b> when the customer pays another installment.
        </div>
      )}
    </div>
  );
}
