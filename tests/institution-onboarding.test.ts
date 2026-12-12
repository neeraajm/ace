// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { resolveStorageMode } from "../apps/web/src/db/storage-mode.ts";
import { readJsonSafely } from "../apps/web/src/lib/http.ts";
import { toSafeApiErrorResponse } from "../apps/web/src/server/api-errors.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const WEB_SRC = path.join(REPO_ROOT, "apps/web/src");

function resolveTsTarget(candidate: string): string | null {
  for (const suffix of ["", ".ts", ".tsx", ".json", "/index.ts"]) {
    const full = candidate + suffix;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      return full;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, ctx, nextResolve) {
    if (specifier.startsWith("@/")) {
      const hit = resolveTsTarget(path.join(WEB_SRC, specifier.slice(2)));
      if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      ctx.parentURL?.startsWith("file://")
    ) {
      const parentDir = path.dirname(new URL(ctx.parentURL).pathname);
      const hit = resolveTsTarget(path.resolve(parentDir, specifier));
      if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
    }
    return nextResolve(specifier, ctx);
  },
  load(url, ctx, nextLoad) {
    if (url.endsWith(".json")) {
      return {
        format: "module",
        shortCircuit: true,
        source: `export default ${fs.readFileSync(new URL(url), "utf8")};`,
      };
    }
    return nextLoad(url, ctx);
  },
});

const { validateInstitutionDataset } = await import(
  "../apps/web/src/server/datasets/institution-dataset-schema.ts"
);
const { loadWorkspaceFromDatasetJson } = await import(
  "../apps/web/src/server/datasets/dataset-loader.ts"
);
const { validateInstitutionalDatasetFile } = await import(
  "../apps/web/src/db/import-institution.ts"
);
const { AttendanceService } = await import(
  "../apps/web/src/server/attendance-service.ts"
);
const { JsonWorkspaceStore } = await import(
  "../apps/web/src/server/json-store.ts"
);
const { buildDemoWorkspaceState, SYNTHETIC_DEMO_PASSWORD } = await import(
  "../apps/web/src/server/fixtures/seed-data.ts"
);

function makeSampleCustomInstitution() {
  return {
    schemaVersion: "ace-institution-v1" as const,
    institution: {
      code: "NVI",
      name: "Northbridge Vocational Institute",
      shortName: "NVI",
      timezone: "Asia/Tokyo",
      activePolicyVersion: 2,
      config: {
        requiredAttendancePercent: 80,
        warningMarginPercent: 5,
        studentIdentifierLabel: "Matriculation No",
        academicYearLabel: "2026–27",
      },
    },
    classes: [
      {
        code: "ROB-S1",
        displayCode: "R1",
        name: "Diploma in Robotics (Sem 1)",
        department: "Robotics",
        program: "Diploma in Robotics",
        semesterLabel: "Semester 1",
        batchLabel: "Batch of 2026",
        classTeacherLoginIdentifier: "hana.sato",
      },
      {
        code: "ARC-S2",
        displayCode: "A2",
        name: "B.Arch Urban Design (Sem 2)",
        department: "Architecture",
        program: "B.Arch Urban Design",
        semesterLabel: "Semester 2",
        batchLabel: "Batch of 2025",
        classTeacherLoginIdentifier: "kenji.mori",
      },
    ],
    staff: [
      {
        loginIdentifier: "hana.sato",
        displayName: "Prof. Hana Sato",
        role: "class_teacher" as const,
        classCode: "ROB-S1",
      },
      {
        loginIdentifier: "kenji.mori",
        displayName: "Prof. Kenji Mori",
        role: "class_teacher" as const,
        classCode: "ARC-S2",
      },
    ],
    subjects: [
      {
        code: "RO101",
        name: "Kinematic Systems",
        shortLabel: "KINEMATICS",
        slotGroup: "CORE",
        teacherLoginIdentifiers: ["hana.sato"],
      },
      {
        code: "AR201",
        name: "Urban Morphology",
        shortLabel: "MORPHOLOGY",
        slotGroup: "CORE",
        teacherLoginIdentifiers: ["kenji.mori"],
      },
    ],
    timetableRules: [
      {
        classCode: "ROB-S1",
        dayOfWeek: 1,
        periodSeq: 1,
        slotLabel: "CORE",
        subjectCode: "RO101",
        teacherLoginIdentifier: "hana.sato",
        startLocalTime: "08:30",
        endLocalTime: "09:20",
        effectiveFrom: "2026-04-01",
        effectiveTo: null,
        version: 1,
      },
      {
        classCode: "ARC-S2",
        dayOfWeek: 1,
        periodSeq: 1,
        slotLabel: "CORE",
        subjectCode: "AR201",
        teacherLoginIdentifier: "kenji.mori",
        startLocalTime: "10:00",
        endLocalTime: "11:00",
        effectiveFrom: "2026-04-01",
        effectiveTo: null,
        version: 1,
      },
    ],
    students: [
      {
        classCode: "ROB-S1",
        rollNo: 1,
        studentCode: "NVI-R-001",
        loginIdentifier: "nvi-r-001",
        displayName: "Ren Takahashi",
        enrolledSubjectCodes: ["RO101"],
        enrollmentStatus: "active" as const,
      },
      {
        classCode: "ARC-S2",
        rollNo: 1, // Identical rollNo permitted across different classes
        studentCode: "NVI-A-001",
        loginIdentifier: "nvi-a-001",
        displayName: "Yuna Kobayashi",
        enrolledSubjectCodes: ["AR201"],
        enrollmentStatus: "active" as const,
      },
    ],
    calendarExceptions: [],
  };
}

test("institutional dataset schema validates multi-class datasets, catches integrity errors, and never injects demo passwords", () => {
  const custom = makeSampleCustomInstitution();

  // Institutional validation rejects missing passwords when not opted into generated temp passwords
  const missingPw = validateInstitutionDataset(custom);
  assert.equal(missingPw.ok, false);
  if (!missingPw.ok) {
    assert.ok(missingPw.errors.some((e) => e.includes("missing initialPassword or passwordHash")));
  }

  // Generating random temporary passwords succeeds with distinct random passwords per account
  const loaded = loadWorkspaceFromDatasetJson(custom, {
    generateMissingPasswords: true,
  });
  assert.equal(loaded.summary.classCount, 2);
  assert.equal(loaded.summary.studentCount, 2);
  assert.equal(loaded.generatedCredentials.length, 4);
  assert.equal(
    new Set(loaded.generatedCredentials.map((c) => c.temporaryPassword)).size,
    4,
  );
  assert.equal(
    loaded.generatedCredentials.some((c) =>
      c.temporaryPassword.includes("DemoPass"),
    ),
    false,
  );

  // Reject structural schema errors cleanly
  const badSchema = structuredClone(custom) as Record<string, unknown>;
  (badSchema.institution as Record<string, unknown>).timezone = "Mars/Olympus";
  (badSchema.timetableRules as Array<Record<string, unknown>>)[0].endLocalTime =
    "08:00";

  const badSchemaValidation = validateInstitutionDataset(badSchema, {
    allowGeneratedTempPasswords: true,
  });
  assert.equal(badSchemaValidation.ok, false);
  if (!badSchemaValidation.ok) {
    assert.ok(badSchemaValidation.errors.some((e) => e.includes("timezone")));
    assert.ok(
      badSchemaValidation.errors.some((e) =>
        e.includes("strictly after startLocalTime"),
      ),
    );
  }

  // Reject cross-reference integrity errors (duplicate rollNo in same class & unknown teacher)
  const brokenRefs = structuredClone(custom);
  brokenRefs.students.push({
    ...custom.students[0],
    studentCode: "NVI-R-002",
    loginIdentifier: "nvi-r-002",
  });
  const badRefValidation = validateInstitutionDataset(brokenRefs, {
    allowGeneratedTempPasswords: true,
  });
  assert.equal(badRefValidation.ok, false);
  if (!badRefValidation.ok) {
    assert.ok(
      badRefValidation.errors.some((e) => e.includes("Duplicate active rollNo")),
    );
  }

  // Offline CLI helper validates temp dataset file cleanly
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ace-dataset-cli-"));
  try {
    const filePath = path.join(tmpDir, "institution.json");
    fs.writeFileSync(filePath, JSON.stringify(custom, null, 2));
    const cliSummary = validateInstitutionalDatasetFile(filePath, {
      generateTempPasswords: true,
    });
    assert.equal(cliSummary.institutionName, "Northbridge Vocational Institute");
    assert.equal(cliSummary.classCount, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("resolveStorageMode enforces explicit ACE_STORAGE_MODE, rejects json in production, and prevents silent fallback", async () => {
  for (const env of [
    { NODE_ENV: "development" },
    { NODE_ENV: "development", DATABASE_URL: "postgresql://u:p@localhost/demo" },
    { ACE_APP_ENV: "preview", DATABASE_URL: "postgresql://u:p@localhost/demo" },
  ]) {
    assert.throws(() => resolveStorageMode(env), /ACE_STORAGE_MODE must be explicitly set/);
  }
  assert.equal(
    resolveStorageMode({
      NODE_ENV: "development",
      ACE_STORAGE_MODE: "json",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
    }).mode,
    "json",
  );

  assert.equal(
    resolveStorageMode({
      NODE_ENV: "development",
      ACE_STORAGE_MODE: "postgres",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
    }).mode,
    "postgres",
  );

  assert.throws(
    () =>
      resolveStorageMode({
        NODE_ENV: "development",
        ACE_STORAGE_MODE: "postgres",
      }),
    /DATABASE_URL is not configured/,
  );

  assert.throws(
    () =>
      resolveStorageMode({
        NODE_ENV: "production",
        ATTENDANCE_POC_MODE: "false",
        ACE_STORAGE_MODE: "json",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
      }),
    /Refusing to start with ACE_STORAGE_MODE=json in a production deployment/,
  );

  assert.throws(
    () =>
      resolveStorageMode({
        NODE_ENV: "development",
        ACE_DB_ENV: "production",
        ACE_STORAGE_MODE: "json",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
      }),
    /Refusing to start with ACE_STORAGE_MODE=json in a production deployment/,
  );

  // Verify AttendanceService in explicit postgres mode NEVER falls back silently to local JSON
  const prevStorage = process.env.ACE_STORAGE_MODE;
  const prevDbUrl = process.env.DATABASE_URL;
  const prevDbEnv = process.env.ACE_DB_ENV;
  const prevPoc = process.env.ATTENDANCE_POC_MODE;

  try {
    process.env.ACE_STORAGE_MODE = "postgres";
    process.env.DATABASE_URL = "postgresql://ace:bad@127.0.0.1:1/unreachable";
    process.env.ACE_DB_ENV = "development";
    process.env.ATTENDANCE_POC_MODE = "false";

    const svc = new AttendanceService();
    await assert.rejects(() => svc.authenticate("ananya.menon", "anything"));
  } finally {
    if (prevStorage === undefined) delete process.env.ACE_STORAGE_MODE;
    else process.env.ACE_STORAGE_MODE = prevStorage;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevDbEnv === undefined) delete process.env.ACE_DB_ENV;
    else process.env.ACE_DB_ENV = prevDbEnv;
    if (prevPoc === undefined) delete process.env.ATTENDANCE_POC_MODE;
    else process.env.ATTENDANCE_POC_MODE = prevPoc;
  }
});

test("toSafeApiErrorResponse and readJsonSafely return structured JSON on DB/empty responses", async () => {
  const uninitRes = toSafeApiErrorResponse(
    Object.assign(new Error('relation "institutions" does not exist'), {
      code: "42P01",
    }),
  );
  assert.equal(uninitRes.status, 503);
  const uninitBody = (await uninitRes.json()) as {
    error: string;
    code: string;
  };
  assert.equal(uninitBody.code, "DATABASE_UNAVAILABLE");
  assert.equal(uninitBody.error.includes("institutions"), false);

  const emptyResp = new Response("", { status: 500 });
  assert.equal(await readJsonSafely(emptyResp), null);

  const htmlResp = new Response("<html><body>Internal Server Error</body></html>", {
    status: 500,
  });
  assert.equal(await readJsonSafely(htmlResp), null);

  const jsonResp = new Response(JSON.stringify({ ok: true, id: 1 }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
  assert.deepEqual(await readJsonSafely(jsonResp), { ok: true, id: 1 });
});

test("AttendanceService enforces multi-class isolation, custom policies, and unique password generation for enrolled students", async () => {
  const prevSlot = globalThis.__attendanceJsonDevSlot;
  const prevPoc = process.env.ATTENDANCE_POC_MODE;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ace-multiclass-"));
  const storePath = path.join(tmpDir, "workspace.json");

  try {
    const custom = makeSampleCustomInstitution();
    custom.institution.config.requiredAttendancePercent = 85;
    const { state } = loadWorkspaceFromDatasetJson(custom, {
      generateMissingPasswords: true,
    });
    fs.writeFileSync(storePath, JSON.stringify(state, null, 2));

    const svc = new AttendanceService({
      jsonStore: new JsonWorkspaceStore({ filePath: storePath }),
    });

    const hana = state.users.find((u) => u.loginIdentifier === "hana.sato")!;
    const kenji = state.users.find((u) => u.loginIdentifier === "kenji.mori")!;
    const yuna = state.users.find((u) => u.loginIdentifier === "nvi-a-001")!;

    const robClass = state.classrooms!.find((c) => c.code === "ROB-S1")!;
    const arcClass = state.classrooms!.find((c) => c.code === "ARC-S2")!;

    // Class 2 student gets Class 2 metadata, subjects, and configured 85% threshold + custom label
    const yunaPortal = await svc.getStudentPortalData({
      id: yuna.id,
      institutionId: yuna.institutionId,
      loginIdentifier: yuna.loginIdentifier,
      displayName: yuna.displayName,
      role: yuna.role,
      classId: yuna.classId,
      studentId: yuna.studentId,
      isClassTeacher: false,
    });
    assert.equal(yunaPortal.ok, true);
    if (yunaPortal.ok) {
      const payload = yunaPortal.data as {
        attendancePolicy: { requiredPercentage: number };
        institution: { shortName: string; studentIdentifierLabel: string };
        classroom: { code: string; semesterLabel: string };
        bySubject: Array<{ code: string; shortLabel: string | null }>;
      };
      assert.equal(payload.attendancePolicy.requiredPercentage, 85);
      assert.equal(payload.institution.shortName, "NVI");
      assert.equal(
        payload.institution.studentIdentifierLabel,
        "Matriculation No",
      );
      assert.equal(payload.classroom.code, "ARC-S2");
      assert.equal(payload.classroom.semesterLabel, "Semester 2");
      assert.deepEqual(
        payload.bySubject.map((s) => s.code),
        ["AR201"],
      );
      assert.equal(payload.bySubject[0].shortLabel, "MORPHOLOGY");
    }

    // Class 2 teacher cannot access Class 1 hub
    const crossHub = await svc.getClassTeacherOverview(
      {
        id: kenji.id,
        institutionId: kenji.institutionId,
        loginIdentifier: kenji.loginIdentifier,
        displayName: kenji.displayName,
        role: kenji.role,
        classId: kenji.classId,
        studentId: null,
        isClassTeacher: false,
      },
      robClass.id,
    );
    assert.equal(crossHub.ok, false);
    if (!crossHub.ok) assert.equal(crossHub.status, 403);

    // Enrolling a student in ROB-S1 without an explicit password never assigns DemoPass@123
    const addRes = await svc.addOrImportStudents(
      {
        id: hana.id,
        institutionId: hana.institutionId,
        loginIdentifier: hana.loginIdentifier,
        displayName: hana.displayName,
        role: hana.role,
        classId: hana.classId,
        studentId: null,
        isClassTeacher: true,
      },
      robClass.id,
      [
        {
          lineNumber: 1,
          rollNo: 2,
          studentCode: "NVI-R-002",
          displayName: "Sora Watanabe",
          loginIdentifier: "nvi-r-002",
        },
      ],
    );
    assert.equal(addRes.ok, true);
    assert.equal(
      (await svc.authenticate("nvi-r-002", "DemoPass@123")).ok,
      false,
    );
    assert.equal(
      (await svc.authenticate("nvi-r-002", SYNTHETIC_DEMO_PASSWORD)).ok,
      false,
    );

    // Class 1 overview counts only Class 1 students (2 active), never ARC-S2 students
    const robHub = await svc.getClassTeacherOverview(
      {
        id: hana.id,
        institutionId: hana.institutionId,
        loginIdentifier: hana.loginIdentifier,
        displayName: hana.displayName,
        role: hana.role,
        classId: hana.classId,
        studentId: null,
        isClassTeacher: true,
      },
      robClass.id,
    );
    assert.equal(robHub.ok, true);
    if (robHub.ok) {
      const ov = robHub.data as {
        studentHealth: Array<{ classId: string }>;
        classrooms: Array<{ id: string }>;
      };
      assert.equal(ov.studentHealth.length, 2);
      assert.equal(
        ov.studentHealth.every((s) => s.classId === robClass.id),
        true,
      );
      assert.equal(ov.classrooms.some((c) => c.id === arcClass.id), true);
    }

    // PoC flag disables listDemoAccounts cleanly
    process.env.ATTENDANCE_POC_MODE = "true";
    const demoUsers = await svc.listDemoAccounts();
    assert.ok(demoUsers.length > 0);
    process.env.ATTENDANCE_POC_MODE = "false";
    assert.deepEqual(await svc.listDemoAccounts(), []);
  } finally {
    globalThis.__attendanceJsonDevSlot = prevSlot;
    if (prevPoc === undefined) delete process.env.ATTENDANCE_POC_MODE;
    else process.env.ATTENDANCE_POC_MODE = prevPoc;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("buildDemoWorkspaceState creates completely synthetic multi-class workspace with varied attendance", () => {
  const demo = buildDemoWorkspaceState("2026-12-10");
  assert.equal(demo.institution.name, "ACE Demo College");
  assert.equal(demo.classrooms?.length, 2);
  assert.equal(demo.students.length, 42);
  assert.ok(demo.sessions.length >= 20);
  assert.ok(demo.revisions.length >= 1);
  assert.ok(demo.corrections.length >= 1);
});

test("Zod 4 institutional dataset schema enforces strict objects, safe integer bounds, and collection size limits", () => {
  const base = makeSampleCustomInstitution();
  base.staff = base.staff.map((s) => ({ ...s, initialPassword: "ValidPass#2026" }));
  base.students = base.students.map((st) => ({
    ...st,
    initialPassword: "ValidPass#2026",
  }));

  // 1. Strict object rejects unexpected property anywhere in nested records
  const withExtraKey = structuredClone(base) as Record<string, unknown>;
  (withExtraKey.institution as Record<string, unknown>).unexpectedAdminFlag = true;
  const extraKeyRes = validateInstitutionDataset(withExtraKey);
  assert.equal(extraKeyRes.ok, false);
  if (!extraKeyRes.ok) {
    assert.ok(extraKeyRes.errors.some((e) => /unrecognized key/i.test(e)));
  }

  // 2. Reject malformed numeric & string inputs (float rollNo, unsafe int, invalid HH:mm)
  const malformed = structuredClone(base) as unknown as Record<string, unknown>;
  ((malformed.students as Array<Record<string, unknown>>)[0]).rollNo = 1.5;
  ((malformed.timetableRules as Array<Record<string, unknown>>)[0]).startLocalTime = "25:99";
  const malformedRes = validateInstitutionDataset(malformed);
  assert.equal(malformedRes.ok, false);

  // 3. Reject oversized collections safely before downstream processing
  const tooManyTeachers = structuredClone(base);
  tooManyTeachers.subjects[0].teacherLoginIdentifiers = Array.from(
    { length: 101 },
    (_, i) => `t.${i}`
  );
  assert.equal(validateInstitutionDataset(tooManyTeachers).ok, false);

  const tooManySubjectsPerStudent = structuredClone(base);
  tooManySubjectsPerStudent.students[0].enrolledSubjectCodes = Array.from(
    { length: 101 },
    (_, i) => `SUB${i}`
  );
  assert.equal(validateInstitutionDataset(tooManySubjectsPerStudent).ok, false);

  const tooManyClasses = structuredClone(base);
  tooManyClasses.classes = Array.from({ length: 501 }, (_, i) => ({
    ...base.classes[0],
    code: `CLS-${i}`,
  }));
  assert.equal(validateInstitutionDataset(tooManyClasses).ok, false);
});
