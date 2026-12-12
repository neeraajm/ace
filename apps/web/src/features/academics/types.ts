// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

export interface InstitutionConfig {
  requiredAttendancePercent?: number;
  warningMarginPercent?: number;
  studentIdentifierLabel?: string;
  academicYearLabel?: string;
}

export interface StoredInstitution {
  id: string;
  code?: string | null;
  name: string;
  shortName?: string | null;
  timezone: string;
  activePolicyVersion: number;
  config?: InstitutionConfig | null;
}

export interface StoredClassroom {
  id: string;
  institutionId: string;
  code: string;
  displayCode?: string | null;
  name: string;
  department?: string | null;
  program?: string | null;
  semesterLabel?: string | null;
  batchLabel?: string | null;
  classTeacherUserId: string | null;
}

export interface StoredStudent {
  id: string;
  userId: string;
  classId: string;
  rollNo: number;
  studentCode: string;
  displayName: string;
  loginIdentifier: string;
  enrolledSubjectIds: string[];
  enrollmentStatus: "active" | "inactive";
}

export interface StoredSubject {
  id: string;
  code: string;
  name: string;
  shortLabel?: string | null;
  slotGroup: string;
  assignedTeacherUserIds: string[];
}
