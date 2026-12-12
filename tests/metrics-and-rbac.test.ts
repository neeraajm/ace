// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import test from "node:test";
import {
  canAmendPeriodRecord,
  classifyCalendarDay,
  computeAttendanceSummary,
  computeCalendarMonthSummary,
  computeClassesNeededForTarget,
  computeCumulativeAttendanceTrend,
  evaluateAttendanceHealth,
  extractUserInitials,
  parseStudentRosterCsv,
} from "../apps/web/src/features/attendance/metrics.ts";
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "../apps/web/src/features/auth/server/crypto.ts";

test("Class teacher can amend any period in their class while subject teachers only amend own periods", () => {
  const classTeacherId = "usr-class-teacher";
  const subjectTeacherA = "usr-teacher-a";
  const subjectTeacherB = "usr-teacher-b";

  // Class teacher amending a period marked by subject teacher A
  assert.equal(
    canAmendPeriodRecord({
      actorRole: "class_teacher",
      actorUserId: classTeacherId,
      sessionTeacherUserId: subjectTeacherA,
      classTeacherUserId: classTeacherId,
    }),
    true
  );

  // Subject teacher B cannot amend subject teacher A's period
  assert.equal(
    canAmendPeriodRecord({
      actorRole: "teacher",
      actorUserId: subjectTeacherB,
      sessionTeacherUserId: subjectTeacherA,
      classTeacherUserId: classTeacherId,
    }),
    false
  );

  // Subject teacher A CAN amend own period
  assert.equal(
    canAmendPeriodRecord({
      actorRole: "teacher",
      actorUserId: subjectTeacherA,
      sessionTeacherUserId: subjectTeacherA,
      classTeacherUserId: classTeacherId,
    }),
    true
  );

  // Co-faculty assigned to the same subject CAN amend co-taught session
  assert.equal(
    canAmendPeriodRecord({
      actorRole: "teacher",
      actorUserId: "usr-faculty-2",
      sessionTeacherUserId: "usr-faculty-1",
      classTeacherUserId: classTeacherId,
      subjectAssignedTeacherIds: ["usr-faculty-1", "usr-faculty-2"],
    }),
    true
  );

  // Student denied
  assert.equal(
    canAmendPeriodRecord({
      actorRole: "student",
      actorUserId: "usr-stu-01",
      sessionTeacherUserId: subjectTeacherA,
      classTeacherUserId: classTeacherId,
    }),
    false
  );
});

test("attendance metrics return N/A on zero denominator and compute percentages cleanly", () => {
  const empty = computeAttendanceSummary([]);
  assert.equal(empty.percentage, null);
  assert.equal(empty.displayPercentage, "N/A");

  const sample = computeAttendanceSummary([
    { subjectId: "CS301", academicDate: "2026-12-02", status: "present" },
    { subjectId: "CS301", academicDate: "2026-12-03", status: "late" },
    { subjectId: "CS301", academicDate: "2026-12-04", status: "absent" },
    { subjectId: "CS301", academicDate: "2026-12-04", status: "excused" },
    { subjectId: "CS301", academicDate: "2026-12-05", status: "pending" },
    { subjectId: "CS301", academicDate: "2026-12-05", status: "absent", periodCancelled: true },
  ]);

  assert.equal(sample.attendedEquivalent, 2); // present + late
  assert.equal(sample.eligibleConducted, 3); // present + late + absent
  assert.equal(sample.cancelledCount, 1);
  assert.equal(sample.excusedCount, 1);
  assert.equal(sample.pendingCount, 1);
  assert.equal(sample.percentage, 66.7);
  assert.equal(sample.displayPercentage, "66.7%");
});

test("calendar day classifier handles holiday, half_day, pending, future, and partial days", () => {
  assert.equal(
    classifyCalendarDay({
      academicDate: "2026-12-04",
      todayKolkata: "2026-12-05",
      isHoliday: true,
      periods: [],
    }),
    "holiday"
  );
  assert.equal(
    classifyCalendarDay({
      academicDate: "2026-12-04",
      todayKolkata: "2026-12-05",
      isHoliday: false,
      periods: [
        { cancelled: false, status: "present" },
        { cancelled: true, status: "pending" },
      ],
    }),
    "half_day"
  );
  assert.equal(
    classifyCalendarDay({
      academicDate: "2026-12-05",
      todayKolkata: "2026-12-05",
      isHoliday: false,
      periods: [
        { cancelled: false, status: "present" },
        { cancelled: false, status: "pending" },
      ],
    }),
    "pending"
  );
  assert.equal(
    classifyCalendarDay({
      academicDate: "2026-12-07",
      todayKolkata: "2026-12-05",
      isHoliday: false,
      periods: [{ cancelled: false, status: "pending" }],
    }),
    "future"
  );
});

test("CSV parser validates roll duplicates and auth hashes/cookies round-trip safely", () => {
  const csvRes = parseStudentRosterCsv(
    "rollNo,studentCode,displayName\n55,CSE24-55,Karan Malhotra\n55,CSE24-56,Dup Roll"
  );
  assert.equal(csvRes.rows.length, 1);
  assert.equal(csvRes.errors.length, 1);

  const hash = hashPassword("MySecretPass#1");
  assert.equal(verifyPassword("MySecretPass#1", hash), true);
  assert.equal(verifyPassword("WrongPass", hash), false);

  const token = signSessionToken("user-1", "inst-1");
  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.userId, "user-1");

  // Tamper check
  const tampered = `${token.slice(0, -3)}xxx`;
  assert.equal(verifySessionToken(tampered), null);
});

test("evaluateAttendanceHealth evaluates empty, below, approaching, and healthy tiers across custom targets", () => {
  const empty = evaluateAttendanceHealth({
    percentage: null,
    targetPercent: 75,
    warningMargin: 5,
  });
  assert.equal(empty.tier, "empty");

  const below = evaluateAttendanceHealth({
    percentage: 74.9,
    targetPercent: 75,
    warningMargin: 5,
  });
  assert.equal(below.tier, "below");

  const approaching = evaluateAttendanceHealth({
    percentage: 75,
    targetPercent: 75,
    warningMargin: 5,
  });
  assert.equal(approaching.tier, "approaching");

  const healthy = evaluateAttendanceHealth({
    percentage: 80,
    targetPercent: 75,
    warningMargin: 5,
  });
  assert.equal(healthy.tier, "healthy");

  const customBelow = evaluateAttendanceHealth({
    percentage: 78,
    targetPercent: 80,
    warningMargin: 5,
  });
  assert.equal(customBelow.tier, "below");

  const customApproaching = evaluateAttendanceHealth({
    percentage: 82,
    targetPercent: 80,
    warningMargin: 5,
  });
  assert.equal(customApproaching.tier, "approaching");

  const customHealthy = evaluateAttendanceHealth({
    percentage: 85,
    targetPercent: 80,
    warningMargin: 5,
  });
  assert.equal(customHealthy.tier, "healthy");
});

test("computeClassesNeededForTarget calculates consecutive sessions required", () => {
  assert.equal(computeClassesNeededForTarget(15, 22, 75), 6);
  assert.equal(computeClassesNeededForTarget(16, 20, 75), 0);
  assert.equal(computeClassesNeededForTarget(0, 0, 75), 0);
  assert.equal(computeClassesNeededForTarget(8, 12, 80), 8);
});

test("computeCalendarMonthSummary excludes holidays, pending, and cancelled hours cleanly", () => {
  const emptyMonth = computeCalendarMonthSummary([
    {
      academicDate: "2026-12-10",
      kind: "pending",
      periods: [
        { subjectCode: "CS301", cancelled: false, status: "pending" },
        { subjectCode: "HS301", cancelled: true, status: "absent" },
      ],
    },
    {
      academicDate: "2026-12-11",
      kind: "holiday",
      periods: [
        { subjectCode: "MA301", cancelled: false, status: "absent" },
      ],
    },
  ]);
  assert.equal(emptyMonth.eligibleConducted, 0);
  assert.equal(emptyMonth.percentage, null);
  assert.equal(emptyMonth.displayPercentage, "N/A");

  const recordedMonth = computeCalendarMonthSummary([
    {
      academicDate: "2026-12-02",
      kind: "full_present",
      periods: [
        { subjectCode: "CS301", cancelled: false, status: "present" },
        { subjectCode: "HS301", cancelled: false, status: "late" },
      ],
    },
    {
      academicDate: "2026-12-03",
      kind: "partial",
      periods: [
        { subjectCode: "CS301", cancelled: false, status: "absent" },
        { subjectCode: "HS301", cancelled: false, status: "excused" },
        { subjectCode: "MA301", cancelled: false, status: "pending" },
      ],
    },
  ]);
  assert.equal(recordedMonth.presentCount, 1);
  assert.equal(recordedMonth.lateCount, 1);
  assert.equal(recordedMonth.excusedCount, 1);
  assert.equal(recordedMonth.absentCount, 1);
  assert.equal(recordedMonth.pendingCount, 1);
  assert.equal(recordedMonth.attendedEquivalent, 2);
  assert.equal(recordedMonth.eligibleConducted, 3);
  assert.equal(recordedMonth.percentage, 66.7);
});

test("extractUserInitials handles multi-word, single-word, whitespace, missing, and unicode names", () => {
  assert.equal(extractUserInitials("Aarav Sharma"), "AS");
  assert.equal(extractUserInitials("Diya Nair"), "DN");
  assert.equal(extractUserInitials("Kabir   Raj   Verma"), "KV");
  assert.equal(extractUserInitials("  Meera  "), "M");
  assert.equal(extractUserInitials("ആരവ് ശ"), "ആശ");
  assert.equal(extractUserInitials("   "), null);
  assert.equal(extractUserInitials(undefined), null);
});

test("computeCumulativeAttendanceTrend computes cumulative progression (not averaged daily %)", () => {
  const trend = computeCumulativeAttendanceTrend([
    // Day 2 provided out of chronological order intentionally
    { subjectId: "sub-1", academicDate: "2026-12-02", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-02", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-02", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-02", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-02", status: "absent" },
    // Day 1: 5/5 present (100%)
    { subjectId: "sub-1", academicDate: "2026-12-01", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-01", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-01", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-01", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-01", status: "present" },
    // Day 3: 1 cancelled, 1 pending -> must NOT generate fake point
    { subjectId: "sub-1", academicDate: "2026-12-03", status: "absent", periodCancelled: true },
    { subjectId: "sub-1", academicDate: "2026-12-03", status: "pending" },
    // Day 4: 5 present (cumulatively 14/15 = 93.3%)
    { subjectId: "sub-1", academicDate: "2026-12-04", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-04", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-04", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-04", status: "present" },
    { subjectId: "sub-1", academicDate: "2026-12-04", status: "late" },
  ]);

  assert.equal(trend.length, 3);
  assert.deepEqual(
    trend.map((p) => [p.academicDate, p.attendedEquivalent, p.eligibleConducted, p.percentage]),
    [
      ["2026-12-01", 5, 5, 100],
      ["2026-12-02", 9, 10, 90],
      ["2026-12-04", 14, 15, 93.3],
    ],
  );
});

