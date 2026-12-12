// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import type { AppRole } from "@/features/attendance/metrics";
import type {
  InstitutionConfig,
  StoredClassroom,
  StoredInstitution,
  StoredStudent,
  StoredSubject,
} from "@/features/academics/types";
import type {
  StoredAuditEvent,
  StoredCorrectionRequest,
  StoredPeriodSession,
  StoredRevision,
} from "@/features/attendance/types";
import type { PublicUser } from "@/features/auth/types";
import type {
  CalendarExceptionInput,
  TimetableRuleInput,
} from "@/features/timetable/schedule-resolver";

export type {
  InstitutionConfig,
  PublicUser,
  StoredAuditEvent,
  StoredClassroom,
  StoredCorrectionRequest,
  StoredInstitution,
  StoredPeriodSession,
  StoredRevision,
  StoredStudent,
  StoredSubject,
};

export interface StoredUser {
  id: string;
  institutionId: string;
  loginIdentifier: string;
  displayName: string;
  passwordHash: string;
  role: AppRole;
  classId: string | null;
  studentId: string | null;
  status: "active" | "disabled";
}

export interface StoredAuthSession {
  id: string;
  userId: string;
  institutionId: string;
  tokenDigest: string;
  roleAtIssue: AppRole;
  classIdAtIssue: string | null;
  expiresAtIso: string;
  revokedAtIso: string | null;
  revokeReason: string | null;
  createdAtIso: string;
}

export interface AttendanceWorkspaceState {
  storeVersion?: string;
  institution: StoredInstitution;
  classroom: StoredClassroom;
  classrooms?: StoredClassroom[];
  users: StoredUser[];
  students: StoredStudent[];
  subjects: StoredSubject[];
  timetableRules: TimetableRuleInput[];
  calendarExceptions: CalendarExceptionInput[];
  sessions: StoredPeriodSession[];
  revisions: StoredRevision[];
  corrections: StoredCorrectionRequest[];
  auditEvents: StoredAuditEvent[];
  authSessions?: StoredAuthSession[];
}
