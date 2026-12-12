// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  sql,
} from "drizzle-orm";
import { getDb } from "@/db";
import { resolveRuntimeSecurityProfile } from "@/db/storage-mode";
import {
  attendanceRecords,
  attendanceRevisions,
  attendanceSessions,
  auditEvents,
  authSessions,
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
import { seedDatabase } from "@/db/seed";
import { assertValidIanaTimeZone } from "@/lib/time/institutional-time";
import type { AcademicStatus, AppRole } from "@/features/attendance/metrics";
import type {
  CalendarExceptionInput,
  TimetableRuleInput,
} from "@/features/timetable/schedule-resolver";
import type {
  AttendanceWorkspaceState,
  InstitutionConfig,
  StoredAuditEvent,
  StoredClassroom,
  StoredCorrectionRequest,
  StoredPeriodSession,
  StoredRevision,
  StoredStudent,
  StoredUser,
} from "./types";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_RE.test(value));
}

function toIso(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

class ConcurrentConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConcurrentConflictError";
  }
}

export function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const cand = err as { code?: unknown; cause?: unknown };
  if (cand.code === "23505") return true;
  return cand.cause ? isPgUniqueViolation(cand.cause) : false;
}

interface HydrateSliceRows {
  classRows: (typeof classes.$inferSelect)[];
  userRows?: (typeof users.$inferSelect)[];
  roleRows?: (typeof roleAssignments.$inferSelect)[];
  studentRows?: (typeof students.$inferSelect)[];
  enrollmentRows?: (typeof classEnrollments.$inferSelect)[];
  subjectRows?: (typeof subjects.$inferSelect)[];
  subjectAssignRows?: (typeof subjectTeacherAssignments.$inferSelect)[];
  ruleRows?: (typeof timetableRules.$inferSelect)[];
  exRows?: (typeof calendarExceptions.$inferSelect)[];
  periodRows?: (typeof periodInstances.$inferSelect)[];
  sessionRows?: (typeof attendanceSessions.$inferSelect)[];
  snapshotRows?: (typeof rosterSnapshotEntries.$inferSelect)[];
  recordRows?: (typeof attendanceRecords.$inferSelect)[];
  revisionRows?: (typeof attendanceRevisions.$inferSelect)[];
  correctionRows?: (typeof correctionRequests.$inferSelect)[];
  auditRows?: (typeof auditEvents.$inferSelect)[];
}

export interface PgAuthUserLookup {
  user: StoredUser;
  classTeacherUserId: string | null;
  passwordRevoked: boolean;
}

export class PgWorkspaceStore {
  private getDatabase() {
    const db = getDb();
    if (!db) {
      throw new Error("PostgreSQL connection unavailable (DATABASE_URL not set)");
    }
    return db;
  }

  private async loadInstitutionRow() {
    const db = this.getDatabase();
    let instRows = await db.select().from(institutions).limit(1);
    if (instRows.length === 0) {
      if (
        process.env.ACE_AUTO_SEED_EMPTY_DB === "true" &&
        !resolveRuntimeSecurityProfile().isPublicFacing
      ) {
        await seedDatabase();
        instRows = await db.select().from(institutions).limit(1);
      } else {
        throw new Error(
          "PostgreSQL database is empty or uninitialized. Implicit auto-seeding is disabled by safety policy; run authorized schema setup/seeding explicitly."
        );
      }
    }
    const inst = instRows[0];
    if (!inst) {
      throw new Error("Failed to load or seed institution record");
    }
    return inst;
  }

  private hydrateWorkspaceStateSlice(
    inst: typeof institutions.$inferSelect,
    rows: HydrateSliceRows
  ): AttendanceWorkspaceState {
    const validatedTimezone = assertValidIanaTimeZone(
      inst.timezone,
      "PostgreSQL institution row"
    );
    const {
      classRows,
      userRows = [],
      roleRows = [],
      studentRows = [],
      enrollmentRows = [],
      subjectRows = [],
      subjectAssignRows = [],
      ruleRows = [],
      exRows = [],
      periodRows = [],
      sessionRows = [],
      snapshotRows = [],
      recordRows = [],
      revisionRows = [],
      correctionRows = [],
      auditRows = [],
    } = rows;

    const mappedClassrooms: StoredClassroom[] = classRows.map((c) => ({
      id: c.id,
      institutionId: c.institutionId,
      code: c.code,
      displayCode: c.displayCode,
      name: c.name,
      department: c.department,
      program: c.program,
      semesterLabel: c.semesterLabel,
      batchLabel: c.batchLabel,
      classTeacherUserId: c.classTeacherUserId,
    }));

    const cls = mappedClassrooms[0];
    if (!cls) {
      throw new Error("No class found in database");
    }
    const instClassIds = new Set(mappedClassrooms.map((c) => c.id));

    const assignedTeachersBySubject = new Map<string, string[]>();
    for (const sta of subjectAssignRows) {
      if (instClassIds.has(sta.classId) && !sta.effectiveTo) {
        const list = assignedTeachersBySubject.get(sta.subjectId) ?? [];
        if (!list.includes(sta.teacherUserId)) list.push(sta.teacherUserId);
        assignedTeachersBySubject.set(sta.subjectId, list);
      }
    }

    const roleByUser = new Map<string, { role: AppRole; classId: string | null }>();
    for (const r of roleRows) {
      roleByUser.set(r.userId, { role: r.role as AppRole, classId: r.classId });
    }
    const studentByUser = new Map<string, (typeof studentRows)[number]>();
    const studentById = new Map<string, (typeof studentRows)[number]>();
    for (const s of studentRows) {
      studentByUser.set(s.userId, s);
      studentById.set(s.id, s);
    }
    const enrollByStudent = new Map<string, (typeof enrollmentRows)[number]>();
    for (const e of enrollmentRows) {
      const existing = enrollByStudent.get(e.studentId);
      if (!existing || e.effectiveTo === null) {
        enrollByStudent.set(e.studentId, e);
      }
    }

    const mappedUsers: StoredUser[] = userRows.map((u) => {
      const r = roleByUser.get(u.id);
      const stu = studentByUser.get(u.id);
      return {
        id: u.id,
        institutionId: u.institutionId,
        loginIdentifier: u.loginIdentifier,
        displayName: u.displayName,
        passwordHash: u.passwordHash,
        role: r?.role ?? "student",
        classId: r?.classId ?? null,
        studentId: stu?.id ?? null,
        status: u.status === "disabled" ? "disabled" : "active",
      };
    });

    const userNameById = new Map(mappedUsers.map((u) => [u.id, u.displayName]));
    const userLoginById = new Map(mappedUsers.map((u) => [u.id, u.loginIdentifier]));

    const mappedStudents: StoredStudent[] = studentRows
      .map((s) => {
        const enr = enrollByStudent.get(s.id);
        return {
          id: s.id,
          userId: s.userId,
          classId: enr?.classId ?? cls.id,
          rollNo: enr?.rollNo ?? 999,
          studentCode: s.studentIdentifier,
          displayName: s.displayName,
          loginIdentifier: userLoginById.get(s.userId) ?? s.studentIdentifier.toLowerCase(),
          enrolledSubjectIds: Array.isArray(s.coursesSelectedJson)
            ? (s.coursesSelectedJson as string[])
            : [],
          enrollmentStatus:
            s.enrollmentStatus === "inactive" ? ("inactive" as const) : ("active" as const),
        };
      })
      .sort((a, b) => a.rollNo - b.rollNo);

    const mappedRules: TimetableRuleInput[] = ruleRows
      .filter((r) => instClassIds.has(r.classId))
      .map((r) => ({
        id: r.id,
        classId: r.classId,
        dayOfWeek: r.dayOfWeek,
        periodSeq: r.periodSeq,
        slotLabel: r.slotLabel,
        subjectId: r.subjectId,
        teacherUserId: r.assignedTeacherUserId,
        startLocalTime: r.startLocalTime,
        endLocalTime: r.endLocalTime,
        effectiveFrom: r.effectiveFrom,
        effectiveTo: r.effectiveTo,
        version: r.version,
      }));

    const mappedExceptions: CalendarExceptionInput[] = exRows.map((ex) => ({
      id: ex.id,
      classId: ex.classId,
      academicDate: ex.academicDate,
      type: ex.type,
      targetPeriodSeq: ex.targetPeriodSeq,
      reason: ex.reason,
      confirmed: ex.confirmed,
      payload: (ex.payloadJson ?? {}) as CalendarExceptionInput["payload"],
    }));

    const periodById = new Map(periodRows.map((p) => [p.id, p]));
    const snapsBySession = new Map<string, StoredPeriodSession["snapshot"]>();
    for (const sn of snapshotRows) {
      const list = snapsBySession.get(sn.sessionId) ?? [];
      list.push({
        studentId: sn.studentId,
        rollNo: sn.rollNo,
        displayName: sn.displayName,
      });
      snapsBySession.set(sn.sessionId, list);
    }

    const recordsByPeriod = new Map<string, StoredPeriodSession["records"]>();
    const recordById = new Map<string, (typeof recordRows)[number]>();
    for (const rec of recordRows) {
      recordById.set(rec.id, rec);
      const map = recordsByPeriod.get(rec.periodId) ?? {};
      map[rec.studentId] = {
        recordId: rec.id,
        status: rec.academicStatus as AcademicStatus,
        source: rec.source === "amendment" ? "amendment" : "manual_rollcall",
        reviewerUserId: rec.reviewerUserId ?? cls.classTeacherUserId ?? "",
        revision: rec.revision,
        updatedAtIso: toIso(rec.updatedAt),
      };
      recordsByPeriod.set(rec.periodId, map);
    }

    const sessionByPeriodId = new Map(sessionRows.map((s) => [s.periodId, s]));

    const mappedSessions: StoredPeriodSession[] = sessionRows
      .map((sess): StoredPeriodSession | null => {
        const period = periodById.get(sess.periodId);
        if (!period) return null;
        return {
          id: sess.id,
          classId: period.classId,
          academicDate: period.academicDate,
          periodSeq: period.periodSeq,
          subjectId: period.subjectId,
          teacherUserId: period.assignedTeacherUserId,
          status:
            sess.status === "finalized"
              ? "finalized"
              : sess.status === "cancelled"
                ? "cancelled"
                : "collecting",
          version: sess.version,
          openedAtIso: toIso(sess.openedAt),
          verifiedAtIso: sess.verifiedAt
            ? toIso(sess.verifiedAt)
            : sess.finalizedAt
              ? toIso(sess.finalizedAt)
              : null,
          editableUntilIso: sess.editableUntil
            ? toIso(sess.editableUntil)
            : null,
          teacherEdited: sess.teacherEdited,
          finalizedAtIso: sess.finalizedAt ? toIso(sess.finalizedAt) : null,
          appliedMutationIds: Array.isArray(sess.appliedMutationIdsJson)
            ? (sess.appliedMutationIdsJson as string[])
            : [],
          snapshot: snapsBySession.get(sess.id) ?? [],
          records: recordsByPeriod.get(period.id) ?? {},
        } satisfies StoredPeriodSession;
      })
      .filter((s): s is StoredPeriodSession => s !== null);

    const mappedRevisions: StoredRevision[] = revisionRows
      .map((rev) => {
        const rec = recordById.get(rev.recordId);
        if (!rec) return null;
        const period = periodById.get(rec.periodId);
        const sess = sessionByPeriodId.get(rec.periodId);
        if (!period || !sess) return null;
        const actorRole = roleByUser.get(rev.actorUserId)?.role ?? "teacher";
        return {
          id: rev.id,
          sessionId: sess.id,
          recordId: rev.recordId,
          studentId: rec.studentId,
          academicDate: period.academicDate,
          periodSeq: period.periodSeq,
          subjectId: period.subjectId,
          previousStatus: rev.previousStatus as AcademicStatus,
          newStatus: rev.newStatus as AcademicStatus,
          actorUserId: rev.actorUserId,
          actorName: userNameById.get(rev.actorUserId) ?? "Staff",
          actorRole,
          reason: rev.reason,
          version: rev.version,
          createdAtIso: toIso(rev.createdAt),
        } satisfies StoredRevision;
      })
      .filter((r): r is StoredRevision => r !== null);

    const mappedCorrections: StoredCorrectionRequest[] = correctionRows
      .map((c) => {
        const rec = recordById.get(c.recordId);
        const stu = studentById.get(c.studentId);
        if (!rec || !stu) return null;
        const period = periodById.get(rec.periodId);
        const sess = sessionByPeriodId.get(rec.periodId);
        if (!period || !sess) return null;
        const enr = enrollByStudent.get(stu.id);
        return {
          id: c.id,
          sessionId: sess.id,
          recordId: c.recordId,
          studentId: c.studentId,
          studentName: stu.displayName,
          rollNo: enr?.rollNo ?? 0,
          academicDate: period.academicDate,
          periodSeq: period.periodSeq,
          subjectId: period.subjectId,
          currentStatus: rec.academicStatus as AcademicStatus,
          reason: c.reason,
          status: c.status as "pending" | "approved" | "rejected",
          resolutionNote: c.resolutionNote,
          resolvedByUserId: c.resolvedByUserId,
          resolvedByName: c.resolvedByUserId
            ? userNameById.get(c.resolvedByUserId) ?? null
            : null,
          resolvedAtIso: c.resolvedAt ? toIso(c.resolvedAt) : null,
          createdAtIso: toIso(c.createdAt),
        } satisfies StoredCorrectionRequest;
      })
      .filter((c): c is StoredCorrectionRequest => c !== null);

    const mappedAudits: StoredAuditEvent[] = auditRows
      .map((a) => ({
        id: a.id,
        actorUserId: a.actorUserId ?? "",
        actorName: a.actorUserId ? userNameById.get(a.actorUserId) ?? "System" : "System",
        actorRole: a.actorRole as AppRole,
        operation: a.operation,
        targetType: a.targetType,
        targetId: a.targetId,
        summary: String((a.afterJson as { summary?: string } | null)?.summary ?? a.operation),
        createdAtIso: toIso(a.createdAt),
      }))
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));

    const instConfig =
      inst.configJson && typeof inst.configJson === "object"
        ? (inst.configJson as InstitutionConfig)
        : null;

    return {
      institution: {
        id: inst.id,
        code: inst.code,
        name: inst.name,
        shortName: inst.shortName,
        timezone: validatedTimezone,
        activePolicyVersion: inst.activePolicyVersion,
        config: instConfig,
      },
      classroom: cls,
      classrooms: mappedClassrooms,
      users: mappedUsers,
      students: mappedStudents,
      subjects: subjectRows.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        shortLabel: s.shortLabel,
        slotGroup: s.slotGroup,
        assignedTeacherUserIds: assignedTeachersBySubject.get(s.id) ?? [],
      })),
      timetableRules: mappedRules,
      calendarExceptions: mappedExceptions,
      sessions: mappedSessions,
      revisions: mappedRevisions,
      corrections: mappedCorrections,
      auditEvents: mappedAudits,
    };
  }

  async loadWorkspaceState(): Promise<AttendanceWorkspaceState> {
    const db = this.getDatabase();
    const inst = await this.loadInstitutionRow();

    const [
      classRows,
      userRows,
      roleRows,
      studentRows,
      enrollmentRows,
      subjectRows,
      subjectAssignRows,
      ruleRows,
      exRows,
      periodRows,
      sessionRows,
      snapshotRows,
      recordRows,
      revisionRows,
      correctionRows,
      auditRows,
    ] = await Promise.all([
      db
        .select()
        .from(classes)
        .where(eq(classes.institutionId, inst.id))
        .orderBy(asc(classes.createdAt), asc(classes.code)),
      db.select().from(users).where(eq(users.institutionId, inst.id)),
      db.select().from(roleAssignments).where(eq(roleAssignments.institutionId, inst.id)),
      db.select().from(students).where(eq(students.institutionId, inst.id)),
      db.select().from(classEnrollments),
      db.select().from(subjects).where(eq(subjects.institutionId, inst.id)),
      db.select().from(subjectTeacherAssignments),
      db.select().from(timetableRules),
      db.select().from(calendarExceptions).where(eq(calendarExceptions.institutionId, inst.id)),
      db.select().from(periodInstances),
      db.select().from(attendanceSessions),
      db.select().from(rosterSnapshotEntries).orderBy(asc(rosterSnapshotEntries.rollNo)),
      db.select().from(attendanceRecords),
      db.select().from(attendanceRevisions),
      db.select().from(correctionRequests),
      db.select().from(auditEvents).where(eq(auditEvents.institutionId, inst.id)),
    ]);

    return this.hydrateWorkspaceStateSlice(inst, {
      classRows,
      userRows,
      roleRows,
      studentRows,
      enrollmentRows,
      subjectRows,
      subjectAssignRows,
      ruleRows,
      exRows,
      periodRows,
      sessionRows,
      snapshotRows,
      recordRows,
      revisionRows,
      correctionRows,
      auditRows,
    });
  }

  async loadAuthUserById(
    userId: string,
    checkRevokedAfterMs?: number,
    checkSessionId?: string
  ): Promise<PgAuthUserLookup | null> {
    if (!isUuid(userId)) return null;
    if (checkSessionId && !isUuid(checkSessionId)) return null;
    const db = this.getDatabase();
    const revokedCutoffIso =
      typeof checkRevokedAfterMs === "number"
        ? new Date(checkRevokedAfterMs).toISOString()
        : null;
    const nowIso = new Date().toISOString();

    const result = await db.execute(sql`
      SELECT
        u.id,
        u.institution_id,
        u.login_identifier,
        u.display_name,
        u.password_hash,
        u.status,
        ra.role,
        ra.class_id AS role_class_id,
        s.id AS student_id,
        COALESCE(c_role.class_teacher_user_id, c_default.class_teacher_user_id) AS class_teacher_user_id,
        (
          ${
            revokedCutoffIso
              ? sql`EXISTS (
                  SELECT 1
                  FROM audit_events ae
                  WHERE ae.institution_id = u.institution_id
                    AND ae.operation = 'auth.password_changed'
                    AND ae.target_id = u.id::text
                    AND ae.created_at > ${revokedCutoffIso}::timestamptz
                )`
              : sql`false`
          }
          OR
          ${
            checkSessionId
              ? sql`NOT EXISTS (
                  SELECT 1
                  FROM auth_sessions ses
                  WHERE ses.id = ${checkSessionId}::uuid
                    AND ses.user_id = u.id
                    AND ses.revoked_at IS NULL
                    AND ses.expires_at > ${nowIso}::timestamptz
                )`
              : sql`false`
          }
        ) AS password_revoked
      FROM users u
      LEFT JOIN role_assignments ra
        ON ra.user_id = u.id AND ra.valid_to IS NULL
      LEFT JOIN students s
        ON s.user_id = u.id
      LEFT JOIN classes c_role
        ON c_role.id = ra.class_id
      LEFT JOIN LATERAL (
        SELECT c2.class_teacher_user_id
        FROM classes c2
        WHERE c2.institution_id = u.institution_id
        ORDER BY c2.created_at ASC, c2.code ASC
        LIMIT 1
      ) c_default ON true
      WHERE u.id = ${userId}::uuid
        AND u.status = 'active'
      LIMIT 1
    `);

    const row = result[0] as
      | {
          id: string;
          institution_id: string;
          login_identifier: string;
          display_name: string;
          password_hash: string;
          status: string;
          role: string | null;
          role_class_id: string | null;
          student_id: string | null;
          class_teacher_user_id: string | null;
          password_revoked: boolean;
        }
      | undefined;

    if (!row) return null;

    return {
      user: {
        id: row.id,
        institutionId: row.institution_id,
        loginIdentifier: row.login_identifier,
        displayName: row.display_name,
        passwordHash: row.password_hash,
        role: (row.role as AppRole) ?? "student",
        classId: row.role_class_id,
        studentId: row.student_id,
        status: row.status === "disabled" ? "disabled" : "active",
      },
      classTeacherUserId: row.class_teacher_user_id,
      passwordRevoked: Boolean(row.password_revoked),
    };
  }

  async loadAuthUserByLogin(
    loginIdentifier: string
  ): Promise<Omit<PgAuthUserLookup, "passwordRevoked"> | null> {
    const cleanLogin = loginIdentifier.trim().toLowerCase();
    if (!cleanLogin) return null;
    const db = this.getDatabase();

    const result = await db.execute(sql`
      SELECT
        u.id,
        u.institution_id,
        u.login_identifier,
        u.display_name,
        u.password_hash,
        u.status,
        ra.role,
        ra.class_id AS role_class_id,
        s.id AS student_id,
        COALESCE(c_role.class_teacher_user_id, c_default.class_teacher_user_id) AS class_teacher_user_id
      FROM users u
      LEFT JOIN role_assignments ra
        ON ra.user_id = u.id AND ra.valid_to IS NULL
      LEFT JOIN students s
        ON s.user_id = u.id
      LEFT JOIN classes c_role
        ON c_role.id = ra.class_id
      LEFT JOIN LATERAL (
        SELECT c2.class_teacher_user_id
        FROM classes c2
        WHERE c2.institution_id = u.institution_id
        ORDER BY c2.created_at ASC, c2.code ASC
        LIMIT 1
      ) c_default ON true
      WHERE lower(u.login_identifier) = ${cleanLogin}
        AND u.status = 'active'
      LIMIT 1
    `);

    const row = result[0] as
      | {
          id: string;
          institution_id: string;
          login_identifier: string;
          display_name: string;
          password_hash: string;
          status: string;
          role: string | null;
          role_class_id: string | null;
          student_id: string | null;
          class_teacher_user_id: string | null;
        }
      | undefined;

    if (!row) return null;

    return {
      user: {
        id: row.id,
        institutionId: row.institution_id,
        loginIdentifier: row.login_identifier,
        displayName: row.display_name,
        passwordHash: row.password_hash,
        role: (row.role as AppRole) ?? "student",
        classId: row.role_class_id,
        studentId: row.student_id,
        status: row.status === "disabled" ? "disabled" : "active",
      },
      classTeacherUserId: row.class_teacher_user_id,
    };
  }

  async insertAuthSession(params: {
    sessionId: string;
    userId: string;
    institutionId: string;
    tokenDigest: string;
    roleAtIssue: AppRole;
    classIdAtIssue: string | null;
    expiresAt: Date;
    audit?: StoredAuditEvent;
  }): Promise<void> {
    const db = this.getDatabase();
    const now = new Date();
    const expiredCutoffIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const revokedCutoffIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

    await db.transaction(async (tx) => {
      await tx.insert(authSessions).values({
        id: params.sessionId,
        userId: params.userId,
        institutionId: params.institutionId,
        tokenDigest: params.tokenDigest,
        roleAtIssue: params.roleAtIssue,
        classIdAtIssue: params.classIdAtIssue,
        expiresAt: params.expiresAt,
        lastSeenAt: now,
        createdAt: now,
      });

      if (params.audit) {
        await tx.insert(auditEvents).values({
          id: params.audit.id,
          institutionId: params.institutionId,
          actorUserId: params.audit.actorUserId || null,
          actorRole: params.audit.actorRole,
          operation: params.audit.operation,
          targetType: params.audit.targetType,
          targetId: params.audit.targetId,
          afterJson: { summary: params.audit.summary },
          correlationId: params.audit.id,
        });
      }

      // Bounded cleanup of aged sessions to prevent unbounded growth.
      await tx.execute(sql`
        WITH aged AS (
          SELECT id
          FROM auth_sessions
          WHERE expires_at < ${expiredCutoffIso}::timestamptz
             OR (revoked_at IS NOT NULL AND revoked_at < ${revokedCutoffIso}::timestamptz)
          LIMIT 100
        )
        DELETE FROM auth_sessions WHERE id IN (SELECT id FROM aged)
      `);
    });
  }

  async loadAuthSessionUserByToken(params: {
    sessionId: string;
    tokenDigest: string;
    checkRevokedAfterMs?: number;
  }): Promise<(PgAuthUserLookup & { lastSeenAtMs: number }) | null> {
    if (!isUuid(params.sessionId)) return null;
    const db = this.getDatabase();
    const nowIso = new Date().toISOString();
    const revokedCutoffIso =
      typeof params.checkRevokedAfterMs === "number"
        ? new Date(params.checkRevokedAfterMs).toISOString()
        : null;

    const result = await db.execute(sql`
      SELECT
        u.id,
        u.institution_id,
        u.login_identifier,
        u.display_name,
        u.password_hash,
        u.status,
        ra.role,
        ra.class_id AS role_class_id,
        s.id AS student_id,
        COALESCE(c_role.class_teacher_user_id, c_default.class_teacher_user_id) AS class_teacher_user_id,
        ses.last_seen_at,
        ${
          revokedCutoffIso
            ? sql`EXISTS (
                SELECT 1
                FROM audit_events ae
                WHERE ae.institution_id = u.institution_id
                  AND ae.operation = 'auth.password_changed'
                  AND ae.target_id = u.id::text
                  AND ae.created_at > ${revokedCutoffIso}::timestamptz
              )`
            : sql`false`
        } AS password_revoked
      FROM auth_sessions ses
      INNER JOIN users u
        ON u.id = ses.user_id
       AND u.status = 'active'
      INNER JOIN role_assignments ra
        ON ra.user_id = u.id
       AND ra.valid_to IS NULL
       AND ra.role = ses.role_at_issue
       AND COALESCE(ra.class_id::text, '') = COALESCE(ses.class_id_at_issue::text, '')
      LEFT JOIN students s
        ON s.user_id = u.id
      LEFT JOIN classes c_role
        ON c_role.id = ra.class_id
      LEFT JOIN LATERAL (
        SELECT c2.class_teacher_user_id
        FROM classes c2
        WHERE c2.institution_id = u.institution_id
        ORDER BY c2.created_at ASC, c2.code ASC
        LIMIT 1
      ) c_default ON true
      WHERE ses.id = ${params.sessionId}::uuid
        AND ses.token_digest = ${params.tokenDigest}
        AND ses.revoked_at IS NULL
        AND ses.expires_at > ${nowIso}::timestamptz
      LIMIT 1
    `);

    const row = result[0] as
      | {
          id: string;
          institution_id: string;
          login_identifier: string;
          display_name: string;
          password_hash: string;
          status: string;
          role: string | null;
          role_class_id: string | null;
          student_id: string | null;
          class_teacher_user_id: string | null;
          last_seen_at: Date | string;
          password_revoked: boolean;
        }
      | undefined;

    if (!row) return null;

    return {
      user: {
        id: row.id,
        institutionId: row.institution_id,
        loginIdentifier: row.login_identifier,
        displayName: row.display_name,
        passwordHash: row.password_hash,
        role: (row.role as AppRole) ?? "student",
        classId: row.role_class_id,
        studentId: row.student_id,
        status: row.status === "disabled" ? "disabled" : "active",
      },
      classTeacherUserId: row.class_teacher_user_id,
      passwordRevoked: Boolean(row.password_revoked),
      lastSeenAtMs: new Date(row.last_seen_at).getTime(),
    };
  }

  async touchAuthSessionLastSeen(sessionId: string): Promise<void> {
    if (!isUuid(sessionId)) return;
    const db = this.getDatabase();
    await db
      .update(authSessions)
      .set({ lastSeenAt: new Date() })
      .where(and(eq(authSessions.id, sessionId), isNull(authSessions.revokedAt)));
  }

  async revokeAuthSession(params: {
    sessionId?: string;
    tokenDigest?: string;
    reason: string;
    audit?: StoredAuditEvent;
    institutionId?: string;
  }): Promise<boolean> {
    const db = this.getDatabase();
    const now = new Date();
    const cond =
      params.sessionId && isUuid(params.sessionId)
        ? and(eq(authSessions.id, params.sessionId), isNull(authSessions.revokedAt))
        : params.tokenDigest
          ? and(
              eq(authSessions.tokenDigest, params.tokenDigest),
              isNull(authSessions.revokedAt)
            )
          : null;
    if (!cond) return false;

    const updated = await db
      .update(authSessions)
      .set({ revokedAt: now, revokeReason: params.reason })
      .where(cond)
      .returning({
        id: authSessions.id,
        userId: authSessions.userId,
        institutionId: authSessions.institutionId,
      });

    if (updated.length > 0 && params.audit) {
      await db.insert(auditEvents).values({
        id: params.audit.id,
        institutionId: params.institutionId ?? updated[0].institutionId,
        actorUserId: params.audit.actorUserId || null,
        actorRole: params.audit.actorRole,
        operation: params.audit.operation,
        targetType: params.audit.targetType,
        targetId: params.audit.targetId,
        afterJson: { summary: params.audit.summary },
        correlationId: params.audit.id,
      });
    }

    return updated.length > 0;
  }

  async recordSecurityAuditEvent(params: {
    institutionId: string;
    audit: StoredAuditEvent;
  }): Promise<void> {
    const db = this.getDatabase();
    await db.insert(auditEvents).values({
      id: params.audit.id,
      institutionId: params.institutionId,
      actorUserId: params.audit.actorUserId || null,
      actorRole: params.audit.actorRole,
      operation: params.audit.operation,
      targetType: params.audit.targetType,
      targetId: params.audit.targetId,
      afterJson: { summary: params.audit.summary },
      correlationId: params.audit.id,
    });
  }

  private async executeCteSlice(
    query: ReturnType<typeof sql>
  ): Promise<{
    inst: typeof institutions.$inferSelect | null;
    rows: Required<HydrateSliceRows>;
  }> {
    const db = this.getDatabase();
    const res = await db.execute(query);
    const payload = (res[0] as { payload?: { inst?: typeof institutions.$inferSelect | null } & Partial<HydrateSliceRows> } | undefined)?.payload;
    if (!payload?.inst) {
      return {
        inst: null,
        rows: {
          classRows: [],
          userRows: [],
          roleRows: [],
          studentRows: [],
          enrollmentRows: [],
          subjectRows: [],
          subjectAssignRows: [],
          ruleRows: [],
          exRows: [],
          periodRows: [],
          sessionRows: [],
          snapshotRows: [],
          recordRows: [],
          revisionRows: [],
          correctionRows: [],
          auditRows: [],
        },
      };
    }
    return {
      inst: payload.inst,
      rows: {
        classRows: payload.classRows ?? [],
        userRows: payload.userRows ?? [],
        roleRows: payload.roleRows ?? [],
        studentRows: payload.studentRows ?? [],
        enrollmentRows: payload.enrollmentRows ?? [],
        subjectRows: payload.subjectRows ?? [],
        subjectAssignRows: payload.subjectAssignRows ?? [],
        ruleRows: payload.ruleRows ?? [],
        exRows: payload.exRows ?? [],
        periodRows: payload.periodRows ?? [],
        sessionRows: payload.sessionRows ?? [],
        snapshotRows: payload.snapshotRows ?? [],
        recordRows: payload.recordRows ?? [],
        revisionRows: payload.revisionRows ?? [],
        correctionRows: payload.correctionRows ?? [],
        auditRows: payload.auditRows ?? [],
      },
    };
  }

  async loadDemoAccountsSlice(): Promise<AttendanceWorkspaceState> {
    const { inst, rows } = await this.executeCteSlice(sql`
      WITH inst AS (
        SELECT id, code, name, short_name AS "shortName", timezone, active_policy_version AS "activePolicyVersion", config_json AS "configJson", created_at AS "createdAt"
        FROM institutions
        LIMIT 1
      ),
      cls_rows AS (
        SELECT id, institution_id AS "institutionId", code, display_code AS "displayCode", name, department, program, semester_label AS "semesterLabel", batch_label AS "batchLabel", class_teacher_user_id AS "classTeacherUserId", created_at AS "createdAt"
        FROM classes
        WHERE institution_id = (SELECT id FROM inst)
        ORDER BY created_at ASC, code ASC
      ),
      staff_roles AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", role, class_id AS "classId", valid_from AS "validFrom", valid_to AS "validTo", created_at AS "createdAt"
        FROM role_assignments
        WHERE institution_id = (SELECT id FROM inst)
          AND role <> 'student'
          AND valid_to IS NULL
      ),
      top_enr AS (
        SELECT id, class_id AS "classId", student_id AS "studentId", roll_no AS "rollNo", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
        FROM (
          SELECT
            ce.id, ce.class_id, ce.student_id, ce.roll_no, ce.effective_from, ce.effective_to,
            ROW_NUMBER() OVER (PARTITION BY ce.class_id ORDER BY ce.roll_no ASC) AS rn
          FROM class_enrollments ce
          INNER JOIN students st ON st.id = ce.student_id
          WHERE ce.effective_to IS NULL
            AND st.institution_id = (SELECT id FROM inst)
            AND st.enrollment_status = 'active'
        ) ranked
        WHERE rn <= 4
      ),
      sample_stu AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", student_identifier AS "studentIdentifier", display_name AS "displayName", courses_selected_json AS "coursesSelectedJson", enrollment_status AS "enrollmentStatus", created_at AS "createdAt"
        FROM students
        WHERE id IN (SELECT "studentId" FROM top_enr)
      ),
      stu_roles AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", role, class_id AS "classId", valid_from AS "validFrom", valid_to AS "validTo", created_at AS "createdAt"
        FROM role_assignments
        WHERE user_id IN (SELECT "userId" FROM sample_stu)
      ),
      needed_users AS (
        SELECT id, institution_id AS "institutionId", login_identifier AS "loginIdentifier", display_name AS "displayName", '' AS "passwordHash", status, created_at AS "createdAt"
        FROM users
        WHERE id IN (SELECT "userId" FROM staff_roles UNION SELECT "userId" FROM sample_stu)
      )
      SELECT jsonb_build_object(
        'inst', (SELECT to_jsonb(inst) FROM inst),
        'classRows', COALESCE((SELECT jsonb_agg(to_jsonb(cls_rows)) FROM cls_rows), '[]'::jsonb),
        'roleRows', COALESCE((SELECT jsonb_agg(to_jsonb(r)) FROM (SELECT * FROM staff_roles UNION ALL SELECT * FROM stu_roles) r), '[]'::jsonb),
        'enrollmentRows', COALESCE((SELECT jsonb_agg(to_jsonb(top_enr)) FROM top_enr), '[]'::jsonb),
        'studentRows', COALESCE((SELECT jsonb_agg(to_jsonb(sample_stu)) FROM sample_stu), '[]'::jsonb),
        'userRows', COALESCE((SELECT jsonb_agg(to_jsonb(needed_users)) FROM needed_users), '[]'::jsonb)
      ) AS payload
    `);

    if (!inst) {
      await this.loadInstitutionRow();
      return this.loadDemoAccountsSlice();
    }
    return this.hydrateWorkspaceStateSlice(inst, rows);
  }

  async loadStudentPortalSlice(
    studentId: string,
    opts?: {
      includeCorrections?: boolean;
      dateRange?: { from: string; to: string };
      resolveCurrentMonthFromNow?: Date;
    }
  ): Promise<AttendanceWorkspaceState | null> {
    if (!isUuid(studentId)) return null;

    const refIso = opts?.resolveCurrentMonthFromNow?.toISOString() ?? null;
    const dateFilterSql = opts?.dateRange
      ? sql`AND p.academic_date >= ${opts.dateRange.from}::date AND p.academic_date <= ${opts.dateRange.to}::date`
      : refIso
        ? sql`AND p.academic_date >= date_trunc('month', (${refIso}::timestamptz AT TIME ZONE (SELECT timezone FROM inst))::date)::date
              AND p.academic_date <= (date_trunc('month', (${refIso}::timestamptz AT TIME ZONE (SELECT timezone FROM inst))::date) + interval '1 month - 1 day')::date`
        : sql``;

    const { inst, rows } = await this.executeCteSlice(sql`
      WITH stu AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", student_identifier AS "studentIdentifier", display_name AS "displayName", courses_selected_json AS "coursesSelectedJson", enrollment_status AS "enrollmentStatus", created_at AS "createdAt"
        FROM students
        WHERE id = ${studentId}::uuid
        LIMIT 1
      ),
      inst AS (
        SELECT id, code, name, short_name AS "shortName", timezone, active_policy_version AS "activePolicyVersion", config_json AS "configJson", created_at AS "createdAt"
        FROM institutions
        WHERE id = (SELECT "institutionId" FROM stu)
        LIMIT 1
      ),
      enr AS (
        SELECT id, class_id AS "classId", student_id AS "studentId", roll_no AS "rollNo", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
        FROM class_enrollments
        WHERE student_id = ${studentId}::uuid
        ORDER BY (effective_to IS NULL) DESC, effective_to DESC NULLS FIRST
        LIMIT 1
      ),
      target_cls AS (
        SELECT c.id, c.institution_id AS "institutionId", c.code, c.display_code AS "displayCode", c.name, c.department, c.program, c.semester_label AS "semesterLabel", c.batch_label AS "batchLabel", c.class_teacher_user_id AS "classTeacherUserId", c.created_at AS "createdAt"
        FROM classes c
        WHERE c.id = COALESCE(
          (SELECT "classId" FROM enr),
          (SELECT class_id FROM role_assignments WHERE user_id = (SELECT "userId" FROM stu) AND valid_to IS NULL LIMIT 1),
          (SELECT id FROM classes WHERE institution_id = (SELECT id FROM inst) ORDER BY created_at ASC, code ASC LIMIT 1)
        )
        LIMIT 1
      ),
      periods AS (
        SELECT p.id, p.class_id AS "classId", p.academic_date AS "academicDate", p.period_seq AS "periodSeq", p.subject_id AS "subjectId", p.assigned_teacher_user_id AS "assignedTeacherUserId", p.starts_at_utc AS "startsAtUtc", p.ends_at_utc AS "endsAtUtc", p.origin, p.state, p.cancellation_reason AS "cancellationReason", p.created_at AS "createdAt"
        FROM period_instances p
        WHERE p.class_id = (SELECT id FROM target_cls)
        ${dateFilterSql}
      ),
      staff_roles AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", role, class_id AS "classId", valid_from AS "validFrom", valid_to AS "validTo", created_at AS "createdAt"
        FROM role_assignments
        WHERE institution_id = (SELECT id FROM inst)
          AND (role <> 'student' OR user_id = (SELECT "userId" FROM stu))
          AND valid_to IS NULL
      )
      SELECT jsonb_build_object(
        'inst', (SELECT to_jsonb(inst) FROM inst),
        'classRows', COALESCE((SELECT jsonb_agg(to_jsonb(target_cls)) FROM target_cls), '[]'::jsonb),
        'studentRows', COALESCE((SELECT jsonb_agg(to_jsonb(stu)) FROM stu), '[]'::jsonb),
        'enrollmentRows', COALESCE((SELECT jsonb_agg(to_jsonb(enr)) FROM enr), '[]'::jsonb),
        'subjectRows', COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (
          SELECT id, institution_id AS "institutionId", code, name, short_label AS "shortLabel", slot_group AS "slotGroup"
          FROM subjects WHERE institution_id = (SELECT id FROM inst)
        ) s), '[]'::jsonb),
        'subjectAssignRows', COALESCE((SELECT jsonb_agg(to_jsonb(sa)) FROM (
          SELECT id, class_id AS "classId", subject_id AS "subjectId", teacher_user_id AS "teacherUserId", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
          FROM subject_teacher_assignments WHERE class_id = (SELECT id FROM target_cls)
        ) sa), '[]'::jsonb),
        'ruleRows', COALESCE((SELECT jsonb_agg(to_jsonb(tr)) FROM (
          SELECT id, class_id AS "classId", day_of_week AS "dayOfWeek", period_seq AS "periodSeq", slot_label AS "slotLabel", subject_id AS "subjectId", assigned_teacher_user_id AS "assignedTeacherUserId", start_local_time AS "startLocalTime", end_local_time AS "endLocalTime", effective_from AS "effectiveFrom", effective_to AS "effectiveTo", updated_by_user_id AS "updatedByUserId", version, created_at AS "createdAt"
          FROM timetable_rules WHERE class_id = (SELECT id FROM target_cls)
        ) tr), '[]'::jsonb),
        'exRows', COALESCE((SELECT jsonb_agg(to_jsonb(ce)) FROM (
          SELECT id, institution_id AS "institutionId", class_id AS "classId", academic_date AS "academicDate", type, target_period_seq AS "targetPeriodSeq", payload_json AS "payloadJson", reason, actor_user_id AS "actorUserId", confirmed, created_at AS "createdAt"
          FROM calendar_exceptions
          WHERE institution_id = (SELECT id FROM inst)
            AND (class_id IS NULL OR class_id = (SELECT id FROM target_cls))
        ) ce), '[]'::jsonb),
        'periodRows', COALESCE((SELECT jsonb_agg(to_jsonb(periods)) FROM periods), '[]'::jsonb),
        'sessionRows', COALESCE((SELECT jsonb_agg(to_jsonb(asess)) FROM (
          SELECT id, period_id AS "periodId", initiator_user_id AS "initiatorUserId", status, version, teacher_edited AS "teacherEdited", opened_at AS "openedAt", verified_at AS "verifiedAt", editable_until AS "editableUntil", finalized_at AS "finalizedAt", applied_mutation_ids_json AS "appliedMutationIdsJson"
          FROM attendance_sessions WHERE period_id IN (SELECT id FROM periods)
        ) asess), '[]'::jsonb),
        'recordRows', COALESCE((SELECT jsonb_agg(to_jsonb(ar)) FROM (
          SELECT id, period_id AS "periodId", student_id AS "studentId", academic_status AS "academicStatus", evidence_category AS "evidenceCategory", source, reviewer_user_id AS "reviewerUserId", revision, updated_at AS "updatedAt"
          FROM attendance_records WHERE student_id = ${studentId}::uuid
        ) ar), '[]'::jsonb),
        'snapshotRows', COALESCE((SELECT jsonb_agg(to_jsonb(rs) ORDER BY rs."rollNo" ASC) FROM (
          SELECT id, session_id AS "sessionId", student_id AS "studentId", roll_no AS "rollNo", display_name AS "displayName"
          FROM roster_snapshot_entries WHERE student_id = ${studentId}::uuid
        ) rs), '[]'::jsonb),
        'correctionRows', ${
          opts?.includeCorrections
            ? sql`COALESCE((SELECT jsonb_agg(to_jsonb(cr)) FROM (
                SELECT id, record_id AS "recordId", student_id AS "studentId", reason, status, resolution_note AS "resolutionNote", resolved_by_user_id AS "resolvedByUserId", resolved_at AS "resolvedAt", created_at AS "createdAt"
                FROM correction_requests WHERE student_id = ${studentId}::uuid
              ) cr), '[]'::jsonb)`
            : sql`'[]'::jsonb`
        },
        'roleRows', COALESCE((SELECT jsonb_agg(to_jsonb(staff_roles)) FROM staff_roles), '[]'::jsonb),
        'userRows', COALESCE((SELECT jsonb_agg(to_jsonb(u)) FROM (
          SELECT id, institution_id AS "institutionId", login_identifier AS "loginIdentifier", display_name AS "displayName", '' AS "passwordHash", status, created_at AS "createdAt"
          FROM users WHERE id IN (SELECT "userId" FROM staff_roles UNION SELECT "userId" FROM stu)
        ) u), '[]'::jsonb)
      ) AS payload
    `);

    if (!inst || rows.classRows.length === 0) return null;
    return this.hydrateWorkspaceStateSlice(inst, rows);
  }

  async loadTeacherDashboardSlice(
    actorClassId: string | null,
    academicDate: string | null,
    institutionId?: string,
    referenceNow: Date = new Date()
  ): Promise<AttendanceWorkspaceState> {
    const validActorClassId = isUuid(actorClassId) ? actorClassId : null;
    const validInstId = institutionId && isUuid(institutionId) ? institutionId : null;
    const refIso = referenceNow.toISOString();
    const { inst, rows } = await this.executeCteSlice(sql`
      WITH inst AS (
        SELECT id, code, name, short_name AS "shortName", timezone, active_policy_version AS "activePolicyVersion", config_json AS "configJson", created_at AS "createdAt"
        FROM institutions
        ${validInstId ? sql`WHERE id = ${validInstId}::uuid` : sql``}
        LIMIT 1
      ),
      resolved_date AS (
        SELECT COALESCE(
          ${academicDate ? sql`${academicDate}::date` : sql`NULL::date`},
          (${refIso}::timestamptz AT TIME ZONE (SELECT timezone FROM inst))::date
        ) AS "academicDate"
      ),
      cls_all AS (
        SELECT id, institution_id AS "institutionId", code, display_code AS "displayCode", name, department, program, semester_label AS "semesterLabel", batch_label AS "batchLabel", class_teacher_user_id AS "classTeacherUserId", created_at AS "createdAt"
        FROM classes
        WHERE institution_id = (SELECT id FROM inst)
        ORDER BY created_at ASC, code ASC
      ),
      target_cls AS (
        SELECT id FROM (
          ${
            validActorClassId
              ? sql`SELECT id, 1 AS prio FROM cls_all WHERE id = ${validActorClassId}::uuid
                    UNION ALL
                    SELECT id, 2 AS prio FROM cls_all`
              : sql`SELECT id, 1 AS prio FROM cls_all`
          }
        ) picked
        ORDER BY prio ASC
        LIMIT 1
      ),
      day_periods AS (
        SELECT id, class_id AS "classId", academic_date AS "academicDate", period_seq AS "periodSeq", subject_id AS "subjectId", assigned_teacher_user_id AS "assignedTeacherUserId", starts_at_utc AS "startsAtUtc", ends_at_utc AS "endsAtUtc", origin, state, cancellation_reason AS "cancellationReason", created_at AS "createdAt"
        FROM period_instances
        WHERE class_id = (SELECT id FROM target_cls)
          AND academic_date = (SELECT "academicDate" FROM resolved_date)
      ),
      pending_corrs AS (
        SELECT cr.id, cr.record_id AS "recordId", cr.student_id AS "studentId", cr.reason, cr.status, cr.resolution_note AS "resolutionNote", cr.resolved_by_user_id AS "resolvedByUserId", cr.resolved_at AS "resolvedAt", cr.created_at AS "createdAt"
        FROM correction_requests cr
        INNER JOIN attendance_records ar ON ar.id = cr.record_id
        INNER JOIN period_instances pi ON pi.id = ar.period_id
        WHERE cr.status = 'pending'
          AND pi.class_id = (SELECT id FROM target_cls)
      ),
      extra_recs AS (
        SELECT id, period_id AS "periodId", student_id AS "studentId", academic_status AS "academicStatus", evidence_category AS "evidenceCategory", source, reviewer_user_id AS "reviewerUserId", revision, updated_at AS "updatedAt"
        FROM attendance_records
        WHERE id IN (SELECT "recordId" FROM pending_corrs)
      ),
      day_recs AS (
        SELECT id, period_id AS "periodId", student_id AS "studentId", academic_status AS "academicStatus", evidence_category AS "evidenceCategory", source, reviewer_user_id AS "reviewerUserId", revision, updated_at AS "updatedAt"
        FROM attendance_records
        WHERE period_id IN (SELECT id FROM day_periods)
      ),
      all_period_ids AS (
        SELECT id FROM day_periods
        UNION
        SELECT "periodId" AS id FROM extra_recs
      ),
      all_periods AS (
        SELECT id, class_id AS "classId", academic_date AS "academicDate", period_seq AS "periodSeq", subject_id AS "subjectId", assigned_teacher_user_id AS "assignedTeacherUserId", starts_at_utc AS "startsAtUtc", ends_at_utc AS "endsAtUtc", origin, state, cancellation_reason AS "cancellationReason", created_at AS "createdAt"
        FROM period_instances
        WHERE id IN (SELECT id FROM all_period_ids)
      ),
      enr_rows AS (
        SELECT id, class_id AS "classId", student_id AS "studentId", roll_no AS "rollNo", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
        FROM class_enrollments
        WHERE class_id = (SELECT id FROM target_cls)
      ),
      staff_roles AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", role, class_id AS "classId", valid_from AS "validFrom", valid_to AS "validTo", created_at AS "createdAt"
        FROM role_assignments
        WHERE institution_id = (SELECT id FROM inst)
          AND role <> 'student'
          AND valid_to IS NULL
      )
      SELECT jsonb_build_object(
        'inst', (SELECT to_jsonb(inst) FROM inst),
        'classRows', COALESCE((SELECT jsonb_agg(to_jsonb(cls_all)) FROM cls_all), '[]'::jsonb),
        'subjectRows', COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (
          SELECT id, institution_id AS "institutionId", code, name, short_label AS "shortLabel", slot_group AS "slotGroup"
          FROM subjects WHERE institution_id = (SELECT id FROM inst)
        ) s), '[]'::jsonb),
        'subjectAssignRows', COALESCE((SELECT jsonb_agg(to_jsonb(sa)) FROM (
          SELECT id, class_id AS "classId", subject_id AS "subjectId", teacher_user_id AS "teacherUserId", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
          FROM subject_teacher_assignments WHERE class_id IN (SELECT id FROM cls_all)
        ) sa), '[]'::jsonb),
        'ruleRows', COALESCE((SELECT jsonb_agg(to_jsonb(tr)) FROM (
          SELECT id, class_id AS "classId", day_of_week AS "dayOfWeek", period_seq AS "periodSeq", slot_label AS "slotLabel", subject_id AS "subjectId", assigned_teacher_user_id AS "assignedTeacherUserId", start_local_time AS "startLocalTime", end_local_time AS "endLocalTime", effective_from AS "effectiveFrom", effective_to AS "effectiveTo", updated_by_user_id AS "updatedByUserId", version, created_at AS "createdAt"
          FROM timetable_rules WHERE class_id = (SELECT id FROM target_cls)
        ) tr), '[]'::jsonb),
        'exRows', COALESCE((SELECT jsonb_agg(to_jsonb(ce)) FROM (
          SELECT id, institution_id AS "institutionId", class_id AS "classId", academic_date AS "academicDate", type, target_period_seq AS "targetPeriodSeq", payload_json AS "payloadJson", reason, actor_user_id AS "actorUserId", confirmed, created_at AS "createdAt"
          FROM calendar_exceptions
          WHERE institution_id = (SELECT id FROM inst)
            AND (class_id IS NULL OR class_id = (SELECT id FROM target_cls))
        ) ce), '[]'::jsonb),
        'enrollmentRows', COALESCE((SELECT jsonb_agg(to_jsonb(enr_rows)) FROM enr_rows), '[]'::jsonb),
        'studentRows', COALESCE((SELECT jsonb_agg(to_jsonb(st)) FROM (
          SELECT id, institution_id AS "institutionId", user_id AS "userId", student_identifier AS "studentIdentifier", display_name AS "displayName", courses_selected_json AS "coursesSelectedJson", enrollment_status AS "enrollmentStatus", created_at AS "createdAt"
          FROM students
          WHERE id IN (SELECT "studentId" FROM enr_rows UNION SELECT "studentId" FROM pending_corrs)
        ) st), '[]'::jsonb),
        'roleRows', COALESCE((SELECT jsonb_agg(to_jsonb(staff_roles)) FROM staff_roles), '[]'::jsonb),
        'userRows', COALESCE((SELECT jsonb_agg(to_jsonb(u)) FROM (
          SELECT id, institution_id AS "institutionId", login_identifier AS "loginIdentifier", display_name AS "displayName", '' AS "passwordHash", status, created_at AS "createdAt"
          FROM users WHERE id IN (SELECT "userId" FROM staff_roles)
        ) u), '[]'::jsonb),
        'periodRows', COALESCE((SELECT jsonb_agg(to_jsonb(all_periods)) FROM all_periods), '[]'::jsonb),
        'sessionRows', COALESCE((SELECT jsonb_agg(to_jsonb(asess)) FROM (
          SELECT id, period_id AS "periodId", initiator_user_id AS "initiatorUserId", status, version, teacher_edited AS "teacherEdited", opened_at AS "openedAt", verified_at AS "verifiedAt", editable_until AS "editableUntil", finalized_at AS "finalizedAt", applied_mutation_ids_json AS "appliedMutationIdsJson"
          FROM attendance_sessions WHERE period_id IN (SELECT id FROM all_period_ids)
        ) asess), '[]'::jsonb),
        'snapshotRows', COALESCE((SELECT jsonb_agg(to_jsonb(rs) ORDER BY rs."rollNo" ASC) FROM (
          SELECT id, session_id AS "sessionId", student_id AS "studentId", roll_no AS "rollNo", display_name AS "displayName"
          FROM roster_snapshot_entries WHERE session_id IN (SELECT id FROM day_periods)
        ) rs), '[]'::jsonb),
        'recordRows', COALESCE((SELECT jsonb_agg(to_jsonb(rec)) FROM (
          SELECT * FROM day_recs
          UNION
          SELECT * FROM extra_recs
        ) rec), '[]'::jsonb),
        'correctionRows', COALESCE((SELECT jsonb_agg(to_jsonb(pending_corrs)) FROM pending_corrs), '[]'::jsonb)
      ) AS payload
    `);

    if (!inst) {
      await this.loadInstitutionRow();
      return this.loadTeacherDashboardSlice(
        actorClassId,
        academicDate,
        institutionId,
        referenceNow
      );
    }
    return this.hydrateWorkspaceStateSlice(inst, rows);
  }

  async loadClassSlice(
    classId: string | null,
    opts: {
      includeHistory: boolean;
      institutionId?: string;
      sessionLookup?: {
        academicDate: string;
        periodSeq: number;
        subjectId: string;
      };
      rulesEffectiveFrom?: string;
      exceptionDate?: string;
      candidateLogins?: string[];
      candidateStudentCodes?: string[];
    }
  ): Promise<AttendanceWorkspaceState | null> {
    if (classId !== null && !isUuid(classId)) return null;
    const validInstId =
      opts.institutionId && isUuid(opts.institutionId) ? opts.institutionId : null;

    const cleanLogins = (opts.candidateLogins ?? []).map((l) => l.toLowerCase());
    const cleanCodes = (opts.candidateStudentCodes ?? []).map((c) => c.toLowerCase());
    const loginsJson = JSON.stringify(cleanLogins);
    const codesJson = JSON.stringify(cleanCodes);

    const periodPred = opts.includeHistory
      ? sql`p.class_id = (SELECT id FROM target_cls)`
      : opts.sessionLookup && isUuid(opts.sessionLookup.subjectId)
        ? sql`p.class_id = (SELECT id FROM target_cls) AND p.academic_date = ${opts.sessionLookup.academicDate}::date AND p.period_seq = ${opts.sessionLookup.periodSeq} AND p.subject_id = ${opts.sessionLookup.subjectId}::uuid`
        : opts.rulesEffectiveFrom
          ? sql`p.class_id = (SELECT id FROM target_cls) AND p.academic_date >= ${opts.rulesEffectiveFrom}::date`
          : opts.exceptionDate
            ? sql`p.class_id = (SELECT id FROM target_cls) AND p.academic_date = ${opts.exceptionDate}::date`
            : sql`false`;

    const { inst, rows } = await this.executeCteSlice(sql`
      WITH inst AS (
        SELECT id, code, name, short_name AS "shortName", timezone, active_policy_version AS "activePolicyVersion", config_json AS "configJson", created_at AS "createdAt"
        FROM institutions
        ${validInstId ? sql`WHERE id = ${validInstId}::uuid` : sql``}
        LIMIT 1
      ),
      target_cls AS (
        SELECT id, institution_id AS "institutionId", code, display_code AS "displayCode", name, department, program, semester_label AS "semesterLabel", batch_label AS "batchLabel", class_teacher_user_id AS "classTeacherUserId", created_at AS "createdAt"
        FROM classes
        WHERE institution_id = (SELECT id FROM inst)
          ${classId !== null ? sql`AND id = ${classId}::uuid` : sql``}
        ORDER BY created_at ASC, code ASC
        LIMIT 1
      ),
      enr_rows AS (
        SELECT id, class_id AS "classId", student_id AS "studentId", roll_no AS "rollNo", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
        FROM class_enrollments
        WHERE class_id = (SELECT id FROM target_cls)
      ),
      class_stu AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", student_identifier AS "studentIdentifier", display_name AS "displayName", courses_selected_json AS "coursesSelectedJson", enrollment_status AS "enrollmentStatus", created_at AS "createdAt"
        FROM students
        WHERE id IN (SELECT "studentId" FROM enr_rows)
      ),
      conflict_stu AS (
        ${
          cleanCodes.length > 0
            ? sql`SELECT id, institution_id AS "institutionId", user_id AS "userId", student_identifier AS "studentIdentifier", display_name AS "displayName", courses_selected_json AS "coursesSelectedJson", enrollment_status AS "enrollmentStatus", created_at AS "createdAt"
                  FROM students
                  WHERE institution_id = (SELECT id FROM inst)
                    AND lower(student_identifier) IN (SELECT jsonb_array_elements_text(${codesJson}::jsonb))`
            : sql`SELECT id, institution_id AS "institutionId", user_id AS "userId", student_identifier AS "studentIdentifier", display_name AS "displayName", courses_selected_json AS "coursesSelectedJson", enrollment_status AS "enrollmentStatus", created_at AS "createdAt" FROM students WHERE false`
        }
      ),
      all_stu AS (
        SELECT * FROM class_stu
        UNION
        SELECT * FROM conflict_stu
      ),
      staff_roles AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", role, class_id AS "classId", valid_from AS "validFrom", valid_to AS "validTo", created_at AS "createdAt"
        FROM role_assignments
        WHERE institution_id = (SELECT id FROM inst)
          AND role <> 'student'
          AND valid_to IS NULL
      ),
      conflict_users AS (
        ${
          cleanLogins.length > 0
            ? sql`SELECT id, institution_id AS "institutionId", login_identifier AS "loginIdentifier", display_name AS "displayName", '' AS "passwordHash", status, created_at AS "createdAt"
                  FROM users
                  WHERE institution_id = (SELECT id FROM inst)
                    AND lower(login_identifier) IN (SELECT jsonb_array_elements_text(${loginsJson}::jsonb))`
            : sql`SELECT id, institution_id AS "institutionId", login_identifier AS "loginIdentifier", display_name AS "displayName", '' AS "passwordHash", status, created_at AS "createdAt" FROM users WHERE false`
        }
      ),
      all_users AS (
        SELECT id, institution_id AS "institutionId", login_identifier AS "loginIdentifier", display_name AS "displayName", '' AS "passwordHash", status, created_at AS "createdAt"
        FROM users
        WHERE id IN (SELECT "userId" FROM staff_roles UNION SELECT "userId" FROM class_stu)
        UNION
        SELECT * FROM conflict_users
      ),
      periods AS (
        SELECT p.id, p.class_id AS "classId", p.academic_date AS "academicDate", p.period_seq AS "periodSeq", p.subject_id AS "subjectId", p.assigned_teacher_user_id AS "assignedTeacherUserId", p.starts_at_utc AS "startsAtUtc", p.ends_at_utc AS "endsAtUtc", p.origin, p.state, p.cancellation_reason AS "cancellationReason", p.created_at AS "createdAt"
        FROM period_instances p
        WHERE ${periodPred}
      ),
      recs AS (
        SELECT id, period_id AS "periodId", student_id AS "studentId", academic_status AS "academicStatus", evidence_category AS "evidenceCategory", source, reviewer_user_id AS "reviewerUserId", revision, updated_at AS "updatedAt"
        FROM attendance_records
        WHERE period_id IN (SELECT id FROM periods)
      )
      SELECT jsonb_build_object(
        'inst', (SELECT to_jsonb(inst) FROM inst),
        'classRows', COALESCE((SELECT jsonb_agg(to_jsonb(target_cls)) FROM target_cls), '[]'::jsonb),
        'enrollmentRows', COALESCE((SELECT jsonb_agg(to_jsonb(enr_rows)) FROM enr_rows), '[]'::jsonb),
        'studentRows', COALESCE((SELECT jsonb_agg(to_jsonb(all_stu)) FROM all_stu), '[]'::jsonb),
        'roleRows', COALESCE((SELECT jsonb_agg(to_jsonb(staff_roles)) FROM staff_roles), '[]'::jsonb),
        'userRows', COALESCE((SELECT jsonb_agg(to_jsonb(all_users)) FROM all_users), '[]'::jsonb),
        'subjectRows', COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (
          SELECT id, institution_id AS "institutionId", code, name, short_label AS "shortLabel", slot_group AS "slotGroup"
          FROM subjects WHERE institution_id = (SELECT id FROM inst)
        ) s), '[]'::jsonb),
        'subjectAssignRows', COALESCE((SELECT jsonb_agg(to_jsonb(sa)) FROM (
          SELECT id, class_id AS "classId", subject_id AS "subjectId", teacher_user_id AS "teacherUserId", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
          FROM subject_teacher_assignments WHERE class_id = (SELECT id FROM target_cls)
        ) sa), '[]'::jsonb),
        'ruleRows', COALESCE((SELECT jsonb_agg(to_jsonb(tr)) FROM (
          SELECT id, class_id AS "classId", day_of_week AS "dayOfWeek", period_seq AS "periodSeq", slot_label AS "slotLabel", subject_id AS "subjectId", assigned_teacher_user_id AS "assignedTeacherUserId", start_local_time AS "startLocalTime", end_local_time AS "endLocalTime", effective_from AS "effectiveFrom", effective_to AS "effectiveTo", updated_by_user_id AS "updatedByUserId", version, created_at AS "createdAt"
          FROM timetable_rules WHERE class_id = (SELECT id FROM target_cls)
        ) tr), '[]'::jsonb),
        'exRows', COALESCE((SELECT jsonb_agg(to_jsonb(ce)) FROM (
          SELECT id, institution_id AS "institutionId", class_id AS "classId", academic_date AS "academicDate", type, target_period_seq AS "targetPeriodSeq", payload_json AS "payloadJson", reason, actor_user_id AS "actorUserId", confirmed, created_at AS "createdAt"
          FROM calendar_exceptions
          WHERE institution_id = (SELECT id FROM inst)
            AND (class_id IS NULL OR class_id = (SELECT id FROM target_cls))
        ) ce), '[]'::jsonb),
        'periodRows', COALESCE((SELECT jsonb_agg(to_jsonb(periods)) FROM periods), '[]'::jsonb),
        'sessionRows', COALESCE((SELECT jsonb_agg(to_jsonb(asess)) FROM (
          SELECT id, period_id AS "periodId", initiator_user_id AS "initiatorUserId", status, version, teacher_edited AS "teacherEdited", opened_at AS "openedAt", verified_at AS "verifiedAt", editable_until AS "editableUntil", finalized_at AS "finalizedAt", applied_mutation_ids_json AS "appliedMutationIdsJson"
          FROM attendance_sessions WHERE period_id IN (SELECT id FROM periods)
        ) asess), '[]'::jsonb),
        'snapshotRows', COALESCE((SELECT jsonb_agg(to_jsonb(rs) ORDER BY rs."rollNo" ASC) FROM (
          SELECT id, session_id AS "sessionId", student_id AS "studentId", roll_no AS "rollNo", display_name AS "displayName"
          FROM roster_snapshot_entries WHERE session_id IN (SELECT id FROM periods)
        ) rs), '[]'::jsonb),
        'recordRows', COALESCE((SELECT jsonb_agg(to_jsonb(recs)) FROM recs), '[]'::jsonb),
        'revisionRows', ${
          opts.includeHistory
            ? sql`COALESCE((SELECT jsonb_agg(to_jsonb(rv)) FROM (
                SELECT id, record_id AS "recordId", previous_status AS "previousStatus", new_status AS "newStatus", actor_user_id AS "actorUserId", reason, version, created_at AS "createdAt"
                FROM attendance_revisions WHERE record_id IN (SELECT id FROM recs)
              ) rv), '[]'::jsonb)`
            : sql`'[]'::jsonb`
        },
        'correctionRows', ${
          opts.includeHistory
            ? sql`COALESCE((SELECT jsonb_agg(to_jsonb(cr)) FROM (
                SELECT id, record_id AS "recordId", student_id AS "studentId", reason, status, resolution_note AS "resolutionNote", resolved_by_user_id AS "resolvedByUserId", resolved_at AS "resolvedAt", created_at AS "createdAt"
                FROM correction_requests WHERE record_id IN (SELECT id FROM recs)
              ) cr), '[]'::jsonb)`
            : sql`'[]'::jsonb`
        },
        'auditRows', ${
          opts.includeHistory
            ? sql`COALESCE((SELECT jsonb_agg(to_jsonb(ae)) FROM (
                SELECT id, institution_id AS "institutionId", actor_user_id AS "actorUserId", actor_role AS "actorRole", operation, target_type AS "targetType", target_id AS "targetId", before_json AS "beforeJson", after_json AS "afterJson", correlation_id AS "correlationId", created_at AS "createdAt"
                FROM audit_events
                WHERE institution_id = (SELECT id FROM inst)
                  AND operation NOT LIKE 'auth.%'
                ORDER BY created_at DESC
                LIMIT 30
              ) ae), '[]'::jsonb)`
            : sql`'[]'::jsonb`
        }
      ) AS payload
    `);

    if (!inst) {
      await this.loadInstitutionRow();
      return this.loadClassSlice(classId, opts);
    }
    if (rows.classRows.length === 0) return null;
    return this.hydrateWorkspaceStateSlice(inst, rows);
  }

  async loadSessionSlice(
    sessionId: string,
    opts?: { includeRevisions?: boolean; includeCorrectionsForStudentId?: string }
  ): Promise<AttendanceWorkspaceState | null> {
    if (!isUuid(sessionId)) return null;
    const targetStuId =
      opts?.includeCorrectionsForStudentId && isUuid(opts.includeCorrectionsForStudentId)
        ? opts.includeCorrectionsForStudentId
        : null;

    const { inst, rows } = await this.executeCteSlice(sql`
      WITH sess AS (
        SELECT id, period_id AS "periodId", initiator_user_id AS "initiatorUserId", status, version, teacher_edited AS "teacherEdited", opened_at AS "openedAt", verified_at AS "verifiedAt", editable_until AS "editableUntil", finalized_at AS "finalizedAt", applied_mutation_ids_json AS "appliedMutationIdsJson"
        FROM attendance_sessions
        WHERE id = ${sessionId}::uuid
        LIMIT 1
      ),
      per AS (
        SELECT id, class_id AS "classId", academic_date AS "academicDate", period_seq AS "periodSeq", subject_id AS "subjectId", assigned_teacher_user_id AS "assignedTeacherUserId", starts_at_utc AS "startsAtUtc", ends_at_utc AS "endsAtUtc", origin, state, cancellation_reason AS "cancellationReason", created_at AS "createdAt"
        FROM period_instances
        WHERE id = (SELECT "periodId" FROM sess)
        LIMIT 1
      ),
      target_cls AS (
        SELECT id, institution_id AS "institutionId", code, display_code AS "displayCode", name, department, program, semester_label AS "semesterLabel", batch_label AS "batchLabel", class_teacher_user_id AS "classTeacherUserId", created_at AS "createdAt"
        FROM classes
        WHERE id = (SELECT "classId" FROM per)
        LIMIT 1
      ),
      inst AS (
        SELECT id, code, name, short_name AS "shortName", timezone, active_policy_version AS "activePolicyVersion", config_json AS "configJson", created_at AS "createdAt"
        FROM institutions
        WHERE id = (SELECT "institutionId" FROM target_cls)
        LIMIT 1
      ),
      snaps AS (
        SELECT id, session_id AS "sessionId", student_id AS "studentId", roll_no AS "rollNo", display_name AS "displayName"
        FROM roster_snapshot_entries
        WHERE session_id = (SELECT id FROM sess)
        ORDER BY roll_no ASC
      ),
      recs AS (
        SELECT id, period_id AS "periodId", student_id AS "studentId", academic_status AS "academicStatus", evidence_category AS "evidenceCategory", source, reviewer_user_id AS "reviewerUserId", revision, updated_at AS "updatedAt"
        FROM attendance_records
        WHERE period_id = (SELECT id FROM per)
      ),
      staff_roles AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", role, class_id AS "classId", valid_from AS "validFrom", valid_to AS "validTo", created_at AS "createdAt"
        FROM role_assignments
        WHERE institution_id = (SELECT id FROM inst)
          AND role <> 'student'
          AND valid_to IS NULL
      )
      SELECT jsonb_build_object(
        'inst', (SELECT to_jsonb(inst) FROM inst),
        'classRows', COALESCE((SELECT jsonb_agg(to_jsonb(target_cls)) FROM target_cls), '[]'::jsonb),
        'periodRows', COALESCE((SELECT jsonb_agg(to_jsonb(per)) FROM per), '[]'::jsonb),
        'sessionRows', COALESCE((SELECT jsonb_agg(to_jsonb(sess)) FROM sess), '[]'::jsonb),
        'snapshotRows', COALESCE((SELECT jsonb_agg(to_jsonb(snaps) ORDER BY snaps."rollNo" ASC) FROM snaps), '[]'::jsonb),
        'recordRows', COALESCE((SELECT jsonb_agg(to_jsonb(recs)) FROM recs), '[]'::jsonb),
        'subjectRows', COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (
          SELECT id, institution_id AS "institutionId", code, name, short_label AS "shortLabel", slot_group AS "slotGroup"
          FROM subjects WHERE id = (SELECT "subjectId" FROM per)
        ) s), '[]'::jsonb),
        'subjectAssignRows', COALESCE((SELECT jsonb_agg(to_jsonb(sa)) FROM (
          SELECT id, class_id AS "classId", subject_id AS "subjectId", teacher_user_id AS "teacherUserId", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
          FROM subject_teacher_assignments
          WHERE class_id = (SELECT id FROM target_cls) AND subject_id = (SELECT "subjectId" FROM per)
        ) sa), '[]'::jsonb),
        'enrollmentRows', COALESCE((SELECT jsonb_agg(to_jsonb(ce)) FROM (
          SELECT id, class_id AS "classId", student_id AS "studentId", roll_no AS "rollNo", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
          FROM class_enrollments WHERE class_id = (SELECT id FROM target_cls)
        ) ce), '[]'::jsonb),
        'studentRows', COALESCE((SELECT jsonb_agg(to_jsonb(st)) FROM (
          SELECT id, institution_id AS "institutionId", user_id AS "userId", student_identifier AS "studentIdentifier", display_name AS "displayName", courses_selected_json AS "coursesSelectedJson", enrollment_status AS "enrollmentStatus", created_at AS "createdAt"
          FROM students
          WHERE id IN (
            SELECT "studentId" FROM snaps
            UNION
            SELECT "studentId" FROM recs
            ${targetStuId ? sql`UNION SELECT ${targetStuId}::uuid` : sql``}
          )
        ) st), '[]'::jsonb),
        'roleRows', COALESCE((SELECT jsonb_agg(to_jsonb(staff_roles)) FROM staff_roles), '[]'::jsonb),
        'userRows', COALESCE((SELECT jsonb_agg(to_jsonb(u)) FROM (
          SELECT id, institution_id AS "institutionId", login_identifier AS "loginIdentifier", display_name AS "displayName", '' AS "passwordHash", status, created_at AS "createdAt"
          FROM users WHERE id IN (SELECT "userId" FROM staff_roles)
        ) u), '[]'::jsonb),
        'revisionRows', ${
          opts?.includeRevisions
            ? sql`COALESCE((SELECT jsonb_agg(to_jsonb(rv)) FROM (
                SELECT id, record_id AS "recordId", previous_status AS "previousStatus", new_status AS "newStatus", actor_user_id AS "actorUserId", reason, version, created_at AS "createdAt"
                FROM attendance_revisions WHERE record_id IN (SELECT id FROM recs)
              ) rv), '[]'::jsonb)`
            : sql`'[]'::jsonb`
        },
        'correctionRows', ${
          targetStuId
            ? sql`COALESCE((SELECT jsonb_agg(to_jsonb(cr)) FROM (
                SELECT id, record_id AS "recordId", student_id AS "studentId", reason, status, resolution_note AS "resolutionNote", resolved_by_user_id AS "resolvedByUserId", resolved_at AS "resolvedAt", created_at AS "createdAt"
                FROM correction_requests
                WHERE student_id = ${targetStuId}::uuid AND record_id IN (SELECT id FROM recs)
              ) cr), '[]'::jsonb)`
            : sql`'[]'::jsonb`
        }
      ) AS payload
    `);

    if (!inst || rows.classRows.length === 0 || rows.sessionRows.length === 0) return null;
    return this.hydrateWorkspaceStateSlice(inst, rows);
  }

  async loadCorrectionResolutionSlice(
    correctionId: string
  ): Promise<AttendanceWorkspaceState | null> {
    if (!isUuid(correctionId)) return null;

    const { inst, rows } = await this.executeCteSlice(sql`
      WITH corr AS (
        SELECT id, record_id AS "recordId", student_id AS "studentId", reason, status, resolution_note AS "resolutionNote", resolved_by_user_id AS "resolvedByUserId", resolved_at AS "resolvedAt", created_at AS "createdAt"
        FROM correction_requests
        WHERE id = ${correctionId}::uuid
        LIMIT 1
      ),
      rec AS (
        SELECT id, period_id AS "periodId", student_id AS "studentId", academic_status AS "academicStatus", evidence_category AS "evidenceCategory", source, reviewer_user_id AS "reviewerUserId", revision, updated_at AS "updatedAt"
        FROM attendance_records
        WHERE id = (SELECT "recordId" FROM corr)
        LIMIT 1
      ),
      stu AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", student_identifier AS "studentIdentifier", display_name AS "displayName", courses_selected_json AS "coursesSelectedJson", enrollment_status AS "enrollmentStatus", created_at AS "createdAt"
        FROM students
        WHERE id = (SELECT "studentId" FROM corr)
        LIMIT 1
      ),
      per AS (
        SELECT id, class_id AS "classId", academic_date AS "academicDate", period_seq AS "periodSeq", subject_id AS "subjectId", assigned_teacher_user_id AS "assignedTeacherUserId", starts_at_utc AS "startsAtUtc", ends_at_utc AS "endsAtUtc", origin, state, cancellation_reason AS "cancellationReason", created_at AS "createdAt"
        FROM period_instances
        WHERE id = (SELECT "periodId" FROM rec)
        LIMIT 1
      ),
      sess AS (
        SELECT id, period_id AS "periodId", initiator_user_id AS "initiatorUserId", status, version, teacher_edited AS "teacherEdited", opened_at AS "openedAt", verified_at AS "verifiedAt", editable_until AS "editableUntil", finalized_at AS "finalizedAt", applied_mutation_ids_json AS "appliedMutationIdsJson"
        FROM attendance_sessions
        WHERE period_id = (SELECT "periodId" FROM rec)
        LIMIT 1
      ),
      target_cls AS (
        SELECT id, institution_id AS "institutionId", code, display_code AS "displayCode", name, department, program, semester_label AS "semesterLabel", batch_label AS "batchLabel", class_teacher_user_id AS "classTeacherUserId", created_at AS "createdAt"
        FROM classes
        WHERE id = (SELECT "classId" FROM per)
        LIMIT 1
      ),
      inst AS (
        SELECT id, code, name, short_name AS "shortName", timezone, active_policy_version AS "activePolicyVersion", config_json AS "configJson", created_at AS "createdAt"
        FROM institutions
        WHERE id = (SELECT "institutionId" FROM stu)
        LIMIT 1
      ),
      staff_roles AS (
        SELECT id, institution_id AS "institutionId", user_id AS "userId", role, class_id AS "classId", valid_from AS "validFrom", valid_to AS "validTo", created_at AS "createdAt"
        FROM role_assignments
        WHERE institution_id = (SELECT id FROM inst)
          AND role <> 'student'
          AND valid_to IS NULL
      )
      SELECT jsonb_build_object(
        'inst', (SELECT to_jsonb(inst) FROM inst),
        'classRows', COALESCE((SELECT jsonb_agg(to_jsonb(target_cls)) FROM target_cls), '[]'::jsonb),
        'studentRows', COALESCE((SELECT jsonb_agg(to_jsonb(stu)) FROM stu), '[]'::jsonb),
        'enrollmentRows', COALESCE((SELECT jsonb_agg(to_jsonb(ce)) FROM (
          SELECT id, class_id AS "classId", student_id AS "studentId", roll_no AS "rollNo", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
          FROM class_enrollments WHERE student_id = (SELECT id FROM stu)
          ORDER BY (effective_to IS NULL) DESC, effective_to DESC NULLS FIRST
          LIMIT 1
        ) ce), '[]'::jsonb),
        'subjectRows', COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (
          SELECT id, institution_id AS "institutionId", code, name, short_label AS "shortLabel", slot_group AS "slotGroup"
          FROM subjects WHERE id = (SELECT "subjectId" FROM per)
        ) s), '[]'::jsonb),
        'subjectAssignRows', COALESCE((SELECT jsonb_agg(to_jsonb(sa)) FROM (
          SELECT id, class_id AS "classId", subject_id AS "subjectId", teacher_user_id AS "teacherUserId", effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
          FROM subject_teacher_assignments
          WHERE class_id = (SELECT id FROM target_cls) AND subject_id = (SELECT "subjectId" FROM per)
        ) sa), '[]'::jsonb),
        'periodRows', COALESCE((SELECT jsonb_agg(to_jsonb(per)) FROM per), '[]'::jsonb),
        'sessionRows', COALESCE((SELECT jsonb_agg(to_jsonb(sess)) FROM sess), '[]'::jsonb),
        'recordRows', COALESCE((SELECT jsonb_agg(to_jsonb(rec)) FROM rec), '[]'::jsonb),
        'correctionRows', COALESCE((SELECT jsonb_agg(to_jsonb(corr)) FROM corr), '[]'::jsonb),
        'roleRows', COALESCE((SELECT jsonb_agg(to_jsonb(staff_roles)) FROM staff_roles), '[]'::jsonb),
        'userRows', COALESCE((SELECT jsonb_agg(to_jsonb(u)) FROM (
          SELECT id, institution_id AS "institutionId", login_identifier AS "loginIdentifier", display_name AS "displayName", '' AS "passwordHash", status, created_at AS "createdAt"
          FROM users WHERE id IN (SELECT "userId" FROM staff_roles)
        ) u), '[]'::jsonb)
      ) AS payload
    `);

    if (!inst || rows.classRows.length === 0 || rows.correctionRows.length === 0) {
      return null;
    }
    return this.hydrateWorkspaceStateSlice(inst, rows);
  }

  private async batchUpdateAttendanceRecords(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tx: any,
    periodId: string,
    updates: Array<{
      studentId: string;
      status: AcademicStatus;
      source: string;
      reviewerUserId: string;
      revision: number;
      updatedAtIso: string;
    }>
  ): Promise<void> {
    if (updates.length === 0) return;
    const payload = JSON.stringify(
      updates.map((u) => ({
        student_id: u.studentId,
        academic_status: u.status,
        source: u.source,
        reviewer_user_id: u.reviewerUserId || null,
        revision: u.revision,
        updated_at: u.updatedAtIso,
      }))
    );
    await tx.execute(sql`
      UPDATE attendance_records AS ar
      SET
        academic_status = v.academic_status::academic_status,
        source = v.source,
        reviewer_user_id = v.reviewer_user_id,
        revision = v.revision,
        updated_at = v.updated_at
      FROM jsonb_to_recordset(${payload}::jsonb) AS v(
        student_id uuid,
        academic_status text,
        source text,
        reviewer_user_id uuid,
        revision int,
        updated_at timestamptz
      )
      WHERE ar.period_id = ${periodId}::uuid
        AND ar.student_id = v.student_id
    `);
  }

  async persistOpenedSession(
    session: StoredPeriodSession,
    audit: StoredAuditEvent,
    institutionId: string
  ): Promise<"inserted" | "already_exists"> {
    const db = this.getDatabase();
    return await db.transaction(async (tx) => {
      const insertedPeriod = await tx
        .insert(periodInstances)
        .values({
          id: session.id,
          classId: session.classId,
          academicDate: session.academicDate,
          periodSeq: session.periodSeq,
          subjectId: session.subjectId,
          assignedTeacherUserId: session.teacherUserId,
          startsAtUtc: new Date(session.openedAtIso),
          endsAtUtc: new Date(session.openedAtIso),
          origin: "rule",
          state: "collecting",
        })
        .onConflictDoNothing()
        .returning({ id: periodInstances.id });

      if (insertedPeriod.length === 0) {
        return "already_exists";
      }

      await tx.insert(attendanceSessions).values({
        id: session.id,
        periodId: session.id,
        initiatorUserId: session.teacherUserId,
        status: "collecting",
        version: session.version,
        teacherEdited: Boolean(session.teacherEdited),
        openedAt: new Date(session.openedAtIso),
        verifiedAt: session.verifiedAtIso ? new Date(session.verifiedAtIso) : null,
        editableUntil: session.editableUntilIso
          ? new Date(session.editableUntilIso)
          : null,
        appliedMutationIdsJson: session.appliedMutationIds ?? [],
      });
      if (session.snapshot.length > 0) {
        await tx.insert(rosterSnapshotEntries).values(
          session.snapshot.map((snap) => ({
            sessionId: session.id,
            studentId: snap.studentId,
            rollNo: snap.rollNo,
            displayName: snap.displayName,
          }))
        );
      }

      const recordEntries = Object.entries(session.records);
      if (recordEntries.length > 0) {
        await tx.insert(attendanceRecords).values(
          recordEntries.map(([stuId, rec]) => ({
            id: rec.recordId,
            periodId: session.id,
            studentId: stuId,
            academicStatus: rec.status,
            source: rec.source,
            reviewerUserId: rec.reviewerUserId,
            revision: rec.revision,
            updatedAt: new Date(rec.updatedAtIso),
          }))
        );
      }
      await tx.insert(auditEvents).values({
        id: audit.id,
        institutionId,
        actorUserId: audit.actorUserId || null,
        actorRole: audit.actorRole,
        operation: audit.operation,
        targetType: audit.targetType,
        targetId: audit.targetId,
        afterJson: { summary: audit.summary },
        correlationId: audit.id,
      });
      return "inserted";
    });
  }

  async persistFinalizedSession(params: {
    session: StoredPeriodSession;
    expectedVersion: number;
    audit: StoredAuditEvent;
    institutionId: string;
  }): Promise<boolean> {
    const db = this.getDatabase();
    return await db.transaction(async (tx) => {
      const updated = await tx
        .update(attendanceSessions)
        .set({
          status: params.session.status === "finalized" ? "finalized" : "collecting",
          version: params.session.version,
          teacherEdited: Boolean(params.session.teacherEdited),
          verifiedAt: params.session.verifiedAtIso
            ? new Date(params.session.verifiedAtIso)
            : null,
          editableUntil: params.session.editableUntilIso
            ? new Date(params.session.editableUntilIso)
            : null,
          finalizedAt: params.session.finalizedAtIso
            ? new Date(params.session.finalizedAtIso)
            : null,
          appliedMutationIdsJson: params.session.appliedMutationIds ?? [],
        })
        .where(
          and(
            eq(attendanceSessions.id, params.session.id),
            eq(attendanceSessions.version, params.expectedVersion)
          )
        )
        .returning({ id: attendanceSessions.id });

      if (updated.length === 0) return false;

      if (params.session.status === "finalized") {
        await tx
          .update(periodInstances)
          .set({ state: "finalized" })
          .where(eq(periodInstances.id, params.session.id));
      }

      await this.batchUpdateAttendanceRecords(
        tx,
        params.session.id,
        Object.entries(params.session.records).map(([stuId, rec]) => ({
          studentId: stuId,
          status: rec.status,
          source: rec.source,
          reviewerUserId: rec.reviewerUserId,
          revision: rec.revision,
          updatedAtIso: rec.updatedAtIso,
        }))
      );

      await tx.insert(auditEvents).values({
        id: params.audit.id,
        institutionId: params.institutionId,
        actorUserId: params.audit.actorUserId || null,
        actorRole: params.audit.actorRole,
        operation: params.audit.operation,
        targetType: params.audit.targetType,
        targetId: params.audit.targetId,
        afterJson: { summary: params.audit.summary },
        correlationId: params.audit.id,
      });
      return true;
    });
  }

  async persistIncrementalSync(params: {
    session: StoredPeriodSession;
    expectedVersion: number;
    changedStudentIds: string[];
    newlyConfirmed: boolean;
    audit: StoredAuditEvent | null;
    institutionId: string;
  }): Promise<boolean> {
    const db = this.getDatabase();
    return await db.transaction(async (tx) => {
      const updated = await tx
        .update(attendanceSessions)
        .set({
          status: params.session.status === "finalized" ? "finalized" : "collecting",
          version: params.session.version,
          teacherEdited: Boolean(params.session.teacherEdited),
          verifiedAt: params.session.verifiedAtIso
            ? new Date(params.session.verifiedAtIso)
            : null,
          editableUntil: params.session.editableUntilIso
            ? new Date(params.session.editableUntilIso)
            : null,
          finalizedAt: params.session.finalizedAtIso
            ? new Date(params.session.finalizedAtIso)
            : null,
          appliedMutationIdsJson: params.session.appliedMutationIds ?? [],
        })
        .where(
          and(
            eq(attendanceSessions.id, params.session.id),
            eq(attendanceSessions.version, params.expectedVersion)
          )
        )
        .returning({ id: attendanceSessions.id });

      if (updated.length === 0) return false;

      if (params.newlyConfirmed) {
        await tx
          .update(periodInstances)
          .set({ state: "finalized" })
          .where(eq(periodInstances.id, params.session.id));
      }

      const recordUpdates = params.changedStudentIds
        .map((stuId) => {
          const rec = params.session.records[stuId];
          if (!rec) return null;
          return {
            studentId: stuId,
            status: rec.status,
            source: rec.source,
            reviewerUserId: rec.reviewerUserId,
            revision: rec.revision,
            updatedAtIso: rec.updatedAtIso,
          };
        })
        .filter((u): u is NonNullable<typeof u> => u !== null);

      await this.batchUpdateAttendanceRecords(tx, params.session.id, recordUpdates);

      if (params.audit) {
        await tx.insert(auditEvents).values({
          id: params.audit.id,
          institutionId: params.institutionId,
          actorUserId: params.audit.actorUserId || null,
          actorRole: params.audit.actorRole,
          operation: params.audit.operation,
          targetType: params.audit.targetType,
          targetId: params.audit.targetId,
          afterJson: { summary: params.audit.summary },
          correlationId: params.audit.id,
        });
      }
      return true;
    });
  }

  async persistAmendment(params: {
    sessionId: string;
    studentId: string;
    newStatus: AcademicStatus;
    reviewerUserId: string;
    expectedRecordRevision: number;
    expectedSessionVersion: number;
    newRecordRevision: number;
    newSessionVersion: number;
    revision: StoredRevision;
    audit: StoredAuditEvent;
    institutionId: string;
  }): Promise<boolean> {
    const db = this.getDatabase();
    try {
      return await db.transaction(async (tx) => {
        const updatedRecord = await tx
          .update(attendanceRecords)
          .set({
            academicStatus: params.newStatus,
            source: "amendment",
            reviewerUserId: params.reviewerUserId,
            revision: params.newRecordRevision,
            updatedAt: new Date(params.revision.createdAtIso),
          })
          .where(
            and(
              eq(attendanceRecords.id, params.revision.recordId),
              eq(attendanceRecords.revision, params.expectedRecordRevision)
            )
          )
          .returning({ id: attendanceRecords.id });

        if (updatedRecord.length === 0) {
          return false;
        }

        const updatedSession = await tx
          .update(attendanceSessions)
          .set({ version: params.newSessionVersion })
          .where(
            and(
              eq(attendanceSessions.id, params.sessionId),
              eq(attendanceSessions.version, params.expectedSessionVersion)
            )
          )
          .returning({ id: attendanceSessions.id });

        if (updatedSession.length === 0) {
          throw new ConcurrentConflictError("Session version mismatch during amendment");
        }

        await tx.insert(attendanceRevisions).values({
          id: params.revision.id,
          recordId: params.revision.recordId,
          previousStatus: params.revision.previousStatus,
          newStatus: params.revision.newStatus,
          actorUserId: params.revision.actorUserId,
          reason: params.revision.reason,
          version: params.revision.version,
          createdAt: new Date(params.revision.createdAtIso),
        });

        await tx.insert(auditEvents).values({
          id: params.audit.id,
          institutionId: params.institutionId,
          actorUserId: params.audit.actorUserId || null,
          actorRole: params.audit.actorRole,
          operation: params.audit.operation,
          targetType: params.audit.targetType,
          targetId: params.audit.targetId,
          afterJson: { summary: params.audit.summary },
          correlationId: params.audit.id,
        });
        return true;
      });
    } catch (err) {
      if (err instanceof ConcurrentConflictError) {
        return false;
      }
      throw err;
    }
  }

  async persistTimetableUpdate(params: {
    closedRuleIds: string[];
    effectiveToDate: string;
    insertedRules: TimetableRuleInput[];
    updatedByUserId: string;
    audit: StoredAuditEvent;
    institutionId: string;
  }) {
    const db = this.getDatabase();
    await db.transaction(async (tx) => {
      if (params.closedRuleIds.length > 0) {
        await tx
          .update(timetableRules)
          .set({ effectiveTo: params.effectiveToDate })
          .where(inArray(timetableRules.id, params.closedRuleIds));
      }
      if (params.insertedRules.length > 0) {
        await tx.insert(timetableRules).values(
          params.insertedRules.map((r) => ({
            id: r.id,
            classId: r.classId,
            dayOfWeek: r.dayOfWeek,
            periodSeq: r.periodSeq,
            slotLabel: r.slotLabel ?? "",
            subjectId: r.subjectId,
            assignedTeacherUserId: r.teacherUserId,
            startLocalTime: r.startLocalTime,
            endLocalTime: r.endLocalTime,
            effectiveFrom: r.effectiveFrom,
            effectiveTo: r.effectiveTo,
            updatedByUserId: params.updatedByUserId,
            version: r.version,
          }))
        );
      }
      await tx.insert(auditEvents).values({
        id: params.audit.id,
        institutionId: params.institutionId,
        actorUserId: params.audit.actorUserId || null,
        actorRole: params.audit.actorRole,
        operation: params.audit.operation,
        targetType: params.audit.targetType,
        targetId: params.audit.targetId,
        afterJson: { summary: params.audit.summary },
        correlationId: params.audit.id,
      });
    });
  }

  async persistCalendarException(params: {
    exception: CalendarExceptionInput;
    actorUserId: string;
    audit: StoredAuditEvent;
    institutionId: string;
  }) {
    const db = this.getDatabase();
    await db.transaction(async (tx) => {
      await tx.insert(calendarExceptions).values({
        id: params.exception.id,
        institutionId: params.institutionId,
        classId: params.exception.classId,
        academicDate: params.exception.academicDate,
        type: params.exception.type,
        targetPeriodSeq: params.exception.targetPeriodSeq,
        payloadJson: params.exception.payload,
        reason: params.exception.reason,
        actorUserId: params.actorUserId,
        confirmed: true,
      });
      await tx.insert(auditEvents).values({
        id: params.audit.id,
        institutionId: params.institutionId,
        actorUserId: params.audit.actorUserId || null,
        actorRole: params.audit.actorRole,
        operation: params.audit.operation,
        targetType: params.audit.targetType,
        targetId: params.audit.targetId,
        afterJson: { summary: params.audit.summary },
        correlationId: params.audit.id,
      });
    });
  }

  async persistAddedStudents(params: {
    usersToInsert: StoredUser[];
    studentsToInsert: StoredStudent[];
    effectiveFrom: string;
    audit: StoredAuditEvent;
    institutionId: string;
  }): Promise<boolean> {
    const db = this.getDatabase();
    try {
      await db.transaction(async (tx) => {
        if (params.usersToInsert.length > 0) {
          await tx.insert(users).values(
            params.usersToInsert.map((u) => ({
              id: u.id,
              institutionId: u.institutionId,
              loginIdentifier: u.loginIdentifier,
              displayName: u.displayName,
              passwordHash: u.passwordHash,
              status: u.status,
            }))
          );
          await tx.insert(roleAssignments).values(
            params.usersToInsert.map((u) => ({
              institutionId: u.institutionId,
              userId: u.id,
              role: "student" as const,
              classId: u.classId,
            }))
          );
        }
        if (params.studentsToInsert.length > 0) {
          await tx.insert(students).values(
            params.studentsToInsert.map((s) => ({
              id: s.id,
              institutionId: params.institutionId,
              userId: s.userId,
              studentIdentifier: s.studentCode,
              displayName: s.displayName,
              coursesSelectedJson: s.enrolledSubjectIds,
              enrollmentStatus: s.enrollmentStatus,
            }))
          );
          await tx.insert(classEnrollments).values(
            params.studentsToInsert.map((s) => ({
              classId: s.classId,
              studentId: s.id,
              rollNo: s.rollNo,
              effectiveFrom: params.effectiveFrom,
              effectiveTo: null,
            }))
          );
        }
        await tx.insert(auditEvents).values({
          id: params.audit.id,
          institutionId: params.institutionId,
          actorUserId: params.audit.actorUserId || null,
          actorRole: params.audit.actorRole,
          operation: params.audit.operation,
          targetType: params.audit.targetType,
          targetId: params.audit.targetId,
          afterJson: { summary: params.audit.summary },
          correlationId: params.audit.id,
        });
      });
      return true;
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        return false;
      }
      throw err;
    }
  }

  async persistStudentUpdate(params: {
    student: StoredStudent;
    audit: StoredAuditEvent;
    institutionId: string;
    effectiveToDate: string;
  }): Promise<boolean> {
    const db = this.getDatabase();
    try {
      await db.transaction(async (tx) => {
        await tx
          .update(students)
          .set({
            displayName: params.student.displayName,
            enrollmentStatus: params.student.enrollmentStatus,
          })
          .where(eq(students.id, params.student.id));

        await tx
          .update(users)
          .set({
            displayName: params.student.displayName,
            status: params.student.enrollmentStatus === "inactive" ? "disabled" : "active",
          })
          .where(eq(users.id, params.student.userId));

        if (params.student.enrollmentStatus === "inactive") {
          await tx
            .update(classEnrollments)
            .set({
              rollNo: params.student.rollNo,
              effectiveTo: params.effectiveToDate,
            })
            .where(
              and(
                eq(classEnrollments.studentId, params.student.id),
                isNull(classEnrollments.effectiveTo)
              )
            );
          await tx
            .update(authSessions)
            .set({
              revokedAt: new Date(),
              revokeReason: "account_disabled",
            })
            .where(
              and(
                eq(authSessions.userId, params.student.userId),
                isNull(authSessions.revokedAt)
              )
            );
        } else {
          const updatedEnrollment = await tx
            .update(classEnrollments)
            .set({
              rollNo: params.student.rollNo,
            })
            .where(
              and(
                eq(classEnrollments.studentId, params.student.id),
                isNull(classEnrollments.effectiveTo)
              )
            )
            .returning({ id: classEnrollments.id });

          if (updatedEnrollment.length === 0) {
            await tx.insert(classEnrollments).values({
              classId: params.student.classId,
              studentId: params.student.id,
              rollNo: params.student.rollNo,
              effectiveFrom: params.effectiveToDate,
              effectiveTo: null,
            });
          }
        }

        await tx.insert(auditEvents).values({
          id: params.audit.id,
          institutionId: params.institutionId,
          actorUserId: params.audit.actorUserId || null,
          actorRole: params.audit.actorRole,
          operation: params.audit.operation,
          targetType: params.audit.targetType,
          targetId: params.audit.targetId,
          afterJson: { summary: params.audit.summary },
          correlationId: params.audit.id,
        });
      });
      return true;
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        return false;
      }
      throw err;
    }
  }

  async persistCorrectionRequest(params: {
    correction: StoredCorrectionRequest;
    audit: StoredAuditEvent;
    institutionId: string;
  }): Promise<boolean> {
    const db = this.getDatabase();
    try {
      await db.transaction(async (tx) => {
        await tx.insert(correctionRequests).values({
          id: params.correction.id,
          recordId: params.correction.recordId,
          studentId: params.correction.studentId,
          reason: params.correction.reason,
          status: params.correction.status,
          createdAt: new Date(params.correction.createdAtIso),
        });
        await tx.insert(auditEvents).values({
          id: params.audit.id,
          institutionId: params.institutionId,
          actorUserId: params.audit.actorUserId || null,
          actorRole: params.audit.actorRole,
          operation: params.audit.operation,
          targetType: params.audit.targetType,
          targetId: params.audit.targetId,
          afterJson: { summary: params.audit.summary },
          correlationId: params.audit.id,
        });
      });
      return true;
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        return false;
      }
      throw err;
    }
  }

  async persistCorrectionResolution(params: {
    correction: StoredCorrectionRequest;
    amendment?: {
      sessionId: string;
      newStatus: AcademicStatus;
      reviewerUserId: string;
      expectedRecordRevision: number;
      expectedSessionVersion: number;
      newRecordRevision: number;
      newSessionVersion: number;
      revision: StoredRevision;
    };
    audit: StoredAuditEvent;
    institutionId: string;
  }): Promise<boolean> {
    const db = this.getDatabase();
    try {
      return await db.transaction(async (tx) => {
        const updatedCorrection = await tx
          .update(correctionRequests)
          .set({
            status: params.correction.status,
            resolutionNote: params.correction.resolutionNote,
            resolvedByUserId: params.correction.resolvedByUserId,
            resolvedAt: params.correction.resolvedAtIso
              ? new Date(params.correction.resolvedAtIso)
              : null,
          })
          .where(
            and(
              eq(correctionRequests.id, params.correction.id),
              eq(correctionRequests.status, "pending")
            )
          )
          .returning({ id: correctionRequests.id });

        if (updatedCorrection.length === 0) {
          return false;
        }

        if (params.amendment) {
          const updatedRecord = await tx
            .update(attendanceRecords)
            .set({
              academicStatus: params.amendment.newStatus,
              source: "amendment",
              reviewerUserId: params.amendment.reviewerUserId,
              revision: params.amendment.newRecordRevision,
              updatedAt: new Date(params.amendment.revision.createdAtIso),
            })
            .where(
              and(
                eq(attendanceRecords.id, params.amendment.revision.recordId),
                eq(attendanceRecords.revision, params.amendment.expectedRecordRevision)
              )
            )
            .returning({ id: attendanceRecords.id });

          if (updatedRecord.length === 0) {
            throw new ConcurrentConflictError("Record revision mismatch during correction resolution");
          }

          const updatedSession = await tx
            .update(attendanceSessions)
            .set({ version: params.amendment.newSessionVersion })
            .where(
              and(
                eq(attendanceSessions.id, params.amendment.sessionId),
                eq(attendanceSessions.version, params.amendment.expectedSessionVersion)
              )
            )
            .returning({ id: attendanceSessions.id });

          if (updatedSession.length === 0) {
            throw new ConcurrentConflictError("Session version mismatch during correction resolution");
          }

          await tx.insert(attendanceRevisions).values({
            id: params.amendment.revision.id,
            recordId: params.amendment.revision.recordId,
            previousStatus: params.amendment.revision.previousStatus,
            newStatus: params.amendment.revision.newStatus,
            actorUserId: params.amendment.revision.actorUserId,
            reason: params.amendment.revision.reason,
            version: params.amendment.revision.version,
            createdAt: new Date(params.amendment.revision.createdAtIso),
          });
        }

        await tx.insert(auditEvents).values({
          id: params.audit.id,
          institutionId: params.institutionId,
          actorUserId: params.audit.actorUserId || null,
          actorRole: params.audit.actorRole,
          operation: params.audit.operation,
          targetType: params.audit.targetType,
          targetId: params.audit.targetId,
          afterJson: { summary: params.audit.summary },
          correlationId: params.audit.id,
        });
        return true;
      });
    } catch (err) {
      if (err instanceof ConcurrentConflictError) {
        return false;
      }
      throw err;
    }
  }

  async persistPasswordChange(params: {
    userId: string;
    newPasswordHash: string;
    audit: StoredAuditEvent;
    institutionId: string;
    newSession?: {
      sessionId: string;
      tokenDigest: string;
      roleAtIssue: AppRole;
      classIdAtIssue: string | null;
      expiresAt: Date;
    };
  }) {
    const db = this.getDatabase();
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash: params.newPasswordHash })
        .where(eq(users.id, params.userId));

      await tx
        .update(authSessions)
        .set({
          revokedAt: now,
          revokeReason: "password_changed",
        })
        .where(
          and(
            eq(authSessions.userId, params.userId),
            isNull(authSessions.revokedAt)
          )
        );

      if (params.newSession) {
        await tx.insert(authSessions).values({
          id: params.newSession.sessionId,
          userId: params.userId,
          institutionId: params.institutionId,
          tokenDigest: params.newSession.tokenDigest,
          roleAtIssue: params.newSession.roleAtIssue,
          classIdAtIssue: params.newSession.classIdAtIssue,
          expiresAt: params.newSession.expiresAt,
          lastSeenAt: now,
          createdAt: now,
        });
      }

      await tx.insert(auditEvents).values({
        id: params.audit.id,
        institutionId: params.institutionId,
        actorUserId: params.audit.actorUserId || null,
        actorRole: params.audit.actorRole,
        operation: params.audit.operation,
        targetType: params.audit.targetType,
        targetId: params.audit.targetId,
        afterJson: { summary: params.audit.summary },
        correlationId: params.audit.id,
      });
    });
  }
}

