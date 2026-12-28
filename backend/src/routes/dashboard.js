import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  Employee,
  Attendance,
  Payroll,
  Payment,
  Invoice,
  Customer,
  Supplier,
  SalesOrder,
  Quotation,
  Task,
  Admin,
} from "../models/index.js";

const router = Router();

function isFullySettledOrPaid(statusStr) {
  const s = (statusStr || "").toLowerCase().trim();
  if (!s || s === "unpaid" || s === "due" || s === "draft" || s === "overdue" || s === "cancelled") return false;
  if (s.includes("part")) return false;
  return s === "paid" || s === "settle" || s === "settled";
}

function isPartiallyPaid(statusStr) {
  const s = (statusStr || "").toLowerCase().trim();
  return s.includes("part");
}

/**
 * GET /api/dashboard
 * Returns dynamic stats and live analytics for Dashboard and Admin Panel
 */
router.get("/api/dashboard", requireAuth, async (req, res, next) => {
  try {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    const startOfThisMonth = new Date(currentYear, currentMonth, 1);
    const startOfNextMonth = new Date(currentYear, currentMonth + 1, 1);
    const startOfLastMonth = new Date(currentYear, currentMonth - 1, 1);

    const startOfToday = new Date(currentYear, currentMonth, now.getDate(), 0, 0, 0);
    const endOfToday = new Date(currentYear, currentMonth, now.getDate(), 23, 59, 59, 999);

    // Fetch all core datasets in parallel
    const [
      allOrders,
      allInvoices,
      allQuotations,
      allTasks,
      allEmployees,
      allCustomers,
      allSuppliers,
      allAdmins,
      todayAttendance,
      monthPayrolls,
      recentPayments,
    ] = await Promise.all([
      SalesOrder.find().sort({ createdAt: -1 }),
      Invoice.find().sort({ createdAt: -1 }),
      Quotation.find().sort({ createdAt: -1 }),
      Task.find().sort({ createdAt: -1 }),
      Employee.find(),
      Customer.find(),
      Supplier.find(),
      Admin.find().sort({ createdAt: -1 }),
      Attendance.find({ date: { $gte: startOfToday, $lte: endOfToday } }),
      Payroll.find(),
      Payment.find().sort({ createdAt: -1 }).limit(5),
    ]);

    // 1. Sales & Revenue calculations (exclude cancelled orders & cancelled invoices)
    const activeNonCancelledOrders = allOrders.filter(
      (o) => (o.status || "").toLowerCase() !== "cancelled"
    );
    const activeNonCancelledInvoices = allInvoices.filter(
      (i) => (i.status || i.paymentStatus || "").toLowerCase() !== "cancelled"
    );

    let salesThisMonth = 0;
    let salesLastMonth = 0;

    for (const order of activeNonCancelledOrders) {
      const d = order.orderDate ? new Date(order.orderDate) : order.createdAt ? new Date(order.createdAt) : null;
      const amt = Number(order.totalAmount || 0);
      if (d) {
        if (d >= startOfThisMonth && d < startOfNextMonth) {
          salesThisMonth += amt;
        } else if (d >= startOfLastMonth && d < startOfThisMonth) {
          salesLastMonth += amt;
        }
      }
    }

    if (salesThisMonth === 0) {
      for (const inv of activeNonCancelledInvoices) {
        const d = inv.invoiceDate ? new Date(inv.invoiceDate) : inv.createdAt ? new Date(inv.createdAt) : null;
        const amt = Number(inv.totalAmount || inv.grandTotal || 0);
        if (d) {
          if (d >= startOfThisMonth && d < startOfNextMonth) {
            salesThisMonth += amt;
          } else if (d >= startOfLastMonth && d < startOfThisMonth) {
            salesLastMonth += amt;
          }
        }
      }
    }

    if (salesThisMonth === 0) {
      salesThisMonth =
        activeNonCancelledOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0) ||
        activeNonCancelledInvoices.reduce((sum, i) => sum + Number(i.totalAmount || i.grandTotal || 0), 0) ||
        0;
    }

    let salesGrowth = 0;
    if (salesLastMonth > 0) {
      salesGrowth = Math.round(((salesThisMonth - salesLastMonth) / salesLastMonth) * 1000) / 10;
    } else if (salesThisMonth > 0) {
      salesGrowth = 100;
    }

    // 2. Invoices & Receivables
    let totalBilled = 0;
    let totalCollected = 0;
    let dueInvoicesCount = 0;

    for (const inv of allInvoices) {
      const amt = Number(inv.totalAmount || inv.grandTotal || 0);
      const paid = Number(inv.paidAmount || 0);
      const status = (inv.paymentStatus || inv.status || "").toLowerCase().trim();

      totalBilled += amt;
      if (isFullySettledOrPaid(status)) {
        totalCollected += paid > 0 ? paid : amt;
      } else if (isPartiallyPaid(status)) {
        totalCollected += paid;
        dueInvoicesCount += 1;
      } else {
        dueInvoicesCount += 1;
      }
    }
    const outstandingDues = Math.max(0, totalBilled - totalCollected);

    // 3. Orders status counts
    const activeOrders = allOrders.filter((o) => o.status !== "cancelled" && o.status !== "delivered");
    const ordersInProduction = allOrders.filter((o) => o.status === "in-production");
    const installationsPending = allOrders.filter((o) => o.status === "ready" || o.status === "dispatched");

    // 4. Monthly Revenue chart (Last 6 months OR This year)
    const range = (req.query.range || "6months").toLowerCase();
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const rawBars = [];

    if (range === "year" || range === "this year") {
      for (let m = 0; m < 12; m++) {
        const targetDate = new Date(currentYear, m, 1);
        const nextDate = new Date(currentYear, m + 1, 1);
        let mRevenue = 0;
        for (const order of activeNonCancelledOrders) {
          const d = order.orderDate ? new Date(order.orderDate) : order.createdAt ? new Date(order.createdAt) : null;
          if (d && d >= targetDate && d < nextDate) {
            mRevenue += Number(order.totalAmount || 0);
          }
        }
        for (const inv of activeNonCancelledInvoices) {
          const d = inv.invoiceDate ? new Date(inv.invoiceDate) : inv.createdAt ? new Date(inv.createdAt) : null;
          if (d && d >= targetDate && d < nextDate) {
            mRevenue += Number(inv.totalAmount || inv.grandTotal || 0);
          }
        }
        rawBars.push({ label: monthNames[m], amount: mRevenue });
      }
    } else {
      for (let i = 5; i >= 0; i--) {
        const targetDate = new Date(currentYear, currentMonth - i, 1);
        const tMonth = targetDate.getMonth();
        const tYear = targetDate.getFullYear();
        const nextDate = new Date(tYear, tMonth + 1, 1);

        let mRevenue = 0;
        for (const order of activeNonCancelledOrders) {
          const d = order.orderDate ? new Date(order.orderDate) : order.createdAt ? new Date(order.createdAt) : null;
          if (d && d >= targetDate && d < nextDate) {
            mRevenue += Number(order.totalAmount || 0);
          }
        }
        for (const inv of activeNonCancelledInvoices) {
          const d = inv.invoiceDate ? new Date(inv.invoiceDate) : inv.createdAt ? new Date(inv.createdAt) : null;
          if (d && d >= targetDate && d < nextDate) {
            mRevenue += Number(inv.totalAmount || inv.grandTotal || 0);
          }
        }
        rawBars.push({ label: monthNames[tMonth], amount: mRevenue });
      }
    }

    const maxBarAmount = Math.max(1, ...rawBars.map((b) => b.amount));
    const barData = rawBars.map((b) => ({
      label: b.label,
      amount: b.amount,
      h: b.amount > 0 ? Math.min(115, Math.max(24, Math.round((b.amount / maxBarAmount) * 115))) : 8,
    }));

    // 5. Order Pipeline stats (100% dynamic, no hardcoded fallbacks)
    const newEnquiriesCount = allQuotations.filter((q) => q.status === "draft" || !q.status).length;
    const quoteSentCount = allQuotations.filter((q) => q.status === "sent" || q.status === "approved").length;
    const confirmedOrdersCount = allOrders.filter((o) => o.status === "confirmed").length;
    const inProductionCount = ordersInProduction.length;
    const installationCount = installationsPending.length;
    const totalPipelineItems = Math.max(
      1,
      newEnquiriesCount + quoteSentCount + confirmedOrdersCount + inProductionCount + installationCount
    );

    const pipelineData = [
      {
        label: "New enquiries",
        count: newEnquiriesCount,
        pct: Math.round((newEnquiriesCount / totalPipelineItems) * 100),
        color: "#3978f6",
      },
      {
        label: "Quotation sent",
        count: quoteSentCount,
        pct: Math.round((quoteSentCount / totalPipelineItems) * 100),
        color: "#5c8ef4",
      },
      {
        label: "Confirmed",
        count: confirmedOrdersCount,
        pct: Math.round((confirmedOrdersCount / totalPipelineItems) * 100),
        color: "#36a887",
      },
      {
        label: "In production",
        count: inProductionCount,
        pct: Math.round((inProductionCount / totalPipelineItems) * 100),
        color: "#e2a13a",
      },
      {
        label: "Ready / Dispatch",
        count: installationCount,
        pct: Math.round((installationCount / totalPipelineItems) * 100),
        color: "#8b70dc",
      },
    ];

    // 6. Recent Orders
    const recentOrders = allOrders.slice(0, 5).map((o) => ({
      id: o.id || o._id,
      orderNumber: o.orderNumber || "ORD-—",
      customerName:
        o.customerSnapshot?.companyName ||
        o.customerSnapshot?.name ||
        o.customerName ||
        "Client",
      totalAmount: Number(o.totalAmount || 0),
      status: o.status || "confirmed",
      fulfillmentMeasurement: o.fulfillmentMeasurement || "tentative",
      orderDate: o.orderDate || o.createdAt,
    }));

    // 7. Priorities / Tasks
    const priorities = allTasks.slice(0, 5).map((t) => ({
      id: t.id || t._id,
      text: t.title,
      sub: `${t.assignedTo || "Operations"} · ${t.priority ? t.priority.toUpperCase() : "NORMAL"} priority`,
      priority: t.priority || "normal",
      status: t.status || "pending",
      dueDate: t.dueDate,
    }));

    // 8. Admin Panel specific metrics
    const activeAdminsCount = allAdmins.filter((a) => a.status === "active").length;
    const activeEmployeesCount = allEmployees.filter((e) => e.status === "active").length;
    const totalUsersCount = activeAdminsCount + activeEmployeesCount;

    const pendingApprovalsCount =
      allQuotations.filter((q) => q.status === "sent" || q.status === "draft").length +
      allTasks.filter((t => t.status === "pending")).length;

    const todayPresentCount = todayAttendance.filter((a) => a.status === "present").length;
    const totalAttendanceMarked = todayAttendance.length;

    // Monthly payroll
    let monthlyPayrollTotal = 0;
    for (const p of monthPayrolls) {
      monthlyPayrollTotal += Number(p.netPay || p.totalSalary || p.basicSalary || 0);
    }
    if (monthlyPayrollTotal === 0 && allEmployees.length > 0) {
      monthlyPayrollTotal = allEmployees.reduce(
        (sum, e) => sum + Number(e.salary?.basic || e.basicSalary || 28500),
        0
      );
    }

    return res.json({
      ok: true,
      stats: {
        salesThisMonth,
        salesGrowth,
        outstandingDues,
        dueInvoicesCount,
        activeOrdersCount: activeOrders.length || allOrders.length,
        ordersInProductionCount: inProductionCount,
        installationsPendingCount: installationCount,
        totalBilled,
        totalCollected,
        totalCustomers: allCustomers.length,
        totalEmployees: allEmployees.length,
        totalSuppliers: allSuppliers.length,
      },
      barData,
      pipelineData,
      recentOrders,
      priorities,
      admin: {
        activeUsers: totalUsersCount || allAdmins.length,
        activeAdmins: activeAdminsCount || allAdmins.length,
        activeEmployees: activeEmployeesCount || allEmployees.length,
        pendingApprovals: pendingApprovalsCount,
        attendanceToday: {
          present: todayPresentCount,
          total: allEmployees.length || 1,
          marked: totalAttendanceMarked,
        },
        payrollThisMonth: monthlyPayrollTotal,
        adminsList: allAdmins.map((a) => ({
          id: a.id || a._id,
          name: a.name,
          email: a.email,
          role: a.role,
          status: a.status || "active",
          department: a.department || "Administration",
          designation:
            a.designation ||
            (a.role === "superadmin" ? "Super Administrator" : "Operations Admin"),
          createdAt: a.createdAt,
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
