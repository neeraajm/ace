// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import type { AttendanceSummary } from "@/features/attendance/metrics";
import type {
  CalendarExceptionInput,
  TimetableRuleInput,
} from "@/features/timetable/schedule-resolver";
import type {
  StoredAuditEvent,
  StoredCorrectionRequest,
  StoredRevision,
} from "@/features/attendance/types";
import type { PublicUser } from "@/features/auth/types";
import {
  formatInstitutionalDateTime,
  formatInstitutionalTime,
} from "@/lib/time/institutional-time";
import type { StoredStudent, StoredSubject } from "./types";

export interface PeriodFeedItem {
  periodSeq: number;
  slotLabel: string;
  slotGroup: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  enrolledCount: number;
  teacherUserId: string;
  scheduledTeacherName: string;
  markedByTeacherName: string | null;
  startLocalTime: string;
  endLocalTime: string;
  origin: "rule" | "exception";
  cancelled: boolean;
  cancellationReason?: string;
  sessionId: string | null;
  sessionStatus: string;
  rawSessionStatus?: string;
  finalizedAtIso: string | null;
  counts: AttendanceSummary | null;
}

export interface StudentHealthItem extends StoredStudent {
  summary: AttendanceSummary;
}

export interface TimetableVersionSummary {
  version: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  ruleCount: number;
  status: "active" | "superseded";
}

export interface RecentSessionItem {
  id: string;
  academicDate: string;
  periodSeq: number;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  slotGroup: string;
  teacherName: string;
  status: "collecting" | "finalized" | "cancelled";
  lifecycle?: string;
  openedAtIso: string;
  finalizedAtIso: string | null;
  counts: AttendanceSummary;
}

export interface TodayAbsenteeItem {
  studentId: string;
  rollNo: number;
  displayName: string;
  missedPeriods: {
    sessionId: string;
    periodSeq: number;
    subjectCode: string;
    subjectName: string;
  }[];
}

export interface ClassOverviewPayload {
  todayDate?: string;
  todayKolkata: string;
  academicDate: string;
  institutionName?: string;
  institutionShortName?: string;
  institutionTimezone?: string;
  attendancePolicy?: {
    requiredPercentage: number;
    warningMargin: number;
    studentIdentifierLabel?: string;
  };
  classroom: {
    id: string;
    code: string;
    displayCode?: string | null;
    name: string;
    department?: string | null;
    program?: string | null;
    semesterLabel?: string | null;
    batchLabel?: string | null;
  };
  classrooms?: {
    id: string;
    code: string;
    displayCode?: string | null;
    name: string;
  }[];
  subjects: StoredSubject[];
  teachers: PublicUser[];
  isHoliday: boolean;
  holidayReason?: string;
  periodFeed: PeriodFeedItem[];
  studentHealth: StudentHealthItem[];
  todayAbsentees?: TodayAbsenteeItem[];
  timetableRules: TimetableRuleInput[];
  timetableVersions?: TimetableVersionSummary[];
  calendarExceptions: CalendarExceptionInput[];
  pendingCorrections: StoredCorrectionRequest[];
  recentSessions?: RecentSessionItem[];
  recentRevisions: StoredRevision[];
  recentAuditEvents: StoredAuditEvent[];
}

export const DAY_NAMES = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function formatInstitutionTime(
  iso: string | null | undefined,
  timeZone?: string | null
): string {
  return formatInstitutionalTime(iso, timeZone, { hour12: false });
}

export function formatInstitutionDateTime(
  iso: string | null | undefined,
  timeZone?: string | null
): string {
  return formatInstitutionalDateTime(iso, timeZone, { hour12: false });
}

export function formatSlotBadge(slotGroup: string): string {
  const upper = slotGroup.toUpperCase();
  if (upper === "MJ" || upper === "CORE") return "Core";
  if (upper === "MJ_LAB") return "MJ Lab";
  return upper;
}

export function sanitizeCsvCell(val: string | number): string {
  const raw = String(val ?? "");
  // Neutralize spreadsheet formula triggers (=, +, -, @, leading tab/CR)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function downloadCsvFile(filename: string, headers: string[], rows: (string | number)[][]) {
  const csv = [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(",")),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

