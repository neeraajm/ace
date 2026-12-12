// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  type DatabaseOperationKind,
  verifyLiveDatabaseTarget,
} from "@/db/env-guard";
import {
  attendanceRecords,
  attendanceRevisions,
  attendanceSessions,
  auditEvents,
  calendarExceptions,
  classEnrollments,
  classes,
  correctionRequests,
  institutions,
  periodInstances,
  roleAssignments,
  rosterSnapshotEntries,
  students,
  subjectTeacherAssignments,
  subjects,
  timetableRules,
  users,
} from "@/db/schema";
import type { AttendanceWorkspaceState } from "@/server/types";

export interface ImportPostgresOptions {
  operation: Extract<DatabaseOperationKind, "synthetic_seed" | "institutional_import">;
  includeSampleSessions?: boolean;
}

export interface ImportPostgresResult {
  seeded: boolean;
  institutionId: string;
  classes: number;
  users: number;
  students: number;
  subjects: number;
  timetableRules: number;
  calendarExceptions: number;
  sessions: number;
}

export async function importWorkspaceStateToPostgres(
  state: AttendanceWorkspaceState,
  options: ImportPostgresOptions
): Promise<ImportPostgresResult> {
  const db = getDb();
  if (!db) {
    throw new Error("DATABASE_URL is not configured. Cannot write to PostgreSQL.");
  }

  await verifyLiveDatabaseTarget(options.operation, {
    databaseUrl: process.env.DATABASE_URL,
    unpooledUrl: process.env.DATABASE_URL_UNPOOLED,
    env: process.env,
  });

  const existingInst = await db
    .select({ id: institutions.id })
    .from(institutions)
    .limit(1);

  const classrooms = state.classrooms?.length
    ? state.classrooms
    : [state.classroom];

  if (existingInst.length > 0) {
    if (options.operation === "institutional_import") {
      throw new Error(
        "Target PostgreSQL database already contains an institution record. Refusing to overwrite or duplicate live institutional data."
      );
    }
    return {
      seeded: false,
      institutionId: existingInst[0].id,
      classes: 0,
      users: 0,
      students: 0,
      subjects: 0,
      timetableRules: 0,
      calendarExceptions: 0,
      sessions: 0,
    };
  }

  const effectiveFrom =
    state.timetableRules[0]?.effectiveFrom ?? "2026-07-01";
  const recordIdToSessionPeriod = new Map<string, string>();
  const includedSessions = options.includeSampleSessions ? state.sessions : [];

  const CHUNK_SIZE = 250;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const insertInChunks = async (tx: any, table: any, rows: unknown[]) => {
    for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
      await tx.insert(table).values(rows.slice(i, i + CHUNK_SIZE));
    }
  };

  await db.transaction(async (tx) => {
    await tx.insert(institutions).values({
      id: state.institution.id,
      code: state.institution.code ?? null,
      name: state.institution.name,
      shortName: state.institution.shortName ?? null,
      timezone: state.institution.timezone,
      activePolicyVersion: state.institution.activePolicyVersion,
      configJson: state.institution.config ?? {},
    });

    await insertInChunks(
      tx,
      classes,
      classrooms.map((cls) => ({
        id: cls.id,
        institutionId: state.institution.id,
        code: cls.code,
        displayCode: cls.displayCode ?? null,
        name: cls.name,
        department: cls.department ?? null,
        program: cls.program ?? null,
        semesterLabel: cls.semesterLabel ?? null,
        batchLabel: cls.batchLabel ?? null,
        classTeacherUserId: null,
      }))
    );

    await insertInChunks(
      tx,
      users,
      state.users.map((user) => ({
        id: user.id,
        institutionId: state.institution.id,
        loginIdentifier: user.loginIdentifier,
        displayName: user.displayName,
        passwordHash: user.passwordHash,
        status: user.status,
      }))
    );

    await insertInChunks(
      tx,
      roleAssignments,
      state.users.map((user) => ({
        institutionId: state.institution.id,
        userId: user.id,
        role: user.role,
        classId: user.classId,
      }))
    );

    const classTeacherUpdates = classrooms
      .filter((cls) => Boolean(cls.classTeacherUserId))
      .map((cls) => ({
        class_id: cls.id,
        teacher_id: cls.classTeacherUserId!,
      }));

    if (classTeacherUpdates.length > 0) {
      const payload = JSON.stringify(classTeacherUpdates);
      await tx.execute(sql`
        UPDATE classes AS c
        SET class_teacher_user_id = v.teacher_id
        FROM jsonb_to_recordset(${payload}::jsonb) AS v(class_id uuid, teacher_id uuid)
        WHERE c.id = v.class_id
      `);
    }

    await insertInChunks(
      tx,
      subjects,
      state.subjects.map((sub) => ({
        id: sub.id,
        institutionId: state.institution.id,
        code: sub.code,
        name: sub.name,
        shortLabel: sub.shortLabel ?? null,
        slotGroup: sub.slotGroup,
      }))
    );

    const fallbackTeacherId =
      state.users.find((u) => u.role === "admin" || u.role === "class_teacher")
        ?.id ?? state.users[0]?.id;
    const subjectAssignRows: Array<{
      classId: string;
      subjectId: string;
      teacherUserId: string;
      effectiveFrom: string;
      effectiveTo: null;
    }> = [];
    for (const sub of state.subjects) {
      const classIdsForSubject = new Set(
        state.timetableRules
          .filter((r) => r.subjectId === sub.id)
          .map((r) => r.classId)
      );
      const targetClassIds =
        classIdsForSubject.size > 0
          ? Array.from(classIdsForSubject)
          : [classrooms[0].id];

      const teachers =
        sub.assignedTeacherUserIds.length > 0
          ? sub.assignedTeacherUserIds
          : fallbackTeacherId
            ? [fallbackTeacherId]
            : [];

      for (const targetClassId of targetClassIds) {
        for (const teacherId of teachers) {
          subjectAssignRows.push({
            classId: targetClassId,
            subjectId: sub.id,
            teacherUserId: teacherId,
            effectiveFrom,
            effectiveTo: null,
          });
        }
      }
    }
    await insertInChunks(tx, subjectTeacherAssignments, subjectAssignRows);

    await insertInChunks(
      tx,
      students,
      state.students.map((stu) => ({
        id: stu.id,
        institutionId: state.institution.id,
        userId: stu.userId,
        studentIdentifier: stu.studentCode,
        displayName: stu.displayName,
        coursesSelectedJson: stu.enrolledSubjectIds,
        enrollmentStatus: stu.enrollmentStatus,
      }))
    );

    await insertInChunks(
      tx,
      classEnrollments,
      state.students.map((stu) => ({
        classId: stu.classId,
        studentId: stu.id,
        rollNo: stu.rollNo,
        effectiveFrom,
        effectiveTo: null,
      }))
    );

    await insertInChunks(
      tx,
      timetableRules,
      state.timetableRules.map((rule) => ({
        id: rule.id,
        classId: rule.classId,
        dayOfWeek: rule.dayOfWeek,
        periodSeq: rule.periodSeq,
        slotLabel: rule.slotLabel,
        subjectId: rule.subjectId,
        assignedTeacherUserId: rule.teacherUserId,
        startLocalTime: rule.startLocalTime,
        endLocalTime: rule.endLocalTime,
        effectiveFrom: rule.effectiveFrom,
        effectiveTo: rule.effectiveTo,
        version: rule.version,
      }))
    );

    const fallbackActorId =
      classrooms[0]?.classTeacherUserId ??
      state.users.find((u) => u.role === "admin")?.id ??
      state.users[0]?.id;

    if (fallbackActorId && state.calendarExceptions.length > 0) {
      await insertInChunks(
        tx,
        calendarExceptions,
        state.calendarExceptions.map((ex) => ({
          id: ex.id,
          institutionId: state.institution.id,
          classId: ex.classId,
          academicDate: ex.academicDate,
          type: ex.type,
          targetPeriodSeq: ex.targetPeriodSeq,
          payloadJson: ex.payload ?? {},
          reason: ex.reason,
          actorUserId: fallbackActorId,
          confirmed: ex.confirmed,
        }))
      );
    }

    const periodRows: Array<Record<string, unknown>> = [];
    const sessionRows: Array<Record<string, unknown>> = [];
    const snapshotRows: Array<Record<string, unknown>> = [];
    const recordRows: Array<Record<string, unknown>> = [];

    for (const sess of includedSessions) {
      const periodId = sess.id;
      periodRows.push({
        id: periodId,
        classId: sess.classId,
        academicDate: sess.academicDate,
        periodSeq: sess.periodSeq,
        subjectId: sess.subjectId,
        assignedTeacherUserId: sess.teacherUserId,
        startsAtUtc: new Date(sess.openedAtIso),
        endsAtUtc: new Date(sess.finalizedAtIso ?? sess.openedAtIso),
        origin: "rule",
        state: sess.status === "finalized" ? "finalized" : "collecting",
      });
      sessionRows.push({
        id: sess.id,
        periodId,
        initiatorUserId: sess.teacherUserId,
        status: sess.status,
        version: sess.version,
        teacherEdited: true,
        openedAt: new Date(sess.openedAtIso),
        finalizedAt: sess.finalizedAtIso ? new Date(sess.finalizedAtIso) : null,
      });
      for (const snap of sess.snapshot) {
        snapshotRows.push({
          sessionId: sess.id,
          studentId: snap.studentId,
          rollNo: snap.rollNo,
          displayName: snap.displayName,
        });
      }
      for (const [stuId, rec] of Object.entries(sess.records)) {
        recordIdToSessionPeriod.set(rec.recordId, periodId);
        recordRows.push({
          id: rec.recordId,
          periodId,
          studentId: stuId,
          academicStatus: rec.status,
          source: rec.source === "amendment" ? "amendment" : "manual",
          reviewerUserId: rec.reviewerUserId,
          revision: rec.revision,
          updatedAt: new Date(rec.updatedAtIso),
        });
      }
    }

    await insertInChunks(tx, periodInstances, periodRows);
    await insertInChunks(tx, attendanceSessions, sessionRows);
    await insertInChunks(tx, rosterSnapshotEntries, snapshotRows);
    await insertInChunks(tx, attendanceRecords, recordRows);

    if (options.includeSampleSessions) {
      await insertInChunks(
        tx,
        attendanceRevisions,
        state.revisions
          .filter((rev) => recordIdToSessionPeriod.has(rev.recordId))
          .map((rev) => ({
            id: rev.id,
            recordId: rev.recordId,
            previousStatus: rev.previousStatus,
            newStatus: rev.newStatus,
            actorUserId: rev.actorUserId,
            reason: rev.reason,
            version: rev.version,
            createdAt: new Date(rev.createdAtIso),
          }))
      );

      await insertInChunks(
        tx,
        correctionRequests,
        state.corrections
          .filter((cor) => recordIdToSessionPeriod.has(cor.recordId))
          .map((cor) => ({
            id: cor.id,
            recordId: cor.recordId,
            studentId: cor.studentId,
            reason: cor.reason,
            status: cor.status,
            resolutionNote: cor.resolutionNote,
            resolvedByUserId: cor.resolvedByUserId,
            resolvedAt: cor.resolvedAtIso ? new Date(cor.resolvedAtIso) : null,
            createdAt: new Date(cor.createdAtIso),
          }))
      );
    }

    await insertInChunks(
      tx,
      auditEvents,
      state.auditEvents.map((ev) => ({
        id: ev.id,
        institutionId: state.institution.id,
        actorUserId: ev.actorUserId || null,
        actorRole: ev.actorRole,
        operation: ev.operation,
        targetType: ev.targetType,
        targetId: ev.targetId,
        afterJson: { summary: ev.summary },
        correlationId: ev.id,
      }))
    );
  });

  return {
    seeded: true,
    institutionId: state.institution.id,
    classes: classrooms.length,
    users: state.users.length,
    students: state.students.length,
    subjects: state.subjects.length,
    timetableRules: state.timetableRules.length,
    calendarExceptions: state.calendarExceptions.length,
    sessions: includedSessions.length,
  };
}
