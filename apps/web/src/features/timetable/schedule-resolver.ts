// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import {
  assertValidIanaTimeZone,
  getCivilDayOfWeek,
  getInstitutionalDateString,
  getInstitutionalMinutesOfDay,
  ISO_CALENDAR_DATE_RE,
  shiftCivilDate,
} from "@/lib/time/institutional-time";

export interface TimetableRuleInput {
  id: string;
  classId: string;
  dayOfWeek: number; // 1 (Mon) .. 7 (Sun)
  periodSeq: number;
  slotLabel?: string;
  subjectId: string;
  teacherUserId: string;
  startLocalTime: string; // HH:mm
  endLocalTime: string; // HH:mm
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null;
  version: number;
}

export type CalendarExceptionType =
  | "holiday"
  | "half_day"
  | "swap"
  | "extra_session"
  | "time_shift"
  | "cancellation";

export interface CalendarExceptionInput {
  id: string;
  classId: string | null; // null = institution-wide
  academicDate: string; // YYYY-MM-DD
  type: CalendarExceptionType;
  targetPeriodSeq: number | null;
  reason: string;
  confirmed: boolean;
  payload: {
    subjectId?: string;
    teacherUserId?: string;
    startLocalTime?: string;
    endLocalTime?: string;
    periodSeq?: number;
    slotLabel?: string;
  };
}

export interface ResolvedPeriod {
  periodSeq: number;
  slotLabel: string;
  subjectId: string;
  teacherUserId: string;
  startLocalTime: string;
  endLocalTime: string;
  origin: "rule" | "exception";
  cancelled: boolean;
  cancellationReason?: string;
}

export interface ResolvedScheduleDay {
  academicDate: string;
  dayOfWeek: number;
  isHoliday: boolean;
  holidayReason?: string;
  periods: ResolvedPeriod[];
}

export interface CampusModeWindow {
  active: boolean;
  windowStartLocal: string | null;
  windowEndLocal: string | null;
  reason: string;
}

export function parseLocalTimeMinutes(hhmm: string): number {
  const [hh, mm] = hhmm.split(":").map(Number);
  return hh * 60 + mm;
}

export function formatMinutesAsHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Resolves the effective schedule for a given class and academic date (YYYY-MM-DD),
 * preserving parallel elective courses (keyed by periodSeq + subjectId) and optional student course filtering.
 */
export function resolveScheduleForDate(params: {
  rules: readonly TimetableRuleInput[];
  exceptions: readonly CalendarExceptionInput[];
  academicDate: string;
  classId: string;
  enrolledSubjectIds?: ReadonlySet<string>;
}): ResolvedScheduleDay {
  const dayOfWeek = getCivilDayOfWeek(params.academicDate);

  const dayExceptions = params.exceptions.filter(
    (ex) =>
      ex.confirmed &&
      ex.academicDate === params.academicDate &&
      (ex.classId === null || ex.classId === params.classId)
  );

  const holidayEx = dayExceptions.find((ex) => ex.type === "holiday");
  if (holidayEx) {
    return {
      academicDate: params.academicDate,
      dayOfWeek,
      isHoliday: true,
      holidayReason: holidayEx.reason,
      periods: [],
    };
  }

  const activeRules = params.rules
    .filter(
      (r) =>
        r.classId === params.classId &&
        r.dayOfWeek === dayOfWeek &&
        r.effectiveFrom <= params.academicDate &&
        (r.effectiveTo === null || params.academicDate <= r.effectiveTo) &&
        (!params.enrolledSubjectIds || params.enrolledSubjectIds.has(r.subjectId))
    )
    .sort((a, b) => a.periodSeq - b.periodSeq || a.subjectId.localeCompare(b.subjectId));

  const byKey = new Map<string, ResolvedPeriod>();
  for (const r of activeRules) {
    const key = `${r.periodSeq}:${r.subjectId}`;
    byKey.set(key, {
      periodSeq: r.periodSeq,
      slotLabel: r.slotLabel ?? `P${r.periodSeq}`,
      subjectId: r.subjectId,
      teacherUserId: r.teacherUserId,
      startLocalTime: r.startLocalTime,
      endLocalTime: r.endLocalTime,
      origin: "rule",
      cancelled: false,
    });
  }

  for (const ex of dayExceptions) {
    if (ex.type === "cancellation" && ex.targetPeriodSeq !== null) {
      for (const period of byKey.values()) {
        if (
          period.periodSeq === ex.targetPeriodSeq &&
          (!ex.payload.subjectId || period.subjectId === ex.payload.subjectId)
        ) {
          period.cancelled = true;
          period.cancellationReason = ex.reason;
        }
      }
    } else if (ex.type === "swap" && ex.targetPeriodSeq !== null) {
      for (const [key, period] of byKey.entries()) {
        if (period.periodSeq !== ex.targetPeriodSeq) continue;
        if (ex.payload.subjectId) period.subjectId = ex.payload.subjectId;
        if (ex.payload.teacherUserId)
          period.teacherUserId = ex.payload.teacherUserId;
        period.origin = "exception";
        byKey.set(key, period);
      }
    } else if (ex.type === "time_shift" && ex.targetPeriodSeq !== null) {
      for (const period of byKey.values()) {
        if (period.periodSeq !== ex.targetPeriodSeq) continue;
        if (ex.payload.startLocalTime)
          period.startLocalTime = ex.payload.startLocalTime;
        if (ex.payload.endLocalTime)
          period.endLocalTime = ex.payload.endLocalTime;
        period.origin = "exception";
      }
    } else if (ex.type === "extra_session") {
      const seq = ex.payload.periodSeq ?? ex.targetPeriodSeq;
      if (
        seq !== null &&
        seq !== undefined &&
        ex.payload.subjectId &&
        ex.payload.teacherUserId &&
        ex.payload.startLocalTime &&
        ex.payload.endLocalTime &&
        (!params.enrolledSubjectIds ||
          params.enrolledSubjectIds.has(ex.payload.subjectId))
      ) {
        const key = `${seq}:${ex.payload.subjectId}`;
        byKey.set(key, {
          periodSeq: seq,
          slotLabel: ex.payload.slotLabel ?? "Extra",
          subjectId: ex.payload.subjectId,
          teacherUserId: ex.payload.teacherUserId,
          startLocalTime: ex.payload.startLocalTime,
          endLocalTime: ex.payload.endLocalTime,
          origin: "exception",
          cancelled: false,
        });
      }
    }
  }

  const periods = [...byKey.values()].sort(
    (a, b) => a.periodSeq - b.periodSeq || a.subjectId.localeCompare(b.subjectId)
  );
  return {
    academicDate: params.academicDate,
    dayOfWeek,
    isHoliday: false,
    periods,
  };
}

export function resolveActiveOrNextPeriod(params: {
  resolvedDay: ResolvedScheduleDay;
  now: Date;
  timeZone: string;
  leadGraceMinutes?: number;
}): {
  activePeriods: ResolvedPeriod[];
  nextPeriod: ResolvedPeriod | null;
  ambiguous: boolean;
} {
  if (params.resolvedDay.isHoliday) {
    return { activePeriods: [], nextPeriod: null, ambiguous: false };
  }

  const validTimeZone = assertValidIanaTimeZone(
    params.timeZone,
    "resolveActiveOrNextPeriod"
  );
  const lead = params.leadGraceMinutes ?? 5;
  const nowMinutes = getInstitutionalMinutesOfDay(params.now, validTimeZone);
  const conducting = params.resolvedDay.periods.filter((p) => !p.cancelled);

  const activePeriods = conducting.filter((p) => {
    const start = parseLocalTimeMinutes(p.startLocalTime) - lead;
    const end = parseLocalTimeMinutes(p.endLocalTime);
    return nowMinutes >= start && nowMinutes <= end;
  });

  const nextPeriod =
    conducting.find((p) => parseLocalTimeMinutes(p.startLocalTime) > nowMinutes) ??
    null;

  // Multiple parallel elective subjects at the same periodSeq are expected;
  // ambiguity refers to overlapping distinct period sequences or multiple active courses for one actor.
  const distinctActiveSeqs = new Set(activePeriods.map((p) => p.periodSeq));
  return {
    activePeriods,
    nextPeriod,
    ambiguous: distinctActiveSeqs.size > 1,
  };
}

export function computeCampusModeWindow(params: {
  resolvedDay: ResolvedScheduleDay;
  now: Date;
  timeZone: string;
  preBufferMinutes?: number;
  postBufferMinutes?: number;
}): CampusModeWindow {
  if (params.resolvedDay.isHoliday) {
    return {
      active: false,
      windowStartLocal: null,
      windowEndLocal: null,
      reason: `Holiday: ${params.resolvedDay.holidayReason ?? "Confirmed non-working day"}`,
    };
  }

  const conducting = params.resolvedDay.periods.filter((p) => !p.cancelled);
  if (conducting.length === 0) {
    return {
      active: false,
      windowStartLocal: null,
      windowEndLocal: null,
      reason: "No conducting periods scheduled today",
    };
  }

  const validTimeZone = assertValidIanaTimeZone(
    params.timeZone,
    "computeCampusModeWindow"
  );
  const pre = params.preBufferMinutes ?? 15;
  const post = params.postBufferMinutes ?? 15;
  const minStart = Math.min(
    ...conducting.map((p) => parseLocalTimeMinutes(p.startLocalTime))
  );
  const maxEnd = Math.max(
    ...conducting.map((p) => parseLocalTimeMinutes(p.endLocalTime))
  );
  const startWindow = minStart - pre;
  const endWindow = maxEnd + post;
  const nowMinutes = getInstitutionalMinutesOfDay(params.now, validTimeZone);

  return {
    active: nowMinutes >= startWindow && nowMinutes <= endWindow,
    windowStartLocal: formatMinutesAsHHMM(startWindow),
    windowEndLocal: formatMinutesAsHHMM(endWindow),
    reason:
      nowMinutes >= startWindow && nowMinutes <= endWindow
        ? "Inside scheduled Campus Mode operating window"
        : "Outside scheduled Campus Mode hours",
  };
}

export function canManageClassTimetable(params: {
  actorRole: "student" | "teacher" | "class_teacher" | "substitute" | "cr" | "admin";
  actorUserId: string;
  classTeacherUserId: string | null;
}): boolean {
  if (params.actorRole === "admin") return true;
  if (
    params.actorRole === "class_teacher" &&
    params.classTeacherUserId !== null &&
    params.actorUserId === params.classTeacherUserId
  ) {
    return true;
  }
  return false;
}

export function validateNonRetroactiveEdit(params: {
  effectiveDate: string;
  todayDate?: string;
  todayKolkata?: string;
  finalizedDates: ReadonlySet<string>;
}): { ok: true } | { ok: false; error: string } {
  const referenceToday = params.todayDate ?? params.todayKolkata;
  if (!referenceToday || !ISO_CALENDAR_DATE_RE.test(referenceToday)) {
    throw new Error("validateNonRetroactiveEdit requires an explicit academic date");
  }
  if (params.effectiveDate < referenceToday) {
    return {
      ok: false,
      error: "Timetable edits cannot be backdated before today",
    };
  }
  if (params.finalizedDates.has(params.effectiveDate)) {
    return {
      ok: false,
      error:
        "Cannot overwrite a date that already has finalized attendance sessions",
    };
  }
  return { ok: true };
}

export interface StudentTodayPeriodInput {
  periodSeq: number;
  slotLabel?: string;
  subjectCode: string;
  subjectName: string;
  shortLabel?: string | null;
  teacherName: string;
  startLocalTime: string;
  endLocalTime: string;
  status: "pending" | "present" | "absent" | "excused" | "late" | "cancelled";
  sessionId: string | null;
}

export interface StudentWeeklyRuleInput {
  dayOfWeek: number;
  periodSeq: number;
  slotLabel?: string;
  subjectCode: string;
  subjectName: string;
  shortLabel?: string | null;
  teacherName: string;
  startLocalTime: string;
  endLocalTime: string;
}

export interface FormattedStudentSubject {
  label: string;
  detail: string;
}

/**
 * Formats institutional subject metadata into compact student-facing badges
 * with clean course subtext derived strictly from configured data.
 */
export function formatStudentSubjectLabel(params: {
  subjectCode: string;
  subjectName: string;
  shortLabel?: string | null;
  slotLabel?: string | null;
}): FormattedStudentSubject {
  const code = params.subjectCode.trim();
  const rawName = params.subjectName.trim();
  const explicitShort = params.shortLabel?.trim() ?? "";
  const slot = (params.slotLabel ?? "").trim();

  // Extract clean primary discipline/title from patterns like "Category — Title (Track)"
  const afterDash = rawName.includes("—")
    ? rawName.split("—").slice(1).join("—").trim()
    : rawName;
  const cleanTitle = afterDash
    .replace(/\s*\([^)]*\)\s*/g, "")
    .trim();

  if (explicitShort) {
    const isLab =
      slot.toUpperCase().includes("LAB") &&
      !explicitShort.toUpperCase().includes("LAB");
    return {
      label: (isLab ? `${explicitShort} LAB` : explicitShort).toUpperCase(),
      detail: rawName || code,
    };
  }

  if (slot) {
    return {
      label: slot.toUpperCase(),
      detail: cleanTitle || rawName || code,
    };
  }

  return {
    label: cleanTitle || rawName || code,
    detail: code || rawName,
  };
}

export type StudentHomeCardState =
  | {
      kind: "live";
      period: StudentTodayPeriodInput;
      minutesRemaining: number;
      progressPercent: number;
      nextPeriod: StudentTodayPeriodInput | null;
    }
  | {
      kind: "break";
      breakLabel: string;
      minutesUntilNext: number;
      progressPercent: number;
      breakStartLocalTime: string;
      breakEndLocalTime: string;
      nextPeriod: StudentTodayPeriodInput;
    }
  | {
      kind: "before_hours";
      minutesUntilStart: number;
      firstPeriod: StudentTodayPeriodInput;
      totalHoursToday: number;
    }
  | {
      kind: "after_hours";
      totalHoursToday: number;
      recordedCount: number;
      attendedCount: number;
      absentCount: number;
      pendingCount: number;
      nextClass: {
        dayLabel: string;
        period: StudentWeeklyRuleInput;
      } | null;
    }
  | {
      kind: "off_day";
      isHoliday: boolean;
      reason: string;
      isWeekend: boolean;
      nextClass: {
        dayLabel: string;
        period: StudentWeeklyRuleInput;
      } | null;
    };

const FULL_WEEKDAY_NAMES = [
  "",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function findNextWorkingDayFirstClass(params: {
  todayDate: string;
  weeklyRules: readonly StudentWeeklyRuleInput[];
}): { dayLabel: string; period: StudentWeeklyRuleInput } | null {
  if (params.weeklyRules.length === 0) return null;
  if (!ISO_CALENDAR_DATE_RE.test(params.todayDate)) return null;

  for (let offset = 1; offset <= 7; offset++) {
    const dateStr = shiftCivilDate(params.todayDate, offset);
    const dow = getCivilDayOfWeek(dateStr);
    const dayClasses = params.weeklyRules
      .filter((r) => r.dayOfWeek === dow)
      .slice()
      .sort((a, b) => a.periodSeq - b.periodSeq);
    if (dayClasses.length > 0) {
      return {
        dayLabel: offset === 1 ? "Tomorrow" : FULL_WEEKDAY_NAMES[dow],
        period: dayClasses[0],
      };
    }
  }
  return null;
}

export type BreakTier = "short" | "medium" | "lunch";

export interface ClassifiedBreak {
  label: string;
  tier: BreakTier;
}

/**
 * Classifies a scheduled break duration cleanly so short 5-minute transitions
 * (even in the afternoon, e.g. 14:25-14:30) are never mislabelled as Lunch Break.
 */
export function classifyScheduledBreak(
  gapMinutes: number,
  startMinutesOfDay: number
): ClassifiedBreak {
  if (gapMinutes >= 30) {
    return { label: "Lunch Break", tier: "lunch" };
  }
  if (gapMinutes <= 5) {
    return { label: "Short Break", tier: "short" };
  }
  if (startMinutesOfDay < 12 * 60) {
    return { label: "Morning Break", tier: "medium" };
  }
  return { label: "Afternoon Break", tier: "medium" };
}

export type StudentDayTimelineEntry<T extends StudentWeeklyRuleInput> =
  | { kind: "class"; rule: T }
  | {
      kind: "break";
      id: string;
      label: string;
      tier: BreakTier;
      startLocalTime: string;
      endLocalTime: string;
      durationMinutes: number;
    };

/**
 * Builds the chronological weekday timeline from authoritative rules.
 * Breaks are inserted ONLY between consecutive adjacent period sequences
 * (`next.periodSeq === curr.periodSeq + 1`) with positive durations <= 90m
 * so cancelled or unscheduled holes are never misclassified as breaks.
 */
export function buildStudentDayTimeline<T extends StudentWeeklyRuleInput>(
  rules: readonly T[],
  options?: { includeBreaks?: boolean }
): StudentDayTimelineEntry<T>[] {
  const sorted = rules.slice().sort((a, b) => a.periodSeq - b.periodSeq);
  const includeBreaks = options?.includeBreaks ?? true;
  const entries: StudentDayTimelineEntry<T>[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    entries.push({ kind: "class", rule: curr });

    if (!includeBreaks) continue;
    const next = sorted[i + 1];
    if (!next) continue;

    // Only treat gaps between immediately consecutive scheduled hours as breaks
    if (next.periodSeq !== curr.periodSeq + 1) continue;

    const startMins = parseLocalTimeMinutes(curr.endLocalTime);
    const endMins = parseLocalTimeMinutes(next.startLocalTime);
    const gap = endMins - startMins;

    if (gap > 0 && gap <= 90) {
      const classified = classifyScheduledBreak(gap, startMins);
      entries.push({
        kind: "break",
        id: `brk-${curr.periodSeq}-${next.periodSeq}`,
        label: classified.label,
        tier: classified.tier,
        startLocalTime: curr.endLocalTime,
        endLocalTime: next.startLocalTime,
        durationMinutes: gap,
      });
    }
  }

  return entries;
}

/**
 * Resolves what the Student Portal Home card displays for Option A:
 * - Active hour during college hours on working days
 * - Break / Up Next between hours or before first hour
 * - Today's attendance recap + next class after college hours
 * - Holiday / Weekend status + next class on non-working days
 */
export function resolveStudentHomeCardState(params: {
  todayDate?: string;
  todayKolkata?: string;
  nowMinutes?: number;
  nowMinutesKolkata?: number;
  nowSeconds?: number;
  nowSecondsKolkata?: number;
  todayHoliday: boolean;
  todayHolidayReason?: string;
  todayPeriods: readonly StudentTodayPeriodInput[];
  weeklyRules: readonly StudentWeeklyRuleInput[];
}): StudentHomeCardState {
  const referenceToday = params.todayDate ?? params.todayKolkata;
  if (!referenceToday || !ISO_CALENDAR_DATE_RE.test(referenceToday)) {
    throw new Error("resolveStudentHomeCardState requires a valid academic date");
  }
  const resolvedNowMins = params.nowMinutes ?? params.nowMinutesKolkata;
  if (resolvedNowMins === undefined || !Number.isFinite(resolvedNowMins)) {
    throw new Error("resolveStudentHomeCardState requires institutional minutes of day");
  }
  const activePeriods = params.todayPeriods
    .filter((p) => p.status !== "cancelled")
    .slice()
    .sort((a, b) => a.periodSeq - b.periodSeq);

  const dow = getCivilDayOfWeek(referenceToday);
  const isWeekend = dow === 6 || dow === 7;
  const nextClass = findNextWorkingDayFirstClass({
    todayDate: referenceToday,
    weeklyRules: params.weeklyRules,
  });

  if (params.todayHoliday || activePeriods.length === 0) {
    return {
      kind: "off_day",
      isHoliday: params.todayHoliday,
      isWeekend,
      reason: params.todayHoliday
        ? params.todayHolidayReason ?? "Declared Holiday"
        : isWeekend
          ? `${FULL_WEEKDAY_NAMES[dow]} · Weekend`
          : "No classes scheduled today",
      nextClass,
    };
  }

  const nowMins = resolvedNowMins;
  const nowSecs = params.nowSeconds ?? params.nowSecondsKolkata ?? nowMins * 60;
  const firstPeriod = activePeriods[0];
  const lastPeriod = activePeriods[activePeriods.length - 1];
  const firstStart = parseLocalTimeMinutes(firstPeriod.startLocalTime);
  const lastEnd = parseLocalTimeMinutes(lastPeriod.endLocalTime);

  if (nowMins < firstStart) {
    return {
      kind: "before_hours",
      minutesUntilStart: firstStart - nowMins,
      firstPeriod,
      totalHoursToday: activePeriods.length,
    };
  }

  if (nowMins >= lastEnd) {
    const attendedCount = activePeriods.filter(
      (p) => p.status === "present" || p.status === "late"
    ).length;
    const absentCount = activePeriods.filter((p) => p.status === "absent").length;
    const pendingCount = activePeriods.filter(
      (p) => p.status === "pending"
    ).length;
    const recordedCount = activePeriods.length - pendingCount;

    return {
      kind: "after_hours",
      totalHoursToday: activePeriods.length,
      recordedCount,
      attendedCount,
      absentCount,
      pendingCount,
      nextClass,
    };
  }

  for (let i = 0; i < activePeriods.length; i++) {
    const curr = activePeriods[i];
    const start = parseLocalTimeMinutes(curr.startLocalTime);
    const end = parseLocalTimeMinutes(curr.endLocalTime);
    if (nowMins >= start && nowMins < end) {
      const startSecs = start * 60;
      const endSecs = end * 60;
      const durationSecs = Math.max(60, endSecs - startSecs);
      const progressPercent = Math.min(
        100,
        Math.max(0, Math.round(((nowSecs - startSecs) / durationSecs) * 1000) / 10)
      );
      return {
        kind: "live",
        period: curr,
        minutesRemaining: Math.max(1, Math.ceil((endSecs - nowSecs) / 60)),
        progressPercent,
        nextPeriod: activePeriods[i + 1] ?? null,
      };
    }
  }

  // Between hours (Morning Break, Lunch Break, or short transition gap)
  const upcomingIndex = activePeriods.findIndex(
    (p) => parseLocalTimeMinutes(p.startLocalTime) > nowMins
  );
  const nextPeriod =
    upcomingIndex >= 0 ? activePeriods[upcomingIndex] : lastPeriod;
  const prevPeriod = upcomingIndex > 0 ? activePeriods[upcomingIndex - 1] : null;
  const gap = prevPeriod
    ? parseLocalTimeMinutes(nextPeriod.startLocalTime) -
      parseLocalTimeMinutes(prevPeriod.endLocalTime)
    : 10;
  const breakStart = prevPeriod
    ? parseLocalTimeMinutes(prevPeriod.endLocalTime)
    : nowMins;
  const breakEnd = parseLocalTimeMinutes(nextPeriod.startLocalTime);
  const breakDurationSecs = Math.max(60, (breakEnd - breakStart) * 60);
  const progressPercent = Math.min(
    100,
    Math.max(
      0,
      Math.round(((nowSecs - breakStart * 60) / breakDurationSecs) * 1000) / 10
    )
  );
  const { label: breakLabel } = classifyScheduledBreak(gap, breakStart);

  return {
    kind: "break",
    breakLabel,
    minutesUntilNext: Math.max(1, Math.ceil((breakEnd * 60 - nowSecs) / 60)),
    progressPercent,
    breakStartLocalTime: prevPeriod?.endLocalTime ?? formatMinutesAsHHMM(breakStart),
    breakEndLocalTime: nextPeriod.startLocalTime,
    nextPeriod,
  };
}

/**
 * Resolves which timetable hour sequence (if any) should be highlighted as LIVE.
 * Returns a sequence number ONLY when todayKolkata is an active academic day
 * with a period currently in progress AND selectedWeekday matches today's weekday.
 */
export function resolveActiveTimetableHourSeq(params: {
  todayDate?: string;
  todayKolkata?: string;
  selectedWeekday: number;
  homeCardState: StudentHomeCardState | null;
}): number | null {
  if (!params.homeCardState || params.homeCardState.kind !== "live") {
    return null;
  }
  const referenceToday = params.todayDate ?? params.todayKolkata;
  if (!referenceToday || !ISO_CALENDAR_DATE_RE.test(referenceToday)) {
    throw new Error("resolveActiveTimetableHourSeq requires a valid academic date");
  }
  const todayDow = getCivilDayOfWeek(referenceToday);
  if (todayDow !== params.selectedWeekday) {
    return null;
  }
  return params.homeCardState.period.periodSeq;
}

export const MIN_CALENDAR_YEAR = 2020;

function resolveReferenceAcademicDate(
  todayDate?: string,
  timeZone?: string,
  context: string = "calendarRange"
): string {
  if (todayDate && ISO_CALENDAR_DATE_RE.test(todayDate)) {
    return todayDate;
  }
  const validTz = assertValidIanaTimeZone(timeZone, context);
  return getInstitutionalDateString(new Date(), validTz);
}

export function getMaxCalendarYear(
  todayDate?: string,
  timeZone?: string
): number {
  const dateSource = resolveReferenceAcademicDate(
    todayDate,
    timeZone,
    "getMaxCalendarYear"
  );
  const parsed = Number(dateSource.slice(0, 4));
  return Number.isInteger(parsed) && parsed >= MIN_CALENDAR_YEAR
    ? parsed
    : MIN_CALENDAR_YEAR;
}

export function getAvailableCalendarYears(
  todayDate?: string,
  timeZone?: string
): number[] {
  const maxYear = getMaxCalendarYear(todayDate, timeZone);
  return Array.from(
    { length: maxYear - MIN_CALENDAR_YEAR + 1 },
    (_, index) => MIN_CALENDAR_YEAR + index
  );
}

export function clampCalendarMonthToRange(
  ym: string,
  todayDate?: string,
  timeZone?: string
): string {
  const dateSource = resolveReferenceAcademicDate(
    todayDate,
    timeZone,
    "clampCalendarMonthToRange"
  );
  const maxYear = getMaxCalendarYear(dateSource, timeZone);
  const minYm = `${MIN_CALENDAR_YEAR}-01`;
  const maxYm = `${maxYear}-12`;
  if (!/^\d{4}-\d{2}$/.test(ym)) {
    const fallback = dateSource.slice(0, 7);
    return fallback < minYm ? minYm : fallback > maxYm ? maxYm : fallback;
  }
  if (ym < minYm) return minYm;
  if (ym > maxYm) return maxYm;
  return ym;
}

export function clampCalendarDateToRange(
  ymd: string,
  todayDate?: string,
  timeZone?: string
): string {
  const dateSource = resolveReferenceAcademicDate(
    todayDate,
    timeZone,
    "clampCalendarDateToRange"
  );
  const maxYear = getMaxCalendarYear(dateSource, timeZone);
  const minYmd = `${MIN_CALENDAR_YEAR}-01-01`;
  const maxYmd = `${maxYear}-12-31`;
  if (!ISO_CALENDAR_DATE_RE.test(ymd)) {
    return dateSource < minYmd ? minYmd : dateSource > maxYmd ? maxYmd : dateSource;
  }
  if (ymd < minYmd) return minYmd;
  if (ymd > maxYmd) return maxYmd;
  return ymd;
}

export function canShiftCalendarMonth(
  ym: string,
  delta: number,
  todayDate?: string,
  timeZone?: string
): boolean {
  if (!/^\d{4}-\d{2}$/.test(ym)) return false;
  const [y, m] = ym.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1 + delta, 1))
    .toISOString()
    .slice(0, 7);
  const minYm = `${MIN_CALENDAR_YEAR}-01`;
  const maxYm = `${getMaxCalendarYear(todayDate, timeZone)}-12`;
  return shifted >= minYm && shifted <= maxYm;
}
