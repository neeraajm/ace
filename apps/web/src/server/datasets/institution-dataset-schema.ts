// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { validatePasswordStrength } from "@/features/auth/password-policy";
import { isValidIanaTimeZone } from "@/lib/time/institutional-time";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const InstitutionConfigSchema = z.strictObject({
  requiredAttendancePercent: z.number().min(1).max(100).default(75),
  warningMarginPercent: z.number().min(0).max(50).default(5),
  studentIdentifierLabel: z.string().trim().min(2).max(40).default("Student ID"),
  academicYearLabel: z.string().trim().min(2).max(40).optional(),
});

export const InstitutionMetadataSchema = z.strictObject({
  id: z.string().trim().regex(UUID_RE, "institution.id must be a UUID").optional(),
  code: z.string().trim().min(1).max(32).optional(),
  name: z.string().trim().min(2).max(160),
  shortName: z.string().trim().min(1).max(32).optional(),
  timezone: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .refine(
      isValidIanaTimeZone,
      "Invalid IANA timezone identifier (expected e.g. 'Asia/Kolkata', 'Pacific/Honolulu', or 'UTC')"
    ),
  activePolicyVersion: z.number().int().min(1).default(1),
  config: InstitutionConfigSchema.optional(),
});

export const ClassDefinitionSchema = z.strictObject({
  id: z.string().trim().regex(UUID_RE, "classes[].id must be a UUID").optional(),
  code: z.string().trim().min(2).max(64),
  displayCode: z.string().trim().min(1).max(32).optional(),
  name: z.string().trim().min(2).max(160),
  department: z.string().trim().min(2).max(120).optional(),
  program: z.string().trim().min(2).max(120).optional(),
  semesterLabel: z.string().trim().min(1).max(64).optional(),
  batchLabel: z.string().trim().min(1).max(64).optional(),
  classTeacherLoginIdentifier: z.string().trim().min(2).max(120).optional().nullable(),
});

export const StaffMemberSchema = z.strictObject({
  id: z.string().trim().regex(UUID_RE, "staff[].id must be a UUID").optional(),
  loginIdentifier: z.string().trim().min(2).max(120),
  displayName: z.string().trim().min(2).max(120),
  role: z.enum(["admin", "class_teacher", "teacher", "substitute"]),
  classCode: z.string().trim().min(2).max(64).optional().nullable(),
  initialPassword: z.string().min(8).max(128).optional(),
  passwordHash: z.string().trim().min(16).optional(),
});

export const SubjectDefinitionSchema = z.strictObject({
  id: z.string().trim().regex(UUID_RE, "subjects[].id must be a UUID").optional(),
  code: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(160),
  shortLabel: z.string().trim().min(1).max(40).optional(),
  slotGroup: z.string().trim().min(1).max(40).default("CORE"),
  teacherLoginIdentifiers: z.array(z.string().trim().min(2).max(120)).min(1).max(100),
});

export const TimetableRuleDefinitionSchema = z
  .strictObject({
    id: z.string().trim().regex(UUID_RE, "timetableRules[].id must be a UUID").optional(),
    classCode: z.string().trim().min(2).max(64),
    dayOfWeek: z.number().int().min(1).max(7),
    periodSeq: z.number().int().min(1).max(16),
    slotLabel: z.string().trim().max(40).default(""),
    subjectCode: z.string().trim().min(2).max(64),
    teacherLoginIdentifier: z.string().trim().min(2).max(120),
    startLocalTime: z.string().regex(LOCAL_TIME_RE, "Expected HH:mm time"),
    endLocalTime: z.string().regex(LOCAL_TIME_RE, "Expected HH:mm time"),
    effectiveFrom: z.string().regex(ISO_DATE_RE, "Expected YYYY-MM-DD"),
    effectiveTo: z
      .string()
      .regex(ISO_DATE_RE, "Expected YYYY-MM-DD")
      .nullable()
      .optional(),
    version: z.number().int().min(1).default(1),
  })
  .refine((r) => r.endLocalTime > r.startLocalTime, {
    error: "timetableRules[].endLocalTime must be strictly after startLocalTime",
  });

export const StudentRosterEntrySchema = z.strictObject({
  id: z.string().trim().regex(UUID_RE, "students[].id must be a UUID").optional(),
  userId: z
    .string()
    .trim()
    .regex(UUID_RE, "students[].userId must be a UUID")
    .optional(),
  classCode: z.string().trim().min(2).max(64),
  rollNo: z.number().int().min(1).max(9999),
  studentCode: z.string().trim().min(2).max(80),
  loginIdentifier: z.string().trim().min(2).max(120),
  displayName: z.string().trim().min(2).max(120),
  enrolledSubjectCodes: z.array(z.string().trim().min(2).max(64)).max(100).default([]),
  enrollmentStatus: z.enum(["active", "inactive"]).default("active"),
  initialPassword: z.string().min(8).max(128).optional(),
  passwordHash: z.string().trim().min(16).optional(),
});

export const CalendarExceptionDefinitionSchema = z.strictObject({
  id: z
    .string()
    .trim()
    .regex(UUID_RE, "calendarExceptions[].id must be a UUID")
    .optional(),
  classCode: z.string().trim().min(2).max(64).nullable().optional(),
  academicDate: z.string().regex(ISO_DATE_RE, "Expected YYYY-MM-DD"),
  type: z.enum([
    "holiday",
    "half_day",
    "swap",
    "extra_session",
    "time_shift",
    "cancellation",
  ]),
  targetPeriodSeq: z.number().int().min(1).max(16).nullable().optional(),
  reason: z.string().trim().min(2).max(240),
  confirmed: z.boolean().default(true),
  actorLoginIdentifier: z.string().trim().min(2).max(120).optional(),
  payload: z
    .object({
      subjectId: z.string().optional(),
      teacherUserId: z.string().optional(),
      startLocalTime: z.string().regex(LOCAL_TIME_RE).optional(),
      endLocalTime: z.string().regex(LOCAL_TIME_RE).optional(),
      periodSeq: z.number().int().min(1).max(16).optional(),
      slotLabel: z.string().optional(),
    })
    .default({}),
});

export const InstitutionDatasetSchema = z.strictObject({
  schemaVersion: z.literal("ace-institution-v1"),
  institution: InstitutionMetadataSchema,
  classes: z.array(ClassDefinitionSchema).min(1, "At least one class is required").max(500),
  staff: z.array(StaffMemberSchema).min(1, "At least one staff user is required").max(5_000),
  subjects: z.array(SubjectDefinitionSchema).min(1, "At least one subject is required").max(2_000),
  timetableRules: z.array(TimetableRuleDefinitionSchema).max(10_000).default([]),
  students: z.array(StudentRosterEntrySchema).min(1, "At least one student is required").max(25_000),
  calendarExceptions: z.array(CalendarExceptionDefinitionSchema).max(5_000).default([]),
});

export type InstitutionDataset = z.infer<typeof InstitutionDatasetSchema>;

export interface ValidateDatasetOptions {
  /**
   * When false (default for production/institutional onboarding), every staff and student
   * must carry either `passwordHash` or a policy-compliant `initialPassword` unless the
   * caller explicitly elects `allowGeneratedTempPasswords` during CLI import.
   */
  allowDemoDefaultPassword?: boolean;
  allowGeneratedTempPasswords?: boolean;
}

export interface ValidatedDatasetSummary {
  schemaVersion: string;
  institutionName: string;
  institutionCode: string | null;
  timezone: string;
  classCount: number;
  staffCount: number;
  subjectCount: number;
  timetableRuleCount: number;
  studentCount: number;
  activeStudentCount: number;
  calendarExceptionCount: number;
}

export function validateInstitutionDataset(
  input: unknown,
  options: ValidateDatasetOptions = {}
):
  | { ok: true; data: InstitutionDataset; summary: ValidatedDatasetSummary }
  | { ok: false; errors: string[] } {
  const parsed = InstitutionDatasetSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map(
        (issue) => `${issue.path.map(String).join(".") || "dataset"}: ${issue.message}`
      ),
    };
  }

  const data = parsed.data;
  const errors: string[] = [];

  const classByCode = new Map<string, (typeof data.classes)[number]>();
  for (const cls of data.classes) {
    const key = cls.code.toLowerCase();
    if (classByCode.has(key)) {
      errors.push(`Duplicate class code "${cls.code}"`);
    } else {
      classByCode.set(key, cls);
    }
  }

  const allUserLogins = new Set<string>();
  const staffByLogin = new Map<string, (typeof data.staff)[number]>();

  const validateCredentialChoice = (
    entityLabel: string,
    loginIdentifier: string,
    item: { initialPassword?: string; passwordHash?: string }
  ) => {
    if (item.passwordHash) return;
    if (item.initialPassword) {
      const check = validatePasswordStrength(item.initialPassword);
      if (!check.ok) {
        errors.push(`${entityLabel} "${loginIdentifier}": ${check.error}`);
      }
      return;
    }
    if (!options.allowDemoDefaultPassword && !options.allowGeneratedTempPasswords) {
      errors.push(
        `${entityLabel} "${loginIdentifier}" is missing initialPassword or passwordHash.`
      );
    }
  };

  for (const member of data.staff) {
    const key = member.loginIdentifier.toLowerCase();
    if (allUserLogins.has(key)) {
      errors.push(`Duplicate loginIdentifier "${member.loginIdentifier}"`);
    } else {
      allUserLogins.add(key);
      staffByLogin.set(key, member);
    }
    if (member.classCode && !classByCode.has(member.classCode.toLowerCase())) {
      errors.push(
        `Staff "${member.loginIdentifier}" references unknown classCode "${member.classCode}"`
      );
    }
    validateCredentialChoice("Staff", member.loginIdentifier, member);
  }

  for (const cls of data.classes) {
    if (cls.classTeacherLoginIdentifier) {
      const ctKey = cls.classTeacherLoginIdentifier.toLowerCase();
      if (!staffByLogin.has(ctKey)) {
        errors.push(
          `Class "${cls.code}" references unknown classTeacherLoginIdentifier "${cls.classTeacherLoginIdentifier}"`
        );
      }
    }
  }

  const subjectByCode = new Map<string, (typeof data.subjects)[number]>();
  for (const sub of data.subjects) {
    const key = sub.code.toLowerCase();
    if (subjectByCode.has(key)) {
      errors.push(`Duplicate subject code "${sub.code}"`);
    } else {
      subjectByCode.set(key, sub);
    }
    for (const login of sub.teacherLoginIdentifiers) {
      if (!staffByLogin.has(login.toLowerCase())) {
        errors.push(
          `Subject "${sub.code}" references unknown teacher loginIdentifier "${login}"`
        );
      }
    }
  }

  const activeRollPerClass = new Set<string>();
  const studentCodes = new Set<string>();
  for (const stu of data.students) {
    const loginKey = stu.loginIdentifier.toLowerCase();
    if (allUserLogins.has(loginKey)) {
      errors.push(`Duplicate loginIdentifier "${stu.loginIdentifier}"`);
    } else {
      allUserLogins.add(loginKey);
    }

    const codeKey = stu.studentCode.toLowerCase();
    if (studentCodes.has(codeKey)) {
      errors.push(`Duplicate studentCode "${stu.studentCode}"`);
    } else {
      studentCodes.add(codeKey);
    }

    const clsKey = stu.classCode.toLowerCase();
    if (!classByCode.has(clsKey)) {
      errors.push(
        `Student "${stu.loginIdentifier}" references unknown classCode "${stu.classCode}"`
      );
    }

    if (stu.enrollmentStatus === "active") {
      const rollKey = `${clsKey}:${stu.rollNo}`;
      if (activeRollPerClass.has(rollKey)) {
        errors.push(
          `Duplicate active rollNo ${stu.rollNo} in class "${stu.classCode}"`
        );
      } else {
        activeRollPerClass.add(rollKey);
      }
    }

    for (const subCode of stu.enrolledSubjectCodes) {
      if (!subjectByCode.has(subCode.toLowerCase())) {
        errors.push(
          `Student "${stu.loginIdentifier}" references unknown enrolledSubjectCode "${subCode}"`
        );
      }
    }

    validateCredentialChoice("Student", stu.loginIdentifier, stu);
  }

  const ruleKeys = new Set<string>();
  for (const rule of data.timetableRules) {
    if (!classByCode.has(rule.classCode.toLowerCase())) {
      errors.push(`Timetable rule references unknown classCode "${rule.classCode}"`);
    }
    if (!subjectByCode.has(rule.subjectCode.toLowerCase())) {
      errors.push(
        `Timetable rule references unknown subjectCode "${rule.subjectCode}"`
      );
    }
    if (!staffByLogin.has(rule.teacherLoginIdentifier.toLowerCase())) {
      errors.push(
        `Timetable rule references unknown teacherLoginIdentifier "${rule.teacherLoginIdentifier}"`
      );
    }
    if (rule.effectiveTo && rule.effectiveTo < rule.effectiveFrom) {
      errors.push(
        `Timetable rule (${rule.classCode} day ${rule.dayOfWeek} P${rule.periodSeq}) has effectiveTo earlier than effectiveFrom`
      );
    }
    const rk = `${rule.classCode.toLowerCase()}:${rule.version}:${rule.dayOfWeek}:${rule.periodSeq}:${rule.subjectCode.toLowerCase()}`;
    if (ruleKeys.has(rk)) {
      errors.push(
        `Duplicate timetable rule for class "${rule.classCode}" version ${rule.version} day ${rule.dayOfWeek} P${rule.periodSeq} subject "${rule.subjectCode}"`
      );
    } else {
      ruleKeys.add(rk);
    }
  }

  for (const ex of data.calendarExceptions) {
    if (ex.classCode && !classByCode.has(ex.classCode.toLowerCase())) {
      errors.push(`Calendar exception references unknown classCode "${ex.classCode}"`);
    }
    if (ex.actorLoginIdentifier && !staffByLogin.has(ex.actorLoginIdentifier.toLowerCase())) {
      errors.push(
        `Calendar exception references unknown actorLoginIdentifier "${ex.actorLoginIdentifier}"`
      );
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data,
    summary: {
      schemaVersion: data.schemaVersion,
      institutionName: data.institution.name,
      institutionCode: data.institution.code ?? null,
      timezone: data.institution.timezone,
      classCount: data.classes.length,
      staffCount: data.staff.length,
      subjectCount: data.subjects.length,
      timetableRuleCount: data.timetableRules.length,
      studentCount: data.students.length,
      activeStudentCount: data.students.filter((s) => s.enrollmentStatus === "active")
        .length,
      calendarExceptionCount: data.calendarExceptions.length,
    },
  };
}
