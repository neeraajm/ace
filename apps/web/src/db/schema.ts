// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const userStatusEnum = pgEnum("user_status", [
  "active",
  "invited",
  "disabled",
]);

export const roleTypeEnum = pgEnum("role_type", [
  "student",
  "teacher",
  "class_teacher",
  "substitute",
  "cr",
  "admin",
]);

export const devicePlatformEnum = pgEnum("device_platform", [
  "android",
  "ios_pwa",
  "ios_native_research",
]);

export const deviceStatusEnum = pgEnum("device_status", [
  "active",
  "revoked",
  "opted_out",
]);

export const calendarExceptionTypeEnum = pgEnum("calendar_exception_type", [
  "holiday",
  "half_day",
  "swap",
  "extra_session",
  "time_shift",
  "cancellation",
]);

export const periodStateEnum = pgEnum("period_state", [
  "scheduled",
  "collecting",
  "review",
  "finalized",
  "cancelled",
]);

export const sessionStatusEnum = pgEnum("session_status", [
  "collecting",
  "review",
  "finalized",
  "cancelled",
]);

export const scanAttemptStateEnum = pgEnum("scan_attempt_state", [
  "pending",
  "scanning",
  "completed",
  "expired",
  "failed",
]);

export const evidenceCategoryEnum = pgEnum("evidence_category", [
  "detected",
  "uncertain",
  "not_detected",
  "unavailable",
]);

export const academicStatusEnum = pgEnum("academic_status", [
  "pending",
  "present",
  "absent",
  "excused",
  "late",
]);

export const correctionStatusEnum = pgEnum("correction_status", [
  "pending",
  "approved",
  "rejected",
]);

export const institutions = pgTable("institutions", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code"),
  name: text("name").notNull(),
  shortName: text("short_name"),
  timezone: text("timezone").notNull().default("UTC"),
  activePolicyVersion: integer("active_policy_version").notNull().default(1),
  configJson: jsonb("config_json").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    loginIdentifier: text("login_identifier").notNull(),
    displayName: text("display_name").notNull(),
    passwordHash: text("password_hash").notNull(),
    status: userStatusEnum("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_users_institution_login").on(
      t.institutionId,
      t.loginIdentifier
    ),
    index("idx_users_lower_login").on(sql`lower(${t.loginIdentifier})`),
  ]
);

export const classes = pgTable(
  "classes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    displayCode: text("display_code"),
    name: text("name").notNull(),
    department: text("department"),
    program: text("program"),
    semesterLabel: text("semester_label"),
    batchLabel: text("batch_label"),
    classTeacherUserId: uuid("class_teacher_user_id").references(
      () => users.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("uq_classes_inst_code").on(t.institutionId, t.code)]
);

export const roleAssignments = pgTable(
  "role_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: roleTypeEnum("role").notNull(),
    classId: uuid("class_id").references(() => classes.id, {
      onDelete: "cascade",
    }),
    validFrom: timestamp("valid_from", { withTimezone: true })
      .notNull()
      .defaultNow(),
    validTo: timestamp("valid_to", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("idx_role_assignments_user_active")
      .on(t.userId)
      .where(sql`${t.validTo} IS NULL`),
    index("idx_role_assignments_inst_role_active")
      .on(t.institutionId, t.role)
      .where(sql`${t.validTo} IS NULL`),
  ]
);

export const students = pgTable(
  "students",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studentIdentifier: text("student_identifier").notNull(),
    displayName: text("display_name").notNull(),
    coursesSelectedJson: jsonb("courses_selected_json").notNull().default([]),
    enrollmentStatus: text("enrollment_status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_students_user").on(t.userId),
    uniqueIndex("uq_students_inst_identifier").on(
      t.institutionId,
      t.studentIdentifier
    ),
    index("idx_students_inst_lower_identifier").on(
      t.institutionId,
      sql`lower(${t.studentIdentifier})`
    ),
  ]
);

export const classEnrollments = pgTable(
  "class_enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    classId: uuid("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    rollNo: integer("roll_no").notNull(),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
  },
  (t) => [
    uniqueIndex("uq_active_roll_per_class")
      .on(t.classId, t.rollNo)
      .where(sql`${t.effectiveTo} IS NULL`),
    uniqueIndex("uq_active_student_per_class")
      .on(t.classId, t.studentId)
      .where(sql`${t.effectiveTo} IS NULL`),
    index("idx_class_enrollments_student_active")
      .on(t.studentId)
      .where(sql`${t.effectiveTo} IS NULL`),
  ]
);

export const subjects = pgTable(
  "subjects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    shortLabel: text("short_label"),
    slotGroup: text("slot_group").notNull().default("CORE"),
  },
  (t) => [uniqueIndex("uq_subjects_inst_code").on(t.institutionId, t.code)]
);

export const subjectTeacherAssignments = pgTable(
  "subject_teacher_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    classId: uuid("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    teacherUserId: uuid("teacher_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
  },
  (t) => [
    index("idx_subject_assign_class_active")
      .on(t.classId, t.subjectId)
      .where(sql`${t.effectiveTo} IS NULL`),
  ]
);

export const deviceCredentials = pgTable(
  "device_credentials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    platform: devicePlatformEnum("platform").notNull(),
    capabilityJson: jsonb("capability_json").notNull().default({}),
    encryptedSecretRef: text("encrypted_secret_ref"),
    status: deviceStatusEnum("status").notNull().default("active"),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_one_active_device_per_user")
      .on(t.userId)
      .where(sql`${t.status} = 'active'`),
  ]
);

export const timetableRules = pgTable("timetable_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  classId: uuid("class_id")
    .notNull()
    .references(() => classes.id, { onDelete: "cascade" }),
  dayOfWeek: integer("day_of_week").notNull(), // 1 (Mon) .. 7 (Sun)
  periodSeq: integer("period_seq").notNull(),
  slotLabel: text("slot_label").notNull().default(""),
  subjectId: uuid("subject_id")
    .notNull()
    .references(() => subjects.id, { onDelete: "restrict" }),
  assignedTeacherUserId: uuid("assigned_teacher_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  startLocalTime: text("start_local_time").notNull(), // HH:mm
  endLocalTime: text("end_local_time").notNull(), // HH:mm
  effectiveFrom: date("effective_from").notNull(),
  effectiveTo: date("effective_to"),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  },
  (t) => [
    index("idx_timetable_rules_class_id").on(t.classId, t.effectiveFrom),
  ]
);

export const calendarExceptions = pgTable(
  "calendar_exceptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    classId: uuid("class_id").references(() => classes.id, {
      onDelete: "cascade",
    }),
    academicDate: date("academic_date").notNull(),
    type: calendarExceptionTypeEnum("type").notNull(),
    targetPeriodSeq: integer("target_period_seq"),
    payloadJson: jsonb("payload_json").notNull().default({}),
    reason: text("reason").notNull(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    confirmed: boolean("confirmed").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("idx_calendar_exceptions_inst_date").on(
      t.institutionId,
      t.classId,
      t.academicDate
    ),
  ]
);

export const periodInstances = pgTable(
  "period_instances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    classId: uuid("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    academicDate: date("academic_date").notNull(),
    periodSeq: integer("period_seq").notNull(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "restrict" }),
    assignedTeacherUserId: uuid("assigned_teacher_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    startsAtUtc: timestamp("starts_at_utc", { withTimezone: true }).notNull(),
    endsAtUtc: timestamp("ends_at_utc", { withTimezone: true }).notNull(),
    origin: text("origin").notNull().default("rule"), // 'rule' | 'exception'
    state: periodStateEnum("state").notNull().default("scheduled"),
    cancellationReason: text("cancellation_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_period_class_date_seq_sub").on(
      t.classId,
      t.academicDate,
      t.periodSeq,
      t.subjectId
    ),
    index("idx_period_instances_teacher_date").on(
      t.assignedTeacherUserId,
      t.academicDate
    ),
  ]
);

export const attendanceSessions = pgTable(
  "attendance_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => periodInstances.id, { onDelete: "cascade" }),
    initiatorUserId: uuid("initiator_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    status: sessionStatusEnum("status").notNull().default("collecting"),
    version: integer("version").notNull().default(1),
    teacherEdited: boolean("teacher_edited").notNull().default(false),
    openedAt: timestamp("opened_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    editableUntil: timestamp("editable_until", { withTimezone: true }),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    appliedMutationIdsJson: jsonb("applied_mutation_ids_json")
      .notNull()
      .default([]),
  },
  (t) => [uniqueIndex("uq_session_per_period").on(t.periodId)]
);

export const rosterSnapshotEntries = pgTable(
  "roster_snapshot_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    rollNo: integer("roll_no").notNull(),
    displayName: text("display_name").notNull(),
  },
  (t) => [
    uniqueIndex("uq_snapshot_session_student").on(t.sessionId, t.studentId),
    index("idx_roster_snapshot_student_id").on(t.studentId),
  ]
);

export const scanAttempts = pgTable("scan_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: uuid("session_id")
    .notNull()
    .references(() => attendanceSessions.id, { onDelete: "cascade" }),
  attemptNo: integer("attempt_no").notNull(),
  nonce: text("nonce").notNull(),
  provider: text("provider").notNull().default("android_ble_v1"),
  state: scanAttemptStateEnum("state").notNull().default("scanning"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  diagnosticsJson: jsonb("diagnostics_json").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const observerAssignments = pgTable("observer_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  attemptId: uuid("attempt_id")
    .notNull()
    .references(() => scanAttempts.id, { onDelete: "cascade" }),
  deviceId: uuid("device_id")
    .notNull()
    .references(() => deviceCredentials.id, { onDelete: "cascade" }),
  anchorConfirmed: boolean("anchor_confirmed").notNull().default(false),
  eligible: boolean("eligible").notNull().default(true),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const captureEvidence = pgTable(
  "capture_evidence",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => scanAttempts.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").notNull(),
    matchedStudentId: uuid("matched_student_id").references(() => students.id, {
      onDelete: "set null",
    }),
    observerDeviceId: uuid("observer_device_id")
      .notNull()
      .references(() => deviceCredentials.id, { onDelete: "cascade" }),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    medianRssi: integer("median_rssi"),
    sampleCount: integer("sample_count").notNull().default(1),
    protocolVersion: integer("protocol_version").notNull().default(1),
    validationResult: text("validation_result").notNull(), // 'matched' | 'rejected_invalid' | 'rejected_stale'
  },
  (t) => [uniqueIndex("uq_evidence_event_id").on(t.eventId)]
);

export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => periodInstances.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    academicStatus: academicStatusEnum("academic_status")
      .notNull()
      .default("pending"),
    evidenceCategory: evidenceCategoryEnum("evidence_category"),
    source: text("source").notNull().default("manual"), // 'ble_proposal_confirmed' | 'manual' | 'amendment'
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    revision: integer("revision").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_record_period_student").on(t.periodId, t.studentId),
    index("idx_attendance_records_student_id").on(t.studentId),
  ]
);

export const attendanceRevisions = pgTable(
  "attendance_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recordId: uuid("record_id")
      .notNull()
      .references(() => attendanceRecords.id, { onDelete: "cascade" }),
    previousStatus: academicStatusEnum("previous_status").notNull(),
    newStatus: academicStatusEnum("new_status").notNull(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reason: text("reason").notNull(),
    version: integer("version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("idx_attendance_revisions_record_version").on(t.recordId, t.version)]
);

export const correctionRequests = pgTable(
  "correction_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recordId: uuid("record_id")
      .notNull()
      .references(() => attendanceRecords.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    status: correctionStatusEnum("status").notNull().default("pending"),
    resolutionNote: text("resolution_note"),
    resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_pending_correction_record_student")
      .on(t.recordId, t.studentId)
      .where(sql`${t.status} = 'pending'`),
    index("idx_correction_requests_student").on(t.studentId, t.createdAt),
    index("idx_correction_requests_pending")
      .on(t.status, t.createdAt)
      .where(sql`${t.status} = 'pending'`),
  ]
);

export const delegations = pgTable("delegations", {
  id: uuid("id").primaryKey().defaultRandom(),
  institutionId: uuid("institution_id")
    .notNull()
    .references(() => institutions.id, { onDelete: "cascade" }),
  grantorUserId: uuid("grantor_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  granteeUserId: uuid("grantee_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  classId: uuid("class_id").references(() => classes.id, {
    onDelete: "cascade",
  }),
  periodId: uuid("period_id").references(() => periodInstances.id, {
    onDelete: "cascade",
  }),
  allowedOperations: jsonb("allowed_operations").notNull().default([]),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorRole: text("actor_role").notNull(),
    operation: text("operation").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    beforeJson: jsonb("before_json"),
    afterJson: jsonb("after_json"),
    correlationId: text("correlation_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("idx_audit_events_inst_created").on(t.institutionId, t.createdAt),
    index("idx_audit_events_target_op_created").on(
      t.targetId,
      t.operation,
      t.createdAt
    ),
  ]
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    tokenDigest: text("token_digest").notNull(),
    roleAtIssue: roleTypeEnum("role_at_issue").notNull(),
    classIdAtIssue: uuid("class_id_at_issue").references(() => classes.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokeReason: text("revoke_reason"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_auth_sessions_token_digest").on(t.tokenDigest),
    index("idx_auth_sessions_user_active")
      .on(t.userId, t.expiresAt)
      .where(sql`${t.revokedAt} IS NULL`),
    index("idx_auth_sessions_cleanup").on(t.expiresAt, t.revokedAt),
  ]
);

export const authRateLimits = pgTable(
  "auth_rate_limits",
  {
    bucketKey: text("bucket_key").primaryKey(),
    scope: text("scope").notNull(),
    attemptCount: integer("attempt_count").notNull().default(0),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    blockedUntil: timestamp("blocked_until", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("idx_auth_rate_limits_updated_at").on(t.updatedAt)]
);

