// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

export interface WeeklyRuleItem {
  id: string;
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
