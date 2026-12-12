// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import type { AppRole } from "@/features/attendance/metrics";

export interface PublicUser {
  id: string;
  institutionId: string;
  loginIdentifier: string;
  displayName: string;
  role: AppRole;
  classId: string | null;
  studentId: string | null;
  isClassTeacher: boolean;
}
