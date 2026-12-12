// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import "./ts-loader.ts";
import type { InstitutionDataset } from "../../apps/web/src/server/datasets/institution-dataset-schema.ts";
import { hashPassword } from "../../apps/web/src/features/auth/server/crypto.ts";

export interface SyntheticDatasetOptions {
  classCount: number;
  studentsPerClass: number;
  institutionName?: string;
  institutionCode?: string;
  timezone?: string;
  requiredAttendancePercent?: number;
  studentIdentifierLabel?: string;
  sharedPasswordHash?: string;
}

/**
 * Generates an `ace-institution-v1` compliant synthetic dataset at arbitrary
 * scale (`42` -> `500` -> `2,000`+ students) using zero real institutional data.
 */
export function generateSyntheticInstitutionDataset(
  opts: SyntheticDatasetOptions
): InstitutionDataset {
  const passwordHash = opts.sharedPasswordHash ?? hashPassword("ScaleSynthetic#2026");
  const classes: InstitutionDataset["classes"] = [];
  const staff: InstitutionDataset["staff"] = [
    {
      loginIdentifier: "scale.admin",
      displayName: "Scale Admin",
      role: "admin",
      classCode: null,
      passwordHash,
    },
  ];
  const subjects: InstitutionDataset["subjects"] = [];
  const timetableRules: InstitutionDataset["timetableRules"] = [];
  const students: InstitutionDataset["students"] = [];

  // Shared core teachers across departments so staff stays realistic.
  const sharedTeacherLogins: string[] = [];
  const sharedTeacherCount = Math.max(4, Math.min(20, opts.classCount));
  for (let t = 1; t <= sharedTeacherCount; t++) {
    const login = `teacher.shared.${String(t).padStart(2, "0")}`;
    sharedTeacherLogins.push(login);
    staff.push({
      loginIdentifier: login,
      displayName: `Faculty Shared ${t}`,
      role: "teacher",
      classCode: null,
      passwordHash,
    });
  }

  for (let c = 1; c <= opts.classCount; c++) {
    const clsSuffix = String(c).padStart(2, "0");
    const classCode = `SC-${clsSuffix}`;
    const classTeacherLogin = `ct.class.${clsSuffix}`;

    staff.push({
      loginIdentifier: classTeacherLogin,
      displayName: `Class Teacher ${c}`,
      role: "class_teacher",
      classCode,
      passwordHash,
    });

    classes.push({
      code: classCode,
      displayCode: String(100 + c),
      name: `Synthetic Program Batch ${c}`,
      department: `Department ${((c - 1) % 5) + 1}`,
      program: `B.Sc. Scale ${((c - 1) % 3) + 1}`,
      semesterLabel: `Semester ${((c - 1) % 6) + 1}`,
      batchLabel: "Batch 2026",
      classTeacherLoginIdentifier: classTeacherLogin,
    });

    const classSubjectCodes: string[] = [];
    for (let s = 1; s <= 5; s++) {
      const subCode = `SUB${clsSuffix}0${s}`;
      const assignedTeacher =
        s === 1
          ? classTeacherLogin
          : sharedTeacherLogins[(c + s) % sharedTeacherLogins.length];
      classSubjectCodes.push(subCode);
      subjects.push({
        code: subCode,
        name: `Synthetic Course ${c}.${s}`,
        shortLabel: s === 1 ? "MAJOR" : `PAPER ${s}`,
        slotGroup: s === 1 ? "MAJOR" : `MINOR_${s}`,
        teacherLoginIdentifiers: [assignedTeacher],
      });
    }

    const periodSlots = [
      ["09:30", "10:30"],
      ["10:40", "11:35"],
      ["11:40", "12:40"],
      ["13:25", "14:25"],
      ["14:30", "15:30"],
    ] as const;

    for (let day = 1; day <= 5; day++) {
      for (let p = 1; p <= 5; p++) {
        const subIdx = (day + p - 2) % classSubjectCodes.length;
        const subCode = classSubjectCodes[subIdx];
        const teacherLogin =
          subIdx === 0
            ? classTeacherLogin
            : sharedTeacherLogins[(c + subIdx + 1) % sharedTeacherLogins.length];
        timetableRules.push({
          classCode,
          dayOfWeek: day,
          periodSeq: p,
          slotLabel: p === 1 ? "MAJOR" : `HOUR ${p}`,
          subjectCode: subCode,
          teacherLoginIdentifier: teacherLogin,
          startLocalTime: periodSlots[p - 1][0],
          endLocalTime: periodSlots[p - 1][1],
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          version: 1,
        });
      }
    }

    for (let r = 1; r <= opts.studentsPerClass; r++) {
      const globalNum = (c - 1) * opts.studentsPerClass + r;
      students.push({
        classCode,
        rollNo: r,
        studentCode: `SC2026-${String(globalNum).padStart(5, "0")}`,
        loginIdentifier: `student.${String(globalNum).padStart(5, "0")}`,
        displayName: `Student ${String(globalNum).padStart(5, "0")}`,
        enrolledSubjectCodes: classSubjectCodes,
        enrollmentStatus: "active",
        passwordHash,
      });
    }
  }

  return {
    schemaVersion: "ace-institution-v1",
    institution: {
      code: opts.institutionCode ?? "SYNTH",
      name: opts.institutionName ?? "Synthetic Scale Academy",
      shortName: "Synth Academy",
      timezone: opts.timezone ?? "Asia/Kolkata",
      activePolicyVersion: 1,
      config: {
        requiredAttendancePercent: opts.requiredAttendancePercent ?? 75,
        warningMarginPercent: 5,
        studentIdentifierLabel: opts.studentIdentifierLabel ?? "Student ID",
        academicYearLabel: "2026-27",
      },
    },
    classes,
    staff,
    subjects,
    timetableRules,
    students,
    calendarExceptions: [],
  };
}
