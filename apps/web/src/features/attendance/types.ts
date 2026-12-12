// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import type { AcademicStatus, AppRole } from "./metrics";

export interface StoredPeriodSession {
  id: string;
  classId: string;
  academicDate: string;
  periodSeq: number;
  subjectId: string;
  teacherUserId: string;
  status: "collecting" | "finalized" | "cancelled";
  version: number;
  openedAtIso: string;
  verifiedAtIso?: string | null;
  editableUntilIso?: string | null;
  teacherEdited?: boolean;
  finalizedAtIso: string | null;
  appliedMutationIds?: string[];
  snapshot: {
    studentId: string;
    rollNo: number;
    displayName: string;
    studentCode?: string;
  }[];
  records: Record<
    string,
    {
      recordId: string;
      status: AcademicStatus;
      source: "manual_rollcall" | "amendment";
      reviewerUserId: string;
      revision: number;
      updatedAtIso: string;
    }
  >;
}

export interface StoredRevision {
  id: string;
  sessionId: string;
  recordId: string;
  studentId: string;
  academicDate: string;
  periodSeq: number;
  subjectId: string;
  previousStatus: AcademicStatus;
  newStatus: AcademicStatus;
  actorUserId: string;
  actorName: string;
  actorRole: AppRole;
  reason: string;
  version: number;
  createdAtIso: string;
}

export interface StoredCorrectionRequest {
  id: string;
  sessionId: string;
  recordId: string;
  studentId: string;
  studentName: string;
  rollNo: number;
  academicDate: string;
  periodSeq: number;
  subjectId: string;
  currentStatus: AcademicStatus;
  reason: string;
  status: "pending" | "approved" | "rejected";
  resolutionNote: string | null;
  resolvedByUserId: string | null;
  resolvedByName: string | null;
  resolvedAtIso: string | null;
  createdAtIso: string;
}

export interface StoredAuditEvent {
  id: string;
  actorUserId: string;
  actorName: string;
  actorRole: AppRole;
  operation: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAtIso: string;
}
