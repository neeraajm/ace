// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "@/features/auth/server/crypto";
import type { TimetableRuleInput } from "@/features/timetable/schedule-resolver";
import type {
  AttendanceWorkspaceState,
  StoredClassroom,
  StoredStudent,
  StoredSubject,
  StoredUser,
} from "@/server/types";
import {
  type InstitutionDataset,
  type ValidatedDatasetSummary,
  validateInstitutionDataset,
} from "./institution-dataset-schema";

export interface GeneratedCredentialRecord {
  loginIdentifier: string;
  displayName: string;
  role: StoredUser["role"];
  classCode: string | null;
  temporaryPassword: string;
}

export interface LoadDatasetOptions {
  /**
   * Used ONLY for explicitly synthetic demo datasets when fixtures do not carry
   * per-user hashes/passwords. Never set in institutional onboarding paths.
   */
  demoDefaultPassword?: string;
  /**
   * Generates strong cryptographically random temporary passwords for users
   * lacking `passwordHash` and `initialPassword`.
   */
  generateMissingPasswords?: boolean;
}

export interface LoadedWorkspaceDataset {
  state: AttendanceWorkspaceState;
  summary: ValidatedDatasetSummary;
  generatedCredentials: GeneratedCredentialRecord[];
}

function deterministicUuid(namespace: string, key: string): string {
  const hash = createHash("sha256").update(`${namespace}:${key}`).digest();
  const buf = Buffer.from(hash.subarray(0, 16));
  buf[6] = (buf[6] & 0x0f) | 0x40;
  buf[8] = (buf[8] & 0x3f) | 0x80;
  const hex = buf.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function generateTempPassword(): string {
  const random = randomBytes(9).toString("base64url");
  return `Ace#${random}9`;
}

export function loadWorkspaceFromDatasetJson(
  rawDataset: unknown,
  options: LoadDatasetOptions = {}
): LoadedWorkspaceDataset {
  const isDemoPasswordAllowed = Boolean(options.demoDefaultPassword);
  const validation = validateInstitutionDataset(rawDataset, {
    allowDemoDefaultPassword: isDemoPasswordAllowed,
    allowGeneratedTempPasswords: Boolean(options.generateMissingPasswords),
  });

  if (!validation.ok) {
    throw new Error(
      `Invalid institutional dataset (${validation.errors.length} error${validation.errors.length === 1 ? "" : "s"}):\n- ${validation.errors.join("\n- ")}`
    );
  }

  const dataset: InstitutionDataset = validation.data;
  const institutionId =
    dataset.institution.id ??
    deterministicUuid(
      "ace:institution",
      dataset.institution.code ?? dataset.institution.name
    );

  const demoHash = options.demoDefaultPassword
    ? hashPassword(options.demoDefaultPassword)
    : null;
  const generatedCredentials: GeneratedCredentialRecord[] = [];

  const resolveUserHash = (
    item: { initialPassword?: string; passwordHash?: string },
    meta: {
      loginIdentifier: string;
      displayName: string;
      role: StoredUser["role"];
      classCode: string | null;
    }
  ): string => {
    if (item.passwordHash) return item.passwordHash;
    if (item.initialPassword) return hashPassword(item.initialPassword);
    if (demoHash) return demoHash;
    if (options.generateMissingPasswords) {
      const temporaryPassword = generateTempPassword();
      generatedCredentials.push({
        loginIdentifier: meta.loginIdentifier,
        displayName: meta.displayName,
        role: meta.role,
        classCode: meta.classCode,
        temporaryPassword,
      });
      return hashPassword(temporaryPassword);
    }
    throw new Error(
      `Missing credentials for account "${meta.loginIdentifier}". Provide initialPassword, passwordHash, or enable temporary password generation.`
    );
  };

  const classIdByCode = new Map<string, string>();
  const preliminaryClasses: Array<
    Omit<StoredClassroom, "classTeacherUserId"> & {
      classTeacherLoginIdentifier: string | null;
    }
  > = dataset.classes.map((cls) => {
    const id = cls.id ?? deterministicUuid("ace:class", cls.code);
    classIdByCode.set(cls.code.toLowerCase(), id);
    return {
      id,
      institutionId,
      code: cls.code,
      displayCode: cls.displayCode ?? null,
      name: cls.name,
      department: cls.department ?? null,
      program: cls.program ?? null,
      semesterLabel: cls.semesterLabel ?? null,
      batchLabel: cls.batchLabel ?? null,
      classTeacherLoginIdentifier: cls.classTeacherLoginIdentifier ?? null,
    };
  });

  const userByLogin = new Map<string, StoredUser>();
  const users: StoredUser[] = [];

  for (const member of dataset.staff) {
    const id = member.id ?? deterministicUuid("ace:user", member.loginIdentifier);
    const classId = member.classCode
      ? (classIdByCode.get(member.classCode.toLowerCase()) ?? null)
      : null;
    const passwordHash = resolveUserHash(member, {
      loginIdentifier: member.loginIdentifier,
      displayName: member.displayName,
      role: member.role,
      classCode: member.classCode ?? null,
    });
    const storedUser: StoredUser = {
      id,
      institutionId,
      loginIdentifier: member.loginIdentifier,
      displayName: member.displayName,
      passwordHash,
      role: member.role,
      classId,
      studentId: null,
      status: "active",
    };
    users.push(storedUser);
    userByLogin.set(member.loginIdentifier.toLowerCase(), storedUser);
  }

  const classrooms: StoredClassroom[] = preliminaryClasses.map((cls) => ({
    id: cls.id,
    institutionId: cls.institutionId,
    code: cls.code,
    displayCode: cls.displayCode,
    name: cls.name,
    department: cls.department,
    program: cls.program,
    semesterLabel: cls.semesterLabel,
    batchLabel: cls.batchLabel,
    classTeacherUserId: cls.classTeacherLoginIdentifier
      ? (userByLogin.get(cls.classTeacherLoginIdentifier.toLowerCase())?.id ??
        null)
      : null,
  }));

  const subjectByCode = new Map<string, StoredSubject>();
  const subjects: StoredSubject[] = dataset.subjects.map((sub) => {
    const id = sub.id ?? deterministicUuid("ace:subject", sub.code);
    const assignedTeacherUserIds = sub.teacherLoginIdentifiers
      .map((login) => userByLogin.get(login.toLowerCase())?.id)
      .filter((v): v is string => Boolean(v));
    const stored: StoredSubject = {
      id,
      code: sub.code,
      name: sub.name,
      shortLabel: sub.shortLabel ?? null,
      slotGroup: sub.slotGroup,
      assignedTeacherUserIds,
    };
    subjectByCode.set(sub.code.toLowerCase(), stored);
    return stored;
  });

  const timetableRules: TimetableRuleInput[] = dataset.timetableRules.map(
    (rule, index) => {
      const classId = classIdByCode.get(rule.classCode.toLowerCase())!;
      const subjectId = subjectByCode.get(rule.subjectCode.toLowerCase())!.id;
      const teacherUserId = userByLogin.get(
        rule.teacherLoginIdentifier.toLowerCase()
      )!.id;
      return {
        id:
          rule.id ??
          deterministicUuid(
            "ace:rule",
            `${rule.classCode}:${rule.version}:${rule.dayOfWeek}:${rule.periodSeq}:${rule.subjectCode}:${index}`
          ),
        classId,
        dayOfWeek: rule.dayOfWeek,
        periodSeq: rule.periodSeq,
        slotLabel: rule.slotLabel,
        subjectId,
        teacherUserId,
        startLocalTime: rule.startLocalTime,
        endLocalTime: rule.endLocalTime,
        effectiveFrom: rule.effectiveFrom,
        effectiveTo: rule.effectiveTo ?? null,
        version: rule.version,
      };
    }
  );

  const students: StoredStudent[] = dataset.students.map((stu) => {
    const classId = classIdByCode.get(stu.classCode.toLowerCase())!;
    const studentId =
      stu.id ?? deterministicUuid("ace:student", `${stu.classCode}:${stu.studentCode}`);
    const userId =
      stu.userId ?? deterministicUuid("ace:user", stu.loginIdentifier);
    const passwordHash = resolveUserHash(stu, {
      loginIdentifier: stu.loginIdentifier,
      displayName: stu.displayName,
      role: "student",
      classCode: stu.classCode,
    });
    const enrolledSubjectIds = stu.enrolledSubjectCodes
      .map((code) => subjectByCode.get(code.toLowerCase())?.id)
      .filter((v): v is string => Boolean(v));

    users.push({
      id: userId,
      institutionId,
      loginIdentifier: stu.loginIdentifier,
      displayName: stu.displayName,
      passwordHash,
      role: "student",
      classId,
      studentId,
      status: stu.enrollmentStatus === "active" ? "active" : "disabled",
    });

    return {
      id: studentId,
      userId,
      classId,
      rollNo: stu.rollNo,
      studentCode: stu.studentCode,
      displayName: stu.displayName,
      loginIdentifier: stu.loginIdentifier,
      enrolledSubjectIds,
      enrollmentStatus: stu.enrollmentStatus,
    };
  });

  const calendarExceptions = dataset.calendarExceptions.map((ex, idx) => ({
    id: ex.id ?? deterministicUuid("ace:exception", `${ex.academicDate}:${idx}`),
    classId: ex.classCode
      ? (classIdByCode.get(ex.classCode.toLowerCase()) ?? null)
      : null,
    academicDate: ex.academicDate,
    type: ex.type,
    targetPeriodSeq: ex.targetPeriodSeq ?? null,
    reason: ex.reason,
    confirmed: ex.confirmed,
    payload: ex.payload ?? {},
  }));

  const state: AttendanceWorkspaceState = {
    storeVersion: "ace-workspace-v1",
    institution: {
      id: institutionId,
      code: dataset.institution.code ?? null,
      name: dataset.institution.name,
      shortName: dataset.institution.shortName ?? null,
      timezone: dataset.institution.timezone,
      activePolicyVersion: dataset.institution.activePolicyVersion,
      config: dataset.institution.config ?? {
        requiredAttendancePercent: 75,
        warningMarginPercent: 5,
        studentIdentifierLabel: "Student ID",
      },
    },
    classroom: classrooms[0],
    classrooms,
    users,
    students,
    subjects,
    timetableRules,
    calendarExceptions,
    sessions: [],
    revisions: [],
    corrections: [],
    auditEvents: [],
  };

  return {
    state,
    summary: validation.summary,
    generatedCredentials,
  };
}
