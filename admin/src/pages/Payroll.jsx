import React, { useState, useEffect } from "react";
import { App } from "antd";
import dayjs from "dayjs";
import {
  payrollAPI,
  employeeAPI,
  attendanceAPI,
  holidayAPI,
  advancePaymentAPI,
} from "../services/api";
import { downloadExcelCsv } from "../utils/exportCsv";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function PayrollContent() {
  const { message } = App.useApp();
  const currentYear = dayjs().year();
  const currentMonth = dayjs().month() + 1; // 1-12

  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [payrolls, setPayrolls] = useState([]);
  const [markPaidModal, setMarkPaidModal] = useState(null);
  const [loading, setLoading] = useState(false);
  const [calculating, setCalculating] = useState(false);

  const [monthSummary, setMonthSummary] = useState({
    daysInMonth: 30,
    sundaysCount: 4,
    holidayCount: 0,
    workingDays: 26,
  });

  // Email template state
  const [salaryEmailToggle, setSalaryEmailToggle] = useState(true);
  const [emailSubject, setEmailSubject] = useState(
    "Salary payment confirmation",
  );
  const [notificationMsg, setNotificationMsg] = useState(
    "Hello {{employee_name}}, your salary of {{salary_amount}} for {{salary_month}} has been marked as paid. Please contact accounts if you have any questions.",
  );
  const [selectedNotifyIds, setSelectedNotifyIds] = useState([]);
  const [empDropdownOpen, setEmpDropdownOpen] = useState(false);
  const [sendingNotifications, setSendingNotifications] = useState(false);

  const getMonthWorkingInfo = (yr, mo, holidaysList) => {
    const daysInMonth = dayjs(new Date(yr, mo - 1, 1)).daysInMonth();
    let sundaysCount = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      if (dayjs(new Date(yr, mo - 1, d)).day() === 0) {
        sundaysCount++;
      }
    }
    let holidayCount = 0;
    const holidayDatesSeen = new Set();
    holidaysList.forEach((h) => {
      const hDate = dayjs(h.date);
      if (hDate.year() === yr && hDate.month() + 1 === mo) {
        const key = hDate.format("YYYY-MM-DD");
        if (!holidayDatesSeen.has(key)) {
          holidayDatesSeen.add(key);
          if (hDate.day() !== 0) holidayCount++;
        }
      }
    });
    const workingDaysInMonth = Math.max(
      1,
      daysInMonth - sundaysCount - holidayCount,
    );
    return { daysInMonth, sundaysCount, holidayCount, workingDaysInMonth };
  };

  const fetchEmployeesAndAttendance = async (overrideMonth) => {
    const activeMonth =
      overrideMonth !== undefined ? overrideMonth : selectedMonth;
    const isTotalMode = activeMonth === "total";
    setLoading(true);
    try {
      const [empRes, payrollRes, holidayRes, advanceRes] = await Promise.all([
        employeeAPI.list({ limit: 100, status: "active" }),
        isTotalMode
          ? payrollAPI.list({ limit: 1000 })
          : payrollAPI.list({
              month: activeMonth,
              year: selectedYear,
              limit: 100,
            }),
        isTotalMode
          ? holidayAPI.list({ limit: 500 })
          : holidayAPI.list({ month: activeMonth, year: selectedYear }),
        isTotalMode
          ? advancePaymentAPI.list({ limit: 1000 })
          : advancePaymentAPI.list({ month: activeMonth, year: selectedYear }),
      ]);

      const activeEmps =
        empRes.data?.employees || empRes.data?.data?.employees || [];
      const existingPayrolls =
        payrollRes.data?.payrolls || payrollRes.data?.data?.payrolls || [];
      const holidaysList = holidayRes.data?.holidays || [];
      const allAdvances = advanceRes.data?.advances || [];

      // Fetch attendance records (all-time for Total mode, or selected month)
      const attRes = await attendanceAPI.list(
        isTotalMode
          ? {
              startDate: "2020-01-01",
              endDate: dayjs().format("YYYY-MM-DD"),
              limit: 5000,
            }
          : { month: activeMonth, year: selectedYear, limit: 500 },
      );
      const allAttRecords =
        attRes.data?.attendance || attRes.data?.data?.attendance || [];

      const { daysInMonth, sundaysCount, holidayCount, workingDaysInMonth } =
        getMonthWorkingInfo(
          selectedYear,
          isTotalMode ? currentMonth : activeMonth,
          holidaysList,
        );

      setMonthSummary({
        daysInMonth,
        sundaysCount,
        holidayCount,
        workingDays: workingDaysInMonth,
      });

      const holidayDateSet = new Set(
        holidaysList
          .map((h) => {
            if (!h?.date) return "";
            if (
              typeof h.date === "string" &&
              /^\d{4}-\d{2}-\d{2}$/.test(h.date.trim())
            )
              return h.date.trim();
            return dayjs(h.date).format("YYYY-MM-DD");
          })
          .filter(Boolean),
      );

      const todayStr = dayjs().format("YYYY-MM-DD");

      const countOffsAndHolidaysInRange = (startStr, endStr) => {
        if (!startStr || !endStr || startStr > endStr)
          return { weekOffs: 0, holidays: 0 };
        let cur = dayjs(startStr);
        const end = dayjs(endStr);
        let weekOffs = 0;
        let holidays = 0;
        while (!cur.isAfter(end, "day")) {
          const key = cur.format("YYYY-MM-DD");
          if (holidayDateSet.has(key)) holidays++;
          else if (cur.day() === 0) weekOffs++;
          cur = cur.add(1, "day");
        }
        return { weekOffs, holidays };
      };

      // Build rows for each active employee
      const rows = activeEmps.map((emp) => {
        const existingP = existingPayrolls.find(
          (p) =>
            (p.employee?._id || p.employee) === emp._id ||
            p.employeeId === emp.employeeId,
        );

        // Get all attendance records for this employee
        const rawEmpAtt = allAttRecords.filter((a) => {
          const aEmpId = a.employee?._id || a.employee;
          return (
            aEmpId === emp._id ||
            aEmpId === (emp.id || emp._id) ||
            a.employeeId === emp.employeeId
          );
        });

        const getAttDateStr = (a) => {
          if (!a?.date) return "";
          if (
            typeof a.date === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(a.date.trim())
          ) {
            return a.date.trim();
          }
          return dayjs(a.date).format("YYYY-MM-DD");
        };

        // Deduplicate by date — keep the latest record per date
        const attByDate = new Map();
        rawEmpAtt.forEach((a) => {
          const dateKey = getAttDateStr(a);
          if (!dateKey) return;
          const existing = attByDate.get(dateKey);
          if (!existing) {
            attByDate.set(dateKey, a);
          } else {
            // Keep whichever was created/updated later
            const aTime = new Date(a.updatedAt || a.createdAt || 0).getTime();
            const eTime = new Date(
              existing.updatedAt || existing.createdAt || 0,
            ).getTime();
            if (aTime > eTime) attByDate.set(dateKey, a);
          }
        });
        const empAtt = Array.from(attByDate.values());

        const isExplicitUnpaid = (a) => {
          if (a.status === "unpaid-leave") return true;
          if (a.status === "absent") {
            const reasonStr =
              `${a.notes || ""} ${a.leaveDetails?.reason || ""}`.toLowerCase();
            if (reasonStr.includes("unpaid")) return true;
          }
          return false;
        };

        const isOffDay = (a) => {
          const d = getAttDateStr(a);
          if (!d) return false;
          if (holidayDateSet.has(d)) return true;
          return dayjs(d).day() === 0;
        };

        // Count present days (excluding Sundays & Holidays): full present/late = 1, half-day = 0.5
        const fullPresentDays = empAtt.filter(
          (a) => !isOffDay(a) && ["present", "late"].includes(a.status),
        ).length;
        const halfDays = empAtt.filter(
          (a) => !isOffDay(a) && a.status === "half-day",
        ).length;
        const presentDays = fullPresentDays + halfDays * 0.5;

        // Separate explicit unpaid leave days and regular absent days (excluding Sundays & Holidays)
        const explicitUnpaidDays = empAtt.filter(
          (a) => !isOffDay(a) && isExplicitUnpaid(a),
        ).length;
        const regularAbsentDays =
          empAtt.filter(
            (a) =>
              !isOffDay(a) && a.status === "absent" && !isExplicitUnpaid(a),
          ).length +
          halfDays * 0.5;
        const totalAbsentDays = explicitUnpaidDays + regularAbsentDays;

        // Paid leaves taken (excluding Sundays & Holidays)
        const attPaidLeaves = empAtt.filter(
          (a) =>
            !isOffDay(a) &&
            ["paid-leave", "on-leave", "leave"].includes(a.status),
        ).length;
        const effectivePaidLeaves = attPaidLeaves;

        // Overtime hours (includes any overtime logged on working days, Sundays, or Holidays)
        let overtimeHours = 0;
        empAtt.forEach((a) => {
          if (a.overtimeHours) overtimeHours += Number(a.overtimeHours);
        });

        // Monthly salary — use baseSalary (the "Monthly base salary" field from employee form)
        const monthlySalary = Number(
          emp.baseSalary ||
            emp.salary?.basic ||
            emp.salary?.grossSalary ||
            emp.salary?.netSalary ||
            0,
        );

        // 1-Day Salary = Base Salary ÷ (Total Days in Month - Sundays)
        const salaryDivisorDays = Math.max(1, daysInMonth - sundaysCount);
        const oneDaySalary = monthlySalary / salaryDivisorDays;
        // Overtime 1-Hour Salary = 1-Day Salary ÷ 9 hours
        const oneHourSalary = oneDaySalary > 0 ? oneDaySalary / 9 : 0;

        // Absent deduction for display
        const excessAbsentDays = totalAbsentDays;
        const absentDeduction = Math.round(excessAbsentDays * oneDaySalary);

        // Overtime: overtime hours * (1-day salary / 9)
        const overtimeAddition = Math.round(overtimeHours * oneHourSalary);

        const empJoinStr = emp.joinDate
          ? typeof emp.joinDate === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(emp.joinDate.trim())
            ? emp.joinDate.trim()
            : dayjs(emp.joinDate).format("YYYY-MM-DD")
          : "";

        // Advance payment deduction for this employee (only pending / not yet deducted)
        const empAdvances = allAdvances.filter((a) => {
          const aEmpId = a.employee?._id || a.employee?.id || a.employee;
          return aEmpId === emp._id || a.employeeId === emp.employeeId;
        });
        const pendingAdvances = empAdvances.filter(
          (a) => a.status !== "deducted",
        );
        const advanceDeduction = pendingAdvances.reduce(
          (sum, a) => sum + (Number(a.amount) || 0),
          0,
        );

        // In Total (cumulative) mode, compute unpaid earnings from joining/start (or day after latest paymentDate)
        if (isTotalMode) {
          const empPaidPayrolls = existingPayrolls
            .filter(
              (p) =>
                ((p.employee?._id || p.employee) === emp._id ||
                  p.employeeId === emp.employeeId) &&
                p.paymentStatus === "paid",
            )
            .sort((a, b) => {
              const aPeriod =
                Number(a.year || a.payPeriod?.year || 0) * 100 +
                Number(a.month || a.payPeriod?.month || 0);
              const bPeriod =
                Number(b.year || b.payPeriod?.year || 0) * 100 +
                Number(b.month || b.payPeriod?.month || 0);
              if (bPeriod !== aPeriod) return bPeriod - aPeriod;
              return (
                new Date(b.paymentDate || b.updatedAt || 0) -
                new Date(a.paymentDate || a.updatedAt || 0)
              );
            });

          const latestPaid = empPaidPayrolls[0] || null;
          let paidCutOffStr = "";
          if (latestPaid) {
            const pDateStr = latestPaid.paymentDate
              ? dayjs(latestPaid.paymentDate).format("YYYY-MM-DD")
              : "";
            const pMo = Number(
              latestPaid.month || latestPaid.payPeriod?.month || 0,
            );
            const pYr = Number(
              latestPaid.year || latestPaid.payPeriod?.year || 0,
            );
            const monthEndStr =
              pMo && pYr
                ? dayjs(new Date(pYr, pMo, 0)).format("YYYY-MM-DD")
                : "";
            if (pDateStr && monthEndStr) {
              paidCutOffStr = pDateStr < monthEndStr ? pDateStr : monthEndStr;
            } else {
              paidCutOffStr = pDateStr || monthEndStr;
            }
          }
          const unpaidAtt = paidCutOffStr
            ? empAtt.filter((a) => getAttDateStr(a) > paidCutOffStr)
            : empAtt;

          let totalEarned = 0;
          let cumPresentDays = 0;
          let cumHalfDays = 0;
          let cumPaidLeaves = 0;
          let cumWeekOffs = 0;
          let cumHolidays = 0;
          let cumPayableDays = 0;
          let cumUnpaidAbsent = 0;
          let cumOTHours = 0;
          let cumOTAddition = 0;

          const byMonth = new Map();
          unpaidAtt.forEach((a) => {
            const ym = getAttDateStr(a).slice(0, 7);
            if (!byMonth.has(ym)) byMonth.set(ym, []);
            byMonth.get(ym).push(a);
          });

          byMonth.forEach((mAtt, ym) => {
            const [yStr, mStr] = ym.split("-");
            const { daysInMonth: mDaysInMonth, sundaysCount: mSundays } =
              getMonthWorkingInfo(Number(yStr), Number(mStr), holidaysList);
            const mSalaryDays = Math.max(1, mDaysInMonth - mSundays);
            const mOneDay = monthlySalary / mSalaryDays;
            const mOneHour = mOneDay > 0 ? mOneDay / 9 : 0;

            let mStart = `${ym}-01`;
            if (empJoinStr && empJoinStr > mStart) mStart = empJoinStr;
            if (paidCutOffStr) {
              const nextAfterPaid = dayjs(paidCutOffStr)
                .add(1, "day")
                .format("YYYY-MM-DD");
              if (nextAfterPaid > mStart) mStart = nextAfterPaid;
            }
            const mLastDay = `${ym}-${String(mDaysInMonth).padStart(2, "0")}`;
            const mEnd = mLastDay < todayStr ? mLastDay : todayStr;
            const { weekOffs: mWeekOffs, holidays: mHolidays } =
              countOffsAndHolidaysInRange(mStart, mEnd);

            const mFullPresent = mAtt.filter(
              (a) => !isOffDay(a) && ["present", "late"].includes(a.status),
            ).length;
            const mHalf = mAtt.filter(
              (a) => !isOffDay(a) && a.status === "half-day",
            ).length;
            const mPresent = mFullPresent + mHalf * 0.5;
            const mExplicitUnpaid = mAtt.filter(
              (a) => !isOffDay(a) && isExplicitUnpaid(a),
            ).length;
            const mRegAbsent =
              mAtt.filter(
                (a) =>
                  !isOffDay(a) && a.status === "absent" && !isExplicitUnpaid(a),
              ).length +
              mHalf * 0.5;
            const mPaidLeavesAtt = mAtt.filter(
              (a) =>
                !isOffDay(a) &&
                ["paid-leave", "on-leave", "leave"].includes(a.status),
            ).length;

            const mUnpaidAbs = mExplicitUnpaid + mRegAbsent;
            // Formula: { present + holidays + week offs + paid leave + (half day / 2) } * 1 day salary + overtime
            const mPayable = mFullPresent + mHolidays + mPaidLeavesAtt + mHalf / 2;
            const mOT = mAtt.reduce(
              (s, a) => s + (Number(a.overtimeHours) || 0),
              0,
            );
            const mOTAdd = Math.round(mOT * mOneHour);

            totalEarned += Math.round(mPayable * mOneDay + mOT * mOneHour);
            cumPresentDays += mPresent;
            cumHalfDays += mHalf;
            cumPaidLeaves += mPaidLeavesAtt;
            cumWeekOffs += mWeekOffs;
            cumHolidays += mHolidays;
            cumPayableDays += mPayable;
            cumUnpaidAbsent += mUnpaidAbs;
            cumOTHours += mOT;
            cumOTAddition += mOTAdd;
          });

          const cumEstimated =
            latestPaid && unpaidAtt.length === 0
              ? 0
              : Math.max(0, totalEarned - advanceDeduction);
          const cumIsPaid = Boolean(latestPaid && unpaidAtt.length === 0);

          let cumNote = "";
          if (cumIsPaid) {
            const paidAmt = Number(
              latestPaid.netPay || latestPaid.netSalary || 0,
            );
            cumNote = `Paid ₹${paidAmt.toLocaleString("en-IN")} on ${dayjs(latestPaid.paymentDate).format("DD MMM")} · ₹0 payable until next day`;
          } else {
            const parts = [];
            if (paidCutOffStr) {
              parts.push(
                `From ${dayjs(paidCutOffStr).add(1, "day").format("DD MMM")}: ${cumPayableDays}d payable`,
              );
            } else {
              parts.push(`Total unpaid (${cumPayableDays}d payable)`);
            }
            if (cumUnpaidAbsent > 0)
              parts.push(`${cumUnpaidAbsent}d unpaid absent`);
            if (cumOTAddition > 0)
              parts.push(
                `+₹${cumOTAddition.toLocaleString("en-IN")} (${cumOTHours}h OT)`,
              );
            if (advanceDeduction > 0)
              parts.push(
                `−₹${advanceDeduction.toLocaleString("en-IN")} (advance)`,
              );
            cumNote = parts.join(" · ");
          }

          return {
            id: existingP?._id || emp._id,
            payrollId: existingP?._id,
            employeeId: emp._id,
            employeeCode: emp.employeeId || "EMP-001",
            employeeName:
              `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || emp.name,
            email: emp.email || "",
            monthlySalary,
            presentDays: cumPresentDays,
            halfDays: cumHalfDays,
            effectivePaidLeaves: cumPaidLeaves,
            weekOffs: cumWeekOffs,
            holidayCount: cumHolidays,
            totalAbsentDays: cumUnpaidAbsent,
            overtimeHours: cumOTHours,
            oneDaySalary,
            oneHourSalary,
            excessAbsentDays: cumUnpaidAbsent,
            absentDeduction: Math.round(cumUnpaidAbsent * oneDaySalary),
            overtimeAddition: cumOTAddition,
            advanceDeduction,
            empAdvances,
            estimatedSalary: cumEstimated,
            breakdownNote: cumNote,
            status: cumIsPaid ? "paid" : "pending",
            isPaid: cumIsPaid,
          };
        }

        // Single month mode — count exact week-offs & holidays in active month window [max(monthStart, joinDate) .. min(monthEnd, today)]
        const moStr = `${selectedYear}-${String(activeMonth).padStart(2, "0")}`;
        let moStartStr = `${moStr}-01`;
        if (empJoinStr && empJoinStr > moStartStr) moStartStr = empJoinStr;
        const moLastDayStr = `${moStr}-${String(daysInMonth).padStart(2, "0")}`;
        const moEndStr = moLastDayStr < todayStr ? moLastDayStr : todayStr;
        const { weekOffs: empMonthWeekOffs, holidays: empMonthHolidays } =
          empAtt.length > 0
            ? countOffsAndHolidaysInRange(moStartStr, moEndStr)
            : { weekOffs: 0, holidays: 0 };

        // Estimated salary payable till today (single month mode):
        // If already marked paid on paymentDate, check if there is new attendance AFTER paymentDate.
        // If yes, calculate only from attendance after paymentDate (restarts from day 1 after payment).
        let isPaid = existingP?.paymentStatus === "paid";
        let estimatedSalary = 0;
        let breakdownNote = "";

        if (isPaid && existingP?.paymentDate) {
          const paidDateStr = dayjs(existingP.paymentDate).format("YYYY-MM-DD");
          const postPaidAtt = empAtt.filter(
            (a) => getAttDateStr(a) > paidDateStr,
          );

          if (postPaidAtt.length > 0) {
            const postStartStr = dayjs(paidDateStr)
              .add(1, "day")
              .format("YYYY-MM-DD");
            const effPostStart =
              empJoinStr && empJoinStr > postStartStr
                ? empJoinStr
                : postStartStr;
            const { weekOffs: postWeekOffs, holidays: postHolidays } =
              countOffsAndHolidaysInRange(effPostStart, moEndStr);

            // New attendance exists after last payment — start counting from the next day
            const postFullPresent = postPaidAtt.filter(
              (a) => !isOffDay(a) && ["present", "late"].includes(a.status),
            ).length;
            const postHalfDays = postPaidAtt.filter(
              (a) => !isOffDay(a) && a.status === "half-day",
            ).length;
            const postExplicitUnpaid = postPaidAtt.filter(
              (a) => !isOffDay(a) && isExplicitUnpaid(a),
            ).length;
            const postRegularAbsent =
              postPaidAtt.filter(
                (a) =>
                  !isOffDay(a) && a.status === "absent" && !isExplicitUnpaid(a),
              ).length +
              postHalfDays * 0.5;
            const postAttPaidLeaves = postPaidAtt.filter(
              (a) =>
                !isOffDay(a) &&
                ["paid-leave", "on-leave", "leave"].includes(a.status),
            ).length;

            const postPayableDays =
              postFullPresent + postHolidays + postAttPaidLeaves + postHalfDays / 2;
            const postExcessAbsent = postExplicitUnpaid + postRegularAbsent;
            const postAbsentDeduction = Math.round(
              postExcessAbsent * oneDaySalary,
            );
            const postOvertimeHours = postPaidAtt.reduce(
              (sum, a) => sum + (Number(a.overtimeHours) || 0),
              0,
            );
            const postOvertimeAddition = Math.round(
              postOvertimeHours * oneHourSalary,
            );

            estimatedSalary = Math.max(
              0,
              Math.round(
                postPayableDays * oneDaySalary +
                  postOvertimeHours * oneHourSalary,
              ) - advanceDeduction,
            );
            isPaid = false; // New unpaid earnings since last payment

            const parts = [
              `Since ${dayjs(existingP.paymentDate).format("DD MMM")}: ${postPayableDays}d × ₹${Math.round(oneDaySalary).toLocaleString("en-IN")}/day`,
            ];
            if (postExcessAbsent > 0) {
              parts.push(`${postExcessAbsent}d absent`);
            }
            if (postOvertimeAddition > 0) {
              parts.push(
                `+₹${postOvertimeAddition.toLocaleString("en-IN")} (${postOvertimeHours}h OT × ₹${Math.round(oneHourSalary)}/hr)`,
              );
            }
            if (advanceDeduction > 0) {
              parts.push(
                `−₹${advanceDeduction.toLocaleString("en-IN")} (advance)`,
              );
            }
            breakdownNote = parts.join(" · ");
          } else {
            // Marked paid and no attendance after paymentDate yet — estimated payable is ₹0 until next day's attendance
            const paidAmt = Number(
              existingP.netPay || existingP.netSalary || 0,
            );
            estimatedSalary = 0;
            breakdownNote = `Paid ₹${paidAmt.toLocaleString("en-IN")} on ${dayjs(existingP.paymentDate).format("DD MMM")} · ₹0 payable until next day`;
          }
        } else if (isPaid) {
          estimatedSalary = 0;
          breakdownNote = "Marked as paid · ₹0 payable until next day";
        } else {
          // Formula: { present + holidays + paid leave + (half day / 2) } * 1 day salary + overtime (Sundays/week-offs excluded; only Sunday OT counts)
          const payableDays = fullPresentDays + empMonthHolidays + attPaidLeaves + halfDays / 2;
          const earnedTillToday = Math.round(
            payableDays * oneDaySalary + overtimeHours * oneHourSalary,
          );
          estimatedSalary = Math.max(0, earnedTillToday - advanceDeduction);

          const breakdownParts = [];
          breakdownParts.push(
            `${payableDays}d (${presentDays}P + ${empMonthHolidays}H + ${attPaidLeaves}PL) × ₹${Math.round(oneDaySalary).toLocaleString("en-IN")}/day`,
          );
          if (excessAbsentDays > 0) {
            breakdownParts.push(`${excessAbsentDays}d absent`);
          }
          if (overtimeAddition > 0) {
            breakdownParts.push(
              `+₹${overtimeAddition.toLocaleString("en-IN")} (${overtimeHours}h OT × ₹${Math.round(oneHourSalary)}/hr)`,
            );
          }
          if (advanceDeduction > 0) {
            breakdownParts.push(
              `−₹${advanceDeduction.toLocaleString("en-IN")} (advance)`,
            );
          }
          breakdownNote = breakdownParts.join(" · ");
        }

        return {
          id: existingP?._id || emp._id,
          payrollId: existingP?._id,
          employeeId: emp._id,
          employeeCode: emp.employeeId || "EMP-001",
          employeeName:
            `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || emp.name,
          email: emp.email || "",
          monthlySalary,
          presentDays,
          halfDays,
          effectivePaidLeaves,
          weekOffs: empMonthWeekOffs,
          holidayCount: empMonthHolidays,
          totalAbsentDays,
          overtimeHours,
          oneDaySalary,
          oneHourSalary,
          excessAbsentDays,
          absentDeduction,
          overtimeAddition,
          advanceDeduction,
          empAdvances,
          estimatedSalary,
          breakdownNote,
          status: isPaid ? "paid" : existingP?.paymentStatus || "pending",
          isPaid,
          paymentDate: existingP?.paymentDate || null,
        };
      });

      setPayrolls(rows);
    } catch (err) {
      console.error("Failed to fetch payroll records:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEmployeesAndAttendance();
  }, [selectedMonth, selectedYear]);

  // Handle Calculate Payroll Bulk API & show cumulative Total unpaid salary
  const handleCalculatePayroll = async () => {
    setCalculating(true);
    try {
      const targetMo = selectedMonth === "total" ? currentMonth : selectedMonth;
      const res = await payrollAPI.bulkGenerate({
        month: targetMo,
        year: selectedYear,
      });
      const results = res.data?.results;
      if (results?.errors?.length > 0) {
        message.error(
          `Payroll errors: ${results.errors.map((e) => `${e.employee}: ${e.error}`).join(", ")}`,
        );
      } else {
        message.success(
          "Calculated cumulative unpaid salary for all active employees.",
        );
      }
      setSelectedMonth("total");
      await fetchEmployeesAndAttendance("total");
    } catch (err) {
      message.error(
        err.response?.data?.message || "Failed to calculate payroll.",
      );
    } finally {
      setCalculating(false);
    }
  };

  // Mark single salary paid
  const markSalaryPaid = async (name, email, amount, row, chosenDate) => {
    const payDate = chosenDate || dayjs().format("YYYY-MM-DD");
    try {
      let targetPayrollId = row.payrollId;
      if (!targetPayrollId) {
        const payMo = selectedMonth === "total" ? currentMonth : selectedMonth;
        const createRes = await payrollAPI.create({
          employee: row.employeeId,
          payPeriod: { month: payMo, year: selectedYear },
        });
        targetPayrollId =
          createRes.data?.payroll?._id || createRes.data?.payroll?.id;
      }

      if (targetPayrollId) {
        await payrollAPI.markAsPaid(targetPayrollId, {
          paymentMode: "bank_transfer",
          paymentReference: `REF-${Date.now().toString().slice(-6)}`,
          netSalary: amount,
          paymentDate: payDate,
        });
      }

      setPayrolls((prev) =>
        prev.map((p) =>
          p.id === row.id
            ? {
                ...p,
                payrollId: targetPayrollId || p.payrollId,
                isPaid: true,
                status: "paid",
                paymentDate: payDate,
                prevEstimatedSalary: p.estimatedSalary,
                prevBreakdownNote: p.breakdownNote,
                estimatedSalary: 0,
                breakdownNote: `Paid ₹${amount.toLocaleString("en-IN")} on ${dayjs(payDate).format("DD MMM YYYY")} · ₹0 payable until next day`,
              }
            : p,
        ),
      );

      if (salaryEmailToggle) {
        message.info(
          `${name} marked as paid (₹${amount.toLocaleString("en-IN")}). Notification email queued to ${email}.`,
        );
      } else {
        message.info(
          `${name} marked as paid (₹${amount.toLocaleString("en-IN")}).`,
        );
      }
    } catch (err) {
      message.error(
        err.response?.data?.message || "Failed to update payment status.",
      );
    }
  };

  // Mark single salary unpaid (undo mistaken paid mark)
  const markSalaryUnpaid = async (row) => {
    try {
      if (row.payrollId) {
        await payrollAPI.markUnpaid(row.payrollId);
      }

      setPayrolls((prev) =>
        prev.map((p) =>
          p.id === row.id
            ? {
                ...p,
                isPaid: false,
                status: "pending",
                paymentDate: null,
                estimatedSalary:
                  p.prevEstimatedSalary !== undefined
                    ? p.prevEstimatedSalary
                    : p.estimatedSalary,
                breakdownNote:
                  p.prevBreakdownNote !== undefined
                    ? p.prevBreakdownNote
                    : p.breakdownNote,
              }
            : p,
        ),
      );

      message.info(`${row.employeeName} marked as unpaid.`);
    } catch (err) {
      message.error(
        err.response?.data?.message || "Failed to mark salary as unpaid.",
      );
    }
  };

  // Send notification emails to selected employees
  const handleSendNotifications = async () => {
    if (selectedNotifyIds.length === 0) {
      message.warning("Please select at least one employee from the dropdown.");
      return;
    }
    if (!notificationMsg.trim()) {
      message.warning("Notification message cannot be empty.");
      return;
    }

    const recipients = payrolls
      .filter((p) => selectedNotifyIds.includes(p.employeeId))
      .map((p) => ({
        employeeId: p.employeeId,
        employeeName: p.employeeName,
        email: p.email,
        salaryAmount: p.estimatedSalary,
      }));

    setSendingNotifications(true);
    try {
      const res = await payrollAPI.sendNotifications({
        recipients,
        subject: emailSubject,
        message: notificationMsg,
        monthName: `${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`,
      });
      const results = res.data?.results;
      if (results?.smtpNotConfigured) {
        message.warning(
          res.data?.message ||
            "SMTP credentials not configured in backend .env.",
        );
      } else if (results?.sent > 0) {
        message.success(
          res.data?.message ||
            `Notification sent to ${results.sent} employee(s).`,
        );
        setEmpDropdownOpen(false);
      } else {
        message.warning(res.data?.message || "No emails were sent.");
      }
    } catch (err) {
      message.error(
        err.response?.data?.message || "Failed to send notification emails.",
      );
    } finally {
      setSendingNotifications(false);
    }
  };

  const allEmployeeIds = payrolls.map((p) => p.employeeId);
  const allSelectedForNotify =
    allEmployeeIds.length > 0 &&
    allEmployeeIds.every((id) => selectedNotifyIds.includes(id));

  const toggleSelectAllNotify = () => {
    if (allSelectedForNotify) {
      setSelectedNotifyIds([]);
    } else {
      setSelectedNotifyIds(allEmployeeIds);
    }
  };

  const toggleSingleNotify = (empId) => {
    setSelectedNotifyIds((prev) =>
      prev.includes(empId)
        ? prev.filter((id) => id !== empId)
        : [...prev, empId],
    );
  };

  const totalFixedSalary = payrolls.reduce(
    (acc, curr) => acc + Number(curr.monthlySalary || 0),
    0,
  );
  const totalAdvanceDeductions = payrolls.reduce(
    (acc, curr) => acc + Number(curr.advanceDeduction || 0),
    0,
  );
  const totalEstimated = payrolls.reduce(
    (acc, curr) => acc + Number(curr.estimatedSalary || 0),
    0,
  );
  const readyCount = payrolls.filter((p) => !p.isPaid).length;
  const paidCount = payrolls.filter((p) => p.isPaid).length;

  const getInitials = (name) => {
    if (!name) return "EMP";
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
  };

  return (
    <>
      <div className="crumb">
        DD UPVC <span style={{ margin: "0 6px" }}>/</span> PAYROLL &amp; SALARY
      </div>
      <div className="pagehead">
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <h1>Payroll &amp; Salary</h1>
            {dayjs().date() === 10 && (
              <span
                style={{
                  color: "#dc2626",
                  fontWeight: 800,
                  fontSize: 15,
                  letterSpacing: "0.02em",
                }}
              >
                Salary Day
              </span>
            )}
          </div>
          <p>
            Accurate salary calculation based on monthly working days, paid
            leaves, absence deductions, and overtime hours.
          </p>
        </div>
        <div className="actions" style={{ alignItems: "center" }}>
          {/* Month & Year Selectors */}
          <select
            className="btn"
            value={selectedMonth}
            onChange={(e) =>
              setSelectedMonth(
                e.target.value === "total" ? "total" : Number(e.target.value),
              )
            }
            style={{
              fontWeight: 600,
              color: "var(--navy)",
              padding: "9px 12px",
            }}
          >
            {MONTH_NAMES.map((name, i) => (
              <option key={i + 1} value={i + 1}>
                {name}
              </option>
            ))}
            <option value="total">Total</option>
          </select>
          <select
            className="btn"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            style={{
              fontWeight: 600,
              color: "var(--navy)",
              padding: "9px 12px",
            }}
          >
            {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <button
            className="btn"
            onClick={() => {
              if (payrolls.length === 0) {
                message.warning("No payroll records available to export.");
                return;
              }
              const periodLabel =
                selectedMonth === "total"
                  ? "Total-Cumulative"
                  : `${MONTH_NAMES[selectedMonth - 1]}-${selectedYear}`;
              const headers = [
                "Employee ID",
                "Employee Name",
                "Email",
                "Period",
                "Monthly Salary (INR)",
                "Present / Payable Days",
                "Paid Leave Days",
                "Week Offs",
                "Holidays",
                "Absent / Unpaid Days",
                "Overtime Hours",
                "Absent Deduction (INR)",
                "Advance Deduction (INR)",
                "Estimated Payable (INR)",
                "Status",
                "Breakdown",
              ];
              const rows = payrolls.map((p) => [
                p.employeeCode || "",
                p.employeeName || "",
                p.email || "",
                selectedMonth === "total"
                  ? "Total (Cumulative Unpaid)"
                  : `${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`,
                Number(p.monthlySalary || 0),
                Number(p.presentDays || 0),
                Number(p.effectivePaidLeaves || 0),
                Number(p.weekOffs || 0),
                Number(p.holidayCount || 0),
                Number(p.totalAbsentDays || 0),
                Number(p.overtimeHours || 0),
                Number(p.absentDeduction || 0),
                Number(p.advanceDeduction || 0),
                Number(p.estimatedSalary || 0),
                p.isPaid ? "Paid" : "Pending",
                p.breakdownNote || "",
              ]);
              downloadExcelCsv(
                `payroll-${periodLabel}-${dayjs().format("YYYY-MM-DD")}.csv`,
                headers,
                rows,
              );
              message.success(
                `Exported ${periodLabel} payroll (${payrolls.length} employees) to Excel CSV.`,
              );
            }}
          >
            ⬇ Export Excel
          </button>
          <button
            className="btn primary"
            onClick={handleCalculatePayroll}
            disabled={calculating}
          >
            {calculating ? "Calculating..." : "＋ Run payroll"}
          </button>
        </div>
      </div>

      {/* Grid Stats */}
      <div className="grid stats">
        <div className="card stat">
          <div className="statrow">
            <span>Monthly fixed salary</span>
            <span className="staticon">₹</span>
          </div>
          <strong>₹{totalFixedSalary.toLocaleString("en-IN")}</strong>
          <span className="trend">{payrolls.length} active employees</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Advance deductions</span>
            <span className="staticon" style={{ color: "var(--red)" }}>
              −
            </span>
          </div>
          <strong
            style={{
              color: totalAdvanceDeductions > 0 ? "var(--red)" : "inherit",
            }}
          >
            ₹{totalAdvanceDeductions.toLocaleString("en-IN")}
          </strong>
          <span className="trend" style={{ color: "var(--amber)" }}>
            Subtracted from salary total
          </span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Estimated payable (till today)</span>
            <span className="staticon">▧</span>
          </div>
          <strong>₹{totalEstimated.toLocaleString("en-IN")}</strong>
          <span className="trend">Salary day: 10th of every month</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Paid this month</span>
            <span className="staticon">✓</span>
          </div>
          <strong>
            {paidCount} / {payrolls.length}
          </strong>
          <span className="trend">Settled employee payouts</span>
        </div>
      </div>

      {/* Main Card */}
      <div className="card">
        <div className="cardhead">
          <div>
            <h2>
              {selectedMonth === "total"
                ? "Cumulative payroll calculator — Total Unpaid (Since Start / Last Paid)"
                : `Monthly payroll calculator — ${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`}
            </h2>
            <small className="muted">
              1-day salary = Base salary ÷{" "}
              {Math.max(1, monthSummary.daysInMonth - monthSummary.sundaysCount)}{" "}
              days ({monthSummary.daysInMonth} days − {monthSummary.sundaysCount}{" "}
              Sundays in{" "}
              {
                MONTH_NAMES[
                  selectedMonth === "total"
                    ? currentMonth - 1
                    : selectedMonth - 1
                ]
              }
              ). Overtime rate = 1-day salary ÷ 9 hrs. Formula: (Present +
              Holidays + Paid Leave + Half Day/2) × 1-day salary + (OT hrs × OT
              rate).
            </small>
          </div>
          <div className="actions">
            <button
              className="btn primary"
              onClick={handleCalculatePayroll}
              disabled={calculating}
            >
              {calculating ? "Calculating..." : "Calculate payroll"}
            </button>
          </div>
        </div>

        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Monthly salary</th>
                <th>Present</th>
                <th>Paid leave</th>
                <th>Week off</th>
                <th>Holiday</th>
                <th>Absent</th>
                <th>Overtime</th>
                <th>Advance paid</th>
                <th>Estimated salary</th>
                <th>Payment status</th>
                <th>Paid Date</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {payrolls.length === 0 ? (
                <tr>
                  <td
                    colSpan="13"
                    style={{
                      textAlign: "center",
                      padding: 30,
                      color: "#64748b",
                    }}
                  >
                    {loading
                      ? "Loading payroll calculation..."
                      : "No employee records found for this period."}
                  </td>
                </tr>
              ) : (
                payrolls.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="customer">
                        <div className="miniavatar">
                          {getInitials(row.employeeName)}
                        </div>
                        <div>
                          <b>{row.employeeName}</b>
                          <small>
                            {row.employeeCode} · {row.email || "No email"}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>
                      ₹{Number(row.monthlySalary).toLocaleString("en-IN")}
                    </td>
                    <td>{row.presentDays}</td>
                    <td>{row.effectivePaidLeaves}</td>
                    <td>{row.weekOffs}</td>
                    <td>{row.holidayCount}</td>
                    <td>
                      {row.totalAbsentDays > 0 ? (
                        <span
                          style={{
                            color:
                              row.excessAbsentDays > 0
                                ? "var(--red)"
                                : "var(--ink)",
                            fontWeight: row.excessAbsentDays > 0 ? 700 : 400,
                          }}
                        >
                          {row.totalAbsentDays}{" "}
                          {row.excessAbsentDays > 0 && (
                            <small style={{ color: "var(--red)" }}>
                              ({row.excessAbsentDays} unpaid)
                            </small>
                          )}
                        </span>
                      ) : (
                        "0"
                      )}
                    </td>
                    <td>
                      {row.overtimeHours > 0 ? (
                        <span
                          className="pill green"
                          style={{ fontWeight: 700 }}
                        >
                          +{row.overtimeHours} hrs
                        </span>
                      ) : (
                        "0 hrs"
                      )}
                    </td>
                    <td>
                      {row.advanceDeduction > 0 ? (
                        <b style={{ color: "var(--red)", fontSize: 13 }}>
                          −₹
                          {Number(row.advanceDeduction).toLocaleString("en-IN")}
                        </b>
                      ) : (
                        <span style={{ color: "#94a3b8" }}>—</span>
                      )}
                    </td>
                    <td>
                      <b style={{ fontSize: 13, color: "var(--navy)" }}>
                        ₹{Number(row.estimatedSalary).toLocaleString("en-IN")}
                      </b>
                      <small
                        className="muted"
                        style={{ display: "block", fontSize: 11, marginTop: 2 }}
                      >
                        {row.breakdownNote}
                      </small>
                    </td>
                    <td>
                      {row.isPaid ? (
                        <span className="pill green">Paid</span>
                      ) : (
                        <span className="pill amber">Not paid</span>
                      )}
                    </td>
                    <td>
                      {row.paymentDate ? (
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color: "var(--navy)",
                          }}
                        >
                          {dayjs(row.paymentDate).format("DD MMM YYYY")}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      {row.isPaid ? (
                        <button
                          className="btn"
                          style={{ padding: "6px 8px", color: "var(--red)" }}
                          onClick={() => markSalaryUnpaid(row)}
                        >
                          Mark unpaid
                        </button>
                      ) : (
                        <button
                          className="btn"
                          style={{ padding: "6px 8px" }}
                          onClick={() =>
                            setMarkPaidModal({
                              row,
                              paymentDate: dayjs().format("YYYY-MM-DD"),
                            })
                          }
                        >
                          Mark paid
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="cardbody">
          <p className="muted" style={{ fontSize: 11 }}>
            Calculation rule: Estimated salary shows payment earned till today =
            (Present days + Paid leaves used) × 1-day salary + Overtime hours ×
            (1-day salary ÷ 8 hours) − Advance paid. Absent days beyond paid
            leaves are unpaid. Salary Day is the 10th of every month.
          </p>
        </div>
      </div>

      {markPaidModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: 16,
          }}
        >
          <div
            className="card"
            style={{ width: "100%", maxWidth: 420, padding: 20 }}
          >
            <h3 style={{ margin: "0 0 6px", color: "var(--navy)" }}>
              Mark Salary as Paid
            </h3>
            <p className="muted" style={{ fontSize: 12.5, margin: "0 0 14px" }}>
              Employee: <b>{markPaidModal.row.employeeName}</b> · Amount:{" "}
              <b>
                ₹
                {Number(markPaidModal.row.estimatedSalary || 0).toLocaleString(
                  "en-IN",
                )}
              </b>
            </p>
            <div className="field" style={{ marginBottom: 14 }}>
              <label>Payment Date *</label>
              <input
                type="date"
                value={markPaidModal.paymentDate}
                onChange={(e) =>
                  setMarkPaidModal({
                    ...markPaidModal,
                    paymentDate: e.target.value,
                  })
                }
              />
              <small
                className="muted"
                style={{ display: "block", marginTop: 4 }}
              >
                After clicking Calculate Payroll, salary will calculate from{" "}
                <b>
                  {markPaidModal.paymentDate
                    ? dayjs(markPaidModal.paymentDate)
                        .add(1, "day")
                        .format("DD MMM YYYY")
                    : "the next day"}
                </b>{" "}
                from ₹0.
              </small>
            </div>
            <div
              style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
            >
              <button className="btn" onClick={() => setMarkPaidModal(null)}>
                Cancel
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  const { row, paymentDate } = markPaidModal;
                  setMarkPaidModal(null);
                  markSalaryPaid(
                    row.employeeName,
                    row.email,
                    row.estimatedSalary,
                    row,
                    paymentDate,
                  );
                }}
              >
                Confirm Paid
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings & Process Cards */}
      <div className="grid two" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="cardhead">
            <h2>Salary notification settings</h2>
          </div>
          <div className="cardbody">
            <label className="task">
              <input
                type="checkbox"
                id="salaryEmailToggle"
                checked={salaryEmailToggle}
                onChange={(e) => setSalaryEmailToggle(e.target.checked)}
              />
              <span>
                <b>Email employee when salary is marked paid</b>
                <small>
                  Optional notification after payment status is confirmed.
                </small>
              </span>
            </label>

            <div className="field" style={{ marginTop: 12 }}>
              <label>Email subject template</label>
              <input
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
              />
            </div>

            <div className="field" style={{ marginTop: 12 }}>
              <label>Notification message</label>
              <textarea
                rows="3"
                value={notificationMsg}
                onChange={(e) => setNotificationMsg(e.target.value)}
              />
            </div>

            <div className="field" style={{ marginTop: 12 }}>
              <label>Select employees to notify</label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <div style={{ position: "relative", flex: 1 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setEmpDropdownOpen((prev) => !prev)}
                    style={{
                      width: "100%",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      textAlign: "left",
                      padding: "9px 12px",
                      background: "#ffffff",
                      border: "1px solid #dfe6ef",
                      borderRadius: 9,
                      fontSize: 12.5,
                      fontWeight: 500,
                      color:
                        selectedNotifyIds.length === 0
                          ? "#64748b"
                          : "var(--ink, #182538)",
                    }}
                  >
                    <span>
                      {selectedNotifyIds.length === 0
                        ? "Choose employees..."
                        : allSelectedForNotify
                          ? `All employees selected (${selectedNotifyIds.length})`
                          : `${selectedNotifyIds.length} employee(s) selected`}
                    </span>
                    <span
                      style={{ fontSize: 10, color: "#64748b", marginLeft: 8 }}
                    >
                      {empDropdownOpen ? "▲" : "▼"}
                    </span>
                  </button>

                  {empDropdownOpen && (
                    <div
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        top: "calc(100% + 6px)",
                        background: "#ffffff",
                        border: "1px solid #dfe6ef",
                        borderRadius: 10,
                        boxShadow: "0 12px 28px rgba(15, 23, 42, 0.14)",
                        zIndex: 40,
                        overflow: "hidden",
                      }}
                    >
                      <div
                        onClick={toggleSelectAllNotify}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: "10px 12px",
                          background: "#f8fafc",
                          borderBottom: "1px solid #e6ebf2",
                          fontWeight: 700,
                          fontSize: 12.5,
                          color: "var(--navy, #182538)",
                          cursor: "pointer",
                          userSelect: "none",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={allSelectedForNotify}
                          onChange={toggleSelectAllNotify}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            width: 15,
                            height: 15,
                            minWidth: 15,
                            padding: 0,
                            margin: 0,
                            accentColor: "var(--blue, #3978f6)",
                            cursor: "pointer",
                            boxShadow: "none",
                          }}
                        />
                        <span>Select All ({payrolls.length})</span>
                      </div>

                      <div
                        style={{
                          maxHeight: 220,
                          overflowY: "auto",
                          padding: 6,
                        }}
                      >
                        {payrolls.length === 0 ? (
                          <div
                            style={{
                              padding: "10px 12px",
                              fontSize: 12,
                              color: "#64748b",
                              textAlign: "center",
                            }}
                          >
                            No active employees found.
                          </div>
                        ) : (
                          payrolls.map((empRow) => {
                            const isChecked = selectedNotifyIds.includes(
                              empRow.employeeId,
                            );
                            return (
                              <div
                                key={empRow.employeeId}
                                onClick={() =>
                                  toggleSingleNotify(empRow.employeeId)
                                }
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 10,
                                  padding: "8px 10px",
                                  fontSize: 12.5,
                                  cursor: "pointer",
                                  borderRadius: 7,
                                  background: isChecked
                                    ? "#eff6ff"
                                    : "transparent",
                                  marginBottom: 2,
                                  userSelect: "none",
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() =>
                                    toggleSingleNotify(empRow.employeeId)
                                  }
                                  onClick={(e) => e.stopPropagation()}
                                  style={{
                                    width: 15,
                                    height: 15,
                                    minWidth: 15,
                                    padding: 0,
                                    margin: 0,
                                    accentColor: "var(--blue, #3978f6)",
                                    cursor: "pointer",
                                    boxShadow: "none",
                                  }}
                                />
                                <span
                                  style={{
                                    flex: 1,
                                    fontWeight: isChecked ? 600 : 500,
                                    color: "var(--ink, #182538)",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                  }}
                                >
                                  {empRow.employeeName}
                                </span>
                                {empRow.email ? (
                                  <span
                                    style={{
                                      fontSize: 11,
                                      color: "#64748b",
                                      maxWidth: 180,
                                      whiteSpace: "nowrap",
                                      overflow: "hidden",
                                      textOverflow: "ellipsis",
                                    }}
                                  >
                                    {empRow.email}
                                  </span>
                                ) : (
                                  <span
                                    style={{
                                      fontSize: 10.5,
                                      fontWeight: 600,
                                      color: "#c2414b",
                                      background: "#fef2f2",
                                      padding: "2px 7px",
                                      borderRadius: 99,
                                    }}
                                  >
                                    No email
                                  </span>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="btn primary"
                  onClick={handleSendNotifications}
                  disabled={
                    sendingNotifications || selectedNotifyIds.length === 0
                  }
                  style={{
                    whiteSpace: "nowrap",
                    padding: "9px 18px",
                    height: 38,
                  }}
                >
                  {sendingNotifications ? "Sending..." : "Send"}
                </button>
              </div>
            </div>

            <p className="muted" style={{ fontSize: 11, marginTop: 10 }}>
              Emails are sent to each selected employee&apos;s saved email
              address. Employees without an email address are skipped.
            </p>
          </div>
        </div>

        <div className="card">
          <div className="cardhead">
            <h2>Salary process</h2>
          </div>
          <div className="cardbody">
            {[
              [
                "1",
                "Review attendance",
                "Check manual punches, leave, week-offs and holidays.",
              ],
              [
                "2",
                "Calculate salary",
                "Working days = Total days − Sundays − Holidays. 1-day rate = Salary ÷ Working days.",
              ],
              [
                "3",
                "Deductions & Overtime",
                "Deduct excess absent days × 1-day rate. Add overtime hours × (1-day rate ÷ 8 hrs).",
              ],
              [
                "4",
                "Approve & pay (10th of month)",
                "Salary day is the 10th of every month. Record actual payment reference and date.",
              ],
            ].map((a) => (
              <div className="task" key={a[0]}>
                <span className="staticon">{a[0]}</span>
                <span>
                  <b>{a[1]}</b>
                  <small>{a[2]}</small>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

export default function Payroll() {
  return <PayrollContent />;
}
