// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  isPostgresStorageActive,
  resolveRuntimeSecurityProfile,
} from "@/db/storage-mode";
import {
  resolveInstitutionShortName,
  resolveStudentAcademicContext,
} from "@/features/academics/identity";
import {
  validateNewPassword,
  validatePasswordStrength,
} from "@/features/auth/password-policy";
import {
  type AcademicStatus,
  canAmendPeriodRecord,
  canResolveCorrection,
  classifyCalendarDay,
  computeAttendanceSummary,
  computeCumulativeAttendanceTrend,
  DEFAULT_REQUIRED_ATTENDANCE_PERCENT,
  DEFAULT_WARNING_MARGIN_PERCENT,
  parseStudentRosterCsv,
  type ParsedCsvRosterRow,
} from "@/features/attendance/metrics";
import {
  computeEditableUntilIso,
  isSessionDirectEditable,
  isSessionOfficiallyCounted,
  resolveServerEditWindowMinutes,
  resolveSessionLifecycle,
  type SessionLifecycle,
} from "@/features/attendance/session-lifecycle";
import {
  type CalendarExceptionType,
  canManageClassTimetable,
  resolveActiveOrNextPeriod,
  resolveScheduleForDate,
  type TimetableRuleInput,
  validateNonRetroactiveEdit,
} from "@/features/timetable/schedule-resolver";
import {
  assertValidIanaTimeZone,
  getInstitutionalDateString,
} from "@/lib/time/institutional-time";
import {
  computePasswordEpochTag,
  hashPassword,
  hashSessionTokenDigest,
  SESSION_TTL_MS,
  signSessionToken,
  verifyDummyPassword,
  verifyPassword,
  verifySessionToken,
} from "@/features/auth/server/crypto";
import {
  acquireLoginRateLimits,
  releaseLoginRateLimitsOnSuccess,
} from "@/features/auth/server/pg-rate-limit";
import {
  JsonWorkspaceStore,
  type JsonWorkspaceStoreOptions,
} from "./json-store";
import { PgWorkspaceStore } from "./pg-store";
import type {
  AttendanceWorkspaceState,
  PublicUser,
  StoredAuditEvent,
  StoredClassroom,
  StoredCorrectionRequest,
  StoredPeriodSession,
  StoredRevision,
  StoredStudent,
  StoredUser,
} from "./types";

function isValidIsoCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0))
    .toISOString()
    .slice(0, 10);
}

function toPublicUser(u: StoredUser, classTeacherUserId: string | null): PublicUser {
  return {
    id: u.id,
    institutionId: u.institutionId,
    loginIdentifier: u.loginIdentifier,
    displayName: u.displayName,
    role: u.role,
    classId: u.classId,
    studentId: u.studentId,
    isClassTeacher:
      u.role === "class_teacher" &&
      classTeacherUserId !== null &&
      u.id === classTeacherUserId,
  };
}

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; details?: Record<string, unknown> };

export class AttendanceService {
  private readonly jsonStore: JsonWorkspaceStore;
  private readonly pgStore = new PgWorkspaceStore();
  private readonly forcedJsonStore: boolean;

  constructor(options?: { jsonStore?: JsonWorkspaceStore | JsonWorkspaceStoreOptions }) {
    this.forcedJsonStore = Boolean(options?.jsonStore);
    this.jsonStore =
      options?.jsonStore instanceof JsonWorkspaceStore
        ? options.jsonStore
        : new JsonWorkspaceStore(options?.jsonStore);
  }

  private requireInstitutionTimeZone(
    state: AttendanceWorkspaceState,
    context: string
  ): string {
    return assertValidIanaTimeZone(state.institution?.timezone, context);
  }

  private getSessionLifecycle(
    session: StoredPeriodSession,
    timeZone: string,
    now: Date = new Date()
  ): SessionLifecycle {
    const records = Object.values(session.records);
    const hasNonDefaultRecords = records.some(
      (r) => r.status !== "present" || r.revision > 1
    );
    return resolveSessionLifecycle({
      rawStatus: session.status,
      academicDate: session.academicDate,
      openedAtIso: session.openedAtIso,
      timeZone,
      verifiedAtIso: session.verifiedAtIso ?? session.finalizedAtIso,
      editableUntilIso: session.editableUntilIso,
      teacherEdited: session.teacherEdited,
      hasNonDefaultRecords,
      now,
      windowMinutes: resolveServerEditWindowMinutes(),
    });
  }

  private isPostgresEnabled(): boolean {
    if (this.forcedJsonStore) {
      return false;
    }
    return isPostgresStorageActive();
  }

  private getClassrooms(state: AttendanceWorkspaceState): StoredClassroom[] {
    return state.classrooms?.length ? state.classrooms : [state.classroom];
  }

  private findClassroom(
    state: AttendanceWorkspaceState,
    classId?: string | null
  ): StoredClassroom | undefined {
    const list = this.getClassrooms(state);
    if (!classId) {
      return list[0];
    }
    return list.find((c) => c.id === classId);
  }

  private resolveClassTeacherForUser(
    state: AttendanceWorkspaceState,
    u: StoredUser
  ): string | null {
    const cls = this.findClassroom(state, u.classId) ?? state.classroom;
    return cls.classTeacherUserId;
  }

  private resolveAttendancePolicy(state: AttendanceWorkspaceState): {
    requiredPercentage: number;
    warningMargin: number;
  } {
    const envTarget = Number(process.env.ATTENDANCE_REQUIRED_PERCENT);
    const configTarget = Number(state.institution.config?.requiredAttendancePercent);
    const requiredPercentage =
      Number.isFinite(envTarget) && envTarget > 0 && envTarget <= 100
        ? envTarget
        : Number.isFinite(configTarget) && configTarget > 0 && configTarget <= 100
          ? configTarget
          : DEFAULT_REQUIRED_ATTENDANCE_PERCENT;

    const configMargin = Number(state.institution.config?.warningMarginPercent);
    const warningMargin =
      Number.isFinite(configMargin) && configMargin >= 0 && configMargin <= 50
        ? configMargin
        : DEFAULT_WARNING_MARGIN_PERCENT;

    return { requiredPercentage, warningMargin };
  }

  private async loadState(): Promise<AttendanceWorkspaceState> {
    if (this.isPostgresEnabled()) {
      return await this.pgStore.loadWorkspaceState();
    }
    return this.jsonStore.load();
  }

  private saveJsonIfDev(state: AttendanceWorkspaceState) {
    if (!this.isPostgresEnabled()) {
      this.jsonStore.save(state);
    }
  }

  private async loadClassState(
    classId: string | null,
    opts: Parameters<PgWorkspaceStore["loadClassSlice"]>[1]
  ): Promise<AttendanceWorkspaceState | null> {
    if (this.isPostgresEnabled()) {
      return await this.pgStore.loadClassSlice(classId, opts);
    }
    const state = this.jsonStore.load();
    if (classId !== null && !this.findClassroom(state, classId)) {
      return null;
    }
    return state;
  }

  private async loadSessionState(
    sessionId: string,
    opts?: Parameters<PgWorkspaceStore["loadSessionSlice"]>[1]
  ): Promise<AttendanceWorkspaceState | null> {
    if (this.isPostgresEnabled()) {
      return await this.pgStore.loadSessionSlice(sessionId, opts);
    }
    return this.jsonStore.load();
  }

  async getPublicUserById(
    userId: string,
    tokenMeta?: { pwTag?: string; expMs?: number; jti?: string }
  ): Promise<PublicUser | null> {
    let u: StoredUser | undefined;
    let classTeacherUserId: string | null = null;

    if (this.isPostgresEnabled()) {
      const checkRevokedAfterMs =
        !tokenMeta?.pwTag && typeof tokenMeta?.expMs === "number"
          ? tokenMeta.expMs - SESSION_TTL_MS
          : undefined;
      const lookup = await this.pgStore.loadAuthUserById(
        userId,
        checkRevokedAfterMs,
        tokenMeta?.jti
      );
      if (!lookup) return null;
      if (lookup.passwordRevoked) return null;
      u = lookup.user;
      classTeacherUserId = lookup.classTeacherUserId;
    } else {
      const state = this.jsonStore.load();
      u = state.users.find((usr) => usr.id === userId && usr.status === "active");
      if (!u) return null;
      if (tokenMeta?.jti) {
        const nowMs = Date.now();
        const ses = state.authSessions?.find(
          (s) =>
            s.id === tokenMeta.jti &&
            s.userId === u!.id &&
            s.revokedAtIso === null &&
            Date.parse(s.expiresAtIso) > nowMs
        );
        if (!ses) return null;
      }
      if (!tokenMeta?.pwTag && typeof tokenMeta?.expMs === "number") {
        const issuedAtMs = tokenMeta.expMs - SESSION_TTL_MS;
        const revoked = state.auditEvents.some(
          (evt) =>
            evt.operation === "auth.password_changed" &&
            evt.targetId === u!.id &&
            Date.parse(evt.createdAtIso) > issuedAtMs
        );
        if (revoked) return null;
      }
      classTeacherUserId = this.resolveClassTeacherForUser(state, u);
    }

    if (tokenMeta?.pwTag) {
      const expected = Buffer.from(computePasswordEpochTag(u.passwordHash), "utf8");
      const actual = Buffer.from(tokenMeta.pwTag, "utf8");
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        return null;
      }
    }

    return toPublicUser(u, classTeacherUserId);
  }

  /**
   * Authoritative cookie session authenticator enforcing server-side session lookup,
   * revocation state, role/class binding, active user status, and password epoch binding.
   */
  async authenticateSessionToken(rawToken: string): Promise<PublicUser | null> {
    const payload = verifySessionToken(rawToken);
    if (!payload || !payload.jti) return null;

    const digest = hashSessionTokenDigest(rawToken);
    const checkRevokedAfterMs =
      !payload.pwTag && typeof payload.expMs === "number"
        ? payload.expMs - SESSION_TTL_MS
        : undefined;

    let u: StoredUser | undefined;
    let classTeacherUserId: string | null = null;

    if (this.isPostgresEnabled()) {
      const lookup = await this.pgStore.loadAuthSessionUserByToken({
        sessionId: payload.jti,
        tokenDigest: digest,
        checkRevokedAfterMs,
      });
      if (!lookup || lookup.passwordRevoked) return null;
      u = lookup.user;
      classTeacherUserId = lookup.classTeacherUserId;

      // Bounded idle activity tracking: update at most once every 6 hours to avoid per-GET writes.
      if (Date.now() - lookup.lastSeenAtMs > 6 * 60 * 60 * 1000) {
        await this.pgStore.touchAuthSessionLastSeen(payload.jti).catch(() => {});
      }
    } else {
      const state = this.jsonStore.load();
      const nowMs = Date.now();
      const ses = state.authSessions?.find(
        (s) =>
          s.id === payload.jti &&
          s.tokenDigest === digest &&
          s.revokedAtIso === null &&
          Date.parse(s.expiresAtIso) > nowMs
      );
      if (!ses) return null;
      u = state.users.find(
        (usr) =>
          usr.id === payload.userId &&
          usr.status === "active" &&
          usr.role === ses.roleAtIssue &&
          (usr.classId ?? null) === (ses.classIdAtIssue ?? null)
      );
      if (!u) return null;
      classTeacherUserId = this.resolveClassTeacherForUser(state, u);
    }

    if (payload.pwTag) {
      const expected = Buffer.from(computePasswordEpochTag(u.passwordHash), "utf8");
      const actual = Buffer.from(payload.pwTag, "utf8");
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        return null;
      }
    }

    return toPublicUser(u, classTeacherUserId);
  }

  private async issueTrackedSession(
    u: StoredUser,
    audit?: StoredAuditEvent,
    jsonState?: AttendanceWorkspaceState
  ): Promise<string> {
    const sessionId = randomUUID();
    const token = signSessionToken(
      u.id,
      u.institutionId,
      SESSION_TTL_MS,
      computePasswordEpochTag(u.passwordHash),
      sessionId
    );
    const tokenDigest = hashSessionTokenDigest(token);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    if (this.isPostgresEnabled()) {
      await this.pgStore.insertAuthSession({
        sessionId,
        userId: u.id,
        institutionId: u.institutionId,
        tokenDigest,
        roleAtIssue: u.role,
        classIdAtIssue: u.classId,
        expiresAt,
        audit,
      });
    } else {
      const state = jsonState ?? this.jsonStore.load();
      if (!state.authSessions) state.authSessions = [];
      state.authSessions.unshift({
        id: sessionId,
        userId: u.id,
        institutionId: u.institutionId,
        tokenDigest,
        roleAtIssue: u.role,
        classIdAtIssue: u.classId,
        expiresAtIso: expiresAt.toISOString(),
        revokedAtIso: null,
        revokeReason: null,
        createdAtIso: new Date().toISOString(),
      });
      if (state.authSessions.length > 200) {
        state.authSessions = state.authSessions.slice(0, 200);
      }
      if (audit) state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return token;
  }

  async issueSessionTokenForUser(userId: string): Promise<string | null> {
    if (this.isPostgresEnabled()) {
      const lookup = await this.pgStore.loadAuthUserById(userId);
      if (!lookup) return null;
      return this.issueTrackedSession(lookup.user);
    }
    const state = this.jsonStore.load();
    const u = state.users.find((usr) => usr.id === userId && usr.status === "active");
    if (!u) return null;
    return this.issueTrackedSession(u, undefined, state);
  }

  async revokeSessionToken(rawToken: string | undefined | null, reason = "logout"): Promise<boolean> {
    const payload = verifySessionToken(rawToken);
    if (!payload?.jti || !rawToken) return false;
    const tokenDigest = hashSessionTokenDigest(rawToken);
    const nowIso = new Date().toISOString();

    if (this.isPostgresEnabled()) {
      const lookup = await this.pgStore.loadAuthUserById(payload.userId);
      const audit: StoredAuditEvent | undefined = lookup
        ? {
            id: randomUUID(),
            actorUserId: lookup.user.id,
            actorName: lookup.user.displayName,
            actorRole: lookup.user.role,
            operation: "auth.logout",
            targetType: "session",
            targetId: payload.jti,
            summary: `Session revoked (${reason})`,
            createdAtIso: nowIso,
          }
        : undefined;
      return this.pgStore.revokeAuthSession({
        sessionId: payload.jti,
        tokenDigest,
        reason,
        audit,
        institutionId: payload.institutionId,
      });
    }

    const state = this.jsonStore.load();
    const target = state.authSessions?.find(
      (s) => s.id === payload.jti && s.tokenDigest === tokenDigest && s.revokedAtIso === null
    );
    if (!target) return false;
    target.revokedAtIso = nowIso;
    target.revokeReason = reason;
    const usr = state.users.find((u) => u.id === target.userId);
    if (usr) {
      state.auditEvents.unshift({
        id: randomUUID(),
        actorUserId: usr.id,
        actorName: usr.displayName,
        actorRole: usr.role,
        operation: "auth.logout",
        targetType: "session",
        targetId: target.id,
        summary: `Session revoked (${reason})`,
        createdAtIso: nowIso,
      });
    }
    this.saveJsonIfDev(state);
    return true;
  }

  async listDemoAccounts() {
    if (
      this.forcedJsonStore
        ? process.env.ATTENDANCE_POC_MODE === "false"
        : !resolveRuntimeSecurityProfile().allowDemoHelpers
    ) {
      return [];
    }
    const state = this.isPostgresEnabled()
      ? await this.pgStore.loadDemoAccountsSlice()
      : this.jsonStore.load();
    const activeUsers = state.users.filter((u) => u.status === "active");
    const staff = activeUsers
      .filter((u) => u.role !== "student")
      .slice(0, 5);

    const pickedStudentUserIds = new Set<string>();
    const sampleStudents: StoredUser[] = [];
    for (const cls of this.getClassrooms(state)) {
      const classStudents = state.students
        .filter((s) => s.classId === cls.id && s.enrollmentStatus === "active")
        .slice()
        .sort((a, b) => a.rollNo - b.rollNo);
      if (classStudents.length === 0) continue;
      const sampleIndices = [
        0,
        Math.floor(classStudents.length / 2),
        classStudents.length - 1,
      ];
      for (const idx of sampleIndices) {
        const stu = classStudents[idx];
        const usr = stu
          ? activeUsers.find((u) => u.id === stu.userId)
          : undefined;
        if (usr && !pickedStudentUserIds.has(usr.id)) {
          pickedStudentUserIds.add(usr.id);
          sampleStudents.push(usr);
        }
      }
      if (sampleStudents.length >= 4) break;
    }

    const merged = [...staff, ...sampleStudents.slice(0, 4)];
    return merged.map((u) =>
      toPublicUser(u, this.resolveClassTeacherForUser(state, u))
    );
  }

  async authenticate(
    loginIdentifier: string,
    password: string,
    options?: { trustedClientIp?: string | null; skipRateLimit?: boolean }
  ): Promise<ServiceResult<PublicUser>> {
    const res = await this.authenticateWithToken(loginIdentifier, password, options);
    if (!res.ok) return res;
    return { ok: true, data: res.data.user };
  }

  async authenticateWithToken(
    loginIdentifier: string,
    password: string,
    options?: { trustedClientIp?: string | null; skipRateLimit?: boolean }
  ): Promise<ServiceResult<{ user: PublicUser; sessionToken: string }>> {
    const cleanInput = loginIdentifier.trim();
    if (!cleanInput || cleanInput.length > 120 || !password || password.length > 256) {
      return { ok: false, status: 401, error: "Invalid login ID or password" };
    }

    const usePostgres = this.isPostgresEnabled();
    const rateLimit = options?.skipRateLimit
      ? null
      : await acquireLoginRateLimits({
          loginIdentifier: cleanInput,
          trustedClientIp: options?.trustedClientIp ?? null,
          usePostgres,
        });

    if (rateLimit && !rateLimit.allowed) {
      return {
        ok: false,
        status: 429,
        error: "Too many sign-in attempts. Please wait and try again later.",
        details: { retryAfterSeconds: rateLimit.retryAfterSeconds },
      };
    }

    let jsonState: AttendanceWorkspaceState | undefined;
    let user: StoredUser | undefined;
    let classTeacherUserId: string | null = null;

    if (usePostgres) {
      const lookup = await this.pgStore.loadAuthUserByLogin(cleanInput);
      if (lookup) {
        user = lookup.user;
        classTeacherUserId = lookup.classTeacherUserId;
      }
    } else {
      jsonState = this.jsonStore.load();
      const normLogin = cleanInput.toLowerCase();
      user = jsonState.users.find(
        (u) => u.loginIdentifier.toLowerCase() === normLogin && u.status === "active"
      );
      if (user) {
        classTeacherUserId = this.resolveClassTeacherForUser(jsonState, user);
      }
    }

    if (!user) {
      verifyDummyPassword(password);
      return { ok: false, status: 401, error: "Invalid login ID or password" };
    }

    if (!verifyPassword(password, user.passwordHash)) {
      return { ok: false, status: 401, error: "Invalid login ID or password" };
    }

    if (rateLimit) {
      await releaseLoginRateLimitsOnSuccess({ rateLimit, usePostgres });
    }

    const nowIso = new Date().toISOString();
    const loginAudit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: user.id,
      actorName: user.displayName,
      actorRole: user.role,
      operation: "auth.login_success",
      targetType: "user",
      targetId: user.id,
      summary: "Authenticated via credentials",
      createdAtIso: nowIso,
    };

    const sessionToken = await this.issueTrackedSession(user, loginAudit, jsonState);

    return {
      ok: true,
      data: {
        user: toPublicUser(user, classTeacherUserId),
        sessionToken,
      },
    };
  }

  async changePassword(
    actor: PublicUser,
    input: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }
  ): Promise<ServiceResult<{ user: PublicUser; sessionToken: string }>> {
    const policy = validateNewPassword(input);
    if (!policy.ok) {
      return { ok: false, status: 400, error: policy.error };
    }

    let state: AttendanceWorkspaceState | null = null;
    let user: StoredUser | undefined;
    let classTeacherUserId: string | null = null;

    if (this.isPostgresEnabled()) {
      const lookup = await this.pgStore.loadAuthUserById(actor.id);
      if (lookup) {
        user = lookup.user;
        classTeacherUserId = lookup.classTeacherUserId;
      }
    } else {
      state = this.jsonStore.load();
      user = state.users.find(
        (u) => u.id === actor.id && u.status === "active"
      );
      if (user) {
        classTeacherUserId = this.resolveClassTeacherForUser(state, user);
      }
    }

    if (!user) {
      return { ok: false, status: 404, error: "Account not found" };
    }

    if (!verifyPassword(input.currentPassword, user.passwordHash)) {
      return {
        ok: false,
        status: 400,
        error: "Current password is incorrect.",
      };
    }

    const newPasswordHash = hashPassword(input.newPassword);
    user.passwordHash = newPasswordHash;
    const nowIso = new Date().toISOString();
    const newSessionId = randomUUID();
    const rotatedToken = signSessionToken(
      user.id,
      user.institutionId,
      SESSION_TTL_MS,
      computePasswordEpochTag(newPasswordHash),
      newSessionId
    );
    const rotatedDigest = hashSessionTokenDigest(rotatedToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    const audit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      operation: "auth.password_changed",
      targetType: "user",
      targetId: user.id,
      summary: "Updated account password and revoked existing sessions",
      createdAtIso: nowIso,
    };

    if (this.isPostgresEnabled()) {
      await this.pgStore.persistPasswordChange({
        userId: user.id,
        newPasswordHash,
        audit,
        institutionId: user.institutionId,
        newSession: {
          sessionId: newSessionId,
          tokenDigest: rotatedDigest,
          roleAtIssue: user.role,
          classIdAtIssue: user.classId,
          expiresAt,
        },
      });
    } else if (state) {
      if (state.authSessions) {
        for (const s of state.authSessions) {
          if (s.userId === user.id && s.revokedAtIso === null) {
            s.revokedAtIso = nowIso;
            s.revokeReason = "password_changed";
          }
        }
      } else {
        state.authSessions = [];
      }
      state.authSessions.unshift({
        id: newSessionId,
        userId: user.id,
        institutionId: user.institutionId,
        tokenDigest: rotatedDigest,
        roleAtIssue: user.role,
        classIdAtIssue: user.classId,
        expiresAtIso: expiresAt.toISOString(),
        revokedAtIso: null,
        revokeReason: null,
        createdAtIso: nowIso,
      });
      state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return {
      ok: true,
      data: {
        user: toPublicUser(user, classTeacherUserId),
        sessionToken: rotatedToken,
      },
    };
  }

  async getTeacherDashboard(
    actor: PublicUser,
    dateParam?: string,
    referenceNow?: Date
  ): Promise<ServiceResult<unknown>> {
    if (actor.role === "student" || actor.role === "cr") {
      return { ok: false, status: 403, error: "Teachers only" };
    }
    if (dateParam !== undefined && !isValidIsoCalendarDate(dateParam)) {
      return { ok: false, status: 400, error: "Invalid academic date (expected YYYY-MM-DD)" };
    }
    const now = referenceNow ?? new Date();
    const state = this.isPostgresEnabled()
      ? await this.pgStore.loadTeacherDashboardSlice(
          actor.classId,
          dateParam ?? null,
          actor.institutionId,
          now
        )
      : this.jsonStore.load();
    if (state.institution.id !== actor.institutionId) {
      return { ok: false, status: 403, error: "Institution scope mismatch" };
    }
    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "getTeacherDashboard"
    );
    const todayDate = getInstitutionalDateString(now, institutionTimezone);
    const academicDate = dateParam ?? todayDate;
    const targetClass = this.findClassroom(state, actor.classId) ?? state.classroom;

    const resolvedDay = resolveScheduleForDate({
      rules: state.timetableRules,
      exceptions: state.calendarExceptions,
      academicDate,
      classId: targetClass.id,
    });
    const activeMatch =
      academicDate === todayDate
        ? resolveActiveOrNextPeriod({
            resolvedDay,
            now,
            timeZone: institutionTimezone,
          })
        : { activePeriods: [], nextPeriod: null, ambiguous: false };

    const teacherNames = new Map(state.users.map((u) => [u.id, u.displayName]));
    const subjectById = new Map(state.subjects.map((s) => [s.id, s]));

    const periodsWithSessions = resolvedDay.periods.map((p) => {
      const sess = state.sessions.find(
        (s) =>
          s.classId === targetClass.id &&
          s.academicDate === academicDate &&
          s.periodSeq === p.periodSeq &&
          s.subjectId === p.subjectId
      );
      const sub = subjectById.get(p.subjectId);
      const assignedIds = sub?.assignedTeacherUserIds ?? [p.teacherUserId];
      const facultyNames =
        assignedIds
          .map((id) => teacherNames.get(id))
          .filter(Boolean)
          .join(" & ") || "Faculty";
      const enrolledCount = state.students.filter(
        (stu) =>
          stu.classId === targetClass.id &&
          stu.enrollmentStatus === "active" &&
          (stu.enrolledSubjectIds.length === 0 ||
            stu.enrolledSubjectIds.includes(p.subjectId))
      ).length;
      const counts = sess
        ? computeAttendanceSummary(
            Object.values(sess.records).map((r) => ({
              subjectId: sess.subjectId,
              academicDate,
              status: r.status,
            }))
          )
        : null;

      return {
        ...p,
        subjectCode: sub?.code ?? p.subjectId,
        subjectName: sub?.name ?? p.subjectId,
        shortLabel: sub?.shortLabel ?? null,
        teacherName: sess
          ? teacherNames.get(sess.teacherUserId) ?? facultyNames
          : facultyNames,
        enrolledCount,
        isOwnPeriod:
          p.teacherUserId === actor.id || assignedIds.includes(actor.id),
        isActiveNow: activeMatch.activePeriods.some(
          (ap) => ap.periodSeq === p.periodSeq && ap.subjectId === p.subjectId
        ),
        isNext:
          activeMatch.nextPeriod?.periodSeq === p.periodSeq &&
          activeMatch.nextPeriod?.subjectId === p.subjectId,
        session: sess
          ? {
              id: sess.id,
              status: sess.status,
              lifecycle: this.getSessionLifecycle(sess, institutionTimezone, now),
              version: sess.version,
              rosterSize: sess.snapshot.length,
              presentCount: counts?.presentCount ?? 0,
              absentCount: counts?.absentCount ?? 0,
              lateCount: counts?.lateCount ?? 0,
              excusedCount: counts?.excusedCount ?? 0,
              verifiedAtIso: sess.verifiedAtIso ?? sess.finalizedAtIso ?? null,
              editableUntilIso:
                sess.editableUntilIso ??
                computeEditableUntilIso({
                  academicDate: sess.academicDate,
                  openedAtIso: sess.openedAtIso,
                  timeZone: institutionTimezone,
                  windowMinutes: resolveServerEditWindowMinutes(),
                }),
              finalizedAtIso: sess.finalizedAtIso,
            }
          : null,
      };
    });

    const pendingCorrections = state.corrections.filter((c) => {
      if (c.status !== "pending") return false;
      const sess = state.sessions.find((s) => s.id === c.sessionId);
      const sub = sess ? subjectById.get(sess.subjectId) : undefined;
      const sessClass = sess
        ? this.findClassroom(state, sess.classId) ?? targetClass
        : targetClass;
      return sess
        ? canResolveCorrection({
            actorRole: actor.role,
            actorUserId: actor.id,
            sessionTeacherUserId: sess.teacherUserId,
            classTeacherUserId: sessClass.classTeacherUserId,
            subjectAssignedTeacherIds: sub?.assignedTeacherUserIds,
          })
        : false;
    }).length;

    return {
      ok: true,
      data: {
        todayDate,
        todayKolkata: todayDate,
        academicDate,
        institutionTimezone,
        institutionShortName: resolveInstitutionShortName({
          name: state.institution.name,
          shortName: state.institution.shortName,
        }),
        classroom: targetClass,
        subjects: state.subjects,
        staff: state.users
          .filter((u) => u.role === "teacher" || u.role === "class_teacher")
          .map((u) => toPublicUser(u, this.resolveClassTeacherForUser(state, u))),
        isHoliday: resolvedDay.isHoliday,
        holidayReason: resolvedDay.holidayReason,
        ambiguousActive: activeMatch.ambiguous,
        periods: periodsWithSessions,
        pendingCorrections,
      },
    };
  }

  async openOrGetPeriodSession(
    actor: PublicUser,
    input: { academicDate: string; periodSeq: number; subjectId: string; classId?: string }
  ): Promise<ServiceResult<StoredPeriodSession>> {
    if (actor.role === "student" || actor.role === "cr") {
      return { ok: false, status: 403, error: "Not authorized to open attendance session" };
    }
    if (!isValidIsoCalendarDate(input.academicDate)) {
      return { ok: false, status: 400, error: "Invalid academic date (expected YYYY-MM-DD)" };
    }
    const requestedClassId = input.classId ?? actor.classId ?? null;
    const state = await this.loadClassState(requestedClassId, {
      includeHistory: false,
      institutionId: actor.institutionId,
      sessionLookup: {
        academicDate: input.academicDate,
        periodSeq: input.periodSeq,
        subjectId: input.subjectId,
      },
    });
    if (!state) {
      return { ok: false, status: 404, error: "Class not found" };
    }
    const targetClass =
      requestedClassId !== null
        ? this.findClassroom(state, requestedClassId)
        : state.classroom;
    if (!targetClass || targetClass.institutionId !== actor.institutionId) {
      return { ok: false, status: 404, error: "Class not found" };
    }

    const existing = state.sessions.find(
      (s) =>
        s.classId === targetClass.id &&
        s.academicDate === input.academicDate &&
        s.periodSeq === input.periodSeq &&
        s.subjectId === input.subjectId
    );
    const resolvedDay = resolveScheduleForDate({
      rules: state.timetableRules,
      exceptions: state.calendarExceptions,
      academicDate: input.academicDate,
      classId: targetClass.id,
    });
    const scheduledSlot = resolvedDay.periods.find(
      (p) => p.periodSeq === input.periodSeq && p.subjectId === input.subjectId
    );
    const targetSubjectId = existing?.subjectId ?? scheduledSlot?.subjectId ?? input.subjectId;
    const subObj = state.subjects.find((sub) => sub.id === targetSubjectId);
    if (!subObj) {
      return { ok: false, status: 404, error: "Subject not found" };
    }

    const allowedToOpen =
      actor.role === "substitute"
        ? actor.classId !== null && actor.classId === targetClass.id
        : canAmendPeriodRecord({
            actorRole: actor.role,
            actorUserId: actor.id,
            sessionTeacherUserId:
              existing?.teacherUserId ?? scheduledSlot?.teacherUserId ?? "",
            classTeacherUserId: targetClass.classTeacherUserId,
            subjectAssignedTeacherIds: subObj.assignedTeacherUserIds,
          });
    if (!allowedToOpen) {
      return {
        ok: false,
        status: 403,
        error: "Only assigned faculty, Class teacher, or Admin can open this period session",
      };
    }

    if (existing) {
      return { ok: true, data: existing };
    }

    if (scheduledSlot?.cancelled) {
      return { ok: false, status: 409, error: "This period is cancelled and cannot be marked" };
    }

    const assignedTeacherIds = subObj.assignedTeacherUserIds ?? [];
    const sessionOwnerId = assignedTeacherIds.includes(actor.id)
      ? actor.id
      : (scheduledSlot?.teacherUserId ?? actor.id);

    const activeRoster = state.students
      .filter(
        (s) =>
          s.classId === targetClass.id &&
          s.enrollmentStatus === "active" &&
          (s.enrolledSubjectIds.length === 0 ||
            s.enrolledSubjectIds.includes(targetSubjectId))
      )
      .sort((a, b) => a.rollNo - b.rollNo);

    const sessionId = randomUUID();
    const nowIso = new Date().toISOString();
    const records: StoredPeriodSession["records"] = {};
    const snapshot = activeRoster.map((stu) => {
      records[stu.id] = {
        recordId: randomUUID(),
        status: "present",
        source: "manual_rollcall",
        reviewerUserId: actor.id,
        revision: 1,
        updatedAtIso: nowIso,
      };
      return {
        studentId: stu.id,
        rollNo: stu.rollNo,
        displayName: stu.displayName,
      };
    });

    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "openOrGetPeriodSession"
    );

    const created: StoredPeriodSession = {
      id: sessionId,
      classId: targetClass.id,
      academicDate: input.academicDate,
      periodSeq: input.periodSeq,
      subjectId: targetSubjectId,
      teacherUserId: sessionOwnerId,
      status: "collecting",
      version: 1,
      openedAtIso: nowIso,
      verifiedAtIso: null,
      editableUntilIso: computeEditableUntilIso({
        academicDate: input.academicDate,
        openedAtIso: nowIso,
        timeZone: institutionTimezone,
        windowMinutes: resolveServerEditWindowMinutes(),
      }),
      teacherEdited: false,
      finalizedAtIso: null,
      appliedMutationIds: [],
      snapshot,
      records,
    };

    const audit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      operation: "session.open",
      targetType: "session",
      targetId: created.id,
      summary: `Opened roll call for ${created.academicDate} Hour ${created.periodSeq} (${snapshot.length} provisionally present)`,
      createdAtIso: nowIso,
    };

    if (this.isPostgresEnabled()) {
      const writeResult = await this.pgStore.persistOpenedSession(
        created,
        audit,
        state.institution.id
      );
      if (writeResult === "already_exists") {
        const refreshed = await this.loadClassState(targetClass.id, {
          includeHistory: false,
          sessionLookup: {
            academicDate: input.academicDate,
            periodSeq: input.periodSeq,
            subjectId: targetSubjectId,
          },
        });
        const winner = refreshed?.sessions.find(
          (s) =>
            s.classId === targetClass.id &&
            s.academicDate === input.academicDate &&
            s.periodSeq === input.periodSeq &&
            s.subjectId === targetSubjectId
        );
        if (winner) {
          return { ok: true, data: winner };
        }
      }
    } else {
      state.sessions.push(created);
      state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return { ok: true, data: created };
  }

  private buildSessionDetailPayload(
    state: AttendanceWorkspaceState,
    actor: PublicUser,
    session: StoredPeriodSession,
    now: Date = new Date()
  ) {
    const sessClass =
      this.findClassroom(state, session.classId) ?? state.classroom;
    const subject = state.subjects.find((sub) => sub.id === session.subjectId);
    const teacher = state.users.find((u) => u.id === session.teacherUserId);
    const studentById = new Map(state.students.map((s) => [s.id, s]));
    const revisions = state.revisions
      .filter((r) => r.sessionId === session.id)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));

    const hasPermission = canAmendPeriodRecord({
      actorRole: actor.role,
      actorUserId: actor.id,
      sessionTeacherUserId: session.teacherUserId,
      classTeacherUserId: sessClass.classTeacherUserId,
      subjectAssignedTeacherIds: subject?.assignedTeacherUserIds,
    });

    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "buildSessionDetailPayload"
    );
    const lifecycle = this.getSessionLifecycle(session, institutionTimezone, now);
    const editableUntilIso =
      session.editableUntilIso ??
      computeEditableUntilIso({
        academicDate: session.academicDate,
        openedAtIso: session.openedAtIso,
        timeZone: institutionTimezone,
        windowMinutes: resolveServerEditWindowMinutes(),
      });
    const verifiedAtIso = session.verifiedAtIso ?? session.finalizedAtIso ?? null;
    const canEditDirect = hasPermission && isSessionDirectEditable(lifecycle);
    const canConfirm =
      hasPermission &&
      (lifecycle === "not_taken" || lifecycle === "in_progress");
    const canAmend = hasPermission && lifecycle === "locked";

    const enrichedSnapshot = session.snapshot.map((snap) => ({
      ...snap,
      studentCode:
        snap.studentCode ?? studentById.get(snap.studentId)?.studentCode,
    }));

    return {
      session: {
        ...session,
        verifiedAtIso,
        editableUntilIso,
        snapshot: enrichedSnapshot,
      },
      lifecycle,
      editableUntilIso,
      verifiedAtIso,
      institutionTimezone,
      classroom: sessClass,
      subjectName: subject?.name ?? session.subjectId,
      subjectCode: subject?.code ?? session.subjectId,
      teacherName: teacher?.displayName ?? "Faculty",
      canEditDirect,
      canEditDraft: canEditDirect,
      canConfirm,
      canAmend,
      revisions,
      serverTimeIso: now.toISOString(),
    };
  }

  async getSessionDetail(actor: PublicUser, sessionId: string): Promise<ServiceResult<unknown>> {
    if (actor.role === "student" || actor.role === "cr") {
      return { ok: false, status: 403, error: "Students cannot access class roll sessions" };
    }
    const state = await this.loadSessionState(sessionId, { includeRevisions: true });
    const session = state?.sessions.find((s) => s.id === sessionId);
    if (!state || !session) {
      return { ok: false, status: 404, error: "Session not found" };
    }
    const sessSubject = state.subjects.find((sub) => sub.id === session.subjectId);
    const sessClass = this.findClassroom(state, session.classId) ?? state.classroom;
    if (sessClass.institutionId !== actor.institutionId) {
      return { ok: false, status: 403, error: "Not authorized to inspect this class session" };
    }
    const canManage = canAmendPeriodRecord({
      actorRole: actor.role,
      actorUserId: actor.id,
      sessionTeacherUserId: session.teacherUserId,
      classTeacherUserId: sessClass.classTeacherUserId,
      subjectAssignedTeacherIds: sessSubject?.assignedTeacherUserIds,
    });
    const isAssignedSubstitute =
      actor.role === "substitute" &&
      actor.classId !== null &&
      actor.classId === session.classId;
    if (!canManage && !isAssignedSubstitute) {
      return { ok: false, status: 403, error: "Not authorized to inspect this class session" };
    }
    return {
      ok: true,
      data: this.buildSessionDetailPayload(state, actor, session, new Date()),
    };
  }

  async syncSessionBatch(
    actor: PublicUser,
    input: {
      sessionId: string;
      batchId: string;
      confirm?: boolean;
      mutations: Array<{
        mutationId: string;
        studentId: string;
        status: Exclude<AcademicStatus, "pending">;
        clientRevision?: number;
        clientTimestampMs?: number;
      }>;
    }
  ): Promise<ServiceResult<unknown>> {
    if (actor.role === "student" || actor.role === "cr") {
      return {
        ok: false,
        status: 403,
        error: "Not authorized to modify attendance records",
      };
    }

    const state = await this.loadSessionState(input.sessionId);
    const session = state?.sessions.find((s) => s.id === input.sessionId);
    if (!state || !session) {
      return { ok: false, status: 404, error: "Session not found" };
    }

    const sessSubject = state.subjects.find((sub) => sub.id === session.subjectId);
    const sessClass =
      this.findClassroom(state, session.classId) ?? state.classroom;
    if (sessClass.institutionId !== actor.institutionId) {
      return {
        ok: false,
        status: 403,
        error: "Only the assigned faculty, Class teacher, or Admin can modify this hour",
      };
    }
    const allowed = canAmendPeriodRecord({
      actorRole: actor.role,
      actorUserId: actor.id,
      sessionTeacherUserId: session.teacherUserId,
      classTeacherUserId: sessClass.classTeacherUserId,
      subjectAssignedTeacherIds: sessSubject?.assignedTeacherUserIds,
    });
    if (!allowed) {
      return {
        ok: false,
        status: 403,
        error: "Only the assigned faculty, Class teacher, or Admin can modify this hour",
      };
    }

    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "syncSessionMutations"
    );
    const now = new Date();
    const nowIso = now.toISOString();
    const currentLifecycle = this.getSessionLifecycle(session, institutionTimezone, now);

    if (currentLifecycle === "cancelled") {
      return {
        ok: false,
        status: 409,
        error: "Cancelled hour cannot be modified",
        details: { code: "SESSION_CANCELLED" },
      };
    }

    if (currentLifecycle === "locked") {
      return {
        ok: false,
        status: 409,
        error: "Attendance editing window has ended; use Amend Attendance with a reason",
        details: {
          code: "SESSION_LOCKED",
          detail: this.buildSessionDetailPayload(state, actor, session, now),
        },
      };
    }

    const appliedSet = new Set(session.appliedMutationIds ?? []);
    const pendingByStudent = new Map<
      string,
      {
        mutationId: string;
        studentId: string;
        status: Exclude<AcademicStatus, "pending">;
        clientRevision?: number;
      }
    >();
    const newlyAcceptedMutationIds: string[] = [];

    for (const mut of input.mutations) {
      if (!session.records[mut.studentId]) {
        return {
          ok: false,
          status: 400,
          error: `Student ${mut.studentId} does not belong to this session roster`,
        };
      }
      if (appliedSet.has(mut.mutationId)) {
        continue;
      }
      pendingByStudent.set(mut.studentId, mut);
      newlyAcceptedMutationIds.push(mut.mutationId);
    }

    // Conflict guard against stale client revision when another user updated the record
    const conflicts: Array<{
      studentId: string;
      serverStatus: AcademicStatus;
      serverRevision: number;
    }> = [];
    for (const mut of pendingByStudent.values()) {
      const rec = session.records[mut.studentId];
      if (
        mut.clientRevision !== undefined &&
        mut.clientRevision < rec.revision &&
        rec.status !== mut.status &&
        rec.reviewerUserId !== actor.id
      ) {
        conflicts.push({
          studentId: mut.studentId,
          serverStatus: rec.status,
          serverRevision: rec.revision,
        });
      }
    }
    if (conflicts.length > 0) {
      return {
        ok: false,
        status: 409,
        error: "Newer updates exist from another teacher on one or more students",
        details: {
          code: "VERSION_CONFLICT",
          conflicts,
          detail: this.buildSessionDetailPayload(state, actor, session, now),
        },
      };
    }

    const changedStudentIds: string[] = [];
    for (const mut of pendingByStudent.values()) {
      const rec = session.records[mut.studentId];
      if (rec.status !== mut.status) {
        rec.status = mut.status;
        rec.source = "manual_rollcall";
        rec.reviewerUserId = actor.id;
        rec.revision += 1;
        rec.updatedAtIso = nowIso;
        changedStudentIds.push(mut.studentId);
      } else {
        rec.updatedAtIso = nowIso;
      }
      session.teacherEdited = true;
    }

    const wasVerified =
      session.status === "finalized" || Boolean(session.verifiedAtIso);
    const newlyConfirmed = Boolean(input.confirm && !wasVerified);

    if (newlyConfirmed) {
      session.status = "finalized";
      session.verifiedAtIso = nowIso;
      session.finalizedAtIso = nowIso;
      session.editableUntilIso ??= computeEditableUntilIso({
        academicDate: session.academicDate,
        openedAtIso: session.openedAtIso,
        timeZone: institutionTimezone,
        windowMinutes: resolveServerEditWindowMinutes(),
      });
    }

    const hasMutationWork =
      newlyAcceptedMutationIds.length > 0 || newlyConfirmed;
    const idempotentReplay = !hasMutationWork && input.mutations.length > 0;

    if (hasMutationWork) {
      const prevVersion = session.version;
      session.version += 1;
      const mergedMutationIds = [
        ...(session.appliedMutationIds ?? []),
        ...newlyAcceptedMutationIds,
      ];
      session.appliedMutationIds = mergedMutationIds.slice(-300);

      let audit: StoredAuditEvent | null = null;
      if (newlyConfirmed || changedStudentIds.length > 0) {
        const stats = computeAttendanceSummary(
          Object.values(session.records).map((r) => ({
            subjectId: session.subjectId,
            academicDate: session.academicDate,
            status: r.status,
          }))
        );
        audit = {
          id: randomUUID(),
          actorUserId: actor.id,
          actorName: actor.displayName,
          actorRole: actor.role,
          operation: newlyConfirmed ? "session.confirm" : "session.auto_sync",
          targetType: "session",
          targetId: session.id,
          summary: newlyConfirmed
            ? `Recorded ${session.academicDate} Hour ${session.periodSeq}: ${stats.presentCount}P / ${stats.absentCount}A / ${stats.lateCount}L / ${stats.excusedCount}E`
            : `Synced ${changedStudentIds.length} update(s) for ${session.academicDate} Hour ${session.periodSeq}: ${stats.presentCount}P / ${stats.absentCount}A`,
          createdAtIso: nowIso,
        };
      }

      if (this.isPostgresEnabled()) {
        const persisted = await this.pgStore.persistIncrementalSync({
          session,
          expectedVersion: prevVersion,
          changedStudentIds,
          newlyConfirmed,
          audit,
          institutionId: state.institution.id,
        });
        if (!persisted) {
          const latestState = await this.loadSessionState(input.sessionId);
          const latestSession = latestState?.sessions.find(
            (s) => s.id === input.sessionId
          );
          const latestApplied = new Set(latestSession?.appliedMutationIds ?? []);
          const replayedBatch =
            Boolean(latestSession) &&
            input.mutations.length > 0 &&
            input.mutations.every((m) => latestApplied.has(m.mutationId)) &&
            (!input.confirm ||
              latestSession!.status === "finalized" ||
              Boolean(latestSession!.verifiedAtIso));
          if (latestState && latestSession && replayedBatch) {
            return {
              ok: true,
              data: {
                ...this.buildSessionDetailPayload(
                  latestState,
                  actor,
                  latestSession,
                  now
                ),
                idempotentReplay: true,
                batchId: input.batchId,
              },
            };
          }
          return {
            ok: false,
            status: 409,
            error: "Concurrent session update detected; retry sync",
            details: { code: "CONCURRENT_UPDATE" },
          };
        }
      } else {
        if (audit) state.auditEvents.unshift(audit);
        this.saveJsonIfDev(state);
      }
    }

    const detail = this.buildSessionDetailPayload(state, actor, session, now);
    return {
      ok: true,
      data: {
        ...detail,
        idempotentReplay,
        batchId: input.batchId,
      },
    };
  }

  async saveOrFinalizeSession(
    actor: PublicUser,
    input: {
      sessionId: string;
      expectedVersion: number;
      finalize: boolean;
      statuses: Record<string, AcademicStatus>;
    }
  ): Promise<ServiceResult<StoredPeriodSession>> {
    if (actor.role === "student" || actor.role === "cr") {
      return { ok: false, status: 403, error: "Not authorized to save/finalize roll call" };
    }
    const state = await this.loadSessionState(input.sessionId);
    const session = state?.sessions.find((s) => s.id === input.sessionId);
    if (!state || !session) {
      return { ok: false, status: 404, error: "Session not found" };
    }

    const sessSubject = state.subjects.find((sub) => sub.id === session.subjectId);
    const sessClass =
      this.findClassroom(state, session.classId) ?? state.classroom;
    if (sessClass.institutionId !== actor.institutionId) {
      return {
        ok: false,
        status: 403,
        error: "Only the assigned faculty, Class teacher, or Admin can modify this hour",
      };
    }
    const allowed = canAmendPeriodRecord({
      actorRole: actor.role,
      actorUserId: actor.id,
      sessionTeacherUserId: session.teacherUserId,
      classTeacherUserId: sessClass.classTeacherUserId,
      subjectAssignedTeacherIds: sessSubject?.assignedTeacherUserIds,
    });
    if (!allowed) {
      return {
        ok: false,
        status: 403,
        error: "Only the period teacher, Class teacher, or Admin can submit this session",
      };
    }

    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "finalizePeriodSession"
    );
    const lifecycleNow = this.getSessionLifecycle(session, institutionTimezone);
    if (lifecycleNow === "locked" || lifecycleNow === "cancelled") {
      return {
        ok: false,
        status: 409,
        error: "Session is locked; use amendment with an audit reason",
      };
    }
    if (session.version !== input.expectedVersion) {
      return {
        ok: false,
        status: 409,
        error: `Stale version (${input.expectedVersion} != ${session.version}); refresh and try again`,
      };
    }

    const nowIso = new Date().toISOString();
    for (const snap of session.snapshot) {
      const chosen = input.statuses[snap.studentId] ?? session.records[snap.studentId]?.status ?? "present";
      if (input.finalize && chosen === "pending") {
        return {
          ok: false,
          status: 422,
          error: `Cannot confirm while Roll #${snap.rollNo} is pending`,
        };
      }
      const existingRec = session.records[snap.studentId];
      session.records[snap.studentId] = {
        recordId: existingRec?.recordId ?? randomUUID(),
        status: chosen,
        source: "manual_rollcall",
        reviewerUserId: actor.id,
        revision: existingRec?.revision ?? 1,
        updatedAtIso: nowIso,
      };
    }

    session.teacherEdited = true;
    session.version += 1;
    if (input.finalize) {
      session.status = "finalized";
      session.verifiedAtIso ??= nowIso;
      session.finalizedAtIso ??= nowIso;
      session.editableUntilIso ??= computeEditableUntilIso({
        academicDate: session.academicDate,
        openedAtIso: session.openedAtIso,
        timeZone: institutionTimezone,
        windowMinutes: resolveServerEditWindowMinutes(),
      });
    }

    const summaryStats = computeAttendanceSummary(
      Object.values(session.records).map((r) => ({
        subjectId: session.subjectId,
        academicDate: session.academicDate,
        status: r.status,
      }))
    );

    const audit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      operation: input.finalize ? "session.finalize" : "session.save_draft",
      targetType: "session",
      targetId: session.id,
      summary: `${input.finalize ? "Finalized" : "Saved draft"} ${session.academicDate} P${session.periodSeq}: ${summaryStats.presentCount}P / ${summaryStats.absentCount}A / ${summaryStats.lateCount}L / ${summaryStats.excusedCount}E`,
      createdAtIso: nowIso,
    };

    if (this.isPostgresEnabled()) {
      const ok = await this.pgStore.persistFinalizedSession({
        session,
        expectedVersion: input.expectedVersion,
        audit,
        institutionId: state.institution.id,
      });
      if (!ok) {
        return {
          ok: false,
          status: 409,
          error: "Concurrent update detected; refresh session",
        };
      }
    } else {
      state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return { ok: true, data: session };
  }

  async amendSessionRecord(
    actor: PublicUser,
    input: {
      sessionId: string;
      studentId: string;
      newStatus: AcademicStatus;
      reason: string;
    }
  ): Promise<ServiceResult<{ session: StoredPeriodSession; revision: StoredRevision }>> {
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 3) {
      return {
        ok: false,
        status: 400,
        error: "An amendment reason (at least 3 characters) is required",
      };
    }
    if (input.newStatus === "pending") {
      return {
        ok: false,
        status: 400,
        error: "Cannot amend a finalized record back to pending",
      };
    }

    const state = await this.loadSessionState(input.sessionId);
    const session = state?.sessions.find((s) => s.id === input.sessionId);
    if (!state || !session) {
      return { ok: false, status: 404, error: "Session not found" };
    }
    if (session.status !== "finalized") {
      return {
        ok: false,
        status: 409,
        error: "Session is not finalized yet; update draft statuses directly",
      };
    }

    const amendSubject = state.subjects.find((sub) => sub.id === session.subjectId);
    const amendClass =
      this.findClassroom(state, session.classId) ?? state.classroom;
    if (amendClass.institutionId !== actor.institutionId) {
      return {
        ok: false,
        status: 403,
        error:
          "Only the period teacher, the assigned Class teacher, or Admin can amend finalized attendance",
      };
    }
    const allowed = canAmendPeriodRecord({
      actorRole: actor.role,
      actorUserId: actor.id,
      sessionTeacherUserId: session.teacherUserId,
      classTeacherUserId: amendClass.classTeacherUserId,
      subjectAssignedTeacherIds: amendSubject?.assignedTeacherUserIds,
    });
    if (!allowed) {
      return {
        ok: false,
        status: 403,
        error:
          "Only the period teacher, the assigned Class teacher, or Admin can amend finalized attendance",
      };
    }

    const rec = session.records[input.studentId];
    if (!rec) {
      return { ok: false, status: 404, error: "Student record not found in session snapshot" };
    }
    if (rec.status === input.newStatus) {
      return { ok: false, status: 400, error: "New status matches existing status" };
    }

    const nowIso = new Date().toISOString();
    const previousStatus = rec.status;
    const expectedRecordRevision = rec.revision;
    const expectedSessionVersion = session.version;
    rec.status = input.newStatus;
    rec.source = "amendment";
    rec.reviewerUserId = actor.id;
    rec.revision += 1;
    rec.updatedAtIso = nowIso;
    session.version += 1;

    const snapStu = session.snapshot.find((s) => s.studentId === input.studentId);
    const revision: StoredRevision = {
      id: randomUUID(),
      sessionId: session.id,
      recordId: rec.recordId,
      studentId: input.studentId,
      academicDate: session.academicDate,
      periodSeq: session.periodSeq,
      subjectId: session.subjectId,
      previousStatus,
      newStatus: input.newStatus,
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      reason: cleanReason,
      version: rec.revision,
      createdAtIso: nowIso,
    };

    const crossTeacherTag =
      session.teacherUserId !== actor.id ? " [Class Teacher Override]" : "";
    const audit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      operation: "record.amend",
      targetType: "record",
      targetId: rec.recordId,
      summary: `Amended Roll #${snapStu?.rollNo ?? "?"} (${session.academicDate} P${session.periodSeq}) ${previousStatus} → ${input.newStatus}${crossTeacherTag}: "${cleanReason}"`,
      createdAtIso: nowIso,
    };

    if (this.isPostgresEnabled()) {
      const ok = await this.pgStore.persistAmendment({
        sessionId: session.id,
        studentId: input.studentId,
        newStatus: input.newStatus,
        reviewerUserId: actor.id,
        expectedRecordRevision,
        expectedSessionVersion,
        newRecordRevision: rec.revision,
        newSessionVersion: session.version,
        revision,
        audit,
        institutionId: state.institution.id,
      });
      if (!ok) {
        return {
          ok: false,
          status: 409,
          error: "Concurrent amendment conflict detected. Please reload the session.",
        };
      }
    } else {
      state.revisions.unshift(revision);
      state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return { ok: true, data: { session, revision } };
  }

  async getClassTeacherOverview(
    actor: PublicUser,
    classId: string,
    dateParam?: string,
    referenceNow?: Date
  ): Promise<ServiceResult<unknown>> {
    if (dateParam !== undefined && !isValidIsoCalendarDate(dateParam)) {
      return { ok: false, status: 400, error: "Invalid academic date (expected YYYY-MM-DD)" };
    }
    const state = await this.loadClassState(classId, {
      includeHistory: true,
      institutionId: actor.institutionId,
    });
    const targetClass = state ? this.findClassroom(state, classId) : undefined;
    if (!state || !targetClass || targetClass.institutionId !== actor.institutionId) {
      return { ok: false, status: 404, error: "Class not found" };
    }
    const allowed = canManageClassTimetable({
      actorRole: actor.role,
      actorUserId: actor.id,
      classTeacherUserId: targetClass.classTeacherUserId,
    });
    if (!allowed) {
      return {
        ok: false,
        status: 403,
        error: "Only the assigned Class teacher or Admin can access the Class teacher hub",
      };
    }

    const now = referenceNow ?? new Date();
    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "getClassTeacherOverview"
    );
    const todayDate = getInstitutionalDateString(now, institutionTimezone);
    const policy = this.resolveAttendancePolicy(state);
    const academicDate = dateParam ?? todayDate;
    const resolvedDay = resolveScheduleForDate({
      rules: state.timetableRules,
      exceptions: state.calendarExceptions,
      academicDate,
      classId,
    });

    const userNameById = new Map(state.users.map((u) => [u.id, u.displayName]));
    const subjectById = new Map(state.subjects.map((s) => [s.id, s]));

    const periodFeed = resolvedDay.periods.map((p) => {
      const sess = state.sessions.find(
        (s) =>
          s.classId === classId &&
          s.academicDate === academicDate &&
          s.periodSeq === p.periodSeq &&
          s.subjectId === p.subjectId
      );
      const sub = subjectById.get(p.subjectId);
      const scheduledNames =
        (sub?.assignedTeacherUserIds ?? [p.teacherUserId])
          .map((id) => userNameById.get(id))
          .filter(Boolean)
          .join(" & ") || "Faculty";
      const enrolledCount = state.students.filter(
        (stu) =>
          stu.classId === classId &&
          stu.enrollmentStatus === "active" &&
          (stu.enrolledSubjectIds.length === 0 ||
            stu.enrolledSubjectIds.includes(p.subjectId))
      ).length;
      const summary = sess
        ? computeAttendanceSummary(
            Object.values(sess.records).map((r) => ({
              subjectId: sess.subjectId,
              academicDate,
              status: r.status,
            }))
          )
        : null;
      return {
        ...p,
        subjectCode: sub?.code ?? p.subjectId,
        subjectName: sub?.name ?? p.subjectId,
        slotGroup: sub?.slotGroup ?? "CORE",
        enrolledCount,
        scheduledTeacherName: scheduledNames,
        markedByTeacherName: sess ? userNameById.get(sess.teacherUserId) ?? "Faculty" : null,
        sessionId: sess?.id ?? null,
        sessionStatus: sess
          ? this.getSessionLifecycle(sess, institutionTimezone, now)
          : p.cancelled
            ? "cancelled"
            : "scheduled",
        rawSessionStatus: sess?.status ?? (p.cancelled ? "cancelled" : "scheduled"),
        finalizedAtIso: sess?.finalizedAtIso ?? null,
        counts: summary,
      };
    });

    // Overall class student health across ALL verified (recorded/locked) sessions from ALL teachers
    const finalizedSessions = state.sessions.filter(
      (s) => s.classId === classId && isSessionOfficiallyCounted(s)
    );
    const studentHealth = state.students
      .filter((stu) => stu.classId === classId)
      .slice()
      .sort((a, b) => a.rollNo - b.rollNo)
      .map((stu) => {
        const inputs = finalizedSessions
          .filter((s) => Boolean(s.records[stu.id]))
          .map((s) => ({
            subjectId: s.subjectId,
            academicDate: s.academicDate,
            status: s.records[stu.id].status,
          }));
        const summary = computeAttendanceSummary(inputs);
        return {
          ...stu,
          summary,
        };
      });

    const versionMap = new Map<
      number,
      {
        version: number;
        effectiveFrom: string;
        effectiveTo: string | null;
        ruleCount: number;
        status: "active" | "superseded";
      }
    >();
    for (const rule of state.timetableRules) {
      if (rule.classId !== classId) continue;
      const existing = versionMap.get(rule.version);
      if (!existing) {
        versionMap.set(rule.version, {
          version: rule.version,
          effectiveFrom: rule.effectiveFrom,
          effectiveTo: rule.effectiveTo,
          ruleCount: 1,
          status: rule.effectiveTo === null ? "active" : "superseded",
        });
      } else {
        existing.ruleCount += 1;
        if (rule.effectiveTo === null) {
          existing.status = "active";
          existing.effectiveTo = null;
        }
      }
    }
    const timetableVersions = Array.from(versionMap.values()).sort(
      (a, b) => b.version - a.version
    );

    const recentSessions = state.sessions
      .filter((s) => s.classId === classId)
      .slice()
      .sort((a, b) => {
        const cmp = b.academicDate.localeCompare(a.academicDate);
        if (cmp !== 0) return cmp;
        return b.openedAtIso.localeCompare(a.openedAtIso);
      })
      .slice(0, 50)
      .map((sess) => {
        const sub = subjectById.get(sess.subjectId);
        const counts = computeAttendanceSummary(
          Object.values(sess.records).map((r) => ({
            subjectId: sess.subjectId,
            academicDate: sess.academicDate,
            status: r.status,
          }))
        );
        return {
          id: sess.id,
          academicDate: sess.academicDate,
          periodSeq: sess.periodSeq,
          subjectId: sess.subjectId,
          subjectCode: sub?.code ?? sess.subjectId,
          subjectName: sub?.name ?? sess.subjectId,
          slotGroup: sub?.slotGroup ?? "CORE",
          teacherName: userNameById.get(sess.teacherUserId) ?? "Faculty",
          status: sess.status,
          lifecycle: this.getSessionLifecycle(sess, institutionTimezone, now),
          openedAtIso: sess.openedAtIso,
          finalizedAtIso: sess.finalizedAtIso,
          counts,
        };
      });

    const classSessionIds = new Set(
      state.sessions.filter((s) => s.classId === classId).map((s) => s.id)
    );
    const pendingCorrections = state.corrections.filter(
      (c) => c.status === "pending" && classSessionIds.has(c.sessionId)
    );

    const studentMap = new Map(state.students.map((s) => [s.id, s]));
    const absenteeMap = new Map<
      string,
      {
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
    >();

    for (const sess of state.sessions) {
      if (
        sess.classId !== classId ||
        sess.academicDate !== academicDate ||
        !isSessionOfficiallyCounted(sess)
      ) {
        continue;
      }
      const sub = subjectById.get(sess.subjectId);
      for (const [stuId, rec] of Object.entries(sess.records)) {
        if (rec.status !== "absent") continue;
        const stu = studentMap.get(stuId);
        if (!stu) continue;
        let entry = absenteeMap.get(stuId);
        if (!entry) {
          entry = {
            studentId: stu.id,
            rollNo: stu.rollNo,
            displayName: stu.displayName,
            missedPeriods: [],
          };
          absenteeMap.set(stuId, entry);
        }
        entry.missedPeriods.push({
          sessionId: sess.id,
          periodSeq: sess.periodSeq,
          subjectCode: sub?.code ?? sess.subjectId,
          subjectName: sub?.name ?? sess.subjectId,
        });
      }
    }

    const todayAbsentees = Array.from(absenteeMap.values())
      .map((item) => ({
        ...item,
        missedPeriods: item.missedPeriods.sort(
          (a, b) => a.periodSeq - b.periodSeq
        ),
      }))
      .sort(
        (a, b) =>
          b.missedPeriods.length - a.missedPeriods.length || a.rollNo - b.rollNo
      );

    const classRecordIds = new Set<string>();
    for (const s of state.sessions) {
      if (s.classId === classId) {
        for (const r of Object.values(s.records)) {
          classRecordIds.add(r.recordId);
        }
      }
    }
    const classStudentIds = new Set(
      state.students.filter((st) => st.classId === classId).map((st) => st.id)
    );
    const classCorrectionIds = new Set(
      pendingCorrections.map((c) => c.id)
    );
    const scopedAuditEvents = state.auditEvents
      .filter((evt) => {
        if (evt.operation.startsWith("auth.")) return false;
        if (actor.role === "admin") return true;
        if (evt.targetType === "class") return evt.targetId === classId;
        if (evt.targetType === "session") return classSessionIds.has(evt.targetId);
        if (evt.targetType === "student") return classStudentIds.has(evt.targetId);
        if (evt.targetType === "record") return classRecordIds.has(evt.targetId);
        if (evt.targetType === "correction") return classCorrectionIds.has(evt.targetId);
        return false;
      })
      .slice(0, 30);

    return {
      ok: true,
      data: {
        todayDate,
        todayKolkata: todayDate,
        academicDate,
        institutionName: state.institution.name,
        institutionShortName: resolveInstitutionShortName({
          name: state.institution.name,
          shortName: state.institution.shortName,
        }),
        institutionTimezone,
        attendancePolicy: {
          ...policy,
          studentIdentifierLabel:
            state.institution.config?.studentIdentifierLabel ?? "Student ID",
        },
        classroom: targetClass,
        classrooms: this.getClassrooms(state),
        subjects: state.subjects,
        teachers: state.users
          .filter((u) => u.role === "teacher" || u.role === "class_teacher")
          .map((u) => toPublicUser(u, this.resolveClassTeacherForUser(state, u))),
        isHoliday: resolvedDay.isHoliday,
        holidayReason: resolvedDay.holidayReason,
        periodFeed,
        studentHealth,
        todayAbsentees,
        timetableRules: state.timetableRules.filter(
          (r) => r.classId === classId && r.effectiveTo === null
        ),
        timetableVersions,
        calendarExceptions: state.calendarExceptions
          .filter((ex) => ex.classId === null || ex.classId === classId)
          .slice()
          .sort((a, b) => b.academicDate.localeCompare(a.academicDate)),
        pendingCorrections,
        recentSessions,
        recentRevisions: state.revisions
          .filter((r) => classSessionIds.has(r.sessionId))
          .slice(0, 25),
        recentAuditEvents: scopedAuditEvents,
      },
    };
  }

  async upsertTimetableRules(
    actor: PublicUser,
    input: {
      classId: string;
      effectiveFrom: string;
      rules: Array<{
        dayOfWeek: number;
        periodSeq: number;
        subjectId: string;
        teacherUserId: string;
        startLocalTime: string;
        endLocalTime: string;
      }>;
    }
  ): Promise<ServiceResult<TimetableRuleInput[]>> {
    if (!isValidIsoCalendarDate(input.effectiveFrom)) {
      return { ok: false, status: 400, error: "Invalid effectiveFrom date (expected YYYY-MM-DD)" };
    }
    const state = await this.loadClassState(input.classId, {
      includeHistory: false,
      institutionId: actor.institutionId,
      rulesEffectiveFrom: input.effectiveFrom,
    });
    const targetClass = state ? this.findClassroom(state, input.classId) : undefined;
    if (!state || !targetClass || targetClass.institutionId !== actor.institutionId) {
      return { ok: false, status: 404, error: "Class not found" };
    }
    if (
      !canManageClassTimetable({
        actorRole: actor.role,
        actorUserId: actor.id,
        classTeacherUserId: targetClass.classTeacherUserId,
      })
    ) {
      return {
        ok: false,
        status: 403,
        error: "Only the assigned Class teacher or Admin can edit the recurring timetable",
      };
    }

    const validSubjectIds = new Set(state.subjects.map((s) => s.id));
    const validTeacherIds = new Set(
      state.users
        .filter((u) => u.status === "active" && u.role !== "student" && u.role !== "cr")
        .map((u) => u.id)
    );
    for (const r of input.rules) {
      if (!validSubjectIds.has(r.subjectId)) {
        return { ok: false, status: 400, error: "Timetable rule references an unknown subject" };
      }
      if (!validTeacherIds.has(r.teacherUserId)) {
        return { ok: false, status: 400, error: "Timetable rule references an invalid faculty member" };
      }
      if (r.endLocalTime <= r.startLocalTime) {
        return { ok: false, status: 400, error: "Rule end time must be strictly after start time" };
      }
    }

    const now = new Date();
    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "updateTimetableRules"
    );
    const todayDate = getInstitutionalDateString(now, institutionTimezone);
    const finalizedDates = new Set(
      state.sessions.filter((s) => isSessionOfficiallyCounted(s)).map((s) => s.academicDate)
    );
    const guard = validateNonRetroactiveEdit({
      effectiveDate: input.effectiveFrom,
      todayDate,
      finalizedDates,
    });
    if (!guard.ok) {
      return { ok: false, status: 409, error: guard.error };
    }

    const effectiveToPrev = shiftDate(input.effectiveFrom, -1);
    const closedRuleIds: string[] = [];
    const maxVersion = Math.max(1, ...state.timetableRules.map((r) => r.version));

    for (const existing of state.timetableRules) {
      const replaces = input.rules.some(
        (nr) =>
          nr.dayOfWeek === existing.dayOfWeek &&
          nr.periodSeq === existing.periodSeq &&
          nr.subjectId === existing.subjectId
      );
      if (
        replaces &&
        existing.classId === input.classId &&
        (existing.effectiveTo === null || existing.effectiveTo >= input.effectiveFrom)
      ) {
        closedRuleIds.push(existing.id);
        existing.effectiveTo = effectiveToPrev;
      }
    }

    const inserted: TimetableRuleInput[] = input.rules.map((r) => ({
      id: randomUUID(),
      classId: input.classId,
      dayOfWeek: r.dayOfWeek,
      periodSeq: r.periodSeq,
      subjectId: r.subjectId,
      teacherUserId: r.teacherUserId,
      startLocalTime: r.startLocalTime,
      endLocalTime: r.endLocalTime,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: null,
      version: maxVersion + 1,
    }));

    const audit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      operation: "timetable.update_rules",
      targetType: "class",
      targetId: input.classId,
      summary: `Updated ${inserted.length} timetable rule(s) effective from ${input.effectiveFrom}`,
      createdAtIso: new Date().toISOString(),
    };

    if (this.isPostgresEnabled()) {
      await this.pgStore.persistTimetableUpdate({
        closedRuleIds,
        effectiveToDate: effectiveToPrev,
        insertedRules: inserted,
        updatedByUserId: actor.id,
        audit,
        institutionId: state.institution.id,
      });
    } else {
      state.timetableRules.push(...inserted);
      state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return { ok: true, data: inserted };
  }

  async addCalendarException(
    actor: PublicUser,
    input: {
      classId: string;
      academicDate: string;
      type: CalendarExceptionType;
      targetPeriodSeq: number | null;
      reason: string;
      payload: {
        subjectId?: string;
        teacherUserId?: string;
        startLocalTime?: string;
        endLocalTime?: string;
        periodSeq?: number;
      };
    }
  ): Promise<ServiceResult<unknown>> {
    if (!isValidIsoCalendarDate(input.academicDate)) {
      return { ok: false, status: 400, error: "Invalid exception date (expected YYYY-MM-DD)" };
    }
    const state = await this.loadClassState(input.classId, {
      includeHistory: false,
      institutionId: actor.institutionId,
      exceptionDate: input.academicDate,
    });
    const targetClass = state ? this.findClassroom(state, input.classId) : undefined;
    if (!state || !targetClass || targetClass.institutionId !== actor.institutionId) {
      return { ok: false, status: 404, error: "Class not found" };
    }
    if (
      !canManageClassTimetable({
        actorRole: actor.role,
        actorUserId: actor.id,
        classTeacherUserId: targetClass.classTeacherUserId,
      })
    ) {
      return {
        ok: false,
        status: 403,
        error: "Only the assigned Class teacher or Admin can manage class schedule exceptions",
      };
    }
    if (
      input.payload.subjectId &&
      !state.subjects.some((s) => s.id === input.payload.subjectId)
    ) {
      return { ok: false, status: 400, error: "Exception references an unknown subject" };
    }
    if (
      input.payload.teacherUserId &&
      !state.users.some(
        (u) =>
          u.id === input.payload.teacherUserId &&
          u.status === "active" &&
          u.role !== "student" &&
          u.role !== "cr"
      )
    ) {
      return { ok: false, status: 400, error: "Exception references an invalid faculty member" };
    }

    const now = new Date();
    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "addCalendarException"
    );
    const todayDate = getInstitutionalDateString(now, institutionTimezone);
    if (input.academicDate < todayDate) {
      return {
        ok: false,
        status: 409,
        error: "Cannot schedule timetable exceptions on past dates",
      };
    }

    const targetSeq = input.payload.periodSeq ?? input.targetPeriodSeq;
    const targetSub = input.payload.subjectId;
    const conflictingFinalized = state.sessions.some(
      (s) =>
        s.classId === input.classId &&
        s.academicDate === input.academicDate &&
        isSessionOfficiallyCounted(s) &&
        (input.type === "holiday" ||
          (targetSeq !== null &&
            s.periodSeq === targetSeq &&
            (!targetSub || s.subjectId === targetSub)))
    );
    if (conflictingFinalized) {
      return {
        ok: false,
        status: 409,
        error: "Cannot override a period/day that already has finalized attendance",
      };
    }

    const exception = {
      id: randomUUID(),
      classId: input.classId,
      academicDate: input.academicDate,
      type: input.type,
      targetPeriodSeq: input.targetPeriodSeq,
      reason: input.reason.trim(),
      confirmed: true,
      payload: input.payload,
    };

    const audit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      operation: `schedule.${input.type}`,
      targetType: "class",
      targetId: input.classId,
      summary: `${input.academicDate} (${input.type}${targetSeq ? ` P${targetSeq}` : ""}): ${exception.reason}`,
      createdAtIso: new Date().toISOString(),
    };

    if (this.isPostgresEnabled()) {
      await this.pgStore.persistCalendarException({
        exception,
        actorUserId: actor.id,
        audit,
        institutionId: state.institution.id,
      });
    } else {
      state.calendarExceptions.push(exception);
      state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return { ok: true, data: exception };
  }

  async previewStudentRosterCsv(
    actor: PublicUser,
    classId: string,
    csvText: string
  ): Promise<ServiceResult<ReturnType<typeof parseStudentRosterCsv>>> {
    const state = await this.loadClassState(classId, {
      includeHistory: false,
      institutionId: actor.institutionId,
    });
    const targetClass = state ? this.findClassroom(state, classId) : undefined;
    if (!state || !targetClass || targetClass.institutionId !== actor.institutionId) {
      return { ok: false, status: 404, error: "Class not found" };
    }
    if (
      !canManageClassTimetable({
        actorRole: actor.role,
        actorUserId: actor.id,
        classTeacherUserId: targetClass.classTeacherUserId,
      })
    ) {
      return {
        ok: false,
        status: 403,
        error: "Only the assigned Class teacher or Admin can manage class students",
      };
    }
    return { ok: true, data: parseStudentRosterCsv(csvText) };
  }

  async addOrImportStudents(
    actor: PublicUser,
    classId: string,
    rows: ParsedCsvRosterRow[]
  ): Promise<ServiceResult<StoredStudent[]>> {
    const state = await this.loadClassState(classId, {
      includeHistory: false,
      institutionId: actor.institutionId,
      candidateLogins: rows.map((r) => r.loginIdentifier),
      candidateStudentCodes: rows.map((r) => r.studentCode),
    });
    const targetClass = state ? this.findClassroom(state, classId) : undefined;
    if (!state || !targetClass || targetClass.institutionId !== actor.institutionId) {
      return { ok: false, status: 404, error: "Class not found" };
    }
    if (
      !canManageClassTimetable({
        actorRole: actor.role,
        actorUserId: actor.id,
        classTeacherUserId: targetClass.classTeacherUserId,
      })
    ) {
      return {
        ok: false,
        status: 403,
        error: "Only the assigned Class teacher or Admin can manage class students",
      };
    }

    const activeRolls = new Set(
      state.students
        .filter((s) => s.classId === classId && s.enrollmentStatus === "active")
        .map((s) => s.rollNo)
    );
    const existingCodes = new Set(
      state.students.map((s) => s.studentCode.toLowerCase())
    );
    const existingLogins = new Set(
      state.users.map((u) => u.loginIdentifier.toLowerCase())
    );

    for (const r of rows) {
      if (activeRolls.has(r.rollNo)) {
        return {
          ok: false,
          status: 409,
          error: `Roll number ${r.rollNo} is already assigned to an active student`,
        };
      }
      if (existingCodes.has(r.studentCode.toLowerCase())) {
        return {
          ok: false,
          status: 409,
          error: `Student code "${r.studentCode}" already exists`,
        };
      }
      if (existingLogins.has(r.loginIdentifier.toLowerCase())) {
        return {
          ok: false,
          status: 409,
          error: `Login identifier "${r.loginIdentifier}" already exists`,
        };
      }
      if (r.initialPassword) {
        const pwCheck = validatePasswordStrength(r.initialPassword);
        if (!pwCheck.ok) {
          return {
            ok: false,
            status: 400,
            error: `Line ${r.lineNumber} (${r.loginIdentifier}): ${pwCheck.error}`,
          };
        }
      }
    }

    const classSubjectIds = new Set(
      state.timetableRules
        .filter((rule) => rule.classId === classId && rule.effectiveTo === null)
        .map((rule) => rule.subjectId)
    );
    const coreSubjectIds = state.subjects
      .filter(
        (sub) =>
          (classSubjectIds.size === 0 || classSubjectIds.has(sub.id)) &&
          ["CORE", "MJ", "AEC", "LAB"].includes(sub.slotGroup.toUpperCase())
      )
      .map((sub) => sub.id);
    const usersToInsert: StoredUser[] = [];
    const studentsToInsert: StoredStudent[] = [];

    for (const r of rows) {
      const uid = randomUUID();
      const sid = randomUUID();
      const generatedTempPassword =
        r.initialPassword ?? `Ace#${randomBytes(9).toString("base64url")}9`;
      usersToInsert.push({
        id: uid,
        institutionId: state.institution.id,
        loginIdentifier: r.loginIdentifier.toLowerCase(),
        displayName: r.displayName,
        passwordHash: hashPassword(generatedTempPassword),
        role: "student",
        classId,
        studentId: sid,
        status: "active",
      });
      studentsToInsert.push({
        id: sid,
        userId: uid,
        classId,
        rollNo: r.rollNo,
        studentCode: r.studentCode,
        displayName: r.displayName,
        loginIdentifier: r.loginIdentifier.toLowerCase(),
        enrolledSubjectIds: coreSubjectIds,
        enrollmentStatus: "active",
      });
    }

    const audit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      operation: "roster.import_students",
      targetType: "class",
      targetId: classId,
      summary: `Enrolled ${studentsToInsert.length} new student(s) into ${targetClass.code}`,
      createdAtIso: new Date().toISOString(),
    };

    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "addStudentsBulk"
    );
    if (this.isPostgresEnabled()) {
      const ok = await this.pgStore.persistAddedStudents({
        usersToInsert,
        studentsToInsert,
        effectiveFrom: getInstitutionalDateString(new Date(), institutionTimezone),
        audit,
        institutionId: state.institution.id,
      });
      if (!ok) {
        return {
          ok: false,
          status: 409,
          error: "Conflicting roll number, student code, or login identifier detected",
        };
      }
    } else {
      state.users.push(...usersToInsert);
      state.students.push(...studentsToInsert);
      state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return { ok: true, data: studentsToInsert };
  }

  async updateStudentEnrollment(
    actor: PublicUser,
    input: {
      classId: string;
      studentId: string;
      displayName?: string;
      rollNo?: number;
      enrollmentStatus?: "active" | "inactive";
    }
  ): Promise<ServiceResult<StoredStudent>> {
    const state = await this.loadClassState(input.classId, {
      includeHistory: false,
      institutionId: actor.institutionId,
    });
    const targetClass = state ? this.findClassroom(state, input.classId) : undefined;
    if (!state || !targetClass || targetClass.institutionId !== actor.institutionId) {
      return { ok: false, status: 404, error: "Class not found" };
    }
    if (
      !canManageClassTimetable({
        actorRole: actor.role,
        actorUserId: actor.id,
        classTeacherUserId: targetClass.classTeacherUserId,
      })
    ) {
      return {
        ok: false,
        status: 403,
        error: "Only the assigned Class teacher or Admin can edit student roster entries",
      };
    }

    const stu = state.students.find(
      (s) => s.id === input.studentId && s.classId === targetClass.id
    );
    if (!stu) {
      return { ok: false, status: 404, error: "Student not found" };
    }

    const targetStatus = input.enrollmentStatus ?? stu.enrollmentStatus;
    const targetRoll = input.rollNo ?? stu.rollNo;
    if (targetStatus === "active") {
      const conflict = state.students.find(
        (other) =>
          other.id !== stu.id &&
          other.classId === stu.classId &&
          other.enrollmentStatus === "active" &&
          other.rollNo === targetRoll
      );
      if (conflict) {
        return {
          ok: false,
          status: 409,
          error: `Roll number ${targetRoll} is already used by ${conflict.displayName}`,
        };
      }
    }

    const prevSummary = `Roll ${stu.rollNo} (${stu.enrollmentStatus})`;
    if (input.displayName) stu.displayName = input.displayName.trim();
    if (input.rollNo !== undefined) stu.rollNo = input.rollNo;
    if (input.enrollmentStatus) stu.enrollmentStatus = input.enrollmentStatus;

    const user = state.users.find((u) => u.id === stu.userId);
    if (user) {
      user.displayName = stu.displayName;
      user.status = stu.enrollmentStatus === "inactive" ? "disabled" : "active";
    }

    const audit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      operation: "roster.update_student",
      targetType: "student",
      targetId: stu.id,
      summary: `Updated ${stu.displayName} (${prevSummary} → Roll ${stu.rollNo}, ${stu.enrollmentStatus})`,
      createdAtIso: new Date().toISOString(),
    };

    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "updateStudentEnrollment"
    );
    if (this.isPostgresEnabled()) {
      const ok = await this.pgStore.persistStudentUpdate({
        student: stu,
        audit,
        institutionId: state.institution.id,
        effectiveToDate: getInstitutionalDateString(
          new Date(),
          institutionTimezone
        ),
      });
      if (!ok) {
        return {
          ok: false,
          status: 409,
          error: `Roll number ${targetRoll} is already used in this class`,
        };
      }
    } else {
      if (stu.enrollmentStatus === "inactive" && state.authSessions) {
        const nowIso = new Date().toISOString();
        for (const s of state.authSessions) {
          if (s.userId === stu.userId && s.revokedAtIso === null) {
            s.revokedAtIso = nowIso;
            s.revokeReason = "account_disabled";
          }
        }
      }
      state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return { ok: true, data: stu };
  }

  async getStudentPortalData(
    actor: PublicUser,
    referenceNow?: Date
  ): Promise<ServiceResult<unknown>> {
    if (actor.role !== "student" || !actor.studentId) {
      return { ok: false, status: 403, error: "Student account required" };
    }
    const state = this.isPostgresEnabled()
      ? await this.pgStore.loadStudentPortalSlice(actor.studentId, {
          includeCorrections: true,
        })
      : this.jsonStore.load();
    const stu = state?.students.find((s) => s.id === actor.studentId);
    if (!state || !stu) {
      return { ok: false, status: 404, error: "Student profile not found" };
    }

    const stuClassroom =
      this.findClassroom(state, stu.classId) ?? state.classroom;
    const userNameById = new Map(state.users.map((u) => [u.id, u.displayName]));
    const subjectById = new Map(state.subjects.map((s) => [s.id, s]));

    const finalizedRecords = state.sessions
      .filter((s) => isSessionOfficiallyCounted(s) && Boolean(s.records[stu.id]))
      .map((s) => ({
        sessionId: s.id,
        recordId: s.records[stu.id].recordId,
        academicDate: s.academicDate,
        periodSeq: s.periodSeq,
        subjectId: s.subjectId,
        subjectCode: subjectById.get(s.subjectId)?.code ?? s.subjectId,
        subjectName: subjectById.get(s.subjectId)?.name ?? s.subjectId,
        shortLabel: subjectById.get(s.subjectId)?.shortLabel ?? null,
        teacherName: userNameById.get(s.teacherUserId) ?? "Faculty",
        status: s.records[stu.id].status,
        source: s.records[stu.id].source,
      }))
      .sort(
        (a, b) =>
          b.academicDate.localeCompare(a.academicDate) || b.periodSeq - a.periodSeq
      );

    const overall = computeAttendanceSummary(finalizedRecords);
    const trendOverall = computeCumulativeAttendanceTrend(finalizedRecords);
    const enrolledSet = new Set(stu.enrolledSubjectIds);
    const classRuleSubjectIds = new Set(
      state.timetableRules
        .filter((r) => r.classId === stuClassroom.id)
        .map((r) => r.subjectId)
    );
    const mySubjects =
      enrolledSet.size > 0
        ? state.subjects.filter((sub) => enrolledSet.has(sub.id))
        : state.subjects.filter(
            (sub) => classRuleSubjectIds.size === 0 || classRuleSubjectIds.has(sub.id)
          );

    const bySubject = mySubjects.map((sub) => {
      const subRecs = finalizedRecords.filter((r) => r.subjectId === sub.id);
      return {
        subjectId: sub.id,
        code: sub.code,
        name: sub.name,
        shortLabel: sub.shortLabel ?? null,
        summary: computeAttendanceSummary(subRecs),
        trend: computeCumulativeAttendanceTrend(subRecs),
      };
    });

    const now = referenceNow ?? new Date();
    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "getStudentPortalData"
    );
    const todayDate = getInstitutionalDateString(now, institutionTimezone);
    const policy = this.resolveAttendancePolicy(state);
    const todaySchedule = resolveScheduleForDate({
      rules: state.timetableRules,
      exceptions: state.calendarExceptions,
      academicDate: todayDate,
      classId: stuClassroom.id,
      enrolledSubjectIds: enrolledSet.size > 0 ? enrolledSet : undefined,
    });

    const todayPeriods = todaySchedule.periods.map((p) => {
      const sess = state.sessions.find(
        (s) =>
          s.classId === stuClassroom.id &&
          s.academicDate === todayDate &&
          s.periodSeq === p.periodSeq &&
          s.subjectId === p.subjectId &&
          isSessionOfficiallyCounted(s)
      );
      const sub = subjectById.get(p.subjectId);
      const assignedNames =
        (sub?.assignedTeacherUserIds ?? [p.teacherUserId])
          .map((id) => userNameById.get(id))
          .filter(Boolean)
          .join(" & ") || "Faculty";
      const status: AcademicStatus | "cancelled" = p.cancelled
        ? "cancelled"
        : sess?.records[stu.id]?.status ?? "pending";
      return {
        ...p,
        subjectCode: sub?.code ?? p.subjectId,
        subjectName: sub?.name ?? p.subjectId,
        shortLabel: sub?.shortLabel ?? null,
        teacherName: sess
          ? userNameById.get(sess.teacherUserId) ?? assignedNames
          : assignedNames,
        status,
        sessionId: sess?.id ?? null,
      };
    });

    const myCorrections = state.corrections
      .filter((c) => c.studentId === stu.id)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
      .map((c) => ({
        ...c,
        subjectCode: subjectById.get(c.subjectId)?.code ?? c.subjectId,
        subjectName: subjectById.get(c.subjectId)?.name ?? c.subjectId,
        shortLabel: subjectById.get(c.subjectId)?.shortLabel ?? null,
      }));

    const academicContext = resolveStudentAcademicContext(stuClassroom);

    return {
      ok: true,
      data: {
        todayDate,
        todayKolkata: todayDate,
        institutionTimezone,
        serverNowIso: now.toISOString(),
        attendancePolicy: policy,
        student: stu,
        institution: {
          id: state.institution.id,
          name: state.institution.name,
          shortName: resolveInstitutionShortName({
            name: state.institution.name,
            shortName: state.institution.shortName,
          }),
          timezone: institutionTimezone,
          studentIdentifierLabel:
            state.institution.config?.studentIdentifierLabel ?? "Student ID",
        },
        classroom: {
          ...stuClassroom,
          classCode: academicContext.classCode,
          programmeLabel: academicContext.programmeLabel,
          semesterLabel: academicContext.semesterLabel,
          batchLabel: academicContext.batchLabel,
        },
        overall,
        trendOverall,
        bySubject,
        todayHoliday: todaySchedule.isHoliday,
        todayHolidayReason: todaySchedule.holidayReason,
        todayPeriods,
        recentRecords: finalizedRecords.slice(0, 20),
        corrections: myCorrections,
        weeklyRules: state.timetableRules
          .filter(
            (r) =>
              r.classId === stuClassroom.id &&
              r.effectiveTo === null &&
              (enrolledSet.size === 0 || enrolledSet.has(r.subjectId))
          )
          .map((r) => {
            const sub = subjectById.get(r.subjectId);
            const names =
              (sub?.assignedTeacherUserIds ?? [r.teacherUserId])
                .map((id) => userNameById.get(id))
                .filter(Boolean)
                .join(" & ") || "Faculty";
            return {
              ...r,
              subjectCode: sub?.code ?? r.subjectId,
              subjectName: sub?.name ?? r.subjectId,
              shortLabel: sub?.shortLabel ?? null,
              teacherName: names,
            };
          }),
      },
    };
  }

  async getStudentMonthCalendar(
    actor: PublicUser,
    monthParam?: string,
    referenceNow?: Date
  ): Promise<ServiceResult<unknown>> {
    if (actor.role !== "student" || !actor.studentId) {
      return { ok: false, status: 403, error: "Student account required" };
    }
    const now = referenceNow ?? new Date();
    let explicitRange: { from: string; to: string } | undefined;
    if (monthParam !== undefined) {
      if (!/^\d{4}-\d{2}$/.test(monthParam)) {
        return { ok: false, status: 400, error: "Invalid calendar month (expected YYYY-MM)" };
      }
      const [yChk, mChk] = monthParam.split("-").map(Number);
      if (yChk < 2000 || yChk > 2100 || mChk < 1 || mChk > 12) {
        return { ok: false, status: 400, error: "Calendar month out of valid range" };
      }
      const daysInParamMonth = new Date(Date.UTC(yChk, mChk, 0)).getUTCDate();
      explicitRange = {
        from: `${monthParam}-01`,
        to: `${monthParam}-${String(daysInParamMonth).padStart(2, "0")}`,
      };
    }

    const state = this.isPostgresEnabled()
      ? await this.pgStore.loadStudentPortalSlice(
          actor.studentId,
          explicitRange
            ? { dateRange: explicitRange }
            : { resolveCurrentMonthFromNow: now }
        )
      : this.jsonStore.load();
    const stu = state?.students.find((s) => s.id === actor.studentId);
    if (!state || !stu) {
      return { ok: false, status: 404, error: "Student profile not found" };
    }

    const institutionTimezone = this.requireInstitutionTimeZone(
      state,
      "getStudentMonthCalendar"
    );
    const todayDate = getInstitutionalDateString(now, institutionTimezone);
    const month = monthParam ?? todayDate.slice(0, 7);
    const [year, mon] = month.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();

    const stuClassroom =
      this.findClassroom(state, stu.classId) ?? state.classroom;
    const subjectById = new Map(state.subjects.map((s) => [s.id, s]));
    const userNameById = new Map(state.users.map((u) => [u.id, u.displayName]));

    const enrolledSet = new Set(stu.enrolledSubjectIds);
    const days = Array.from({ length: daysInMonth }, (_, i) => {
      const dayNum = i + 1;
      const academicDate = `${month}-${String(dayNum).padStart(2, "0")}`;
      const resolved = resolveScheduleForDate({
        rules: state.timetableRules,
        exceptions: state.calendarExceptions,
        academicDate,
        classId: stuClassroom.id,
        enrolledSubjectIds: enrolledSet.size > 0 ? enrolledSet : undefined,
      });

      const periods = resolved.periods.map((p) => {
        const sess = state.sessions.find(
          (s) =>
            s.classId === stuClassroom.id &&
            s.academicDate === academicDate &&
            s.periodSeq === p.periodSeq &&
            s.subjectId === p.subjectId &&
            isSessionOfficiallyCounted(s)
        );
        const rec = sess?.records[stu.id];
        const status: AcademicStatus = rec?.status ?? "pending";
        const sub = subjectById.get(p.subjectId);
        return {
          periodSeq: p.periodSeq,
          slotLabel: p.slotLabel,
          subjectId: p.subjectId,
          subjectCode: sub?.code ?? p.subjectId,
          subjectName: sub?.name ?? p.subjectId,
          shortLabel: sub?.shortLabel ?? null,
          teacherName:
            userNameById.get(sess?.teacherUserId ?? p.teacherUserId) ?? "Faculty",
          startLocalTime: p.startLocalTime,
          endLocalTime: p.endLocalTime,
          cancelled: p.cancelled,
          cancellationReason: p.cancellationReason,
          status,
          sessionId: sess?.id ?? null,
        };
      });

      const kind = classifyCalendarDay({
        academicDate,
        todayDate,
        isHoliday: resolved.isHoliday,
        periods,
      });

      return {
        academicDate,
        dayOfWeek: resolved.dayOfWeek,
        kind,
        holidayReason: resolved.holidayReason,
        periods,
      };
    });

    return {
      ok: true,
      data: {
        month,
        todayDate,
        todayKolkata: todayDate,
        institutionTimezone,
        days,
      },
    };
  }

  async submitCorrectionRequest(
    actor: PublicUser,
    input: { sessionId: string; reason: string }
  ): Promise<ServiceResult<StoredCorrectionRequest>> {
    if (actor.role !== "student" || !actor.studentId) {
      return { ok: false, status: 403, error: "Only students can submit correction requests" };
    }
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 4) {
      return {
        ok: false,
        status: 400,
        error: "Please explain the correction reason (at least 4 characters)",
      };
    }

    const state = await this.loadSessionState(input.sessionId, {
      includeCorrectionsForStudentId: actor.studentId,
    });
    const stu = state?.students.find((s) => s.id === actor.studentId);
    if (!state || !stu) {
      return { ok: false, status: 404, error: "Student profile not found" };
    }
    const session = state.sessions.find((s) => s.id === input.sessionId);
    if (!session || !isSessionOfficiallyCounted(session)) {
      return {
        ok: false,
        status: 404,
        error: "Finalized attendance session not found",
      };
    }
    const rec = session.records[stu.id];
    if (!rec) {
      return {
        ok: false,
        status: 403,
        error: "You do not have a record in this session",
      };
    }

    const duplicatePending = state.corrections.find(
      (c) =>
        c.recordId === rec.recordId &&
        c.studentId === stu.id &&
        c.status === "pending"
    );
    if (duplicatePending) {
      return {
        ok: false,
        status: 409,
        error: "A pending correction request already exists for this period",
      };
    }

    const nowIso = new Date().toISOString();
    const created: StoredCorrectionRequest = {
      id: randomUUID(),
      sessionId: session.id,
      recordId: rec.recordId,
      studentId: stu.id,
      studentName: stu.displayName,
      rollNo: stu.rollNo,
      academicDate: session.academicDate,
      periodSeq: session.periodSeq,
      subjectId: session.subjectId,
      currentStatus: rec.status,
      reason: cleanReason,
      status: "pending",
      resolutionNote: null,
      resolvedByUserId: null,
      resolvedByName: null,
      resolvedAtIso: null,
      createdAtIso: nowIso,
    };

    const audit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      operation: "correction.submit",
      targetType: "correction",
      targetId: created.id,
      summary: `Roll #${stu.rollNo} requested review for ${session.academicDate} P${session.periodSeq}: "${cleanReason}"`,
      createdAtIso: nowIso,
    };

    if (this.isPostgresEnabled()) {
      const ok = await this.pgStore.persistCorrectionRequest({
        correction: created,
        audit,
        institutionId: state.institution.id,
      });
      if (!ok) {
        return {
          ok: false,
          status: 409,
          error: "A pending correction request already exists for this period",
        };
      }
    } else {
      state.corrections.unshift(created);
      state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return { ok: true, data: created };
  }

  async resolveCorrection(
    actor: PublicUser,
    input: {
      correctionId: string;
      decision: "approved" | "rejected";
      newStatus?: AcademicStatus;
      resolutionNote: string;
    }
  ): Promise<ServiceResult<StoredCorrectionRequest>> {
    const state = this.isPostgresEnabled()
      ? await this.pgStore.loadCorrectionResolutionSlice(input.correctionId)
      : this.jsonStore.load();
    const corr = state?.corrections.find((c) => c.id === input.correctionId);
    if (!state || !corr) {
      return { ok: false, status: 404, error: "Correction request not found" };
    }
    if (corr.status !== "pending") {
      return { ok: false, status: 409, error: "Correction request already resolved" };
    }

    const session = state.sessions.find((s) => s.id === corr.sessionId);
    if (!session) {
      return { ok: false, status: 404, error: "Associated session not found" };
    }
    const corrSub = state.subjects.find((sub) => sub.id === session.subjectId);
    const corrClass =
      this.findClassroom(state, session.classId) ?? state.classroom;
    if (corrClass.institutionId !== actor.institutionId) {
      return {
        ok: false,
        status: 403,
        error: "Only the period teacher, assigned Class teacher, or Admin can resolve this request",
      };
    }
    if (
      !canResolveCorrection({
        actorRole: actor.role,
        actorUserId: actor.id,
        sessionTeacherUserId: session.teacherUserId,
        classTeacherUserId: corrClass.classTeacherUserId,
        subjectAssignedTeacherIds: corrSub?.assignedTeacherUserIds,
      })
    ) {
      return {
        ok: false,
        status: 403,
        error: "Only the period teacher, assigned Class teacher, or Admin can resolve this request",
      };
    }

    const nowIso = new Date().toISOString();
    const note = input.resolutionNote.trim() || (input.decision === "approved" ? "Approved" : "Rejected");
    corr.status = input.decision;
    corr.resolutionNote = note;
    corr.resolvedByUserId = actor.id;
    corr.resolvedByName = actor.displayName;
    corr.resolvedAtIso = nowIso;

    let amendmentPayload:
      | {
          sessionId: string;
          newStatus: AcademicStatus;
          reviewerUserId: string;
          expectedRecordRevision: number;
          expectedSessionVersion: number;
          newRecordRevision: number;
          newSessionVersion: number;
          revision: StoredRevision;
        }
      | undefined;

    if (
      input.decision === "approved" &&
      input.newStatus &&
      input.newStatus !== "pending"
    ) {
      const rec = session.records[corr.studentId];
      if (rec && rec.status !== input.newStatus) {
        const prev = rec.status;
        const expectedRecordRevision = rec.revision;
        const expectedSessionVersion = session.version;
        rec.status = input.newStatus;
        rec.source = "amendment";
        rec.reviewerUserId = actor.id;
        rec.revision += 1;
        rec.updatedAtIso = nowIso;
        session.version += 1;

        const revision: StoredRevision = {
          id: randomUUID(),
          sessionId: session.id,
          recordId: rec.recordId,
          studentId: corr.studentId,
          academicDate: session.academicDate,
          periodSeq: session.periodSeq,
          subjectId: session.subjectId,
          previousStatus: prev,
          newStatus: input.newStatus,
          actorUserId: actor.id,
          actorName: actor.displayName,
          actorRole: actor.role,
          reason: `Correction approved: ${note}`,
          version: rec.revision,
          createdAtIso: nowIso,
        };
        if (!this.isPostgresEnabled()) {
          state.revisions.unshift(revision);
        }
        amendmentPayload = {
          sessionId: session.id,
          newStatus: input.newStatus,
          reviewerUserId: actor.id,
          expectedRecordRevision,
          expectedSessionVersion,
          newRecordRevision: rec.revision,
          newSessionVersion: session.version,
          revision,
        };
      }
    }

    const audit: StoredAuditEvent = {
      id: randomUUID(),
      actorUserId: actor.id,
      actorName: actor.displayName,
      actorRole: actor.role,
      operation: `correction.${input.decision}`,
      targetType: "correction",
      targetId: corr.id,
      summary: `${input.decision.toUpperCase()} Roll #${corr.rollNo} (${corr.academicDate} P${corr.periodSeq})${amendmentPayload ? ` → ${amendmentPayload.newStatus}` : ""}: "${note}"`,
      createdAtIso: nowIso,
    };

    if (this.isPostgresEnabled()) {
      const ok = await this.pgStore.persistCorrectionResolution({
        correction: corr,
        amendment: amendmentPayload,
        audit,
        institutionId: state.institution.id,
      });
      if (!ok) {
        return {
          ok: false,
          status: 409,
          error: "Correction request was already resolved or modified concurrently",
        };
      }
    } else {
      state.auditEvents.unshift(audit);
      this.saveJsonIfDev(state);
    }

    return { ok: true, data: corr };
  }
}

declare global {
  // Legacy singleton slots kept only so pre-fix HMR instances are cleared cleanly.
  var __attendanceService: AttendanceService | undefined;
  var __attendanceServiceVersion: string | undefined;
}

/**
 * Always instantiates a fresh AttendanceService so Next.js HMR updates take effect
 * immediately on updated methods while preserving dev JSON state in JsonWorkspaceStore.
 * In PostgreSQL mode, queries always hit the database directly with zero global state cache.
 */
export function getAttendanceService(): AttendanceService {
  if (globalThis.__attendanceService !== undefined) {
    delete globalThis.__attendanceService;
    delete globalThis.__attendanceServiceVersion;
  }
  return new AttendanceService();
}

