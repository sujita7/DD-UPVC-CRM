import puppeteer from "puppeteer-core";
import PDFDocument from "pdfkit";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function getLogoPath() {
  const candidates = [
    path.resolve(__dirname, "../../../admin/public/ddupvc-logo.jpeg"),
    path.resolve(__dirname, "../../../admin/src/public/ddupvc-logo.jpeg"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function getBrowserExecutablePath() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * Pure-JS PDFKit fallback for environments without Chrome/Edge (e.g. Hostinger shared hosting).
 */
function generatePdfWithPdfKit({
  docTypeLabel = "QUOTATION",
  docNumber = "",
  docDate = "",
  companyTitle = "DD UPVC WINDOWS",
  companyName = "DD UPVC WINDOWS SYSTEM",
  companyAddress = "",
  companyPhone = "",
  companyEmail = "",
  companyGstin = "",
  clientName = "",
  clientAddress = "",
  clientCity = "",
  clientState = "",
  clientPhone = "",
  clientEmail = "",
  clientGst = "",
  specs = {},
  windowItems = [],
  rawMaterials = [],
  windowSubtotal = 0,
  rawMaterialSubtotal = 0,
  grossSubtotal = 0,
  discountPercent = 0,
  discountAmt = 0,
  taxableSubtotal = 0,
  gstPercent = 18,
  taxAmount = 0,
  grandTotal = 0,
  bank = {},
  termsList = [],
}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 36 });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const fmtRs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
    const pageW = doc.page.width - 72;
    const leftX = 36;

    const ensureSpace = (needed = 60) => {
      if (doc.y + needed > doc.page.height - 40) {
        doc.addPage();
      }
    };

    // Header Banner
    const logoPath = getLogoPath();
    const headerTop = doc.y;
    doc.rect(leftX, headerTop, pageW, 68).fill("#103567");
    if (logoPath) {
      try {
        doc.image(logoPath, leftX + 10, headerTop + 9, { width: 50, height: 50, fit: [50, 50] });
      } catch {}
    }
    const textX = logoPath ? leftX + 70 : leftX + 14;
    doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(15).text(String(companyName || companyTitle).replace(/\n/g, " "), textX, headerTop + 10, { width: pageW - 210 });
    doc.font("Helvetica").fontSize(8.5).fillColor("#cbd5e1").text("Authorised fabricator of Prominance uPVC Windows & Door Systems", textX, headerTop + 28, { width: pageW - 210 });
    const contactLine = [companyAddress, companyPhone ? `Ph: ${companyPhone}` : "", companyEmail].filter(Boolean).join(" | ");
    if (contactLine) {
      doc.fontSize(7.5).fillColor("#e2e8f0").text(contactLine, textX, headerTop + 41, { width: pageW - 210 });
    }

    // Document Badge (Right)
    doc.fillColor("#38bdf8").font("Helvetica-Bold").fontSize(12).text(docTypeLabel, leftX + pageW - 140, headerTop + 12, { width: 130, align: "right" });
    doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(9.5).text(`No: ${docNumber}`, leftX + pageW - 140, headerTop + 29, { width: 130, align: "right" });
    doc.font("Helvetica").fontSize(8.5).text(`Date: ${docDate}`, leftX + pageW - 140, headerTop + 43, { width: 130, align: "right" });

    doc.y = headerTop + 78;

    // Client & Company Meta Box
    const metaY = doc.y;
    const halfW = (pageW - 10) / 2;
    doc.rect(leftX, metaY, halfW, 74).strokeColor("#cbd5e1").lineWidth(0.8).stroke();
    doc.rect(leftX + halfW + 10, metaY, halfW, 74).strokeColor("#cbd5e1").lineWidth(0.8).stroke();

    doc.fillColor("#103567").font("Helvetica-Bold").fontSize(8.5).text("BILL TO / CLIENT", leftX + 8, metaY + 6);
    doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(9.5).text(clientName || "Valued Client", leftX + 8, metaY + 18, { width: halfW - 16 });
    const clientAddr = [clientAddress, clientCity, clientState].filter(Boolean).join(", ");
    doc.font("Helvetica").fontSize(8).fillColor("#475569").text(
      [clientAddr, clientPhone ? `Ph: ${clientPhone}` : "", clientEmail, clientGst ? `GSTIN: ${clientGst}` : ""].filter(Boolean).join("\n"),
      leftX + 8,
      metaY + 31,
      { width: halfW - 16 }
    );

    const rightX = leftX + halfW + 18;
    doc.fillColor("#103567").font("Helvetica-Bold").fontSize(8.5).text("SPECIFICATIONS & TAX INFO", rightX, metaY + 6);
    doc.font("Helvetica").fontSize(8).fillColor("#334155").text(
      [
        companyGstin ? `Company GSTIN: ${companyGstin}` : "",
        specs.series ? `Profile Series: ${specs.series}` : "",
        specs.glass ? `Glass: ${specs.glass}` : "",
        specs.sash ? `Sash: ${specs.sash}` : "",
        specs.mesh ? `Mesh: ${specs.mesh}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      rightX,
      metaY + 19,
      { width: halfW - 16 }
    );

    doc.y = metaY + 84;

    // Helper for simple table rows
    const drawTable = (title, cols, rows) => {
      ensureSpace(60);
      doc.fillColor("#103567").font("Helvetica-Bold").fontSize(9.5).text(title, leftX, doc.y);
      doc.moveDown(0.3);

      const drawHeader = () => {
        const y = doc.y;
        doc.rect(leftX, y, pageW, 18).fill("#f1f5f9");
        let cx = leftX;
        cols.forEach((c) => {
          doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(7.5).text(c.label, cx + 4, y + 5, {
            width: c.w - 8,
            align: c.align || "left",
          });
          cx += c.w;
        });
        doc.y = y + 18;
      };

      drawHeader();

      rows.forEach((r) => {
        ensureSpace(22);
        if (doc.y === 36) drawHeader();
        const y = doc.y;
        let cx = leftX;
        cols.forEach((c, idx) => {
          doc.fillColor("#1e293b").font("Helvetica").fontSize(7.5).text(String(r[idx] ?? ""), cx + 4, y + 4, {
            width: c.w - 8,
            align: c.align || "left",
          });
          cx += c.w;
        });
        doc.moveTo(leftX, y + 18).lineTo(leftX + pageW, y + 18).strokeColor("#e2e8f0").lineWidth(0.5).stroke();
        doc.y = y + 18;
      });
      doc.moveDown(0.5);
    };

    if (windowItems.length > 0) {
      drawTable(
        "WINDOW & DOOR MEASUREMENT SCHEDULE",
        [
          { label: "#", w: 24, align: "center" },
          { label: "Design / Description", w: 175 },
          { label: "W (mm)", w: 50, align: "right" },
          { label: "H (mm)", w: 50, align: "right" },
          { label: "Sq.Ft", w: 48, align: "right" },
          { label: "Qty", w: 34, align: "center" },
          { label: "Rate", w: 62, align: "right" },
          { label: "Amount", w: 80, align: "right" },
        ],
        windowItems.map((it, idx) => {
          const sq = Number(it.sqFt || it.area || (it.width && it.height ? (it.width * it.height) / 90900 : 0));
          const qty = Number(it.quantity) || 1;
          const amt = Math.round(Number(it.amount || it.total || qty * Number(it.unitPrice || it.rate || 0)) || 0);
          const rate = Number(it.rate || it.unitPrice || (sq > 0 ? Math.round(amt / (sq * qty)) : 0));
          return [
            idx + 1,
            it.windowType || it.description || "Window Unit",
            it.width || "-",
            it.height || "-",
            sq.toFixed(2),
            qty,
            fmtRs(rate),
            fmtRs(amt),
          ];
        })
      );
    }

    if (rawMaterials.length > 0) {
      drawTable(
        "RAW MATERIALS & PROFILES",
        [
          { label: "#", w: 28, align: "center" },
          { label: "Material / Profile Description", w: 245 },
          { label: "Meter / SqFt", w: 70, align: "right" },
          { label: "Qty", w: 40, align: "center" },
          { label: "Rate", w: 65, align: "right" },
          { label: "Amount", w: 75, align: "right" },
        ],
        rawMaterials.map((rm, idx) => {
          const mVal = Number(rm.meter || rm.sqFt || 0);
          const qty = Number(rm.quantity) || 1;
          const rate = Number(rm.rate || rm.unitPrice || 0);
          const amt = Math.round(Number(rm.total || qty * rate) || 0);
          return [idx + 1, rm.description || "Material", mVal > 0 ? mVal.toFixed(2) : "-", qty, fmtRs(rate), fmtRs(amt)];
        })
      );
    }

    // Bank & Summary Row
    ensureSpace(120);
    const sumY = doc.y + 4;
    const bankW = pageW - 220;
    const totX = leftX + bankW + 12;
    const totW = 208;

    if (bank && (bank.bankName || bank.accountNumber)) {
      doc.rect(leftX, sumY, bankW, 86).strokeColor("#cbd5e1").lineWidth(0.8).stroke();
      doc.fillColor("#103567").font("Helvetica-Bold").fontSize(8.5).text("BANK DETAILS FOR PAYMENT", leftX + 8, sumY + 6);
      doc.fillColor("#334155").font("Helvetica").fontSize(8).text(
        [
          bank.accountHolder ? `A/C Holder: ${bank.accountHolder}` : "",
          bank.bankName ? `Bank: ${bank.bankName}` : "",
          bank.accountNumber ? `A/C No: ${bank.accountNumber}` : "",
          bank.ifscCode ? `IFSC: ${bank.ifscCode}` : "",
          bank.branch ? `Branch: ${bank.branch}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        leftX + 8,
        sumY + 20,
        { width: bankW - 16 }
      );
    }

    const summaryLines = [
      ["Subtotal", fmtRs(grossSubtotal)],
      ...(discountAmt > 0 ? [[`Discount (${discountPercent}%)`, `- ${fmtRs(discountAmt)}`]] : []),
      ["Taxable Subtotal", fmtRs(taxableSubtotal)],
      [`GST (${gstPercent}%)`, fmtRs(taxAmount)],
    ];

    let sy = sumY;
    summaryLines.forEach(([lbl, val]) => {
      doc.fillColor("#475569").font("Helvetica").fontSize(8.5).text(lbl, totX, sy, { width: 115 });
      doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(8.5).text(val, totX + 115, sy, { width: totW - 115, align: "right" });
      sy += 15;
    });

    doc.rect(totX, sy + 2, totW, 22).fill("#103567");
    doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(9.5).text("Grand Total", totX + 8, sy + 7, { width: 95 });
    doc.text(fmtRs(grandTotal), totX + 100, sy + 7, { width: totW - 108, align: "right" });

    doc.y = Math.max(sumY + 96, sy + 32);

    if (termsList.length > 0) {
      ensureSpace(60);
      doc.fillColor("#103567").font("Helvetica-Bold").fontSize(8.5).text("TERMS & CONDITIONS:", leftX, doc.y);
      doc.moveDown(0.2);
      termsList.forEach((t, idx) => {
        ensureSpace(16);
        doc.fillColor("#475569").font("Helvetica").fontSize(7.5).text(`${idx + 1}. ${t}`, leftX, doc.y, { width: pageW });
      });
    }

    ensureSpace(45);
    const sigY = doc.y + 24;
    doc.fillColor("#334155").font("Helvetica-Bold").fontSize(8.5).text("Customer Signature", leftX, sigY);
    doc.text(`For ${companyName}`, leftX + pageW - 200, sigY, { width: 200, align: "right" });

    doc.end();
  });
}

/**
 * Generates an A4 PDF Buffer matching the exact ProformaInvoiceTemplate print layout.
 */
export async function generateDocumentPdfBuffer({
  docTypeLabel = "QUOTATION",
  docNumber = "",
  docDate = "",
  companyTitle = "DD UPVC\nWINDOWS",
  companyName = "DD UPVC WINDOWS SYSTEM",
  companyAddress = "",
  companyPhone = "",
  companyEmail = "",
  companyGstin = "",
  clientName = "",
  clientAddress = "",
  clientCity = "",
  clientState = "",
  clientPhone = "",
  clientEmail = "",
  clientGst = "",
  specs = {},
  windowItems = [],
  rawMaterials = [],
  windowSubtotal = 0,
  rawMaterialSubtotal = 0,
  grossSubtotal = 0,
  discountPercent = 0,
  discountAmt = 0,
  taxableSubtotal = 0,
  gstPercent = 18,
  taxAmount = 0,
  grandTotal = 0,
  bank = {},
  termsList = [],
}) {
  const params = {
    docTypeLabel,
    docNumber,
    docDate,
    companyTitle,
    companyName,
    companyAddress,
    companyPhone,
    companyEmail,
    companyGstin,
    clientName,
    clientAddress,
    clientCity,
    clientState,
    clientPhone,
    clientEmail,
    clientGst,
    specs,
    windowItems,
    rawMaterials,
    windowSubtotal,
    rawMaterialSubtotal,
    grossSubtotal,
    discountPercent,
    discountAmt,
    taxableSubtotal,
    gstPercent,
    taxAmount,
    grandTotal,
    bank,
    termsList,
  };

  const executablePath = getBrowserExecutablePath();
  if (!executablePath) {
    return await generatePdfWithPdfKit(params);
  }

  const totalSqFt = windowItems.reduce((acc, it) => {
    const s = Number(it.sqFt || it.area || (it.width && it.height ? (it.width * it.height) / 90900 : 0));
    return acc + s * (Number(it.quantity) || 1);
  }, 0);
  const perSqFtRate = totalSqFt > 0 ? Math.round(windowSubtotal / totalSqFt) : 690;

  const esc = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const windowRowsHtml = windowItems
    .map((it, idx) => {
      const sq = Number(it.sqFt || it.area || (it.width && it.height ? (it.width * it.height) / 90900 : 0));
      const qty = Number(it.quantity) || 1;
      const amt = Math.round(Number(it.amount || it.total || qty * Number(it.unitPrice || it.rate || 0)) || 0);
      const rate = Number(it.rate || it.unitPrice || (sq > 0 ? Math.round(amt / (sq * qty)) : 0));
      const rowTotalSq = (sq * qty).toFixed(2);
      const isLast = idx === windowItems.length - 1;
      return `
        <tr>
          <td>${idx + 1}</td>
          <td style="text-align: left; font-weight: 500;">${esc(it.windowType || it.description || "Window Unit")}</td>
          <td>${esc(it.width || "—")}</td>
          <td>${esc(it.height || "—")}</td>
          <td>${sq.toFixed(2)}</td>
          <td>${qty}</td>
          <td class="highlight-col">${rowTotalSq}</td>
          <td>₹${rate.toLocaleString("en-IN")}</td>
          ${isLast ? `<td rowspan="${windowItems.length}" style="font-weight: 700; color: #103567; vertical-align: middle;">₹${Math.round(windowSubtotal).toLocaleString("en-IN")}</td>` : ""}
        </tr>
      `;
    })
    .join("");

  const rawRowsHtml = rawMaterials
    .map((rm, idx) => {
      const mVal = Number(rm.meter || rm.sqFt || 0);
      const qty = Number(rm.quantity) || 1;
      const rate = Number(rm.rate || rm.unitPrice || 0);
      const amt = Math.round(Number(rm.total || qty * rate) || 0);
      return `
        <tr>
          <td>${idx + 1}</td>
          <td style="text-align: left; font-weight: 500;">${esc(rm.description || "Material")}</td>
          <td>${mVal > 0 ? mVal.toFixed(2) : "—"}</td>
          <td>${qty}</td>
          <td>₹${rate.toLocaleString("en-IN")}</td>
          <td style="font-weight: 700;">₹${amt.toLocaleString("en-IN")}</td>
        </tr>
      `;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Roboto, Arial, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .ddupvc-print-page {
      width: 100%;
      background: #fff;
      font-size: 11px;
      line-height: 1.4;
    }
    .ddupvc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #103567;
      padding-bottom: 12px;
      margin-bottom: 12px;
    }
    .ddupvc-brand { display: flex; gap: 12px; align-items: flex-start; max-width: 55%; }
    .ddupvc-logo-box {
      width: 48px; height: 48px; background: #103567; border-radius: 4px;
      padding: 5px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;
    }
    .ddupvc-logo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; width: 100%; height: 100%; }
    .ddupvc-logo-grid span { background: #38bdf8; border-radius: 1px; }
    .ddupvc-company-title { margin: 0; font-size: 18px; font-weight: 800; color: #103567; line-height: 1.1; white-space: pre-line; }
    .ddupvc-company-name { margin: 2px 0; font-size: 11px; font-weight: 700; color: #103567; }
    .ddupvc-company-info p { margin: 1px 0; font-size: 10.5px; color: #475569; }
    .ddupvc-title-center { text-align: center; padding-top: 4px; }
    .ddupvc-title-center h2 { margin: 0; font-size: 16px; font-weight: 800; color: #103567; text-transform: uppercase; letter-spacing: 0.5px; }
    .ddupvc-meta-right { text-align: right; min-width: 150px; }
    .ddupvc-gstin-label { font-size: 10px; font-weight: 800; color: #103567; }
    .ddupvc-gstin-val { font-size: 12px; font-weight: 700; color: #0f172a; }
    .ddupvc-meta-row { font-size: 11px; margin-top: 4px; }
    .meta-lbl { color: #64748b; margin-right: 4px; }
    .meta-val { font-weight: 700; color: #0f172a; }
    .ddupvc-bill-box {
      background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 4px;
      padding: 8px 12px; margin-bottom: 10px; display: flex; justify-content: space-between;
    }
    .bill-label { font-size: 10px; font-weight: 800; color: #103567; text-transform: uppercase; }
    .bill-name { font-size: 13px; font-weight: 700; color: #0f172a; margin: 2px 0; }
    .bill-addr { font-size: 10.5px; color: #475569; }
    .ddupvc-spec-banner {
      display: flex; flex-wrap: wrap; gap: 14px; background: #e0f2fe; border: 1px solid #bae6fd;
      border-radius: 4px; padding: 6px 12px; margin-bottom: 12px; font-size: 10px;
    }
    .spec-tag { font-weight: 800; color: #103567; }
    .spec-val { font-weight: 700; color: #0f172a; }
    .ddupvc-section-title { font-size: 11px; font-weight: 800; color: #103567; text-transform: uppercase; margin: 8px 0 6px; }
    .ddupvc-table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 10px; }
    .ddupvc-table th {
      background: #103567; color: #ffffff; padding: 6px 6px; text-align: center;
      font-weight: 700; border: 1px solid #103567;
    }
    .ddupvc-table td { padding: 5px 6px; border: 1px solid #cbd5e1; text-align: center; }
    .ddupvc-table .highlight-col { background: #eff6ff; font-weight: 700; color: #103567; }
    .ddupvc-table tfoot td { background: #f1f5f9; font-weight: 700; color: #0f172a; }
    .ddupvc-bottom-grid { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; margin-top: 10px; }
    .ddupvc-bank-box { width: 48%; border: 1.5px solid #103567; border-radius: 4px; overflow: hidden; }
    .bank-hdr { background: #103567; color: #fff; font-weight: 700; font-size: 10.5px; padding: 4px 10px; text-align: center; }
    .bank-body { padding: 8px 10px; font-size: 10px; line-height: 1.55; }
    .bank-body p { margin: 2px 0; }
    .bank-lbl { display: inline-block; width: 92px; color: #64748b; font-weight: 600; }
    .ddupvc-totals-box { width: 46%; }
    .ddupvc-totals-table { width: 100%; border-collapse: collapse; font-size: 11px; }
    .ddupvc-totals-table td { border-bottom: 1px solid #e2e8f0; padding: 4px 8px; }
    .ddupvc-terms-box { margin-top: 14px; border-top: 1px solid #cbd5e1; padding-top: 8px; }
    .terms-title { font-size: 10px; font-weight: 800; color: #103567; margin-bottom: 4px; }
    .terms-list { margin: 0; padding-left: 14px; font-size: 9.5px; color: #475569; line-height: 1.45; }
    .ddupvc-footer-sig { display: flex; justify-content: space-between; margin-top: 26px; font-size: 10.5px; font-weight: 700; color: #103567; }
  </style>
</head>
<body>
  <div class="ddupvc-print-page">
    <div class="ddupvc-header">
      <div class="ddupvc-brand">
        <div class="ddupvc-logo-box">
          <div class="ddupvc-logo-grid"><span></span><span></span><span></span><span></span></div>
        </div>
        <div class="ddupvc-company-info">
          <h1 class="ddupvc-company-title">${esc(companyTitle)}</h1>
          <p class="ddupvc-company-name">${esc(companyName)}</p>
          <p>${esc(companyAddress)}</p>
          <p>Phone: ${esc(companyPhone)}</p>
          ${companyEmail ? `<p>${esc(companyEmail)}</p>` : ""}
        </div>
      </div>
      <div class="ddupvc-title-center">
        <h2>${esc(docTypeLabel)}</h2>
      </div>
      <div class="ddupvc-meta-right">
        <div class="ddupvc-gstin-label">GSTIN NO.</div>
        <div class="ddupvc-gstin-val">${esc(companyGstin)}</div>
        <div class="ddupvc-meta-row" style="margin-top: 10px;"><span class="meta-lbl">Date:-</span><span class="meta-val">${esc(docDate)}</span></div>
        <div class="ddupvc-meta-row"><span class="meta-lbl">No:-</span><span class="meta-val">${esc(docNumber)}</span></div>
      </div>
    </div>

    <div class="ddupvc-bill-box">
      <div>
        <div class="bill-label">BILL TO:</div>
        <div class="bill-name">${esc(clientName || "Valued Client")}</div>
        <div class="bill-addr">${esc([clientAddress, clientCity, clientState].filter(Boolean).join(", "))}</div>
        ${clientPhone || clientEmail ? `<div class="bill-addr">${esc([clientPhone ? `Ph: ${clientPhone}` : "", clientEmail ? `Email: ${clientEmail}` : ""].filter(Boolean).join(" | "))}</div>` : ""}
        ${clientGst ? `<div class="bill-addr"><b>GSTIN:</b> ${esc(clientGst)}</div>` : ""}
      </div>
    </div>

    <div class="ddupvc-spec-banner">
      <div><span class="spec-tag">WINDOW SERIES =&gt;</span> <span class="spec-val">${esc(specs.series || "INVENTA")}</span></div>
      <div><span class="spec-tag">GLASS =&gt;</span> <span class="spec-val">${esc(specs.glass || "10 MM CLEAR TUFF GLASS")}</span></div>
      <div><span class="spec-tag">SASH =&gt;</span> <span class="spec-val">${esc(specs.sash || "79MM SLIDING SASH")}</span></div>
      <div><span class="spec-tag">MESH =&gt;</span> <span class="spec-val">${esc(specs.mesh || "SS MESH 304G NATURAL")}</span></div>
    </div>

    ${
      windowItems.length > 0
        ? `
      <div class="ddupvc-section-title">1. Window &amp; Door Specifications</div>
      <table class="ddupvc-table">
        <thead>
          <tr>
            <th>S.No</th><th>Window Type / Description</th><th>Width (mm)</th><th>Height (mm)</th>
            <th>Sq.Ft/Unit</th><th>Qty</th><th>Total Sq.Ft</th><th>Rate/Sq.Ft</th><th>Total Amount</th>
          </tr>
        </thead>
        <tbody>${windowRowsHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="6" style="text-align: right;">Total Area / Windows Subtotal:</td>
            <td class="highlight-col">${totalSqFt.toFixed(2)} Sq.Ft</td>
            <td>Avg ₹${perSqFtRate.toLocaleString("en-IN")}</td>
            <td style="color: #103567;">₹${Math.round(windowSubtotal).toLocaleString("en-IN")}</td>
          </tr>
        </tfoot>
      </table>
    `
        : ""
    }

    ${
      rawMaterials.length > 0
        ? `
      <div class="ddupvc-section-title">2. Raw Materials &amp; Accessories</div>
      <table class="ddupvc-table">
        <thead>
          <tr><th>S.No</th><th>Material Description</th><th>Meter / Sq.Ft</th><th>Qty</th><th>Rate</th><th>Total Amount</th></tr>
        </thead>
        <tbody>${rawRowsHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="5" style="text-align: right;">Raw Materials Subtotal:</td>
            <td style="color: #103567;">₹${Math.round(rawMaterialSubtotal).toLocaleString("en-IN")}</td>
          </tr>
        </tfoot>
      </table>
    `
        : ""
    }

    <div class="ddupvc-bottom-grid">
      <div class="ddupvc-bank-box">
        <div class="bank-hdr">BANK DETAILS</div>
        <div class="bank-body">
          <p><span class="bank-lbl">BANK NAME:</span><b>${esc(bank.bankName || "STATE BANK OF INDIA")}</b></p>
          <p><span class="bank-lbl">A/C HOLDER:</span><b>${esc(bank.accountHolder || "DD UPVC WINDOW SYSTEMS")}</b></p>
          <p><span class="bank-lbl">ACCOUNT NO:-</span><b>${esc(bank.accountNumber || "44250720832")}</b></p>
          <p><span class="bank-lbl">IFSC CODE :-</span><b>${esc(bank.ifscCode || "SBIN0061553")}</b></p>
          <p><span class="bank-lbl">BRANCH :-</span><b>${esc(bank.branch || "Medical College Shahdol")}</b></p>
        </div>
      </div>

      <div class="ddupvc-totals-box">
        <table class="ddupvc-totals-table">
          <tbody>
            <tr><td style="color: #64748b;">Windows Subtotal:</td><td style="text-align: right; font-weight: 600;">₹ ${Math.round(windowSubtotal).toLocaleString("en-IN")}</td></tr>
            ${rawMaterialSubtotal > 0 ? `<tr><td style="color: #64748b;">Raw Materials:</td><td style="text-align: right; font-weight: 600;">₹ ${Math.round(rawMaterialSubtotal).toLocaleString("en-IN")}</td></tr>` : ""}
            ${discountAmt > 0 ? `<tr><td style="color: #dc2626;">Discount (${discountPercent}%):</td><td style="text-align: right; font-weight: 600; color: #dc2626;">- ₹ ${Math.round(discountAmt).toLocaleString("en-IN")}</td></tr>` : ""}
            <tr><td style="color: #64748b;">Taxable Subtotal:</td><td style="text-align: right; font-weight: 600;">₹ ${Math.round(taxableSubtotal).toLocaleString("en-IN")}</td></tr>
            <tr><td style="color: #64748b;">GST (${gstPercent}%):</td><td style="text-align: right; font-weight: 600;">₹ ${Math.round(taxAmount).toLocaleString("en-IN")}</td></tr>
            <tr>
              <td style="padding: 8px 10px; background: #103567; color: #fff; font-weight: 700;">Grand Total</td>
              <td style="padding: 8px 10px; text-align: right; background: #103567; color: #fff; font-weight: 800; font-size: 14px;">₹ ${Math.round(grandTotal).toLocaleString("en-IN")}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    ${
      termsList.length > 0
        ? `
      <div class="ddupvc-terms-box">
        <div class="terms-title">TERMS &amp; CONDITIONS:</div>
        <ol class="terms-list">${termsList.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>
      </div>
    `
        : ""
    }

    <div class="ddupvc-footer-sig">
      <div>Customer Signature</div>
      <div>For ${esc(companyName)}</div>
    </div>
  </div>
</body>
</html>`;

  const userDataDir = path.join(os.tmpdir(), `crm-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const browser = await puppeteer.launch({
      executablePath,
      headless: true,
      userDataDir,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu"],
    });
    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: "networkidle0" });
      const pdfUint8 = await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "10mm", right: "10mm", bottom: "10mm", left: "10mm" },
      });
      return Buffer.from(pdfUint8);
    } finally {
      await browser.close();
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    }
  } catch (err) {
    console.warn("⚠️ Puppeteer PDF generation failed, falling back to PDFKit:", err.message);
    return await generatePdfWithPdfKit(params);
  }
}
