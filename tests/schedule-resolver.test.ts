// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import test from "node:test";
import demoFixture from "../apps/web/src/server/fixtures/demo-college.json" with { type: "json" };
import { getInstitutionalSecondsOfDay } from "../apps/web/src/lib/time/institutional-time.ts";
import { ensureTsHooksRegistered } from "./postgres/ts-loader.ts";

ensureTsHooksRegistered();

const {
  buildStudentDayTimeline,
  canManageClassTimetable,
  canShiftCalendarMonth,
  clampCalendarDateToRange,
  clampCalendarMonthToRange,
  computeCampusModeWindow,
  formatStudentSubjectLabel,
  getAvailableCalendarYears,
  getMaxCalendarYear,
  MIN_CALENDAR_YEAR,
  resolveActiveOrNextPeriod,
  resolveActiveTimetableHourSeq,
  resolveScheduleForDate,
  resolveStudentHomeCardState,
  validateNonRetroactiveEdit,
} = await import("../apps/web/src/features/timetable/schedule-resolver.ts");

test("schedule resolver honors Mon-Fri elective slots and student course filtering cleanly", () => {
  const csClass = demoFixture.classes.find((c) => c.code === "CS-2026-S3")!;
  const subIdByCode = new Map(demoFixture.subjects.map((s) => [s.code, s.id]));
  const userIdByLogin = new Map(demoFixture.staff.map((s) => [s.loginIdentifier, s.id]));
  const rules = demoFixture.timetableRules.map((r) => ({
    id: r.id,
    classId:
      r.classCode === "CS-2026-S3" ? csClass.id : demoFixture.classes[1].id,
    dayOfWeek: r.dayOfWeek,
    periodSeq: r.periodSeq,
    slotLabel: r.slotLabel,
    subjectId: subIdByCode.get(r.subjectCode)!,
    teacherUserId: userIdByLogin.get(r.teacherLoginIdentifier)!,
    startLocalTime: r.startLocalTime,
    endLocalTime: r.endLocalTime,
    effectiveFrom: r.effectiveFrom,
    effectiveTo: r.effectiveTo,
    version: r.version,
  }));

  // 2026-12-07 is a Monday (CS301, CS302, MA301, P4 parallel AI301/SEC301, P5 CS303L)
  const resolvedAll = resolveScheduleForDate({
    rules,
    exceptions: [],
    academicDate: "2026-12-07",
    classId: csClass.id,
  });

  assert.equal(resolvedAll.isHoliday, false);
  assert.equal(resolvedAll.periods.length, 6);

  // Filter strictly for Roll #1 (Aarav Sharma) who takes AI301 elective -> 5 periods on Monday
  const stu1 = demoFixture.students.find(
    (s) => s.classCode === "CS-2026-S3" && s.rollNo === 1,
  )!;
  const stu1SubjectIds = new Set(
    stu1.enrolledSubjectCodes.map((code) => subIdByCode.get(code)!),
  );
  const resolvedStu1 = resolveScheduleForDate({
    rules,
    exceptions: [
      {
        id: "ex-cancel-p3",
        classId: csClass.id,
        academicDate: "2026-12-07",
        type: "cancellation",
        targetPeriodSeq: 3,
        reason: "Faculty meeting",
        confirmed: true,
        payload: {},
      },
    ],
    academicDate: "2026-12-07",
    classId: csClass.id,
    enrolledSubjectIds: stu1SubjectIds,
  });

  assert.equal(resolvedStu1.periods.length, 5);
  assert.equal(resolvedStu1.periods[0].subjectId, subIdByCode.get("CS301"));
  assert.equal(resolvedStu1.periods[1].subjectId, subIdByCode.get("CS302"));
  assert.equal(resolvedStu1.periods[2].cancelled, true);
  assert.equal(resolvedStu1.periods[3].subjectId, subIdByCode.get("AI301"));
  assert.equal(resolvedStu1.periods[4].subjectId, subIdByCode.get("CS303L"));

  // 10:25 IST = 04:55 UTC -> Period 2 (10:00..10:55 IST) is active for Roll #1
  const morningUtc = new Date("2026-12-07T04:55:00.000Z");
  const periodMatch = resolveActiveOrNextPeriod({
    resolvedDay: resolvedStu1,
    now: morningUtc,
    timeZone: "Asia/Kolkata",
  });
  assert.equal(periodMatch.activePeriods.length, 1);
  assert.equal(periodMatch.activePeriods[0].periodSeq, 2);
  assert.equal(periodMatch.activePeriods[0].subjectId, subIdByCode.get("CS302"));
  assert.equal(periodMatch.ambiguous, false);

  const windowInside = computeCampusModeWindow({
    resolvedDay: resolvedStu1,
    now: morningUtc,
    timeZone: "Asia/Kolkata",
  });
  assert.equal(windowInside.active, true);
  assert.equal(windowInside.windowStartLocal, "08:45");
  assert.equal(windowInside.windowEndLocal, "15:15");

  // 20:00 IST = 14:30 UTC -> Outside Campus Mode window
  const nightUtc = new Date("2026-12-07T14:30:00.000Z");
  assert.equal(
    computeCampusModeWindow({
      resolvedDay: resolvedStu1,
      now: nightUtc,
      timeZone: "Asia/Kolkata",
    }).active,
    false
  );
});

test("Class teacher timetable RBAC and non-retroactive guards (AT-23 & AT-25)", () => {
  const csTeacherId = demoFixture.staff.find(
    (s) => s.loginIdentifier === "ananya.menon",
  )!.id;
  assert.equal(
    canManageClassTimetable({
      actorRole: "class_teacher",
      actorUserId: csTeacherId,
      classTeacherUserId: csTeacherId,
    }),
    true
  );
  assert.equal(
    canManageClassTimetable({
      actorRole: "teacher",
      actorUserId: "usr-other-faculty",
      classTeacherUserId: csTeacherId,
    }),
    false
  );
  assert.equal(
    canManageClassTimetable({
      actorRole: "student",
      actorUserId: "usr-student-1",
      classTeacherUserId: csTeacherId,
    }),
    false
  );

  const finalized = new Set(["2026-12-05"]);
  assert.equal(
    validateNonRetroactiveEdit({
      effectiveDate: "2026-12-04",
      todayKolkata: "2026-12-05",
      finalizedDates: finalized,
    }).ok,
    false
  );
  assert.equal(
    validateNonRetroactiveEdit({
      effectiveDate: "2026-12-05",
      todayKolkata: "2026-12-05",
      finalizedDates: finalized,
    }).ok,
    false
  );
  assert.equal(
    validateNonRetroactiveEdit({
      effectiveDate: "2026-12-07",
      todayKolkata: "2026-12-05",
      finalizedDates: finalized,
    }).ok,
    true
  );
});

test("student home live-hour card resolver handles live, breaks, off-hours, and holidays", () => {
  const todayPeriods = [
    {
      periodSeq: 1,
      subjectCode: "CS301",
      subjectName: "Data Structures & Algorithms",
      teacherName: "Prof. Ananya Menon",
      startLocalTime: "09:30",
      endLocalTime: "10:30",
      status: "present" as const,
      sessionId: "s1",
    },
    {
      periodSeq: 2,
      subjectCode: "HS301",
      subjectName: "Technical Writing & Ethics",
      teacherName: "Ms. Elena George",
      startLocalTime: "10:40",
      endLocalTime: "11:35",
      status: "pending" as const,
      sessionId: null,
    },
    {
      periodSeq: 3,
      subjectCode: "MA301",
      subjectName: "Discrete Mathematics",
      teacherName: "Ms. Priya Sen",
      startLocalTime: "11:40",
      endLocalTime: "12:40",
      status: "pending" as const,
      sessionId: null,
    },
    {
      periodSeq: 4,
      subjectCode: "CS303L",
      subjectName: "Algorithms Lab",
      teacherName: "Prof. Ananya Menon",
      startLocalTime: "13:25",
      endLocalTime: "14:25",
      status: "pending" as const,
      sessionId: null,
    },
  ];
  const weeklyRules = [
    {
      dayOfWeek: 1,
      periodSeq: 1,
      subjectCode: "CS301",
      subjectName: "Data Structures & Algorithms",
      teacherName: "Prof. Ananya Menon",
      startLocalTime: "09:30",
      endLocalTime: "10:30",
    },
    {
      dayOfWeek: 5,
      periodSeq: 1,
      subjectCode: "MA301",
      subjectName: "Discrete Mathematics",
      teacherName: "Ms. Priya Sen",
      startLocalTime: "09:30",
      endLocalTime: "10:30",
    },
  ];

  // Before hours (09:05 = 545 mins)
  const before = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 9 * 60 + 5,
    todayHoliday: false,
    todayPeriods,
    weeklyRules,
  });
  assert.equal(before.kind, "before_hours");
  if (before.kind === "before_hours") {
    assert.equal(before.minutesUntilStart, 25);
    assert.equal(before.firstPeriod.periodSeq, 1);
  }

  // Live hour (11:50 = 710 mins -> Hour 3, 50m left)
  const live = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 11 * 60 + 50,
    todayHoliday: false,
    todayPeriods,
    weeklyRules,
  });
  assert.equal(live.kind, "live");
  if (live.kind === "live") {
    assert.equal(live.period.periodSeq, 3);
    assert.equal(live.minutesRemaining, 50);
  }

  // Lunch break at 12:55 -> Up next Hour 4 in 30m
  const lunch = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 12 * 60 + 55,
    todayHoliday: false,
    todayPeriods,
    weeklyRules,
  });
  assert.equal(lunch.kind, "break");
  if (lunch.kind === "break") {
    assert.equal(lunch.breakLabel, "Lunch Break");
    assert.equal(lunch.nextPeriod.periodSeq, 4);
    assert.equal(lunch.minutesUntilNext, 30);
  }

  // After hours on Thursday -> Tomorrow Friday Hour 1
  const after = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 16 * 60,
    todayHoliday: false,
    todayPeriods,
    weeklyRules,
  });
  assert.equal(after.kind, "after_hours");
  if (after.kind === "after_hours") {
    assert.equal(after.recordedCount, 1);
    assert.equal(after.attendedCount, 1);
    assert.equal(after.pendingCount, 3);
    assert.equal(after.nextClass?.dayLabel, "Tomorrow");
  }

  // Weekend Saturday -> Off Day, Next Monday Hour 1
  const weekend = resolveStudentHomeCardState({
    todayKolkata: "2026-12-12",
    nowMinutesKolkata: 11 * 60,
    todayHoliday: false,
    todayPeriods: [],
    weeklyRules,
  });
  assert.equal(weekend.kind, "off_day");
  if (weekend.kind === "off_day") {
    assert.equal(weekend.isWeekend, true);
    assert.equal(weekend.isHoliday, false);
    assert.equal(weekend.nextClass?.dayLabel, "Monday");
  }

  // Holiday
  const holiday = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 10 * 60,
    todayHoliday: true,
    todayHolidayReason: "College Day",
    todayPeriods: [],
    weeklyRules,
  });
  assert.equal(holiday.kind, "off_day");
  if (holiday.kind === "off_day") {
    assert.equal(holiday.isHoliday, true);
    assert.equal(holiday.reason, "College Day");
  }
});

test("student subject formatter derives concise labels cleanly from institutional subject data", () => {
  assert.deepEqual(
    formatStudentSubjectLabel({
      subjectCode: "CS301",
      subjectName: "Data Structures & Algorithms",
      shortLabel: "DSA",
      slotLabel: "CORE",
    }),
    { label: "DSA", detail: "Data Structures & Algorithms" }
  );
  assert.deepEqual(
    formatStudentSubjectLabel({
      subjectCode: "CS303L",
      subjectName: "Algorithms Lab",
      shortLabel: "DSA",
      slotLabel: "LAB",
    }),
    { label: "DSA LAB", detail: "Algorithms Lab" }
  );
  assert.deepEqual(
    formatStudentSubjectLabel({
      subjectCode: "EC102",
      subjectName: "Quantitative Methods I",
      slotLabel: "MINOR",
    }),
    { label: "MINOR", detail: "Quantitative Methods I" }
  );
  assert.deepEqual(
    formatStudentSubjectLabel({
      subjectCode: "BIO204",
      subjectName: "Track A — Molecular Genetics (Lab)",
    }),
    { label: "Molecular Genetics", detail: "BIO204" }
  );
});

test("student timetable timeline includes all break tiers when enabled and ignores unscheduled holes", () => {
  const thursdayRules = [
    {
      dayOfWeek: 4,
      periodSeq: 1,
      slotLabel: "LAB",
      subjectCode: "CS303L",
      subjectName: "Algorithms Lab",
      teacherName: "Prof. Ananya Menon",
      startLocalTime: "09:30",
      endLocalTime: "10:30",
    },
    {
      dayOfWeek: 4,
      periodSeq: 2,
      slotLabel: "AEC",
      subjectCode: "HS301",
      subjectName: "Technical Writing & Ethics",
      teacherName: "Ms. Elena George",
      startLocalTime: "10:40",
      endLocalTime: "11:35",
    },
    {
      dayOfWeek: 4,
      periodSeq: 3,
      slotLabel: "ELECTIVE",
      subjectCode: "AI301",
      subjectName: "Foundations of Machine Intelligence",
      teacherName: "Dr. Vikram Joshi",
      startLocalTime: "11:40",
      endLocalTime: "12:40",
    },
    {
      dayOfWeek: 4,
      periodSeq: 4,
      slotLabel: "CORE",
      subjectCode: "CS302",
      subjectName: "Database Management Systems",
      teacherName: "Dr. Vikram Joshi",
      startLocalTime: "13:25",
      endLocalTime: "14:25",
    },
    {
      dayOfWeek: 4,
      periodSeq: 5,
      slotLabel: "MINOR",
      subjectCode: "MA301",
      subjectName: "Discrete Mathematics",
      teacherName: "Ms. Priya Sen",
      startLocalTime: "14:30",
      endLocalTime: "15:30",
    },
  ];

  // Breaks hidden (default)
  const compact = buildStudentDayTimeline(thursdayRules, { includeBreaks: false });
  assert.equal(compact.length, 5);
  assert.equal(compact.every((e) => e.kind === "class"), true);

  // Breaks shown -> 5 classes + 4 breaks (10m Morning, 5m Short, 45m Lunch, 5m Short)
  const withBreaks = buildStudentDayTimeline(thursdayRules, { includeBreaks: true });
  assert.equal(withBreaks.length, 9);
  const breaks = withBreaks.filter((e) => e.kind === "break");
  assert.equal(breaks.length, 4);
  assert.deepEqual(
    breaks.map((b) => [b.label, b.tier, b.durationMinutes]),
    [
      ["Morning Break", "medium", 10],
      ["Short Break", "short", 5],
      ["Lunch Break", "lunch", 45],
      ["Short Break", "short", 5],
    ]
  );

  // Non-consecutive gap (e.g. Hour 2 unscheduled) must NOT fabricate a break across Hours 1 -> 3
  const withMissingHour2 = buildStudentDayTimeline(
    thursdayRules.filter((r) => r.periodSeq !== 2),
    { includeBreaks: true }
  );
  assert.equal(withMissingHour2.filter((e) => e.kind === "break").length, 2);
});

test("resolveStudentHomeCardState computes live & break progressPercent and institutional seconds cleanly", () => {
  const sec = getInstitutionalSecondsOfDay(
    new Date("2026-12-10T04:15:30Z"),
    "Asia/Kolkata"
  );
  assert.equal(sec, 9 * 3600 + 45 * 60 + 30);

  const rules = [
    {
      dayOfWeek: 4,
      periodSeq: 1,
      slotLabel: "LAB",
      subjectCode: "CS303L",
      subjectName: "Algorithms Lab",
      teacherName: "Prof. Ananya Menon",
      startLocalTime: "09:30",
      endLocalTime: "10:30",
    },
    {
      dayOfWeek: 4,
      periodSeq: 2,
      slotLabel: "AEC",
      subjectCode: "HS301",
      subjectName: "Technical Writing & Ethics",
      teacherName: "Ms. Elena George",
      startLocalTime: "10:40",
      endLocalTime: "11:35",
    },
  ];
  const periods = rules.map((r) => ({
    ...r,
    status: "pending" as const,
    sessionId: null,
  }));

  const startLive = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 9 * 60 + 30,
    nowSecondsKolkata: 9 * 3600 + 30 * 60,
    todayHoliday: false,
    todayPeriods: periods,
    weeklyRules: rules,
  });
  assert.equal(startLive.kind, "live");
  if (startLive.kind === "live") {
    assert.equal(startLive.progressPercent, 0);
  }

  const midLive = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 10 * 60,
    nowSecondsKolkata: 10 * 3600,
    todayHoliday: false,
    todayPeriods: periods,
    weeklyRules: rules,
  });
  assert.equal(midLive.kind, "live");
  if (midLive.kind === "live") {
    assert.equal(midLive.progressPercent, 50);
  }

  const midBreak = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 10 * 60 + 35,
    nowSecondsKolkata: 10 * 3600 + 35 * 60,
    todayHoliday: false,
    todayPeriods: periods,
    weeklyRules: rules,
  });
  assert.equal(midBreak.kind, "break");
  if (midBreak.kind === "break") {
    assert.equal(midBreak.progressPercent, 50);
    assert.equal(midBreak.breakStartLocalTime, "10:30");
    assert.equal(midBreak.breakEndLocalTime, "10:40");
  }
});

test("resolveActiveTimetableHourSeq highlights active hour ONLY on matching current academic day", () => {
  const thursdayRules = [
    {
      dayOfWeek: 4,
      periodSeq: 1,
      slotLabel: "LAB",
      subjectCode: "CS303L",
      subjectName: "Algorithms Lab",
      teacherName: "Prof. Ananya Menon",
      startLocalTime: "09:30",
      endLocalTime: "10:30",
    },
    {
      dayOfWeek: 4,
      periodSeq: 2,
      slotLabel: "AEC",
      subjectCode: "HS301",
      subjectName: "Technical Writing & Ethics",
      teacherName: "Ms. Elena George",
      startLocalTime: "10:40",
      endLocalTime: "11:35",
    },
  ];
  const periods = thursdayRules.map((r) => ({
    ...r,
    status: "pending" as const,
    sessionId: null,
  }));

  // 2026-12-10 is Thursday (dow=4) at 10:00 IST -> Period 1 live
  const liveState = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 10 * 60,
    todayHoliday: false,
    todayPeriods: periods,
    weeklyRules: thursdayRules,
  });

  // Viewing THU (dow=4) -> highlights H1
  assert.equal(
    resolveActiveTimetableHourSeq({
      todayKolkata: "2026-12-10",
      selectedWeekday: 4,
      homeCardState: liveState,
    }),
    1,
  );

  // Viewing FRI (dow=5) -> no highlight even while H1 is live today
  assert.equal(
    resolveActiveTimetableHourSeq({
      todayKolkata: "2026-12-10",
      selectedWeekday: 5,
      homeCardState: liveState,
    }),
    null,
  );

  // During break -> no highlight even on today
  const breakState = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 10 * 60 + 35,
    todayHoliday: false,
    todayPeriods: periods,
    weeklyRules: thursdayRules,
  });
  assert.equal(
    resolveActiveTimetableHourSeq({
      todayKolkata: "2026-12-10",
      selectedWeekday: 4,
      homeCardState: breakState,
    }),
    null,
  );

  // Holiday Thursday -> no highlight
  const holidayState = resolveStudentHomeCardState({
    todayKolkata: "2026-12-10",
    nowMinutesKolkata: 10 * 60,
    todayHoliday: true,
    todayHolidayReason: "Public Holiday",
    todayPeriods: periods,
    weeklyRules: thursdayRules,
  });
  assert.equal(
    resolveActiveTimetableHourSeq({
      todayKolkata: "2026-12-10",
      selectedWeekday: 4,
      homeCardState: holidayState,
    }),
    null,
  );

  // Saturday (2026-12-12) viewing MON (dow=1) -> no highlight
  const weekendState = resolveStudentHomeCardState({
    todayKolkata: "2026-12-12",
    nowMinutesKolkata: 10 * 60,
    todayHoliday: false,
    todayPeriods: [],
    weeklyRules: thursdayRules,
  });
  assert.equal(
    resolveActiveTimetableHourSeq({
      todayKolkata: "2026-12-12",
      selectedWeekday: 1,
      homeCardState: weekendState,
    }),
    null,
  );
});

test("calendar year range dynamically spans MIN_CALENDAR_YEAR (2020) to current IST year and enforces boundaries", () => {
  assert.equal(MIN_CALENDAR_YEAR, 2020);
  assert.equal(getMaxCalendarYear("2026-12-10"), 2026);
  assert.equal(getMaxCalendarYear("2028-01-01"), 2028);

  assert.deepEqual(
    getAvailableCalendarYears("2026-12-10"),
    [2020, 2021, 2022, 2023, 2024, 2025, 2026],
  );
  assert.deepEqual(
    getAvailableCalendarYears("2027-03-15"),
    [2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027],
  );

  // Month boundary checks
  assert.equal(canShiftCalendarMonth("2020-01", -1, "2026-12-10"), false);
  assert.equal(canShiftCalendarMonth("2020-01", 1, "2026-12-10"), true);
  assert.equal(canShiftCalendarMonth("2026-12", 1, "2026-12-10"), false);
  assert.equal(canShiftCalendarMonth("2026-06", 1, "2026-12-10"), true); // Future months in current year stay allowed
  assert.equal(canShiftCalendarMonth("2026-12", 1, "2027-01-01"), true);

  // Clamping out-of-range months and dates
  assert.equal(clampCalendarMonthToRange("2019-12", "2026-12-10"), "2020-01");
  assert.equal(clampCalendarMonthToRange("2028-05", "2026-12-10"), "2026-12");
  assert.equal(clampCalendarDateToRange("2018-04-12", "2026-12-10"), "2020-01-01");
  assert.equal(clampCalendarDateToRange("2030-01-05", "2026-12-10"), "2026-12-31");
});
