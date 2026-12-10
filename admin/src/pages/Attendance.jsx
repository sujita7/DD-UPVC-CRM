import React, { useState, useEffect, useCallback, useRef } from "react";
import { App } from "antd";
import dayjs from "dayjs";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { attendanceAPI, employeeAPI, holidayAPI } from "../services/api";
import { downloadExcelCsv } from "../utils/exportCsv";

function statusPill(s) {
  const x = (s || "").toLowerCase();
  let c = /present|active|ready|completed/.test(x)
    ? "green"
    : /absent|rejected/.test(x)
      ? "red"
      : /leave|on-leave|paid-leave|holiday|week-off|half-day|weekend/.test(x)
        ? "amber"
        : "blue";
  return <span className={`pill ${c}`}>{s}</span>;
}

function getJoinDateStr(emp) {
  if (!emp?.joinDate) return "";
  if (typeof emp.joinDate === "string") {
    const trimmed = emp.joinDate.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  }
  const d = dayjs(emp.joinDate);
  return d.isValid() ? d.format("YYYY-MM-DD") : "";
}

function isDateBeforeJoin(dateStr, emp) {
  const joinStr = getJoinDateStr(emp);
  return Boolean(joinStr && dateStr && dateStr < joinStr);
}

function isFutureDate(dateStr) {
  if (!dateStr) return false;
  return dateStr > dayjs().format("YYYY-MM-DD");
}

function getRecordHHMM(rec, kind) {
  if (!rec) return "";
  const strField = kind === "in" ? rec.checkInTime : rec.checkOutTime;
  if (typeof strField === "string" && /^\d{1,2}:\d{2}/.test(strField.trim())) {
    const [hh, mm] = strField.trim().split(":");
    return `${String(Number(hh)).padStart(2, "0")}:${String(Number(mm)).padStart(2, "0")}`;
  }
  const dtField = kind === "in" ? rec.checkIn : rec.checkOut;
  if (dtField) {
    const d = dayjs(dtField);
    if (d.isValid()) return d.format("HH:mm");
  }
  return "";
}

function formatTime12h(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || "—";
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, "0")}:${mStr} ${ampm}`;
}

export default function Attendance() {
  const { message } = App.useApp();
  const todayStr = dayjs().format("YYYY-MM-DD");
  const [activeTab, setActiveTab] = useState("daily"); // "daily" | "bulk" | "holidays"
  const [selectedDate, setSelectedDate] = useState(
    dayjs().format("YYYY-MM-DD"),
  );
  const [employees, setEmployees] = useState([]);
  const [records, setRecords] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("All day statuses");

  // Historical employee attendance summary range
  const [historyRange, setHistoryRange] = useState("daily"); // "daily" | "30" | "60" | "90" | "lifetime"
  const [historySummary, setHistorySummary] = useState({});
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Bulk Attendance State
  const [bulkRoster, setBulkRoster] = useState({});
  const [bulkSaving, setBulkSaving] = useState(false);
  const [savingRowId, setSavingRowId] = useState(null);

  // Manual Attendance Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [modalForm, setModalForm] = useState({
    employeeQuery: "",
    attendanceDate: dayjs().format("YYYY-MM-DD"),
    dayStatus: "Present",
    manualCheckInTime: "09:00",
    manualCheckOutTime: "18:00",
    overtimeHours: 0,
    adminNotes: "",
  });

  // Individual Employee Attendance Calendar View (keeps URL at /attendance)
  const [viewingEmployee, setViewingEmployee] = useState(null);
  const [calMonth, setCalMonth] = useState(dayjs().month() + 1);
  const [calYear, setCalYear] = useState(dayjs().year());
  const [calRecords, setCalRecords] = useState([]);
  const [calLoading, setCalLoading] = useState(false);
  const [printingPdf, setPrintingPdf] = useState(false);
  const sheetPrintRef = useRef(null);

  // Holiday Modal
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const [holidayForm, setHolidayForm] = useState({
    name: "",
    date: dayjs().format("YYYY-MM-DD"),
    description: "",
  });
  const [holidaySaving, setHolidaySaving] = useState(false);

  // Fetch employees
  const loadEmployees = async () => {
    try {
      const res = await employeeAPI.list({ limit: 100, status: "active" });
      const list = res.data?.employees || res.data?.data?.employees || [];
      setEmployees(list);
    } catch (err) {
      console.error(err);
    }
  };

  // Fetch holidays
  const loadHolidays = async () => {
    try {
      const res = await holidayAPI.list();
      setHolidays(res.data?.holidays || []);
    } catch (err) {
      console.error(err);
    }
  };

  // Fetch attendance records for selected date
  const loadAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const res = await attendanceAPI.list({
        startDate: selectedDate,
        endDate: selectedDate,
        limit: 100,
      });
      const data = res.data?.attendance || res.data?.data?.attendance || [];
      setRecords(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadEmployees();
    loadHolidays();
  }, []);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance]);

  // Load Historical Summary when 30/60/90/lifetime is selected
  useEffect(() => {
    if (historyRange === "daily") {
      setHistorySummary({});
      return;
    }

    const fetchHistory = async () => {
      setLoadingHistory(true);
      try {
        const endDateObj = dayjs().startOf("day");
        const endDate = endDateObj.format("YYYY-MM-DD");
        let rangeStartObj = endDateObj;

        if (historyRange === "30") {
          rangeStartObj = endDateObj.subtract(29, "day");
        } else if (historyRange === "60") {
          rangeStartObj = endDateObj.subtract(59, "day");
        } else if (historyRange === "90") {
          rangeStartObj = endDateObj.subtract(89, "day");
        } else if (historyRange === "lifetime") {
          const joinDates = employees
            .map((e) => (e.joinDate ? dayjs(e.joinDate).startOf("day") : null))
            .filter((d) => d && d.isValid());
          rangeStartObj =
            joinDates.length > 0
              ? joinDates.reduce(
                  (min, d) => (d.isBefore(min) ? d : min),
                  joinDates[0],
                )
              : endDateObj.subtract(29, "day");
        }

        const startDate = rangeStartObj.format("YYYY-MM-DD");

        const res = await attendanceAPI.list({
          startDate,
          endDate,
          limit: 5000,
        });

        const historyRecords =
          res.data?.attendance || res.data?.data?.attendance || [];

        const holidaySet = new Set(
          holidays
            .map((h) => (h.date ? dayjs(h.date).format("YYYY-MM-DD") : ""))
            .filter(Boolean),
        );

        // Deduplicate attendance by (empId, dateYMD) keeping latest record
        const empRecordsMap = {};
        employees.forEach((emp) => {
          empRecordsMap[emp._id] = new Map();
        });

        historyRecords.forEach((r) => {
          const rawEmpId = r.employee?._id || r.employee?.id || r.employee;
          const empObj = employees.find(
            (e) => e._id === rawEmpId || e.employeeId === r.employeeId,
          );
          if (!empObj) return;
          const dateKey =
            typeof r.date === "string"
              ? r.date.slice(0, 10)
              : dayjs(r.date).format("YYYY-MM-DD");
          const existing = empRecordsMap[empObj._id].get(dateKey);
          if (!existing) {
            empRecordsMap[empObj._id].set(dateKey, r);
          } else {
            const rTime = new Date(r.updatedAt || r.createdAt || 0).getTime();
            const eTime = new Date(
              existing.updatedAt || existing.createdAt || 0,
            ).getTime();
            if (rTime >= eTime) empRecordsMap[empObj._id].set(dateKey, r);
          }
        });

        // Aggregate by employee
        const agg = {};
        employees.forEach((emp) => {
          const joinObj = emp.joinDate
            ? dayjs(emp.joinDate).startOf("day")
            : null;
          let effStart = rangeStartObj;
          if (historyRange === "lifetime" && joinObj && joinObj.isValid()) {
            effStart = joinObj;
          } else if (
            joinObj &&
            joinObj.isValid() &&
            joinObj.isAfter(rangeStartObj)
          ) {
            effStart = joinObj;
          }
          if (effStart.isAfter(endDateObj)) effStart = endDateObj;

          const totalDaysForEmp = Math.max(
            1,
            endDateObj.diff(effStart, "day") + 1,
          );
          const dateMap = empRecordsMap[emp._id] || new Map();

          const summary = {
            present: 0,
            absent: 0,
            halfDay: 0,
            leave: 0,
            weekOff: 0,
            holiday: 0,
            overtimeDays: 0,
            overtimeHours: 0,
            totalRecords: 0,
            totalRangeDays: totalDaysForEmp,
          };

          // Iterate each calendar day in [effStart, endDateObj]
          for (let i = 0; i < totalDaysForEmp; i++) {
            const cur = effStart.add(i, "day");
            const curKey = cur.format("YYYY-MM-DD");
            const rec = dateMap.get(curKey);

            // Holidays and Sundays (week-offs) ALWAYS count as Holiday / Week Off
            // and must never be overwritten by an attendance status or subtracted
            if (holidaySet.has(curKey)) {
              summary.holiday++;
              if (rec) summary.totalRecords++;
            } else if (cur.day() === 0) {
              summary.weekOff++;
              if (rec) summary.totalRecords++;
            } else if (rec) {
              summary.totalRecords++;
              const st = (rec.status || "")
                .toLowerCase()
                .replace(/[-_\s]+/g, " ")
                .trim();
              if (st === "present" || st === "late") summary.present++;
              else if (st === "absent") summary.absent++;
              else if (st === "half day") summary.halfDay++;
              else if (st.includes("leave")) summary.leave++;
            }

            if (rec) {
              const ot = Number(rec.overtimeHours) || 0;
              if (ot > 0) {
                summary.overtimeHours += ot;
                summary.overtimeDays += 1;
              }
            }
          }

          summary.overtimeHours = Math.round(summary.overtimeHours * 10) / 10;
          agg[emp._id] = summary;
        });

        setHistorySummary(agg);
      } catch (err) {
        console.error("Failed to load historical attendance", err);
      } finally {
        setLoadingHistory(false);
      }
    };

    if (employees.length > 0) {
      fetchHistory();
    }
  }, [historyRange, employees, holidays]);

  const isSunday = dayjs(selectedDate).day() === 0;
  const currentHoliday = holidays.find(
    (h) => dayjs(h.date).format("YYYY-MM-DD") === selectedDate,
  );
  const isOffOrHoliday = Boolean(currentHoliday || isSunday);

  const modalHoliday = holidays.find(
    (h) => dayjs(h.date).format("YYYY-MM-DD") === modalForm.attendanceDate,
  );
  const modalIsSunday = Boolean(
    modalForm.attendanceDate && dayjs(modalForm.attendanceDate).day() === 0,
  );
  const modalIsOffOrHoliday = Boolean(modalHoliday || modalIsSunday);

  // Sync bulk roster when employees or records load
  useEffect(() => {
    const roster = {};
    employees.forEach((emp) => {
      const existing = records.find(
        (r) =>
          ((r.employee?._id || r.employee) === emp._id ||
            r.employeeId === emp.employeeId) &&
          dayjs(r.date).format("YYYY-MM-DD") === selectedDate,
      );

      let defaultStatus = "present";
      if (currentHoliday) defaultStatus = "holiday";
      else if (isSunday) defaultStatus = "week-off";

      roster[emp._id] = {
        status: isOffOrHoliday
          ? defaultStatus
          : existing?.status || defaultStatus,
        checkIn: existing ? getRecordHHMM(existing, "in") : "09:00",
        checkOut: existing ? getRecordHHMM(existing, "out") : "18:00",
        overtimeHours: existing?.overtimeHours || 0,
        notes: existing?.notes || "",
        recordId: existing?._id,
      };
    });
    setBulkRoster(roster);
  }, [
    employees,
    records,
    selectedDate,
    currentHoliday,
    isSunday,
    isOffOrHoliday,
  ]);

  // Table Data
  const tableData = employees.map((emp) => {
    const beforeJoin = isDateBeforeJoin(selectedDate, emp);
    const existing = beforeJoin
      ? null
      : records.find(
          (r) =>
            (r.employee?._id || r.employee) === emp._id ||
            r.employeeId === emp.employeeId,
        );

    let defaultStatus = "Absent";
    if (beforeJoin) defaultStatus = "-";
    else if (currentHoliday) defaultStatus = "Public holiday";
    else if (isSunday) defaultStatus = "Week off";

    const status = beforeJoin
      ? "-"
      : isOffOrHoliday
        ? defaultStatus
        : existing?.status || defaultStatus;
    const rawInHHMM = existing ? getRecordHHMM(existing, "in") : "";
    const rawOutHHMM = existing ? getRecordHHMM(existing, "out") : "";
    const checkIn =
      beforeJoin || isOffOrHoliday
        ? "—"
        : rawInHHMM
          ? formatTime12h(rawInHHMM)
          : "—";
    const checkOut =
      beforeJoin || isOffOrHoliday
        ? "—"
        : rawOutHHMM
          ? formatTime12h(rawOutHHMM)
          : "—";

    const summary = historySummary[emp._id] || {
      present: 0,
      absent: 0,
      halfDay: 0,
      leave: 0,
      weekOff: 0,
      holiday: 0,
      overtimeDays: 0,
      overtimeHours: 0,
      totalRecords: 0,
    };

    // Calculate total calendar days in the selected range for this employee
    let totalRangeDays = summary.totalRangeDays || 30;
    if (!summary.totalRangeDays) {
      if (historyRange === "30") totalRangeDays = 30;
      else if (historyRange === "60") totalRangeDays = 60;
      else if (historyRange === "90") totalRangeDays = 90;
      else if (historyRange === "lifetime") {
        const join = emp.joinDate
          ? dayjs(emp.joinDate)
          : dayjs().subtract(29, "day");
        totalRangeDays = Math.max(1, dayjs().diff(join, "day") + 1);
      }
    }

    return {
      empId: emp._id,
      employeeCode: emp.employeeId,
      name: `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || emp.name,
      department: emp.department || "General",
      joiningDate: emp.joinDate
        ? dayjs(emp.joinDate).format("DD MMM YYYY")
        : "—",
      status: beforeJoin
        ? "-"
        : status.charAt(0).toUpperCase() + status.slice(1).replace("-", " "),
      rawStatus: beforeJoin ? "not-joined" : existing?.status || defaultStatus,
      isBeforeJoin: beforeJoin,
      checkIn,
      checkOut,
      checkInTime: rawInHHMM || "09:00",
      checkOutTime: rawOutHHMM || "18:00",
      overtimeHours: beforeJoin ? 0 : existing?.overtimeHours || 0,
      adminNotes: existing?.notes || existing?.adminNotes || "",
      recordId: existing?._id,
      summary,
      totalRangeDays,
    };
  });

  const filteredData = tableData.filter((row) => {
    const matchesSearch =
      row.name.toLowerCase().includes(search.toLowerCase()) ||
      (row.employeeCode || "").toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (filterStatus === "All day statuses") return true;
    return row.status.toLowerCase().includes(filterStatus.toLowerCase());
  });

  const handleExportAttendanceExcel = () => {
    if (!filteredData || filteredData.length === 0) {
      message.warning("No attendance records available to export.");
      return;
    }

    if (historyRange === "daily") {
      const headers = [
        "Date",
        "Employee ID",
        "Employee Name",
        "Department",
        "Check-in",
        "Check-out",
        "Day Status",
        "Overtime (hrs)",
      ];
      const rows = filteredData.map((r) => [
        dayjs(selectedDate).format("DD MMM YYYY"),
        r.employeeCode || "",
        r.name || "",
        r.department || "",
        r.checkIn || "—",
        r.checkOut || "—",
        r.isBeforeJoin ? `- (Joined on ${r.joiningDate})` : r.status || "",
        Number(r.overtimeHours || 0),
      ]);
      downloadExcelCsv(`attendance-daily-${selectedDate}.csv`, headers, rows);
      message.success(
        `Exported daily attendance (${selectedDate}) to Excel CSV.`,
      );
      return;
    }

    const rangeLabel =
      historyRange === "lifetime" ? "lifetime" : `last-${historyRange}-days`;
    const headers = [
      "Employee ID",
      "Employee Name",
      "Department",
      "Joining Date",
      "Range Days",
      "Present Days",
      "Absent Days",
      "Half Days",
      "Leaves",
      "Week Offs",
      "Holidays",
      "Overtime (Days)",
      "Overtime (Hrs)",
      "Attendance %",
    ];
    const rows = filteredData.map((r) => {
      const s = r.summary || {};
      const totalDays = r.totalRangeDays || 30;
      const recordedDays =
        (s.present || 0) +
        (s.halfDay || 0) +
        (s.leave || 0) +
        (s.weekOff || 0) +
        (s.holiday || 0) +
        (s.absent || 0);
      const unrecordedAbsent = Math.max(0, totalDays - recordedDays);
      const totalAbsent = (s.absent || 0) + unrecordedAbsent;
      const effectivePresent = (s.present || 0) + (s.halfDay || 0) * 0.5;
      const workingDays = Math.max(
        1,
        totalDays - (s.weekOff || 0) - (s.holiday || 0),
      );
      const pct = Math.min(
        100,
        Math.max(0, Math.round((effectivePresent / workingDays) * 100)),
      );

      return [
        r.employeeCode || "",
        r.name || "",
        r.department || "",
        r.joiningDate || "",
        totalDays,
        Number(s.present || 0),
        totalAbsent,
        Number(s.halfDay || 0),
        Number(s.leave || 0),
        Number(s.weekOff || 0),
        Number(s.holiday || 0),
        Number(s.overtimeDays || 0),
        Number(s.overtimeHours || 0),
        `${pct}%`,
      ];
    });
    downloadExcelCsv(`attendance-${rangeLabel}-${todayStr}.csv`, headers, rows);
    message.success(
      `Exported ${historyRange === "lifetime" ? "Lifetime" : `Previous ${historyRange} Days`} attendance to Excel CSV.`,
    );
  };

  // Open modal for manual add/edit
  const openAddModal = (row = null) => {
    if (row) {
      setEditingId(row.recordId || null);
      setModalForm({
        employeeQuery: row.name || row.employeeCode,
        attendanceDate: selectedDate,
        dayStatus: row.status || "Present",
        manualCheckInTime: row.checkInTime || "09:00",
        manualCheckOutTime: row.checkOutTime || "18:00",
        overtimeHours: row.overtimeHours || 0,
        adminNotes: row.adminNotes || "",
      });
    } else {
      setEditingId(null);
      setModalForm({
        employeeQuery: employees[0]?.name || "",
        attendanceDate: selectedDate,
        dayStatus: currentHoliday
          ? "Public holiday"
          : isSunday
            ? "Week off"
            : "Present",
        manualCheckInTime: "09:00",
        manualCheckOutTime: "18:00",
        overtimeHours: 0,
        adminNotes: "",
      });
    }
    setModalOpen(true);
  };

  const handleSaveModal = async () => {
    try {
      const emp =
        employees.find(
          (e) =>
            (e._id && e._id === modalForm.employeeQuery) ||
            (e.id && e.id === modalForm.employeeQuery) ||
            `${e.firstName || ""} ${e.lastName || ""}`.trim() ===
              modalForm.employeeQuery ||
            e.name === modalForm.employeeQuery ||
            e.employeeId === modalForm.employeeQuery,
        ) || employees[0];

      if (!emp) {
        message.error("Please select a valid employee.");
        return;
      }

      if (isFutureDate(modalForm.attendanceDate)) {
        message.error("Cannot mark attendance for future dates.");
        return;
      }

      if (isDateBeforeJoin(modalForm.attendanceDate, emp)) {
        message.error(
          `Cannot mark attendance for ${emp.firstName || emp.name || emp.employeeId} before their joining date (${dayjs(emp.joinDate).format("DD MMM YYYY")}).`,
        );
        return;
      }

      const effectiveDayStatus = modalHoliday
        ? "Public holiday"
        : modalIsSunday
          ? "Week off"
          : modalForm.dayStatus;
      const statusFormatted = effectiveDayStatus
        .toLowerCase()
        .replace(/\s+/g, "-");

      const payload = {
        employee: emp._id || emp.id,
        employeeId: emp.employeeId,
        date: modalForm.attendanceDate,
        status: statusFormatted,
        checkInTime: modalIsOffOrHoliday
          ? undefined
          : modalForm.manualCheckInTime,
        checkOutTime: modalIsOffOrHoliday
          ? undefined
          : modalForm.manualCheckOutTime,
        overtimeHours: Number(modalForm.overtimeHours) || 0,
        notes: modalForm.adminNotes,
      };

      if (editingId) {
        await attendanceAPI.update(editingId, payload);
        message.success("Attendance updated successfully.");
      } else {
        await attendanceAPI.mark(payload);
        message.success("Attendance saved successfully.");
      }

      setModalOpen(false);
      loadAttendance();
    } catch (err) {
      console.error("Save modal error:", err);
      message.error(
        err.response?.data?.message ||
          err.message ||
          "Failed to save attendance.",
      );
    }
  };

  // Bulk Save Single Row
  const handleSaveSingleRow = async (emp) => {
    if (isFutureDate(selectedDate)) {
      message.error("Cannot mark attendance for future dates.");
      return;
    }
    if (isDateBeforeJoin(selectedDate, emp)) {
      message.error(
        `Cannot mark attendance for ${emp.firstName || emp.name || emp.employeeId} before their joining date (${dayjs(emp.joinDate).format("DD MMM YYYY")}).`,
      );
      return;
    }
    const empId = emp._id || emp.id;
    setSavingRowId(empId);
    const row =
      bulkRoster[empId] || bulkRoster[emp._id] || bulkRoster[emp.id] || {};
    try {
      const forcedOffStatus = currentHoliday
        ? "holiday"
        : isSunday
          ? "week-off"
          : null;
      const payload = {
        employee: empId,
        employeeId: emp.employeeId,
        date: selectedDate,
        status: forcedOffStatus || row.status || "present",
        checkInTime: isOffOrHoliday ? undefined : (row.checkIn ?? ""),
        checkOutTime: isOffOrHoliday ? undefined : (row.checkOut ?? ""),
        overtimeHours: Number(row.overtimeHours) || 0,
        notes: row.notes || "",
      };

      if (row.recordId) {
        await attendanceAPI.update(row.recordId, payload);
      } else {
        await attendanceAPI.mark(payload);
      }
      message.success(`Saved attendance for ${emp.firstName || emp.name}`);
      await loadAttendance();
    } catch (err) {
      console.error("Save single row error:", err);
      message.error(
        err.response?.data?.message || err.message || "Failed to save entry",
      );
    } finally {
      setSavingRowId(null);
    }
  };

  // Bulk Save All Employees
  const handleSaveAllBulk = async () => {
    if (isFutureDate(selectedDate)) {
      message.error("Cannot mark attendance for future dates.");
      return;
    }
    const eligibleEmployees = employees.filter(
      (emp) => !isDateBeforeJoin(selectedDate, emp),
    );

    if (eligibleEmployees.length === 0) {
      message.error(
        `Cannot mark bulk attendance on ${dayjs(selectedDate).format("DD MMM YYYY")}: no employees had joined by this date.`,
      );
      return;
    }

    setBulkSaving(true);
    try {
      const forcedOffStatus = currentHoliday
        ? "holiday"
        : isSunday
          ? "week-off"
          : null;
      const records = eligibleEmployees.map((emp) => {
        const row = bulkRoster[emp._id] || {};
        return {
          employee: emp._id,
          employeeId: emp.employeeId,
          status: forcedOffStatus || row.status || "present",
          checkInTime: isOffOrHoliday ? "" : (row.checkIn ?? ""),
          checkOutTime: isOffOrHoliday ? "" : (row.checkOut ?? ""),
          overtimeHours: Number(row.overtimeHours) || 0,
          notes: row.notes || "",
        };
      });

      await attendanceAPI.bulkMark({
        date: selectedDate,
        records,
      });
      message.success("Eligible attendance records saved successfully!");
      await loadAttendance();
    } catch (err) {
      message.error(err.response?.data?.message || "Bulk save failed.");
    } finally {
      setBulkSaving(false);
    }
  };

  // Save New Holiday
  const handleCreateHoliday = async () => {
    if (!holidayForm.name.trim() || !holidayForm.date) {
      message.error("Holiday name and date are required.");
      return;
    }
    setHolidaySaving(true);
    try {
      await holidayAPI.create(holidayForm);
      message.success("Holiday added successfully.");
      setHolidayModalOpen(false);
      setHolidayForm({
        name: "",
        date: dayjs().format("YYYY-MM-DD"),
        description: "",
      });
      loadHolidays();
    } catch (err) {
      message.error(err.response?.data?.message || "Failed to add holiday.");
    } finally {
      setHolidaySaving(false);
    }
  };

  // Delete Holiday
  const handleDeleteHoliday = async (id) => {
    try {
      await holidayAPI.delete(id);
      message.success("Holiday removed.");
      loadHolidays();
    } catch (err) {
      message.error("Failed to delete holiday.");
    }
  };

  // Mark all bulk present or other status (skip employees who had not joined on selectedDate)
  const handleMarkAllBulk = (targetStatus) => {
    const updated = { ...bulkRoster };
    employees.forEach((emp) => {
      if (isDateBeforeJoin(selectedDate, emp)) return;
      const isPresent = targetStatus === "present";
      updated[emp._id] = {
        ...(updated[emp._id] || {}),
        status: targetStatus,
        checkIn: targetStatus === "absent" ? "" : (updated[emp._id]?.checkIn || (isPresent ? "09:00" : "")),
        checkOut: targetStatus === "absent" ? "" : (updated[emp._id]?.checkOut || (isPresent ? "18:00" : "")),
      };
    });
    setBulkRoster(updated);
    message.info(`Set all eligible employees to ${targetStatus}`);
  };

  // Stats calculation (exclude employees who had not joined by selectedDate)
  const normStatus = (val) =>
    (val || "")
      .toLowerCase()
      .replace(/[-_\s]+/g, " ")
      .trim();
  const activeDayRows = tableData.filter((r) => !r.isBeforeJoin);
  const presentCount = activeDayRows.filter((r) =>
    ["present", "late", "half day"].includes(normStatus(r.status)),
  ).length;
  const absentCount = activeDayRows.filter(
    (r) => normStatus(r.status) === "absent",
  ).length;
  const leaveCount = activeDayRows.filter((r) =>
    ["paid leave", "unpaid leave", "leave", "on leave"].includes(
      normStatus(r.status),
    ),
  ).length;

  const loadEmployeeCalendar = useCallback(async () => {
    if (!viewingEmployee) return;
    const empId = viewingEmployee._id || viewingEmployee.id;
    if (!empId) return;
    setCalLoading(true);
    try {
      const res = await attendanceAPI.list({
        employee: empId,
        month: calMonth,
        year: calYear,
        limit: 100,
      });
      setCalRecords(res.data?.attendance || res.data?.data?.attendance || []);
    } catch (err) {
      console.error("Failed to load employee calendar attendance:", err);
      message.error("Failed to load employee attendance calendar.");
    } finally {
      setCalLoading(false);
    }
  }, [viewingEmployee, calMonth, calYear, message]);

  useEffect(() => {
    loadEmployeeCalendar();
  }, [loadEmployeeCalendar]);

  const openEmployeeSheet = (row) => {
    const empObj =
      employees.find(
        (e) =>
          e._id === row.empId ||
          e.id === row.empId ||
          e.employeeId === row.employeeCode
      ) || {
        _id: row.empId,
        name: row.name,
        employeeId: row.employeeCode,
        department: row.department,
        joinDate: row.joinDate,
      };
    setCalMonth(dayjs().month() + 1);
    setCalYear(dayjs().year());
    setViewingEmployee(empObj);
  };

  const handlePrintAttendanceSheet = async (empName, monthLabel, yearVal) => {
    const node = sheetPrintRef.current;
    if (!node || printingPdf || calLoading) return;
    setPrintingPdf(true);
    try {
      const canvas = await html2canvas(node, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        onclone: (clonedDoc) => {
          const clonedSheet = clonedDoc.querySelector("[data-attendance-pdf-sheet]");
          if (clonedSheet) {
            clonedSheet.style.width = "1120px";
            clonedSheet.style.padding = "16px";
            clonedSheet.style.background = "#ffffff";
          }
          const pdfHeader = clonedDoc.querySelector("[data-attendance-pdf-header]");
          if (pdfHeader) {
            pdfHeader.style.display = "flex";
          }
        },
      });

      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: "a4",
      });

      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 8;
      const maxW = pageW - margin * 2;
      const maxH = pageH - margin * 2;

      const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
      const renderW = canvas.width * ratio;
      const renderH = canvas.height * ratio;
      const offsetX = (pageW - renderW) / 2;
      const offsetY = margin;

      pdf.addImage(imgData, "PNG", offsetX, offsetY, renderW, renderH, undefined, "FAST");
      const safeEmp = String(empName || "Employee")
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, "_");
      pdf.save(`Attendance_Sheet_${safeEmp}_${monthLabel}_${yearVal}.pdf`);
      message.success(`Downloaded ${monthLabel} ${yearVal} attendance sheet PDF.`);
    } catch (err) {
      console.error("Failed to generate attendance sheet PDF:", err);
      message.error("Failed to generate attendance sheet PDF.");
    } finally {
      setPrintingPdf(false);
    }
  };

  return (
    <>
      {viewingEmployee ? (() => {
        const MONTH_NAMES = [
          "January", "February", "March", "April", "May", "June",
          "July", "August", "September", "October", "November", "December",
        ];
        const curYr = dayjs().year();
        const yearOptions = [curYr - 2, curYr - 1, curYr, curYr + 1];

        const empName =
          viewingEmployee.name ||
          `${viewingEmployee.firstName || ""} ${viewingEmployee.lastName || ""}`.trim() ||
          "Employee";
        const joinStr = getJoinDateStr(viewingEmployee);
        const joinFormatted = joinStr ? dayjs(joinStr).format("DD MMM YYYY") : "Not set";

        // Deduplicate calendar records by YYYY-MM-DD
        const calMap = new Map();
        calRecords.forEach((rec) => {
          const dk =
            typeof rec.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rec.date.trim())
              ? rec.date.trim()
              : dayjs(rec.date).format("YYYY-MM-DD");
          const existing = calMap.get(dk);
          if (!existing) {
            calMap.set(dk, rec);
          } else {
            const rT = new Date(rec.updatedAt || rec.createdAt || 0).getTime();
            const eT = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
            if (rT >= eT) calMap.set(dk, rec);
          }
        });

        // Holiday map by YYYY-MM-DD
        const holMap = new Map();
        holidays.forEach((h) => {
          if (!h?.date) return;
          const hk =
            typeof h.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(h.date.trim())
              ? h.date.trim()
              : dayjs(h.date).format("YYYY-MM-DD");
          holMap.set(hk, h);
        });

        const daysInCalMonth = dayjs(new Date(calYear, calMonth - 1, 1)).daysInMonth();
        const firstWeekday = dayjs(new Date(calYear, calMonth - 1, 1)).day(); // 0=Sun..6=Sat

        // Compute monthly summary & day cells
        const calStats = {
          present: 0,
          absent: 0,
          halfDay: 0,
          paidLeave: 0,
          unpaidLeave: 0,
          weekOff: 0,
          holiday: 0,
          overtimeHrs: 0,
        };

        const dayCells = [];
        for (let i = 0; i < firstWeekday; i++) {
          dayCells.push(null);
        }

        for (let d = 1; d <= daysInCalMonth; d++) {
          const dateStr = `${calYear}-${String(calMonth).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
          const isJoiningDay = Boolean(joinStr && dateStr === joinStr);
          const beforeJoin = Boolean(joinStr && dateStr < joinStr);
          const isFuture = dateStr > todayStr;
          const hol = holMap.get(dateStr) || null;
          const isSun = dayjs(dateStr).day() === 0;
          const rec = calMap.get(dateStr) || null;

          let statusLabel = "Absent";
          let pillClass = "red";
          let checkInTxt = "";
          let checkOutTxt = "";
          const otHrs = Number(rec?.overtimeHours || 0);

          if (beforeJoin) {
            statusLabel = "Before joining";
            pillClass = "";
          } else if (hol) {
            statusLabel = hol.name ? `Holiday: ${hol.name}` : "Holiday";
            pillClass = "amber";
            if (!isFuture) calStats.holiday++;
          } else if (isSun) {
            statusLabel = "Week Off";
            pillClass = "amber";
            if (!isFuture) calStats.weekOff++;
          } else if (isFuture) {
            statusLabel = "Upcoming";
            pillClass = "";
          } else if (rec) {
            const st = (rec.status || "").toLowerCase().replace(/[-_\s]+/g, " ").trim();
            if (st === "present" || st === "late") {
              statusLabel = st === "late" ? "Late" : "Present";
              pillClass = "green";
              calStats.present++;
            } else if (st === "half day") {
              statusLabel = "Half Day";
              pillClass = "amber";
              calStats.halfDay++;
            } else if (st === "paid leave" || st === "on leave" || st === "leave") {
              statusLabel = "Paid Leave";
              pillClass = "blue";
              calStats.paidLeave++;
            } else if (st === "unpaid leave") {
              statusLabel = "Unpaid Leave";
              pillClass = "red";
              calStats.unpaidLeave++;
            } else {
              statusLabel = "Absent";
              pillClass = "red";
              calStats.absent++;
            }

            const inHHMM = getRecordHHMM(rec, "in");
            const outHHMM = getRecordHHMM(rec, "out");
            if (inHHMM) checkInTxt = formatTime12h(inHHMM);
            if (outHHMM) checkOutTxt = formatTime12h(outHHMM);
          } else {
            statusLabel = "Absent";
            pillClass = "red";
            calStats.absent++;
          }

          if (!beforeJoin && otHrs > 0) {
            calStats.overtimeHrs = Math.round((calStats.overtimeHrs + otHrs) * 100) / 100;
          }

          dayCells.push({
            day: d,
            dateStr,
            isJoiningDay,
            beforeJoin,
            isFuture,
            hol,
            isSun,
            statusLabel,
            pillClass,
            checkInTxt,
            checkOutTxt,
            otHrs,
            notes: rec?.notes || "",
          });
        }

        return (
          <>
            <div className="crumb">
              DD UPVC <span style={{ margin: "0 6px" }}>/</span> ATTENDANCE &amp; LEAVE{" "}
              <span style={{ margin: "0 6px" }}>/</span> {empName.toUpperCase()}
            </div>

            <div className="pagehead" style={{ alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <button
                  className="btn"
                  onClick={() => setViewingEmployee(null)}
                  style={{ fontWeight: 700 }}
                >
                  ← Back
                </button>
                <div>
                  <h1 style={{ marginBottom: 2 }}>{empName}</h1>
                  <p style={{ margin: 0 }}>
                    {viewingEmployee.employeeId || "EMP"}
                    {viewingEmployee.department ? ` · ${viewingEmployee.department}` : ""}
                    {" · "}
                    <b style={{ color: "var(--navy)" }}>Joining Date: {joinFormatted}</b>
                  </p>
                </div>
              </div>

              <div className="actions" style={{ alignItems: "center" }}>
                <select
                  className="btn"
                  value={calMonth}
                  onChange={(e) => setCalMonth(Number(e.target.value))}
                  style={{ fontWeight: 600, color: "var(--navy)", padding: "8px 12px" }}
                >
                  {MONTH_NAMES.map((mName, idx) => (
                    <option key={mName} value={idx + 1}>
                      {mName}
                    </option>
                  ))}
                </select>
                <select
                  className="btn"
                  value={calYear}
                  onChange={(e) => setCalYear(Number(e.target.value))}
                  style={{ fontWeight: 600, color: "var(--navy)", padding: "8px 12px" }}
                >
                  {yearOptions.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
                <button
                  className="btn primary"
                  type="button"
                  disabled={calLoading || printingPdf}
                  onClick={() =>
                    handlePrintAttendanceSheet(
                      empName,
                      MONTH_NAMES[calMonth - 1],
                      calYear
                    )
                  }
                  style={{ fontWeight: 700 }}
                >
                  {printingPdf ? "Generating PDF..." : "Print Attendance Sheet"}
                </button>
              </div>
            </div>

            <div ref={sheetPrintRef} data-attendance-pdf-sheet="true">
              {/* PDF-only Employee & Period Header */}
              <div
                data-attendance-pdf-header="true"
                style={{
                  display: "none",
                  justifyContent: "space-between",
                  alignItems: "flex-end",
                  paddingBottom: 12,
                  marginBottom: 14,
                  borderBottom: "2px solid #0f172a",
                }}
              >
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", letterSpacing: 0.6 }}>
                    DD UPVC · ATTENDANCE &amp; LEAVE
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: "#0f172a", marginTop: 2 }}>
                    {empName}
                  </div>
                  <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                    {viewingEmployee.employeeId || "EMP"}
                    {viewingEmployee.department ? ` · ${viewingEmployee.department}` : ""}
                    {" · "}
                    <b>Joining Date: {joinFormatted}</b>
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 15, fontWeight: 800, color: "#0f172a" }}>
                    {MONTH_NAMES[calMonth - 1]} {calYear}
                  </div>
                  <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                    Generated on {dayjs().format("DD MMM YYYY, hh:mm A")}
                  </div>
                </div>
              </div>

            {/* Monthly Summary Strip */}
            <div className="grid stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
              <div className="card stat">
                <div className="statrow"><span>Present</span><span className="staticon">✓</span></div>
                <strong style={{ color: "var(--green)" }}>{calStats.present}</strong>
              </div>
              <div className="card stat">
                <div className="statrow"><span>Absent</span><span className="staticon">!</span></div>
                <strong style={{ color: "var(--red)" }}>{calStats.absent + calStats.unpaidLeave}</strong>
              </div>
              <div className="card stat">
                <div className="statrow"><span>Half Day</span><span className="staticon">◐</span></div>
                <strong style={{ color: "var(--amber)" }}>{calStats.halfDay}</strong>
              </div>
              <div className="card stat">
                <div className="statrow"><span>Paid Leave</span><span className="staticon">◷</span></div>
                <strong style={{ color: "var(--blue)" }}>{calStats.paidLeave}</strong>
              </div>
              <div className="card stat">
                <div className="statrow"><span>Week Offs</span><span className="staticon">☀</span></div>
                <strong>{calStats.weekOff}</strong>
              </div>
              <div className="card stat">
                <div className="statrow"><span>Holidays</span><span className="staticon">★</span></div>
                <strong>{calStats.holiday}</strong>
              </div>
              <div className="card stat">
                <div className="statrow"><span>Overtime</span><span className="staticon">+</span></div>
                <strong style={{ color: "var(--blue)" }}>{calStats.overtimeHrs} hrs</strong>
              </div>
            </div>

            {/* Big Monthly Calendar */}
            <div className="card" style={{ padding: 16 }}>
              <div className="cardhead" style={{ padding: "0 0 12px", borderBottom: "1px solid var(--line)", marginBottom: 14 }}>
                <div>
                  <h2>
                    Attendance Sheet — {MONTH_NAMES[calMonth - 1]} {calYear}
                  </h2>
                  <small className="muted">
                    Daily check-in, check-out, status, overtime, week-offs, holidays &amp; joining date for {empName}.
                  </small>
                </div>
                {calLoading && (
                  <span style={{ fontSize: 12, fontWeight: 600, color: "var(--blue)" }}>
                    Loading calendar...
                  </span>
                )}
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
                  gap: 8,
                }}
              >
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((dayName, idx) => (
                  <div
                    key={dayName}
                    style={{
                      textAlign: "center",
                      fontWeight: 700,
                      fontSize: 12,
                      padding: "8px 4px",
                      borderRadius: 6,
                      background: idx === 0 ? "#fef3c7" : "#f1f5f9",
                      color: idx === 0 ? "#92400e" : "var(--navy)",
                    }}
                  >
                    {dayName}
                  </div>
                ))}

                {dayCells.map((cell, idx) => {
                  if (!cell) {
                    return (
                      <div
                        key={`empty-${idx}`}
                        style={{
                          minHeight: 108,
                          borderRadius: 8,
                          background: "#f8fafc",
                          border: "1px dashed #e2e8f0",
                        }}
                      />
                    );
                  }

                  const isToday = cell.dateStr === todayStr;
                  const bgColor = cell.isJoiningDay
                    ? "#eff6ff"
                    : cell.beforeJoin || cell.isFuture
                    ? "#f8fafc"
                    : cell.hol || cell.isSun
                    ? "#fffbeb"
                    : "#ffffff";

                  return (
                    <div
                      key={cell.dateStr}
                      style={{
                        minHeight: 108,
                        borderRadius: 8,
                        padding: 8,
                        background: bgColor,
                        border: cell.isJoiningDay
                          ? "2px solid #2563eb"
                          : isToday
                          ? "2px solid var(--navy)"
                          : "1px solid #e2e8f0",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        gap: 4,
                        opacity: cell.beforeJoin ? 0.6 : 1,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                        <span style={{ fontWeight: 800, fontSize: 13, color: "var(--navy)" }}>
                          {cell.day}
                        </span>
                        {cell.isJoiningDay && (
                          <span
                            style={{
                              fontSize: 9,
                              fontWeight: 800,
                              background: "#2563eb",
                              color: "#ffffff",
                              padding: "2px 5px",
                              borderRadius: 4,
                            }}
                          >
                            JOINED
                          </span>
                        )}
                        {isToday && !cell.isJoiningDay && (
                          <span
                            style={{
                              fontSize: 9,
                              fontWeight: 700,
                              background: "var(--navy)",
                              color: "#ffffff",
                              padding: "2px 5px",
                              borderRadius: 4,
                            }}
                          >
                            TODAY
                          </span>
                        )}
                      </div>

                      <div>
                        {cell.pillClass ? (
                          <span
                            className={`pill ${cell.pillClass}`}
                            style={{ fontSize: 10, padding: "2px 6px", display: "inline-block", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                            title={cell.statusLabel}
                          >
                            {cell.statusLabel}
                          </span>
                        ) : (
                          <span style={{ fontSize: 11, color: "#94a3b8", fontWeight: 600 }}>
                            {cell.statusLabel}
                          </span>
                        )}
                      </div>

                      <div style={{ fontSize: 10.5, color: "#475569", lineHeight: 1.35 }}>
                        {(cell.checkInTxt || cell.checkOutTxt) && (
                          <div>
                            <div>In: <b>{cell.checkInTxt || "—"}</b></div>
                            <div>Out: <b>{cell.checkOutTxt || "—"}</b></div>
                          </div>
                        )}
                        {cell.otHrs > 0 && (
                          <div style={{ color: "#1d4ed8", fontWeight: 700, marginTop: 2 }}>
                            +{cell.otHrs} hrs OT
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            </div>
          </>
        );
      })() : (
      <>
      <div className="crumb">
        DD UPVC <span style={{ margin: "0 6px" }}>/</span> ATTENDANCE & LEAVE
      </div>
      <div className="pagehead">
        <div>
          <h1>Attendance & Leave</h1>
          <p>
            Clock-in/out, shifts, leave requests, overtime, bulk attendance and
            holiday calendar.
          </p>
        </div>
        <div className="actions">
          <button
            className={`btn ${activeTab === "daily" ? "primary" : ""}`}
            onClick={() => setActiveTab("daily")}
          >
            Daily Register
          </button>
          <button
            className={`btn ${activeTab === "bulk" ? "primary" : ""}`}
            onClick={() => setActiveTab("bulk")}
          >
            ⚡ Bulk Attendance
          </button>
          <button
            className={`btn ${activeTab === "holidays" ? "primary" : ""}`}
            onClick={() => setActiveTab("holidays")}
          >
            📅 Holidays & Week-offs ({holidays.length})
          </button>
          <button className="btn" onClick={() => openAddModal()}>
            ＋ Add manual attendance
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid stats">
        <div className="card stat">
          <div className="statrow">
            <span>Present today</span>
            <span className="staticon">✓</span>
          </div>
          <strong>{presentCount}</strong>
          <span className="trend">Daily attendance count</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Absent</span>
            <span className="staticon">!</span>
          </div>
          <strong>{absentCount}</strong>
          <span className="trend">Needs review</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>On leave</span>
            <span className="staticon">◷</span>
          </div>
          <strong>{leaveCount}</strong>
          <span className="trend">Approved leave</span>
        </div>
        <div className="card stat">
          <div className="statrow">
            <span>Calendar rule</span>
            <span className="staticon">▦</span>
          </div>
          <strong>
            {currentHoliday
              ? "Holiday"
              : isSunday
                ? "Sunday (Week Off)"
                : "Working Day"}
          </strong>
          <span className="trend">
            {currentHoliday ? currentHoliday.name : "Automated holiday logic"}
          </span>
        </div>
      </div>

      {/* TAB 1: DAILY REGISTER */}
      {activeTab === "daily" && (
        <div className="card">
          <div className="cardhead">
            <div>
              <h2>Manual attendance register</h2>
              <small className="muted">
                Admin can record or correct check-in/out times, overtime, and
                day status.
              </small>
            </div>
            <div className="actions" style={{ alignItems: "center" }}>
              <button className="btn" onClick={handleExportAttendanceExcel}>
                ⬇ Export Excel
              </button>

              {/* Employee Attendance Range Dropdown Option */}
              <div
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: "var(--navy)",
                  }}
                >
                  Employee attendance:
                </span>
                <select
                  className="btn"
                  style={{
                    fontWeight: 600,
                    color: "var(--navy)",
                    padding: "7px 10px",
                  }}
                  value={historyRange}
                  onChange={(e) => setHistoryRange(e.target.value)}
                >
                  <option value="daily">Single Day View</option>
                  <option value="30">Previous 30 Days</option>
                  <option value="60">Previous 60 Days</option>
                  <option value="90">Previous 90 Days</option>
                  <option value="lifetime">
                    Lifetime (Joining to Present)
                  </option>
                </select>
              </div>

              <button className="btn primary" onClick={() => openAddModal()}>
                ＋ Add attendance
              </button>
            </div>
          </div>

          <div
            className="toolbar"
            style={{ padding: "14px 16px 0", marginBottom: 0 }}
          >
            {historyRange === "daily" ? (
              <input
                type="date"
                max={todayStr}
                value={selectedDate}
                onChange={(e) => {
                  const val = e.target.value;
                  if (isFutureDate(val)) {
                    message.warning(
                      "Cannot select a future date for attendance.",
                    );
                    setSelectedDate(todayStr);
                    return;
                  }
                  setSelectedDate(val);
                }}
              />
            ) : (
              <div
                style={{ fontSize: 12, fontWeight: 700, color: "var(--blue)" }}
              >
                📊 Aggregating{" "}
                {historyRange === "lifetime"
                  ? "Lifetime Attendance"
                  : `Previous ${historyRange} Days`}
              </div>
            )}
            <input
              placeholder="Search employee…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {historyRange === "daily" && (
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option>All day statuses</option>
                <option>Present</option>
                <option>Absent</option>
                <option>Week off</option>
                <option>Holiday</option>
                <option>Leave</option>
                <option>Half day</option>
              </select>
            )}
            <button className="btn" onClick={handleExportAttendanceExcel}>
              Export register
            </button>
          </div>

          <div className="tablewrap">
            {historyRange === "daily" ? (
              /* Single Date View Table */
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Employee</th>
                    <th>Check-in</th>
                    <th>Check-out</th>
                    <th>Day status</th>
                    <th>Overtime (hrs)</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredData.length > 0 ? (
                    filteredData.map((r, i) => (
                      <tr key={r.empId || i}>
                        <td>
                          <b>{dayjs(selectedDate).format("DD MMM YYYY")}</b>
                        </td>
                        <td>
                          <div className="customer">
                            <div className="miniavatar">
                              {(r.name || "U")
                                .split(" ")
                                .map((w) => w[0])
                                .slice(0, 2)
                                .join("")
                                .toUpperCase()}
                            </div>
                            <div>
                              <b>{r.name}</b>
                              <small>{r.employeeCode || r.department}</small>
                              {r.isBeforeJoin && (
                                <small
                                  style={{
                                    color: "#dc2626",
                                    fontWeight: 700,
                                    display: "block",
                                  }}
                                >
                                  Joined on {r.joiningDate}
                                </small>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>{r.checkIn}</td>
                        <td>{r.checkOut}</td>
                        <td>
                          {r.isBeforeJoin ? (
                            <span className="muted">-</span>
                          ) : (
                            statusPill(r.status)
                          )}
                        </td>
                        <td>
                          {r.overtimeHours > 0 ? (
                            <b style={{ color: "var(--blue)" }}>
                              +{r.overtimeHours} hrs
                            </b>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          <div style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                            <button
                              className="btn"
                              style={{ padding: "6px 9px" }}
                              disabled={r.isBeforeJoin}
                              title={
                                r.isBeforeJoin
                                  ? `Joined on ${r.joiningDate}`
                                  : "Edit attendance"
                              }
                              onClick={() => openAddModal(r)}
                            >
                              Edit ↗
                            </button>
                            <button
                              className="btn"
                              style={{ padding: "6px 9px" }}
                              title="View monthly attendance calendar"
                              onClick={() => openEmployeeSheet(r)}
                            >
                              View 📅
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="7">
                        <div className="emptyhint">
                          <b>No matching records</b>
                          {loading
                            ? "Loading attendance..."
                            : "No attendance found for this date."}
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              /* Historical Summary View Table (30 / 60 / 90 / Lifetime) */
              <table>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Joining Date</th>
                    <th>Present Days</th>
                    <th>Absent Days</th>
                    <th>Half Days</th>
                    <th>Leaves</th>
                    <th>Week Offs</th>
                    <th>Holidays</th>
                    <th>Overtime (Days)</th>
                    <th>Overtime (Hrs)</th>
                    <th>Attendance %</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingHistory ? (
                    <tr>
                      <td
                        colSpan="11"
                        style={{
                          textAlign: "center",
                          padding: 25,
                          color: "var(--muted)",
                        }}
                      >
                        Calculating{" "}
                        {historyRange === "lifetime"
                          ? "lifetime"
                          : `${historyRange} days`}{" "}
                        attendance summary...
                      </td>
                    </tr>
                  ) : (
                    filteredData.map((r) => {
                      const s = r.summary;
                      const totalDays = r.totalRangeDays || 30;

                      // Actual recorded absent days + untracked days within the range count as absent
                      const recordedDays =
                        s.present +
                        s.halfDay +
                        s.leave +
                        s.weekOff +
                        s.holiday +
                        s.absent;
                      const unrecordedAbsent = Math.max(
                        0,
                        totalDays - recordedDays,
                      );
                      const totalAbsent = s.absent + unrecordedAbsent;

                      // Dynamic Attendance % based on valid working days
                      const effectivePresent = s.present + s.halfDay * 0.5;
                      const workingDays = Math.max(
                        1,
                        totalDays - s.weekOff - s.holiday,
                      );
                      const pct = Math.min(
                        100,
                        Math.max(
                          0,
                          Math.round((effectivePresent / workingDays) * 100),
                        ),
                      );

                      return (
                        <tr key={r.empId}>
                          <td>
                            <div className="customer">
                              <div className="miniavatar">
                                {(r.name || "U")[0].toUpperCase()}
                              </div>
                              <div>
                                <b>{r.name}</b>
                                <small>
                                  {r.employeeCode} · {r.department}
                                </small>
                              </div>
                            </div>
                          </td>
                          <td>{r.joiningDate}</td>
                          <td>
                            <b style={{ color: "var(--green)" }}>{s.present}</b>
                            <span
                              className="muted"
                              style={{ fontSize: 11, marginLeft: 4 }}
                            >
                              / {totalDays} days
                            </span>
                          </td>
                          <td>
                            <b
                              style={{
                                color:
                                  totalAbsent > 0 ? "var(--red)" : "inherit",
                              }}
                            >
                              {totalAbsent}
                            </b>
                            <span
                              className="muted"
                              style={{ fontSize: 11, marginLeft: 4 }}
                            >
                              / {totalDays} days
                            </span>
                          </td>
                          <td>{s.halfDay}</td>
                          <td>{s.leave}</td>
                          <td>{s.weekOff}</td>
                          <td>{s.holiday}</td>
                          <td>
                            {s.overtimeDays > 0 ? (
                              <b style={{ color: "var(--blue)" }}>
                                {s.overtimeDays} days
                              </b>
                            ) : (
                              "0 days"
                            )}
                          </td>
                          <td>
                            {s.overtimeHours > 0 ? (
                              <b style={{ color: "var(--blue)" }}>
                                +{s.overtimeHours} hrs
                              </b>
                            ) : (
                              "0 hrs"
                            )}
                          </td>
                          <td>
                            <span
                              className={`pill ${pct >= 75 ? "green" : pct >= 50 ? "amber" : "red"}`}
                            >
                              {pct}%
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
          <div
            style={{
              padding: "12px 16px",
              color: "#8390a2",
              fontSize: 11,
              borderTop: "1px solid var(--line)",
            }}
          >
            Showing {filteredData.length} records ·{" "}
            {historyRange === "daily"
              ? `Daily Date: ${selectedDate}`
              : `Range: ${historyRange === "lifetime" ? "Lifetime (Since Joining)" : `Past ${historyRange} Days`}`}
          </div>
        </div>
      )}

      {/* TAB 2: BULK ATTENDANCE ROSTER */}
      {activeTab === "bulk" && (
        <div className="card">
          <div className="cardhead">
            <div>
              <h2>Bulk Attendance Entry</h2>
              <small className="muted">
                Mark, modify, and save check-in/out times and statuses for all
                employees at once.
              </small>
            </div>
            <div className="actions">
              <button
                className="btn"
                disabled={isOffOrHoliday}
                title={
                  isOffOrHoliday
                    ? "Disabled on Week Offs & Holidays"
                    : "Mark all eligible employees present"
                }
                onClick={() => handleMarkAllBulk("present")}
              >
                Mark All Present
              </button>
              <button
                className="btn"
                disabled={isOffOrHoliday}
                title={
                  isOffOrHoliday
                    ? "Disabled on Week Offs & Holidays"
                    : "Mark all eligible employees absent"
                }
                onClick={() => handleMarkAllBulk("absent")}
              >
                Mark All Absent
              </button>
              <button
                className="btn primary"
                onClick={handleSaveAllBulk}
                disabled={bulkSaving}
              >
                {bulkSaving ? "Saving All..." : "💾 Save All Roster"}
              </button>
            </div>
          </div>

          <div
            className="toolbar"
            style={{ padding: "14px 16px 0", marginBottom: 0 }}
          >
            <label style={{ fontSize: 12, fontWeight: 700 }}>
              Select Roster Date:
            </label>
            <input
              type="date"
              max={todayStr}
              value={selectedDate}
              onChange={(e) => {
                const val = e.target.value;
                if (isFutureDate(val)) {
                  message.warning(
                    "Cannot mark bulk attendance for future dates.",
                  );
                  setSelectedDate(todayStr);
                  return;
                }
                setSelectedDate(val);
              }}
            />
          </div>

          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Status</th>
                  <th>Check In</th>
                  <th>Check Out</th>
                  <th>Overtime (hrs)</th>
                  <th>Notes</th>
                  <th>Save Row</th>
                </tr>
              </thead>
              <tbody>
                {employees.map((emp) => {
                  const entry = bulkRoster[emp._id] || {};
                  const isSavingThis = savingRowId === emp._id;
                  const beforeJoin = isDateBeforeJoin(selectedDate, emp);
                  return (
                    <tr
                      key={emp._id}
                      style={
                        beforeJoin
                          ? { opacity: 0.6, background: "#f8fafc" }
                          : undefined
                      }
                    >
                      <td>
                        <div className="customer">
                          <div className="miniavatar">
                            {(emp.firstName ||
                              emp.name ||
                              "E")[0].toUpperCase()}
                          </div>
                          <div>
                            <b>
                              {emp.name ||
                                `${emp.firstName || ""} ${emp.lastName || ""}`.trim()}
                            </b>
                            <small>{emp.employeeId || emp.department}</small>
                            {beforeJoin && (
                              <div
                                style={{
                                  fontSize: 10,
                                  color: "#dc2626",
                                  fontWeight: 700,
                                  marginTop: 2,
                                }}
                              >
                                Not joined yet (Joins{" "}
                                {dayjs(emp.joinDate).format("DD MMM YYYY")})
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <select
                          disabled={beforeJoin || isOffOrHoliday}
                          title={
                            isOffOrHoliday
                              ? "Status is locked on Week Offs & Holidays"
                              : ""
                          }
                          value={
                            beforeJoin
                              ? "not-joined"
                              : isOffOrHoliday
                                ? currentHoliday
                                  ? "holiday"
                                  : "week-off"
                                : entry.status || "present"
                          }
                          onChange={(e) => {
                            setBulkRoster({
                              ...bulkRoster,
                              [emp._id]: { ...entry, status: e.target.value },
                            });
                          }}
                        >
                          {beforeJoin && (
                            <option value="not-joined">Not joined</option>
                          )}
                          <option value="present">Present</option>
                          <option value="absent">Absent</option>
                          <option value="half-day">Half day</option>
                          <option value="paid-leave">Paid leave</option>
                          <option value="unpaid-leave">Unpaid leave</option>
                          <option value="week-off">Week off</option>
                          <option value="holiday">Holiday</option>
                        </select>
                      </td>
                      <td>
                        <input
                          type="time"
                          disabled={beforeJoin || isOffOrHoliday}
                          value={isOffOrHoliday ? "" : (entry.checkIn ?? "")}
                          onChange={(e) => {
                            setBulkRoster({
                              ...bulkRoster,
                              [emp._id]: { ...entry, checkIn: e.target.value },
                            });
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="time"
                          disabled={beforeJoin || isOffOrHoliday}
                          value={isOffOrHoliday ? "" : (entry.checkOut ?? "")}
                          onChange={(e) => {
                            setBulkRoster({
                              ...bulkRoster,
                              [emp._id]: { ...entry, checkOut: e.target.value },
                            });
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          disabled={beforeJoin}
                          style={{ width: 70 }}
                          value={entry.overtimeHours || 0}
                          onChange={(e) => {
                            setBulkRoster({
                              ...bulkRoster,
                              [emp._id]: {
                                ...entry,
                                overtimeHours: e.target.value,
                              },
                            });
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          disabled={beforeJoin}
                          placeholder={
                            beforeJoin
                              ? "Before joining date"
                              : "Optional notes"
                          }
                          value={entry.notes || ""}
                          onChange={(e) => {
                            setBulkRoster({
                              ...bulkRoster,
                              [emp._id]: { ...entry, notes: e.target.value },
                            });
                          }}
                        />
                      </td>
                      <td>
                        <button
                          className="btn primary"
                          style={{ padding: "6px 12px" }}
                          disabled={beforeJoin || isSavingThis}
                          onClick={() => handleSaveSingleRow(emp)}
                        >
                          {beforeJoin
                            ? "Locked"
                            : isSavingThis
                              ? "Saving..."
                              : "Save"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: HOLIDAY MANAGEMENT */}
      {activeTab === "holidays" && (
        <div className="card">
          <div className="cardhead">
            <div>
              <h2>Official Company Holidays &amp; Week-offs</h2>
              <small className="muted">
                Employees are automatically not marked absent on these days.
                Overtime can still be added.
              </small>
            </div>
            <button
              className="btn primary"
              onClick={() => setHolidayModalOpen(true)}
            >
              ＋ Add Holiday
            </button>
          </div>

          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Holiday Name</th>
                  <th>Date</th>
                  <th>Description</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {holidays.length > 0 ? (
                  holidays.map((h) => (
                    <tr key={h._id}>
                      <td>
                        <b>{h.name}</b>
                      </td>
                      <td>{dayjs(h.date).format("DD MMMM YYYY (dddd)")}</td>
                      <td>{h.description || "Public Holiday"}</td>
                      <td>
                        <button
                          className="btn"
                          style={{
                            color: "var(--red)",
                            borderColor: "var(--red)",
                          }}
                          onClick={() => handleDeleteHoliday(h._id)}
                        >
                          Delete ✕
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="4">
                      <div className="emptyhint">
                        <b>No official holidays added</b>
                        Click '+ Add Holiday' to add company or national
                        holidays.
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Manual Attendance Modal */}
      {modalOpen && (
        <div className="modal-overlay" onClick={() => setModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="cardhead">
              <h2 id="modalTitle">
                {editingId ? "Edit manual attendance" : "Add manual attendance"}
              </h2>
              <button
                className="btn"
                id="closeModal"
                onClick={() => setModalOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="cardbody" id="modalBody">
              <div className="formgrid">
                <div className="field">
                  <label>Employee name / ID</label>
                  <select
                    value={modalForm.employeeQuery}
                    onChange={(e) =>
                      setModalForm({
                        ...modalForm,
                        employeeQuery: e.target.value,
                      })
                    }
                  >
                    {employees.map((emp) => (
                      <option
                        key={emp._id}
                        value={
                          `${emp.firstName || ""} ${emp.lastName || ""}`.trim() ||
                          emp.name
                        }
                      >
                        {`${emp.firstName || ""} ${emp.lastName || ""}`.trim() ||
                          emp.name}{" "}
                        ({emp.employeeId || "No ID"})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Attendance date</label>
                  <input
                    type="date"
                    max={todayStr}
                    placeholder="Attendance date"
                    value={modalForm.attendanceDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (isFutureDate(val)) {
                        message.warning(
                          "Cannot mark attendance for future dates.",
                        );
                        setModalForm({
                          ...modalForm,
                          attendanceDate: todayStr,
                        });
                        return;
                      }
                      const hol = holidays.find(
                        (h) => dayjs(h.date).format("YYYY-MM-DD") === val,
                      );
                      const sun = val && dayjs(val).day() === 0;
                      const autoStatus = hol
                        ? "Public holiday"
                        : sun
                          ? "Week off"
                          : modalForm.dayStatus;
                      setModalForm({
                        ...modalForm,
                        attendanceDate: val,
                        dayStatus: autoStatus,
                      });
                    }}
                  />
                </div>
                <div className="field">
                  <label>Day status</label>
                  <select
                    disabled={modalIsOffOrHoliday}
                    title={
                      modalIsOffOrHoliday
                        ? "Status is locked on Week Offs & Holidays"
                        : ""
                    }
                    value={
                      modalHoliday
                        ? "Public holiday"
                        : modalIsSunday
                          ? "Week off"
                          : modalForm.dayStatus
                    }
                    onChange={(e) =>
                      setModalForm({ ...modalForm, dayStatus: e.target.value })
                    }
                  >
                    <option>Select option</option>
                    <option>Present</option>
                    <option>Absent</option>
                    <option>Half day</option>
                    <option>Paid leave</option>
                    <option>Unpaid leave</option>
                    <option>Week off</option>
                    <option>Public holiday</option>
                  </select>
                </div>
                <div className="field">
                  <label>Manual check-in time</label>
                  <input
                    type="time"
                    disabled={modalIsOffOrHoliday}
                    placeholder="Manual check-in time"
                    value={
                      modalIsOffOrHoliday ? "" : modalForm.manualCheckInTime
                    }
                    onChange={(e) =>
                      setModalForm({
                        ...modalForm,
                        manualCheckInTime: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label>Manual check-out time</label>
                  <input
                    type="time"
                    disabled={modalIsOffOrHoliday}
                    placeholder="Manual check-out time"
                    value={
                      modalIsOffOrHoliday ? "" : modalForm.manualCheckOutTime
                    }
                    onChange={(e) =>
                      setModalForm({
                        ...modalForm,
                        manualCheckOutTime: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label>Overtime hours</label>
                  <input
                    type="number"
                    placeholder="Overtime hours"
                    min="0"
                    value={modalForm.overtimeHours}
                    onChange={(e) =>
                      setModalForm({
                        ...modalForm,
                        overtimeHours: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="field full">
                  <label>Admin notes</label>
                  <input
                    type="text"
                    placeholder="Admin notes"
                    value={modalForm.adminNotes}
                    onChange={(e) =>
                      setModalForm({ ...modalForm, adminNotes: e.target.value })
                    }
                  />
                </div>
              </div>
              <p className="muted" style={{ fontSize: 11, marginTop: 16 }}>
                Sunday is configured as week off. On public holidays attendance
                is not charged unless overtime is marked.
              </p>
            </div>
            <div className="modalfoot">
              <button
                className="btn"
                id="cancelModal"
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </button>
              <button
                className="btn primary"
                id="saveModal"
                onClick={handleSaveModal}
              >
                Save draft
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Holiday Modal */}
      {holidayModalOpen && (
        <div
          className="modal-overlay"
          onClick={() => setHolidayModalOpen(false)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="cardhead">
              <h2>Add Company Holiday</h2>
              <button
                className="btn"
                onClick={() => setHolidayModalOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="cardbody">
              <div className="formgrid">
                <div className="field">
                  <label>Holiday Name *</label>
                  <input
                    value={holidayForm.name}
                    onChange={(e) =>
                      setHolidayForm({ ...holidayForm, name: e.target.value })
                    }
                    placeholder="e.g. Diwali, Independence Day"
                  />
                </div>
                <div className="field">
                  <label>Holiday Date *</label>
                  <input
                    type="date"
                    value={holidayForm.date}
                    onChange={(e) =>
                      setHolidayForm({ ...holidayForm, date: e.target.value })
                    }
                  />
                </div>
                <div className="field full">
                  <label>Description (Optional)</label>
                  <input
                    value={holidayForm.description}
                    onChange={(e) =>
                      setHolidayForm({
                        ...holidayForm,
                        description: e.target.value,
                      })
                    }
                    placeholder="e.g. National public holiday"
                  />
                </div>
              </div>
            </div>
            <div className="modalfoot">
              <button
                className="btn"
                onClick={() => setHolidayModalOpen(false)}
              >
                Cancel
              </button>
              <button
                className="btn primary"
                disabled={holidaySaving}
                onClick={handleCreateHoliday}
              >
                {holidaySaving ? "Saving..." : "Add Holiday"}
              </button>
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </>
  );
}
