// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { randomUUID } from "node:crypto";
import type { AcademicStatus } from "@/features/attendance/metrics";
import { computeEditableUntilIso } from "@/features/attendance/session-lifecycle";
import { resolveScheduleForDate } from "@/features/timetable/schedule-resolver";
import {
  assertValidIanaTimeZone,
  getInstitutionalDateString,
  shiftCivilDate,
} from "@/lib/time/institutional-time";
import { loadWorkspaceFromDatasetJson } from "@/server/datasets/dataset-loader";
import demoCollegeDataset from "@/server/fixtures/demo-college.json";
import type {
  AttendanceWorkspaceState,
  StoredCorrectionRequest,
  StoredPeriodSession,
  StoredRevision,
} from "@/server/types";

/**
 * Explicit development/demo password used strictly by synthetic ACE Demo College fixtures.
 * Institutional imports and production deployments never fall back to this value.
 */
export const SYNTHETIC_DEMO_PASSWORD =
  process.env.ACE_DEMO_DEFAULT_PASSWORD?.trim() || "AceDemo#2026";

function getRecentWorkingDates(endDateIso: string, count: number): string[] {
  const dates: string[] = [];
  let cursor = endDateIso;
  while (dates.length < count) {
    const day = new Date(`${cursor}T00:00:00Z`).getUTCDay();
    if (day >= 1 && day <= 5) {
      dates.push(cursor);
    }
    cursor = shiftCivilDate(cursor, -1);
  }
  return dates.reverse();
}

function chooseDemoStudentStatus(params: {
  rollNo: number;
  dayIndex: number;
  periodSeq: number;
}): Exclude<AcademicStatus, "pending"> {
  const { rollNo, dayIndex, periodSeq } = params;
  // Deterministic varied attendance profiles:
  // - Some students remain near 100%, some ~80%, and some below target (~65%)
  if (rollNo % 7 === 0) {
    return (dayIndex + periodSeq) % 3 === 0 ? "absent" : "present";
  }
  if (rollNo % 5 === 0) {
    if (dayIndex === 2 && periodSeq === 2) return "late";
    return (dayIndex + periodSeq) % 4 === 0 ? "absent" : "present";
  }
  if (rollNo % 4 === 0 && dayIndex === 1 && periodSeq === 3) {
    return "excused";
  }
  if (rollNo === 2 && dayIndex === 0 && periodSeq === 1) {
    return "absent";
  }
  return "present";
}

/**
 * Builds deterministic synthetic state for ACE Demo College (multiple departments/classes,
 * elective tracks, realistic attendance history, one amendment revision, and one sample correction).
 */
export function buildDemoWorkspaceState(referenceDateIso?: string): AttendanceWorkspaceState {
  const { state } = loadWorkspaceFromDatasetJson(demoCollegeDataset, {
    demoDefaultPassword: SYNTHETIC_DEMO_PASSWORD,
  });
  const institutionTz = assertValidIanaTimeZone(
    state.institution.timezone,
    "buildDemoWorkspaceState"
  );
  const resolvedRefDate =
    referenceDateIso ?? getInstitutionalDateString(new Date(), institutionTz);

  const workingDays = getRecentWorkingDates(shiftCivilDate(resolvedRefDate, -1), 4);
  const classrooms = state.classrooms ?? [state.classroom];
  const userById = new Map(state.users.map((u) => [u.id, u]));

  const sessions: StoredPeriodSession[] = [];
  const revisions: StoredRevision[] = [];
  const corrections: StoredCorrectionRequest[] = [];

  for (const cls of classrooms) {
    const classStudents = state.students.filter((s) => s.classId === cls.id);
    for (let dayIdx = 0; dayIdx < workingDays.length; dayIdx++) {
      const academicDate = workingDays[dayIdx];
      const schedule = resolveScheduleForDate({
        rules: state.timetableRules,
        exceptions: state.calendarExceptions,
        academicDate,
        classId: cls.id,
      });

      for (const period of schedule.periods) {
        if (period.cancelled) continue;
        const enrolled = classStudents.filter(
          (stu) =>
            stu.enrollmentStatus === "active" &&
            (stu.enrolledSubjectIds.length === 0 ||
              stu.enrolledSubjectIds.includes(period.subjectId))
        );
        if (enrolled.length === 0) continue;

        const openedAtIso = `${academicDate}T04:00:00.000Z`;
        const finalizedAtIso = `${academicDate}T04:20:00.000Z`;
        const sessionId = randomUUID();
        const records: StoredPeriodSession["records"] = {};

        for (const stu of enrolled) {
          const status = chooseDemoStudentStatus({
            rollNo: stu.rollNo,
            dayIndex: dayIdx,
            periodSeq: period.periodSeq,
          });
          records[stu.id] = {
            recordId: randomUUID(),
            status,
            source: "manual_rollcall",
            reviewerUserId: period.teacherUserId,
            revision: 1,
            updatedAtIso: finalizedAtIso,
          };
        }

        sessions.push({
          id: sessionId,
          classId: cls.id,
          academicDate,
          periodSeq: period.periodSeq,
          subjectId: period.subjectId,
          teacherUserId: period.teacherUserId,
          status: "finalized",
          version: 1,
          openedAtIso,
          verifiedAtIso: finalizedAtIso,
          editableUntilIso: computeEditableUntilIso({
            academicDate,
            openedAtIso,
            timeZone: state.institution.timezone,
            windowMinutes: null,
          }),
          teacherEdited: true,
          finalizedAtIso,
          appliedMutationIds: [],
          snapshot: enrolled.map((stu) => ({
            studentId: stu.id,
            rollNo: stu.rollNo,
            displayName: stu.displayName,
            studentCode: stu.studentCode,
          })),
          records,
        });
      }
    }
  }

  // Create one realistic amendment revision + one pending correction on synthetic primary class
  const primarySessions = sessions.filter((s) => s.classId === state.classroom.id);
  const firstSession = primarySessions[0];
  const classTeacher =
    userById.get(state.classroom.classTeacherUserId ?? "") ?? state.users[0];

  if (firstSession && classTeacher) {
    const firstStu = state.students.find(
      (s) => s.classId === state.classroom.id && Boolean(firstSession.records[s.id])
    );
    if (firstStu) {
      const rec = firstSession.records[firstStu.id];
      const prev = rec.status;
      const next: AcademicStatus = prev === "absent" ? "present" : "excused";
      rec.status = next;
      rec.source = "amendment";
      rec.reviewerUserId = classTeacher.id;
      rec.revision = 2;
      firstSession.version = 2;
      revisions.push({
        id: randomUUID(),
        sessionId: firstSession.id,
        recordId: rec.recordId,
        studentId: firstStu.id,
        academicDate: firstSession.academicDate,
        periodSeq: firstSession.periodSeq,
        subjectId: firstSession.subjectId,
        previousStatus: prev,
        newStatus: next,
        actorUserId: classTeacher.id,
        actorName: classTeacher.displayName,
        actorRole: classTeacher.role,
        reason: "Verified medical documentation submitted after roll call lock",
        version: 2,
        createdAtIso: new Date().toISOString(),
      });
    }

    // Find an absent record in primary class for a realistic correction request
    for (const sess of primarySessions) {
      const absentStu = state.students.find(
        (s) =>
          s.classId === state.classroom.id &&
          sess.records[s.id]?.status === "absent"
      );
      if (absentStu) {
        const rec = sess.records[absentStu.id];
        corrections.push({
          id: randomUUID(),
          sessionId: sess.id,
          recordId: rec.recordId,
          studentId: absentStu.id,
          studentName: absentStu.displayName,
          rollNo: absentStu.rollNo,
          academicDate: sess.academicDate,
          periodSeq: sess.periodSeq,
          subjectId: sess.subjectId,
          currentStatus: "absent",
          reason: "Attended departmental workshop seminar during scheduled hour",
          status: "pending",
          resolutionNote: null,
          resolvedByUserId: null,
          resolvedByName: null,
          resolvedAtIso: null,
          createdAtIso: new Date().toISOString(),
        });
        break;
      }
    }
  }

  state.storeVersion = "ace-workspace-v1";
  state.sessions = sessions;
  state.revisions = revisions;
  state.corrections = corrections;
  state.auditEvents = [
    {
      id: randomUUID(),
      actorUserId: classTeacher.id,
      actorName: classTeacher.displayName,
      actorRole: classTeacher.role,
      operation: "workspace.demo_seeded",
      targetType: "institution",
      targetId: state.institution.id,
      summary: `Initialized synthetic demo workspace (${state.institution.name}) with ${classrooms.length} classes and ${state.students.length} students`,
      createdAtIso: new Date().toISOString(),
    },
  ];

  return state;
}

export const buildInitialWorkspaceState = buildDemoWorkspaceState;
