import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { Attendance, Employee, Holiday } from "../models/index.js";

const router = Router();

function isBeforeJoiningDate(attDateStr, joinDateVal) {
  if (!joinDateVal || !attDateStr) return false;
  const joinStr =
    typeof joinDateVal === "string"
      ? joinDateVal.slice(0, 10)
      : new Date(joinDateVal).toLocaleDateString("en-CA");
  return attDateStr < joinStr;
}

function getLocalTodayStr() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function isFutureAttendanceDate(attDateStr) {
  if (!attDateStr) return false;
  return attDateStr > getLocalTodayStr();
}

async function getOffOrHolidayStatus(dateStr) {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const start = new Date(y, m - 1, d, 0, 0, 0, 0);
  const end = new Date(y, m - 1, d, 23, 59, 59, 999);
  const hol = await Holiday.findOne({
    date: { $gte: start, $lte: end },
  }).lean();
  if (hol) return "holiday";
  if (new Date(y, m - 1, d).getDay() === 0) return "week-off";
  return null;
}

function computeWorkHours(checkInDate, checkOutDate) {
  if (!checkInDate || !checkOutDate) return 0;
  const startMs = checkInDate.getTime();
  const endMs = checkOutDate.getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return 0;
  return Math.round(((endMs - startMs) / 3600000) * 100) / 100;
}

function normalizeTimeStr(timeStr, rawDateTime) {
  if (typeof timeStr === "string" && /^\d{1,2}:\d{2}/.test(timeStr.trim())) {
    const [hh, mm] = timeStr.trim().split(":");
    return `${String(Number(hh)).padStart(2, "0")}:${String(Number(mm)).padStart(2, "0")}`;
  }
  if (typeof rawDateTime === "string") {
    const m = rawDateTime.match(/T(\d{2}:\d{2})/);
    if (m) return m[1];
  }
  return "";
}

function formatJoinDate(joinDateVal) {
  if (!joinDateVal) return "";
  const d = new Date(joinDateVal);
  return isNaN(d.getTime())
    ? String(joinDateVal).slice(0, 10)
    : d.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
}

// GET /api/attendance - List attendance records
router.get("/api/attendance", requireAuth, async (req, res, next) => {
  try {
    const {
      page = 1,
      limit = 50,
      employee,
      date,
      startDate,
      endDate,
      month,
      year,
      status,
    } = req.query;
    const skip = (page - 1) * limit;

    const filter = {};
    if (employee) filter.employee = employee;
    if (status) filter.status = status;

    // Date filtering
    if (startDate && endDate) {
      const [sy, sm, sd] = startDate.slice(0, 10).split("-").map(Number);
      const [ey, em, ed] = endDate.slice(0, 10).split("-").map(Number);
      const s = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
      const e = new Date(ey, em - 1, ed, 23, 59, 59, 999);
      filter.date = { $gte: s, $lte: e };
    } else if (date) {
      const [dy, dm, dd] = date.slice(0, 10).split("-").map(Number);
      const d = new Date(dy, dm - 1, dd, 0, 0, 0, 0);
      filter.date = d;
    } else if (month && year) {
      const start = new Date(Number(year), Number(month) - 1, 1, 0, 0, 0, 0);
      const end = new Date(Number(year), Number(month), 0, 23, 59, 59, 999);
      filter.date = { $gte: start, $lte: end };
    }

    const [records, total] = await Promise.all([
      Attendance.find(filter)
        .sort({ date: -1, createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .populate(
          "employee",
          "employeeId firstName lastName department designation",
        )
        .lean(),
      Attendance.countDocuments(filter),
    ]);

    return res.json({
      ok: true,
      attendance: records,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    return next(error);
  }
});

// GET /api/attendance/summary/:employeeId - Monthly summary for an employee
router.get(
  "/api/attendance/summary/:employeeId",
  requireAuth,
  async (req, res, next) => {
    try {
      const { month, year } = req.query;
      if (!month || !year) {
        return res.status(400).json({
          error: "VALIDATION_ERROR",
          message: "Month and year are required.",
        });
      }

      const start = new Date(Number(year), Number(month) - 1, 1);
      const end = new Date(Number(year), Number(month), 1);

      const [employee, records] = await Promise.all([
        Employee.findById(req.params.employeeId)
          .select("employeeId firstName lastName department")
          .lean(),
        Attendance.find({
          employee: req.params.employeeId,
          date: { $gte: start, $lt: end },
        })
          .sort({ date: 1 })
          .lean(),
      ]);

      if (!employee)
        return res
          .status(404)
          .json({ error: "NOT_FOUND", message: "Employee not found." });

      // Calculate summary
      const summary = {
        present: 0,
        absent: 0,
        halfDay: 0,
        late: 0,
        onLeave: 0,
        wfh: 0,
        holiday: 0,
        totalWorkHours: 0,
        totalOvertimeHours: 0,
      };

      records.forEach((r) => {
        if (r.status === "present") summary.present++;
        else if (r.status === "absent") summary.absent++;
        else if (r.status === "half-day") summary.halfDay++;
        else if (r.status === "late") summary.late++;
        else if (r.status === "on-leave") summary.onLeave++;
        else if (r.status === "work-from-home") summary.wfh++;
        else if (r.status === "holiday") summary.holiday++;

        summary.totalWorkHours += r.workHours || 0;
        summary.totalOvertimeHours += r.overtimeHours || 0;
      });

      return res.json({ ok: true, employee, summary, records });
    } catch (error) {
      return next(error);
    }
  },
);

// POST /api/attendance - Mark attendance
router.post("/api/attendance", requireAuth, async (req, res, next) => {
  try {
    const {
      employee,
      employeeId: inputEmpId,
      date,
      status,
      checkIn,
      checkOut,
      overtimeHours,
      overtimePayRate,
      notes,
      adminNotes,
      ...rest
    } = req.body || {};
    const empId = employee || inputEmpId;

    if (!empId || !date || !status) {
      return res.status(400).json({
        error: "VALIDATION_ERROR",
        message: "Employee, date, and status are required.",
      });
    }

    // Try finding employee by id, _id or by employeeId string
    let emp = await Employee.findById(empId).lean();
    if (!emp) {
      emp = await Employee.findOne({ employeeId: empId }).lean();
    }
    if (!emp) {
      emp = await Employee.findOne({ id: empId }).lean();
    }
    if (!emp)
      return res
        .status(404)
        .json({ error: "NOT_FOUND", message: "Employee not found." });

    const rawDateStr = date
      ? typeof date === "string"
        ? date.slice(0, 10)
        : new Date(date).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    if (isFutureAttendanceDate(rawDateStr)) {
      return res.status(400).json({
        error: "VALIDATION_ERROR",
        message: "Cannot mark attendance for future dates.",
      });
    }
    if (isBeforeJoiningDate(rawDateStr, emp.joinDate)) {
      return res.status(400).json({
        error: "VALIDATION_ERROR",
        message: `Cannot mark attendance for ${emp.firstName || emp.name || emp.employeeId} before their joining date (${formatJoinDate(emp.joinDate)}).`,
      });
    }
    const [y, m, d] = rawDateStr.split("-").map(Number);
    const recordDate = new Date(y, m - 1, d, 0, 0, 0, 0);
    const forcedOffStatus = await getOffOrHolidayStatus(rawDateStr);

    // Map UI day status to standardized internal status if needed
    const statusMap = {
      Present: "present",
      Absent: "absent",
      "Half day": "half-day",
      "Paid leave": "paid-leave",
      "Unpaid leave": "unpaid-leave",
      "Week off": "week-off",
      "Public holiday": "holiday",
    };
    const normalizedStatus =
      forcedOffStatus ||
      statusMap[status] ||
      status.toLowerCase().replace(/\s+/g, "-");

    const rawInTime = req.body?.checkInTime ?? rest?.checkInTime;
    const rawOutTime = req.body?.checkOutTime ?? rest?.checkOutTime;
    const inTimeStr = forcedOffStatus ? "" : normalizeTimeStr(rawInTime, checkIn);
    const outTimeStr = forcedOffStatus ? "" : normalizeTimeStr(rawOutTime, checkOut);

    let parsedCheckIn =
      !forcedOffStatus && checkIn ? new Date(checkIn) : undefined;
    if (!forcedOffStatus && !parsedCheckIn && inTimeStr) {
      const [hh, mm] = inTimeStr.split(":").map(Number);
      parsedCheckIn = new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0);
    }

    let parsedCheckOut =
      !forcedOffStatus && checkOut ? new Date(checkOut) : undefined;
    if (!forcedOffStatus && !parsedCheckOut && outTimeStr) {
      const [hh, mm] = outTimeStr.split(":").map(Number);
      parsedCheckOut = new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0);
    }

    const validIn =
      parsedCheckIn && !isNaN(parsedCheckIn.getTime())
        ? parsedCheckIn
        : undefined;
    const validOut =
      parsedCheckOut && !isNaN(parsedCheckOut.getTime())
        ? parsedCheckOut
        : undefined;

    const attendanceData = {
      employee: emp.id || emp._id,
      employeeId: emp.employeeId,
      date: recordDate,
      status: normalizedStatus,
      checkIn: validIn,
      checkOut: validOut,
      checkInTime: inTimeStr || null,
      checkOutTime: outTimeStr || null,
      workHours: forcedOffStatus ? 0 : computeWorkHours(validIn, validOut),
      overtimeHours: Number(overtimeHours) || 0,
      overtimePayRate: Number(overtimePayRate) || 15,
      notes: notes || adminNotes || "",
      markedBy: req.admin?._id,
      ...rest,
    };

    const attendance = await Attendance.findOneAndUpdate(
      { employee: emp.id || emp._id, date: recordDate },
      { $set: attendanceData },
      { upsert: true, new: true, runValidators: true },
    );

    return res.status(201).json({ ok: true, attendance });
  } catch (error) {
    return next(error);
  }
});

// PUT /api/attendance/:id - Update attendance
router.put("/api/attendance/:id", requireAuth, async (req, res, next) => {
  try {
    const record = await Attendance.findById(req.params.id);
    if (!record)
      return res
        .status(404)
        .json({ error: "NOT_FOUND", message: "Attendance record not found." });

    const {
      checkIn,
      checkOut,
      checkInTime,
      checkOutTime,
      date,
      status,
      notes,
      overtimeHours,
      workLocation,
      leaveType,
      leaveReason,
    } = req.body || {};

    if (status) {
      const statusMap = {
        Present: "present",
        Absent: "absent",
        "Half day": "half-day",
        "Paid leave": "paid-leave",
        "Unpaid leave": "unpaid-leave",
        "Week off": "week-off",
        "Public holiday": "holiday",
      };
      record.status =
        statusMap[status] || status.toLowerCase().replace(/\s+/g, "-");
    }
    if (notes !== undefined) record.notes = notes;
    if (overtimeHours !== undefined)
      record.overtimeHours = Number(overtimeHours) || 0;
    if (workLocation) record.workLocation = workLocation;
    if (leaveType) record.leaveType = leaveType;
    if (leaveReason !== undefined) record.leaveReason = leaveReason;

    const baseDateStr = date
      ? typeof date === "string"
        ? date.slice(0, 10)
        : new Date(date).toISOString().slice(0, 10)
      : record.date
        ? typeof record.date === "string"
          ? record.date.slice(0, 10)
          : new Date(record.date).toLocaleDateString("en-CA")
        : new Date().toLocaleDateString("en-CA");
    if (isFutureAttendanceDate(baseDateStr)) {
      return res.status(400).json({
        error: "VALIDATION_ERROR",
        message: "Cannot mark attendance for future dates.",
      });
    }
    const emp = record.employee
      ? await Employee.findById(record.employee).lean()
      : null;
    if (emp && isBeforeJoiningDate(baseDateStr, emp.joinDate)) {
      return res.status(400).json({
        error: "VALIDATION_ERROR",
        message: `Cannot mark attendance for ${emp.firstName || emp.name || emp.employeeId} before their joining date (${formatJoinDate(emp.joinDate)}).`,
      });
    }
    const [y, m, d] = baseDateStr.split("-").map(Number);

    const forcedOffStatus = await getOffOrHolidayStatus(baseDateStr);
    if (forcedOffStatus) {
      record.status = forcedOffStatus;
      record.checkIn = null;
      record.checkOut = null;
      record.checkInTime = null;
      record.checkOutTime = null;
      record.workHours = 0;
    } else {
      if (checkInTime !== undefined) {
        const normIn = normalizeTimeStr(checkInTime, null);
        record.checkInTime = normIn || null;
        if (normIn) {
          const [hh, mm] = normIn.split(":").map(Number);
          record.checkIn = new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0);
        } else {
          record.checkIn = null;
        }
      } else if (checkIn !== undefined) {
        record.checkIn = checkIn ? new Date(checkIn) : undefined;
        record.checkInTime = normalizeTimeStr(null, checkIn) || null;
      }

      if (checkOutTime !== undefined) {
        const normOut = normalizeTimeStr(checkOutTime, null);
        record.checkOutTime = normOut || null;
        if (normOut) {
          const [hh, mm] = normOut.split(":").map(Number);
          record.checkOut = new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0);
        } else {
          record.checkOut = null;
        }
      } else if (checkOut !== undefined) {
        record.checkOut = checkOut ? new Date(checkOut) : undefined;
        record.checkOutTime = normalizeTimeStr(null, checkOut) || null;
      }

      const inDate = record.checkIn ? new Date(record.checkIn) : null;
      const outDate = record.checkOut ? new Date(record.checkOut) : null;
      record.workHours = computeWorkHours(inDate, outDate);
    }

    await record.save();
    return res.json({ ok: true, attendance: record });
  } catch (error) {
    return next(error);
  }
});

// DELETE /api/attendance/:id - Delete attendance record
router.delete("/api/attendance/:id", requireAuth, async (req, res, next) => {
  try {
    const record = await Attendance.findByIdAndDelete(req.params.id).lean();
    if (!record)
      return res
        .status(404)
        .json({ error: "NOT_FOUND", message: "Attendance record not found." });
    return res.json({ ok: true, message: "Attendance record deleted." });
  } catch (error) {
    return next(error);
  }
});

// POST /api/attendance/bulk - Bulk mark attendance for a date
router.post("/api/attendance/bulk", requireAuth, async (req, res, next) => {
  try {
    const { date, records, entries } = req.body || {};
    const items = records || entries;
    if (!date || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        error: "VALIDATION_ERROR",
        message: "Date and records array are required.",
      });
    }

    const rawDateStr =
      typeof date === "string"
        ? date.slice(0, 10)
        : new Date(date).toISOString().slice(0, 10);
    if (isFutureAttendanceDate(rawDateStr)) {
      return res.status(400).json({
        error: "VALIDATION_ERROR",
        message: "Cannot mark attendance for future dates.",
      });
    }
    const [y, m, d] = rawDateStr.split("-").map(Number);
    const recordDate = new Date(y, m - 1, d, 0, 0, 0, 0);
    const forcedOffStatus = await getOffOrHolidayStatus(rawDateStr);

    const results = { created: 0, updated: 0, errors: [] };

    for (const record of items) {
      try {
        const empId = record.employee || record.employeeId;
        let emp = await Employee.findById(empId)
          .select("employeeId firstName lastName joinDate")
          .lean();
        if (!emp) {
          emp = await Employee.findOne({ employeeId: empId })
            .select("employeeId firstName lastName joinDate")
            .lean();
        }
        if (!emp) {
          emp = await Employee.findOne({ id: empId })
            .select("employeeId firstName lastName joinDate")
            .lean();
        }
        if (!emp) {
          results.errors.push({ employee: empId, error: "Employee not found" });
          continue;
        }

        if (isBeforeJoiningDate(rawDateStr, emp.joinDate)) {
          results.errors.push({
            employee: emp.employeeId || empId,
            error: `Cannot mark attendance for ${emp.firstName || emp.employeeId} before joining date (${formatJoinDate(emp.joinDate)})`,
          });
          continue;
        }

        const statusMap = {
          Present: "present",
          Absent: "absent",
          "Half day": "half-day",
          "Paid leave": "paid-leave",
          "Unpaid leave": "unpaid-leave",
          "Week off": "week-off",
          "Public holiday": "holiday",
        };
        const rawStatus = record.status || "present";
        const normalizedStatus =
          forcedOffStatus ||
          statusMap[rawStatus] ||
          rawStatus.toLowerCase().replace(/\s+/g, "-");

        const inTimeStr = forcedOffStatus
          ? ""
          : normalizeTimeStr(record.checkInTime, record.checkIn);
        const outTimeStr = forcedOffStatus
          ? ""
          : normalizeTimeStr(record.checkOutTime, record.checkOut);

        let parsedIn =
          !forcedOffStatus && record.checkIn
            ? new Date(record.checkIn)
            : undefined;
        if (!forcedOffStatus && !parsedIn && inTimeStr) {
          const [hh, mm] = inTimeStr.split(":").map(Number);
          parsedIn = new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0);
        }

        let parsedOut =
          !forcedOffStatus && record.checkOut
            ? new Date(record.checkOut)
            : undefined;
        if (!forcedOffStatus && !parsedOut && outTimeStr) {
          const [hh, mm] = outTimeStr.split(":").map(Number);
          parsedOut = new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0);
        }

        const validIn =
          parsedIn && !isNaN(parsedIn.getTime()) ? parsedIn : undefined;
        const validOut =
          parsedOut && !isNaN(parsedOut.getTime()) ? parsedOut : undefined;

        await Attendance.findOneAndUpdate(
          { employee: emp.id || emp._id, date: recordDate },
          {
            $set: {
              employee: emp.id || emp._id,
              employeeId: emp.employeeId,
              date: recordDate,
              status: normalizedStatus,
              checkIn: validIn,
              checkOut: validOut,
              checkInTime: inTimeStr || null,
              checkOutTime: outTimeStr || null,
              workHours: forcedOffStatus ? 0 : computeWorkHours(validIn, validOut),
              overtimeHours: Number(record.overtimeHours) || 0,
              markedBy: req.admin._id,
              notes: record.notes || "",
            },
          },
          { upsert: true, new: true, runValidators: true },
        );
        results.created++;
      } catch (err) {
        results.errors.push({
          employee: record.employee || record.employeeId,
          error: err.message,
        });
      }
    }

    if (results.created === 0 && results.errors.length > 0) {
      return res.status(400).json({
        ok: false,
        error: "VALIDATION_ERROR",
        message: results.errors[0].error,
        results,
      });
    }

    return res.json({ ok: true, results });
  } catch (error) {
    return next(error);
  }
});

export default router;
