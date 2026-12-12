// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import type {
  AcademicStatus,
  AttendanceSummary,
  CalendarDayKind,
  CumulativeTrendPoint,
} from "@/features/attendance/metrics";

import type { WeeklyRuleItem } from "@/features/timetable/types";

export type { WeeklyRuleItem };

export interface StudentCorrectionItem {
  id: string;
  sessionId: string;
  academicDate: string;
  periodSeq: number;
  subjectCode: string;
  subjectName: string;
  reason?: string;
  status: "pending" | "approved" | "rejected";
  resolutionNote: string | null;
  resolvedAtIso: string | null;
  createdAtIso?: string;
}

export interface StudentPortalPayload {
  todayDate?: string;
  todayKolkata: string;
  institutionTimezone?: string;
  serverNowIso?: string;
  attendancePolicy?: {
    requiredPercentage: number;
    warningMargin: number;
  };
  student: {
    id: string;
    rollNo: number;
    studentCode: string;
    displayName: string;
  };
  institution?: {
    id: string;
    name: string;
    shortName: string;
    timezone?: string;
    studentIdentifierLabel?: string;
  };
  classroom: {
    id: string;
    code: string;
    displayCode?: string | null;
    name: string;
    department?: string | null;
    program?: string | null;
    classCode?: string;
    programmeLabel?: string;
    semesterLabel?: string | null;
    batchLabel?: string | null;
  };
  overall: AttendanceSummary;
  trendOverall: CumulativeTrendPoint[];
  bySubject: {
    subjectId: string;
    code: string;
    name: string;
    shortLabel?: string | null;
    summary: AttendanceSummary;
    trend: CumulativeTrendPoint[];
  }[];
  todayHoliday: boolean;
  todayHolidayReason?: string;
  todayPeriods: {
    periodSeq: number;
    slotLabel?: string;
    subjectCode: string;
    subjectName: string;
    shortLabel?: string | null;
    teacherName: string;
    startLocalTime: string;
    endLocalTime: string;
    cancelled?: boolean;
    status: AcademicStatus | "cancelled";
    sessionId: string | null;
  }[];
  corrections?: StudentCorrectionItem[];
  weeklyRules: WeeklyRuleItem[];
}

export interface CalendarDayItem {
  academicDate: string;
  dayOfWeek: number;
  kind: CalendarDayKind;
  holidayReason?: string;
  periods: {
    periodSeq: number;
    slotLabel?: string;
    subjectId?: string;
    subjectCode: string;
    subjectName: string;
    shortLabel?: string | null;
    teacherName: string;
    startLocalTime: string;
    endLocalTime: string;
    cancelled: boolean;
    cancellationReason?: string;
    status: AcademicStatus;
    sessionId: string | null;
  }[];
}

export const DAY_NAMES = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const FULL_DAY_NAMES = [
  "",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export const CALENDAR_CIRCLE_STYLE: Record<CalendarDayKind, string> = {
  full_present:
    "bg-[#16A34A]/18 text-[#166534] dark:bg-[#16A34A]/25 dark:text-[#4ADE80]",
  partial:
    "bg-[#F59E0B]/20 text-[#92400E] dark:bg-[#F59E0B]/25 dark:text-[#FBBF24]",
  half_day:
    "bg-[#F59E0B]/20 text-[#92400E] dark:bg-[#F59E0B]/25 dark:text-[#FBBF24]",
  full_absent:
    "bg-[#EF4444]/18 text-[#B91C1C] dark:bg-[#EF4444]/25 dark:text-[#FCA5A5]",
  holiday:
    "bg-[#3B82F6]/18 text-[#1D4ED8] dark:bg-[#3B82F6]/25 dark:text-[#60A5FA]",
  pending:
    "border border-dashed border-[#D1D5DB] bg-[#F5F6F8] text-[#52525B] dark:border-[#3F3F46] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]",
  future: "text-[#52525B] dark:text-[#9CA3AF]",
  no_classes: "text-[#52525B] dark:text-[#9CA3AF]",
};

export function format12HourTime(hhmm: string): string {
  const [hRaw, mRaw] = hhmm.split(":").map(Number);
  if (Number.isNaN(hRaw) || Number.isNaN(mRaw)) return hhmm;
  const suffix = hRaw >= 12 ? "PM" : "AM";
  const h12 = hRaw % 12 === 0 ? 12 : hRaw % 12;
  return `${h12}:${String(mRaw).padStart(2, "0")} ${suffix}`;
}

export function formatDurationMinutes(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  if (safe < 60) return `${safe}m`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function formatReadableDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatFullDateLongMonth(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatShortDayMonth(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatMonthLabel(ym: string, longMonth = false): string {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat("en-US", {
    month: longMonth ? "long" : "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}
