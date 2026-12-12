// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  assertValidIanaTimeZone,
  computeInstitutionalDayEndUtcIso,
  formatInstitutionalTime,
  getInstitutionalDateString,
  getInstitutionalMinutesOfDay,
  getInstitutionalSecondsOfDay,
  InvalidInstitutionTimezoneError,
  isValidIanaTimeZone,
  resolveLocalDateTimeCandidates,
  resolveLocalDateTimeInstant,
  shiftCivilDate,
} from "../apps/web/src/lib/time/institutional-time.ts";
import demoCollegeDataset from "../apps/web/src/server/fixtures/demo-college.json" with { type: "json" };
import { ensureTsHooksRegistered } from "./postgres/ts-loader.ts";

ensureTsHooksRegistered();

const {
  computeEditableUntilIso,
  resolveSessionLifecycle,
} = await import("../apps/web/src/features/attendance/session-lifecycle.ts");
const {
  resolveActiveOrNextPeriod,
  resolveScheduleForDate,
  resolveStudentHomeCardState,
  validateNonRetroactiveEdit,
} = await import("../apps/web/src/features/timetable/schedule-resolver.ts");
const { AttendanceService } = await import(
  "../apps/web/src/server/attendance-service.ts"
);
const { loadWorkspaceFromDatasetJson } = await import(
  "../apps/web/src/server/datasets/dataset-loader.ts"
);
const { validateInstitutionDataset } = await import(
  "../apps/web/src/server/datasets/institution-dataset-schema.ts"
);
const { hashPassword } = await import(
  "../apps/web/src/features/auth/server/crypto.ts"
);

function buildInstitutionDatasetForTimezone(timeZone: string) {
  const clone = structuredClone(demoCollegeDataset) as Record<string, unknown>;
  const inst = clone.institution as Record<string, unknown>;
  inst.id = "11111111-1111-4111-8111-111111111111";
  inst.code = "TZTEST";
  inst.name = "Timezone Verification Institute";
  inst.shortName = "TZ Institute";
  inst.timezone = timeZone;
  return clone;
}

test("F-01 reproduction case: Pacific/Honolulu at 2026-12-12T08:00:00Z resolves to 2026-12-11 and end-of-day cutoff 2026-12-12T09:59:59.999Z", async () => {
  const honoluluInstant = new Date("2026-12-12T08:00:00.000Z"); // Dec 11 22:00 HST (-10:00)

  assert.equal(getInstitutionalDateString(honoluluInstant, "Pacific/Honolulu"), "2026-12-11");
  assert.equal(getInstitutionalMinutesOfDay(honoluluInstant, "Pacific/Honolulu"), 22 * 60);
  assert.equal(
    computeEditableUntilIso({
      academicDate: "2026-12-11",
      openedAtIso: "2026-12-11T19:30:00.000Z",
      timeZone: "Pacific/Honolulu",
    }),
    "2026-12-12T09:59:59.999Z"
  );

  // Full service verification using isolated JSON store configured for Pacific/Honolulu
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ace-tz-honolulu-"));
  try {
    const storeFile = path.join(tmpDir, "workspace.json");
    const dataset = buildInstitutionDatasetForTimezone("Pacific/Honolulu");
    const loaded = loadWorkspaceFromDatasetJson(dataset, {
      demoDefaultPassword: "Verify#TzPassword2026",
      passwordHashOverride: hashPassword("Verify#TzPassword2026"),
    });
    fs.writeFileSync(storeFile, JSON.stringify(loaded.state, null, 2), "utf8");

    const service = new AttendanceService({ jsonStore: { filePath: storeFile } });
    const teacher = loaded.state.users.find((u) => u.role === "class_teacher")!;
    const teacherActor = {
      id: teacher.id,
      institutionId: loaded.state.institution.id,
      loginIdentifier: teacher.loginIdentifier,
      displayName: teacher.displayName,
      role: teacher.role,
      classId: teacher.classId,
      isClassTeacher: true,
    };

    const dash = (await service.getTeacherDashboard(
      teacherActor,
      undefined,
      honoluluInstant
    )) as {
      ok: boolean;
      data?: {
        todayDate: string;
        todayKolkata: string;
        academicDate: string;
        institutionTimezone: string;
      };
    };
    assert.equal(dash.ok, true);
    assert.equal(dash.data?.todayDate, "2026-12-11");
    assert.equal(dash.data?.todayKolkata, "2026-12-11");
    assert.equal(dash.data?.academicDate, "2026-12-11");
    assert.equal(dash.data?.institutionTimezone, "Pacific/Honolulu");

    // Opening a session on Dec 11 in Honolulu receives cutoff Dec 12 09:59:59.999Z (NOT Dec 11 18:29:59.999Z!)
    const daySched = resolveScheduleForDate({
      rules: loaded.state.timetableRules,
      exceptions: loaded.state.calendarExceptions,
      academicDate: "2026-12-11",
      classId: loaded.state.classroom.id,
    });
    assert.ok(daySched.periods.length > 0);

    const openRes = await service.openOrGetPeriodSession(teacherActor, {
      academicDate: "2026-12-11",
      periodSeq: daySched.periods[0].periodSeq,
      subjectId: daySched.periods[0].subjectId,
    });
    assert.equal(openRes.ok, true);
    if (openRes.ok) {
      assert.equal(openRes.data.editableUntilIso, "2026-12-12T09:59:59.999Z");
    }

    // At Dec 12 08:00Z (22:00 Dec 11 HST), session must STILL be directly editable / recorded, NOT locked
    const detail = (await service.getSessionDetail(
      teacherActor,
      openRes.ok ? openRes.data.id : ""
    )) as {
      ok: boolean;
      data?: {
        editableUntilIso: string;
        institutionTimezone: string;
      };
    };
    assert.equal(detail.ok, true);
    assert.equal(detail.data?.editableUntilIso, "2026-12-12T09:59:59.999Z");
    assert.equal(detail.data?.institutionTimezone, "Pacific/Honolulu");
    assert.equal(
      resolveSessionLifecycle({
        rawStatus: "finalized",
        academicDate: "2026-12-11",
        openedAtIso: "2026-12-11T19:30:00.000Z",
        timeZone: "Pacific/Honolulu",
        verifiedAtIso: "2026-12-11T19:35:00.000Z",
        editableUntilIso: "2026-12-12T09:59:59.999Z",
        now: honoluluInstant,
      }),
      "recorded"
    );

    // At Dec 12 10:00:01Z (00:00:01 Dec 12 HST), it transitions cleanly to locked
    assert.equal(
      resolveSessionLifecycle({
        rawStatus: "finalized",
        academicDate: "2026-12-11",
        openedAtIso: "2026-12-11T19:30:00.000Z",
        timeZone: "Pacific/Honolulu",
        verifiedAtIso: "2026-12-11T19:35:00.000Z",
        editableUntilIso: "2026-12-12T09:59:59.999Z",
        now: new Date("2026-12-12T10:00:01.000Z"),
      }),
      "locked"
    );

    // Student portal & calendar use Pacific/Honolulu too
    const stu = loaded.state.users.find((u) => u.role === "student")!;
    const studentActor = {
      id: stu.id,
      institutionId: loaded.state.institution.id,
      loginIdentifier: stu.loginIdentifier,
      displayName: stu.displayName,
      role: "student" as const,
      classId: stu.classId,
      studentId: stu.studentId,
      isClassTeacher: false,
    };
    const portalRes = (await service.getStudentPortalData(
      studentActor,
      honoluluInstant
    )) as {
      ok: boolean;
      data?: {
        todayDate: string;
        todayKolkata: string;
        institutionTimezone: string;
        institution: { timezone: string };
      };
    };
    assert.equal(portalRes.ok, true);
    assert.equal(portalRes.data?.todayDate, "2026-12-11");
    assert.equal(portalRes.data?.todayKolkata, "2026-12-11");
    assert.equal(portalRes.data?.institutionTimezone, "Pacific/Honolulu");
    assert.equal(portalRes.data?.institution.timezone, "Pacific/Honolulu");

    const calRes = (await service.getStudentMonthCalendar(
      studentActor,
      undefined,
      honoluluInstant
    )) as {
      ok: boolean;
      data?: {
        month: string;
        todayDate: string;
        institutionTimezone: string;
      };
    };
    assert.equal(calRes.ok, true);
    assert.equal(calRes.data?.month, "2026-12");
    assert.equal(calRes.data?.todayDate, "2026-12-11");
    assert.equal(calRes.data?.institutionTimezone, "Pacific/Honolulu");

    // Non-retroactive timetable edits allow effectiveFrom = 2026-12-11 in Honolulu at 2026-12-12T08:00Z!
    const okGuard = validateNonRetroactiveEdit({
      effectiveDate: "2026-12-11",
      todayDate: dash.data!.todayDate,
      finalizedDates: new Set(),
    });
    assert.equal(okGuard.ok, true);
    const pastGuard = validateNonRetroactiveEdit({
      effectiveDate: "2026-12-10",
      todayDate: dash.data!.todayDate,
      finalizedDates: new Set(),
    });
    assert.equal(pastGuard.ok, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Mandatory 6-timezone matrix resolves dates, minutes, and day-end UTC cutoffs accurately", () => {
  const instant = new Date("2026-12-11T19:00:00.000Z");

  const expected: Array<{
    tz: string;
    date: string;
    minutes: number;
    dayEndUtc: string;
  }> = [
    {
      tz: "Asia/Kolkata", // +05:30 => Dec 12 00:30
      date: "2026-12-12",
      minutes: 30,
      dayEndUtc: "2026-12-12T18:29:59.999Z",
    },
    {
      tz: "Asia/Kathmandu", // +05:45 => Dec 12 00:45
      date: "2026-12-12",
      minutes: 45,
      dayEndUtc: "2026-12-12T18:14:59.999Z",
    },
    {
      tz: "Pacific/Honolulu", // -10:00 => Dec 11 09:00
      date: "2026-12-11",
      minutes: 9 * 60,
      dayEndUtc: "2026-12-12T09:59:59.999Z",
    },
    {
      tz: "UTC", // +00:00 => Dec 11 19:00
      date: "2026-12-11",
      minutes: 19 * 60,
      dayEndUtc: "2026-12-11T23:59:59.999Z",
    },
    {
      tz: "America/New_York", // -05:00 (EST) => Dec 11 14:00
      date: "2026-12-11",
      minutes: 14 * 60,
      dayEndUtc: "2026-12-12T04:59:59.999Z",
    },
    {
      tz: "Pacific/Auckland", // +13:00 (NZDT) => Dec 12 08:00
      date: "2026-12-12",
      minutes: 8 * 60,
      dayEndUtc: "2026-12-12T10:59:59.999Z",
    },
  ];

  for (const row of expected) {
    const d = getInstitutionalDateString(instant, row.tz);
    assert.equal(d, row.date, `${row.tz} date mismatch`);
    assert.equal(
      getInstitutionalMinutesOfDay(instant, row.tz),
      row.minutes,
      `${row.tz} minutes mismatch`
    );
    assert.equal(
      computeInstitutionalDayEndUtcIso(d, row.tz),
      row.dayEndUtc,
      `${row.tz} day-end cutoff mismatch`
    );
  }
});

test("DST transitions, ambiguous folds, nonexistent spring-forward times, leap day, and year rollover", () => {
  // America/New_York 2026-03-08: 23-hour spring-forward day (EST -05:00 -> EDT -04:00 at 02:00)
  assert.equal(
    computeInstitutionalDayEndUtcIso("2026-03-08", "America/New_York"),
    "2026-03-09T03:59:59.999Z"
  );
  // Before spring-forward midnight boundary: 2026-03-08T04:59:59Z is still 2026-03-07 23:59:59 EST
  assert.equal(
    getInstitutionalDateString(new Date("2026-03-08T04:59:59.000Z"), "America/New_York"),
    "2026-03-07"
  );
  // Nonexistent local wall time 02:30 during spring-forward gap
  const springGap = resolveLocalDateTimeCandidates({
    academicDate: "2026-03-08",
    hour: 2,
    minute: 30,
    timeZone: "America/New_York",
  });
  assert.equal(springGap.kind, "nonexistent");
  assert.equal(springGap.instants.length, 0);
  // Compatible disambiguation shifts forward by gap to 03:30 EDT = 07:30Z
  assert.equal(
    resolveLocalDateTimeInstant({
      academicDate: "2026-03-08",
      hour: 2,
      minute: 30,
      timeZone: "America/New_York",
      disambiguation: "compatible",
    }).toISOString(),
    "2026-03-08T07:30:00.000Z"
  );

  // America/New_York 2026-11-01: 25-hour fall-back day (EDT -04:00 -> EST -05:00 at 02:00)
  assert.equal(
    computeInstitutionalDayEndUtcIso("2026-11-01", "America/New_York"),
    "2026-11-02T04:59:59.999Z"
  );
  const fallFold = resolveLocalDateTimeCandidates({
    academicDate: "2026-11-01",
    hour: 1,
    minute: 30,
    timeZone: "America/New_York",
  });
  assert.equal(fallFold.kind, "ambiguous");
  assert.deepEqual(
    fallFold.instants.map((d) => d.toISOString()),
    ["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"]
  );
  assert.equal(
    resolveLocalDateTimeInstant({
      academicDate: "2026-11-01",
      hour: 1,
      minute: 30,
      timeZone: "America/New_York",
      disambiguation: "earlier",
    }).toISOString(),
    "2026-11-01T05:30:00.000Z"
  );
  assert.equal(
    resolveLocalDateTimeInstant({
      academicDate: "2026-11-01",
      hour: 1,
      minute: 30,
      timeZone: "America/New_York",
      disambiguation: "later",
    }).toISOString(),
    "2026-11-01T06:30:00.000Z"
  );

  // Leap day 2028-02-29 & New Year's Eve rollover in New York vs UTC
  assert.equal(shiftCivilDate("2028-02-28", 1), "2028-02-29");
  assert.equal(shiftCivilDate("2028-02-29", 1), "2028-03-01");
  const nyeInstant = new Date("2027-01-01T02:00:00.000Z"); // Dec 31 21:00 EST in New York
  assert.equal(getInstitutionalDateString(nyeInstant, "UTC"), "2027-01-01");
  assert.equal(getInstitutionalDateString(nyeInstant, "America/New_York"), "2026-12-31");
});

test("Historical persisted editableUntilIso is respected verbatim and strict validation fails closed", () => {
  // Persisted legacy deadline is NOT overwritten even if institutional timezone is Honolulu
  assert.equal(
    resolveSessionLifecycle({
      rawStatus: "finalized",
      academicDate: "2026-12-10",
      openedAtIso: "2026-12-10T04:00:00.000Z",
      timeZone: "Pacific/Honolulu",
      verifiedAtIso: "2026-12-10T04:20:00.000Z",
      editableUntilIso: "2026-12-10T18:29:59.999Z",
      now: new Date("2026-12-10T19:00:00.000Z"),
    }),
    "locked"
  );

  // Strict IANA timezone checks reject offsets, POSIX forms, short names, blanks
  for (const invalid of ["", "   ", "+05:30", "-10:00", "EST5EDT", "IST", "Mars/Olympus", "Etc/GMT+5"]) {
    assert.equal(isValidIanaTimeZone(invalid), false, `Expected invalid timezone: ${invalid}`);
    assert.throws(
      () => assertValidIanaTimeZone(invalid, "test"),
      InvalidInstitutionTimezoneError
    );
  }
  for (const valid of ["UTC", "Etc/UTC", "Asia/Kolkata", "Pacific/Honolulu", "America/New_York", "Asia/Kathmandu", "Pacific/Auckland"]) {
    assert.equal(isValidIanaTimeZone(valid), true, `Expected valid timezone: ${valid}`);
  }

  // Dataset schema rejects missing timezone or fixed offset (fail closed)
  const missingTz = buildInstitutionDatasetForTimezone("UTC");
  delete (missingTz.institution as Record<string, unknown>).timezone;
  const missingResult = validateInstitutionDataset(missingTz);
  assert.equal(missingResult.ok, false);

  const offsetTz = buildInstitutionDatasetForTimezone("+05:30");
  const offsetResult = validateInstitutionDataset(offsetTz);
  assert.equal(offsetResult.ok, false);

  // Missing timezone throws in session-lifecycle and resolver helpers
  assert.throws(
    () =>
      computeEditableUntilIso({
        academicDate: "2026-12-11",
        openedAtIso: "2026-12-11T19:00:00.000Z",
        timeZone: "",
      }),
    InvalidInstitutionTimezoneError
  );
  assert.equal(formatInstitutionalTime("2026-12-12T08:00:00.000Z", "Pacific/Honolulu", { hour12: true }), "10:00 pm");
  assert.equal(formatInstitutionalTime("2026-12-12T08:00:00.000Z", "+05:30", { hour12: true }), "—");
});

test("Client/server timezone mismatch uses explicit institutional timezone (live card + schedule resolver)", () => {
  const sampleRules = [
    {
      id: "r1",
      classId: "c1",
      dayOfWeek: 5, // Friday (2026-12-11)
      periodSeq: 1,
      slotLabel: "H1",
      subjectId: "s1",
      teacherUserId: "t1",
      startLocalTime: "09:30",
      endLocalTime: "10:30",
      effectiveFrom: "2026-12-01",
      effectiveTo: null,
      version: 1,
    },
  ];
  const resolved = resolveScheduleForDate({
    rules: sampleRules,
    exceptions: [],
    academicDate: "2026-12-11",
    classId: "c1",
  });
  // At 2026-12-11T19:45:00Z, it is 09:45 AM Friday in Pacific/Honolulu (H1 active!),
  // whereas in UTC/IST it would already be night/Saturday.
  const active = resolveActiveOrNextPeriod({
    resolvedDay: resolved,
    now: new Date("2026-12-11T19:45:00.000Z"),
    timeZone: "Pacific/Honolulu",
  });
  assert.equal(active.activePeriods.length, 1);
  assert.equal(active.activePeriods[0].periodSeq, 1);

  const secs = getInstitutionalSecondsOfDay(
    new Date("2026-12-11T19:45:30.000Z"),
    "Pacific/Honolulu"
  );
  const homeState = resolveStudentHomeCardState({
    todayDate: "2026-12-11",
    nowMinutes: Math.floor(secs / 60),
    nowSeconds: secs,
    todayHoliday: false,
    todayPeriods: [
      {
        periodSeq: 1,
        slotLabel: "H1",
        subjectId: "s1",
        subjectCode: "CS101",
        subjectName: "C Programming",
        teacherName: "Faculty",
        startLocalTime: "09:30",
        endLocalTime: "10:30",
        cancelled: false,
        status: "pending",
      },
    ],
    weeklyRules: sampleRules,
  });
  assert.equal(homeState.kind, "live");
  if (homeState.kind === "live") {
    assert.equal(homeState.period.periodSeq, 1);
    assert.equal(homeState.minutesRemaining, 45);
  }
});
