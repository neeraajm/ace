// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

export type AcademicStatus =
  | "pending"
  | "present"
  | "absent"
  | "excused"
  | "late";

export type AppRole =
  | "student"
  | "teacher"
  | "class_teacher"
  | "substitute"
  | "cr"
  | "admin";

export interface AttendanceMetricInput {
  subjectId: string;
  academicDate: string;
  status: AcademicStatus;
  periodCancelled?: boolean;
}

export interface AttendanceSummary {
  presentCount: number;
  lateCount: number;
  excusedCount: number;
  absentCount: number;
  pendingCount: number;
  cancelledCount: number;
  attendedEquivalent: number;
  eligibleConducted: number;
  percentage: number | null;
  displayPercentage: string;
}

export type CalendarDayKind =
  | "full_present"
  | "partial"
  | "full_absent"
  | "holiday"
  | "half_day"
  | "pending"
  | "future"
  | "no_classes";

/**
 * Class teacher amendment authority (PRD v2.0 Section 3 & AC-06):
 * - Admin: can amend any record.
 * - Class teacher of that class: can amend records for ANY period of their assigned class (including other teachers' periods), always requiring an audit reason.
 * - Subject teacher: can amend records ONLY for periods they conducted/own.
 */
export function canAmendPeriodRecord(params: {
  actorRole: AppRole;
  actorUserId: string;
  sessionTeacherUserId: string;
  classTeacherUserId: string | null;
  subjectAssignedTeacherIds?: readonly string[];
}): boolean {
  if (params.actorRole === "admin") return true;
  if (
    params.actorRole === "class_teacher" &&
    params.classTeacherUserId !== null &&
    params.actorUserId === params.classTeacherUserId
  ) {
    return true;
  }
  if (
    (params.actorRole === "teacher" || params.actorRole === "class_teacher") &&
    (params.actorUserId === params.sessionTeacherUserId ||
      Boolean(params.subjectAssignedTeacherIds?.includes(params.actorUserId)))
  ) {
    return true;
  }
  return false;
}

export function canResolveCorrection(params: {
  actorRole: AppRole;
  actorUserId: string;
  sessionTeacherUserId: string;
  classTeacherUserId: string | null;
  subjectAssignedTeacherIds?: readonly string[];
}): boolean {
  return canAmendPeriodRecord(params);
}

export const DEFAULT_REQUIRED_ATTENDANCE_PERCENT = 75;
export const DEFAULT_WARNING_MARGIN_PERCENT = 5;

export type AttendanceHealthTier = "healthy" | "approaching" | "below" | "empty";

/**
 * Evaluates student attendance health against the institution's required threshold.
 * - Below threshold: "Below target" (red)
 * - Within warning margin above threshold: "Approaching target" (amber)
 * - Safely above threshold + margin: "Above target" (green)
 */
export function evaluateAttendanceHealth(params: {
  percentage: number | null;
  targetPercent?: number;
  warningMargin?: number;
}): { tier: AttendanceHealthTier; label: string } {
  if (params.percentage === null) {
    return { tier: "empty", label: "No official records yet" };
  }
  const target = params.targetPercent ?? DEFAULT_REQUIRED_ATTENDANCE_PERCENT;
  const margin = params.warningMargin ?? DEFAULT_WARNING_MARGIN_PERCENT;
  if (params.percentage < target) {
    return { tier: "below", label: "Below target" };
  }
  if (params.percentage < target + margin) {
    return { tier: "approaching", label: "Approaching target" };
  }
  return { tier: "healthy", label: "Above target" };
}

/**
 * Computes minimum consecutive classes needed to reach `targetPercent`.
 * Returns 0 when already at/above target or when target >= 100 and unreachable.
 */
export function computeClassesNeededForTarget(
  attendedEquivalent: number,
  eligibleConducted: number,
  targetPercent: number = DEFAULT_REQUIRED_ATTENDANCE_PERCENT
): number {
  if (eligibleConducted <= 0 || targetPercent <= 0 || targetPercent >= 100) {
    return 0;
  }
  const currentPct = (attendedEquivalent / eligibleConducted) * 100;
  if (currentPct >= targetPercent) return 0;
  const needed = Math.ceil(
    (targetPercent * eligibleConducted - 100 * attendedEquivalent) /
      (100 - targetPercent)
  );
  return Math.max(1, needed);
}

/**
 * Computes academic attendance totals per PRD Section 7:
 * - Default numerator: present + late
 * - Default denominator: present + late + absent (cancelled, holiday, pending, and excused excluded from penalty denominator)
 * - Returns null percentage ("N/A") when eligibleConducted === 0.
 */
export function computeAttendanceSummary(
  records: readonly AttendanceMetricInput[]
): AttendanceSummary {
  let presentCount = 0;
  let lateCount = 0;
  let excusedCount = 0;
  let absentCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;

  for (const r of records) {
    if (r.periodCancelled) {
      cancelledCount++;
      continue;
    }
    switch (r.status) {
      case "present":
        presentCount++;
        break;
      case "late":
        lateCount++;
        break;
      case "excused":
        excusedCount++;
        break;
      case "absent":
        absentCount++;
        break;
      case "pending":
        pendingCount++;
        break;
    }
  }

  const attendedEquivalent = presentCount + lateCount;
  const eligibleConducted = presentCount + lateCount + absentCount;
  const percentage =
    eligibleConducted === 0
      ? null
      : Math.round((attendedEquivalent / eligibleConducted) * 1000) / 10;

  return {
    presentCount,
    lateCount,
    excusedCount,
    absentCount,
    pendingCount,
    cancelledCount,
    attendedEquivalent,
    eligibleConducted,
    percentage,
    displayPercentage: percentage === null ? "N/A" : `${percentage.toFixed(1)}%`,
  };
}

export interface CalendarMonthDayMetricInput {
  academicDate: string;
  kind: CalendarDayKind;
  periods: readonly {
    subjectId?: string;
    subjectCode: string;
    cancelled: boolean;
    status: AcademicStatus;
  }[];
}

/**
 * Computes monthly attendance metrics strictly from confirmed periods in a calendar month
 * using computeAttendanceSummary (excluding pending, future, holiday, cancelled, and excused penalties).
 */
export function computeCalendarMonthSummary(
  days: readonly CalendarMonthDayMetricInput[]
): AttendanceSummary {
  const inputs: AttendanceMetricInput[] = [];
  for (const day of days) {
    if (day.kind === "holiday") continue;
    for (const p of day.periods) {
      inputs.push({
        subjectId: p.subjectId ?? p.subjectCode,
        academicDate: day.academicDate,
        status: p.status,
        periodCancelled: p.cancelled,
      });
    }
  }
  return computeAttendanceSummary(inputs);
}

/**
 * Generates concise monochrome avatar initials from any display name:
 * - Multi-word: first character of first and last word ("Mohammed Ameen Khan" -> "MK")
 * - Single-word: first character ("Arjun" -> "A")
 * - Unicode safe (Array.from codepoints), strips stray whitespace, returns null when absent/non-alphanumeric.
 */
export function extractUserInitials(displayName?: string | null): string | null {
  if (!displayName) return null;
  const words = displayName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;

  const firstChar = (word: string): string | null => {
    for (const ch of Array.from(word)) {
      if (/[\p{L}\p{N}]/u.test(ch)) {
        return ch.toLocaleUpperCase();
      }
    }
    return null;
  };

  if (words.length === 1) {
    return firstChar(words[0]);
  }
  const start = firstChar(words[0]);
  const end = firstChar(words[words.length - 1]);
  if (start && end) return `${start}${end}`;
  return start ?? end ?? null;
}

export interface CumulativeTrendPoint {
  academicDate: string;
  presentCount: number;
  lateCount: number;
  excusedCount: number;
  absentCount: number;
  attendedEquivalent: number;
  eligibleConducted: number;
  percentage: number;
  displayPercentage: string;
}

export type TrendSeriesResolution =
  | {
      status: "ready";
      series: CumulativeTrendPoint[];
    }
  | {
      status: "empty";
      series: [];
      message: string;
    }
  | {
      status: "missing";
      series: [];
      title: string;
      message: string;
    }
  | {
      status: "inconsistent";
      series: [];
      title: string;
      message: string;
    };

/**
 * Distinguishes valid trend history, genuine empty records (eligibleConducted === 0),
 * missing payloads (trend omitted/undefined), and summary-vs-trend mismatches without
 * fabricating historical chart data.
 */
export function resolveTrendSeriesState(params: {
  summary: Pick<AttendanceSummary, "eligibleConducted" | "attendedEquivalent">;
  trend: readonly CumulativeTrendPoint[] | null | undefined;
  scopeLabel: string;
}): TrendSeriesResolution {
  const { summary, trend, scopeLabel } = params;

  if (trend === undefined || trend === null) {
    return {
      status: "missing",
      series: [],
      title: "Trend data unavailable",
      message:
        summary.eligibleConducted > 0
          ? `${summary.eligibleConducted} confirmed hour${summary.eligibleConducted === 1 ? "" : "s"} recorded for ${scopeLabel}, but the trend history payload was missing.`
          : `Trend history for ${scopeLabel} could not be retrieved from the latest sync payload.`,
    };
  }

  if (!Array.isArray(trend)) {
    return {
      status: "inconsistent",
      series: [],
      title: "Trend data out of sync",
      message: `Received invalid trend data for ${scopeLabel}. Refresh to reload official records.`,
    };
  }

  if (trend.length === 0) {
    if (summary.eligibleConducted > 0) {
      return {
        status: "inconsistent",
        series: [],
        title: "Trend data out of sync",
        message: `${summary.eligibleConducted} confirmed hour${summary.eligibleConducted === 1 ? "" : "s"} recorded for ${scopeLabel}, yet historical trend points returned empty.`,
      };
    }
    return {
      status: "empty",
      series: [],
      message: `No confirmed attendance records yet for ${scopeLabel}.`,
    };
  }

  const last = trend[trend.length - 1];
  if (
    summary.eligibleConducted === 0 ||
    last.eligibleConducted !== summary.eligibleConducted ||
    last.attendedEquivalent !== summary.attendedEquivalent
  ) {
    return {
      status: "inconsistent",
      series: [],
      title: "Trend data out of sync",
      message: `Cumulative trend totals (${last.attendedEquivalent}/${last.eligibleConducted}) do not match ${scopeLabel} summary (${summary.attendedEquivalent}/${summary.eligibleConducted}). Refresh to resynchronize.`,
    };
  }

  return {
    status: "ready",
    series: [...trend],
  };
}

/**
 * Computes chronological cumulative attendance progression across dates with
 * confirmed attendance-bearing records using the same rules as `computeAttendanceSummary`.
 */
export function computeCumulativeAttendanceTrend(
  records: readonly AttendanceMetricInput[]
): CumulativeTrendPoint[] {
  const byDate = new Map<string, AttendanceMetricInput[]>();
  for (const r of records) {
    if (r.periodCancelled) continue;
    const list = byDate.get(r.academicDate) ?? [];
    list.push(r);
    byDate.set(r.academicDate, list);
  }

  const dates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
  const cumulative: AttendanceMetricInput[] = [];
  const points: CumulativeTrendPoint[] = [];

  for (const date of dates) {
    const dayRecords = byDate.get(date) ?? [];
    const daySummary = computeAttendanceSummary(dayRecords);
    // Only plot dates that contribute eligible confirmed attendance (avoid empty/cancelled/holiday plateaus)
    if (daySummary.eligibleConducted === 0) continue;

    cumulative.push(...dayRecords);
    const totalSummary = computeAttendanceSummary(cumulative);
    if (totalSummary.percentage === null) continue;

    points.push({
      academicDate: date,
      presentCount: totalSummary.presentCount,
      lateCount: totalSummary.lateCount,
      excusedCount: totalSummary.excusedCount,
      absentCount: totalSummary.absentCount,
      attendedEquivalent: totalSummary.attendedEquivalent,
      eligibleConducted: totalSummary.eligibleConducted,
      percentage: totalSummary.percentage,
      displayPercentage: totalSummary.displayPercentage,
    });
  }

  return points;
}

export function classifyCalendarDay(params: {
  academicDate: string;
  todayDate?: string;
  todayKolkata?: string;
  isHoliday: boolean;
  periods: readonly { cancelled: boolean; status: AcademicStatus }[];
}): CalendarDayKind {
  const referenceToday = params.todayDate ?? params.todayKolkata;
  if (!referenceToday) {
    throw new Error("classifyCalendarDay requires an institutional reference academic date");
  }
  if (params.isHoliday) return "holiday";
  if (params.academicDate > referenceToday) {
    return params.periods.length === 0 ? "no_classes" : "future";
  }
  if (params.periods.length === 0) return "no_classes";

  const active = params.periods.filter((p) => !p.cancelled);
  const anyCancelled = params.periods.some((p) => p.cancelled);
  if (active.length === 0) return "holiday";

  const pendingCount = active.filter((p) => p.status === "pending").length;
  if (pendingCount > 0) return "pending";

  const attended = active.filter(
    (p) => p.status === "present" || p.status === "late" || p.status === "excused"
  ).length;
  const absent = active.filter((p) => p.status === "absent").length;

  if (anyCancelled && attended > 0) return "half_day";
  if (attended === active.length) return "full_present";
  if (absent === active.length) return "full_absent";
  return "partial";
}

export interface ParsedCsvRosterRow {
  lineNumber: number;
  rollNo: number;
  studentCode: string;
  displayName: string;
  loginIdentifier: string;
  initialPassword?: string;
}

export function parseStudentRosterCsv(csvText: string): {
  rows: ParsedCsvRosterRow[];
  errors: string[];
} {
  if (csvText.length > 256 * 1024) {
    return {
      rows: [],
      errors: ["CSV payload exceeds maximum allowed size (256 KB)."],
    };
  }
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length > 1000) {
    return {
      rows: [],
      errors: ["CSV import is limited to 1,000 non-empty rows per batch."],
    };
  }

  const rows: ParsedCsvRosterRow[] = [];
  const errors: string[] = [];
  const seenRolls = new Set<number>();
  const seenCodes = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const parts = line.split(",").map((p) => p.trim());
    if (i === 0 && parts[0].toLowerCase().includes("roll")) {
      continue; // Header row
    }
    if (parts.length < 3) {
      errors.push(
        `Line ${i + 1}: expected "rollNo,studentCode,displayName[,loginId[,initialPassword]]"`
      );
      continue;
    }

    const rollNo = Number(parts[0]);
    const studentCode = parts[1];
    const displayName = parts[2];
    const loginIdentifier =
      parts[3] && parts[3].length > 0
        ? parts[3].toLowerCase()
        : studentCode.toLowerCase();
    const initialPassword =
      parts[4] && parts[4].length > 0 ? parts[4] : undefined;

    if (!Number.isInteger(rollNo) || rollNo <= 0 || rollNo > 999) {
      errors.push(`Line ${i + 1}: invalid roll number "${parts[0]}"`);
      continue;
    }
    if (!studentCode || studentCode.length < 2 || studentCode.length > 40) {
      errors.push(`Line ${i + 1}: invalid studentCode length (2-40 chars)`);
      continue;
    }
    if (!displayName || displayName.length < 2 || displayName.length > 120) {
      errors.push(`Line ${i + 1}: invalid displayName length (2-120 chars)`);
      continue;
    }
    if (loginIdentifier.length < 2 || loginIdentifier.length > 60) {
      errors.push(`Line ${i + 1}: invalid loginIdentifier length (2-60 chars)`);
      continue;
    }
    if (initialPassword && initialPassword.length > 128) {
      errors.push(`Line ${i + 1}: initialPassword exceeds 128 chars`);
      continue;
    }
    if (seenRolls.has(rollNo)) {
      errors.push(`Line ${i + 1}: duplicate roll number ${rollNo}`);
      continue;
    }
    if (seenCodes.has(studentCode.toLowerCase())) {
      errors.push(`Line ${i + 1}: duplicate studentCode "${studentCode}"`);
      continue;
    }

    seenRolls.add(rollNo);
    seenCodes.add(studentCode.toLowerCase());
    rows.push({
      lineNumber: i + 1,
      rollNo,
      studentCode,
      displayName,
      loginIdentifier,
      ...(initialPassword ? { initialPassword } : {}),
    });
  }

  return { rows, errors };
}

