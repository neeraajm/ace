// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import {
  DEFAULT_REQUIRED_ATTENDANCE_PERCENT,
  DEFAULT_WARNING_MARGIN_PERCENT,
  evaluateAttendanceHealth,
} from "@/features/attendance/metrics";
import { formatStudentSubjectLabel } from "@/features/timetable/schedule-resolver";
import type { StudentPortalPayload } from "../types";

interface SubjectAttendanceOverviewProps {
  portal: StudentPortalPayload;
}

export function SubjectAttendanceOverview({
  portal,
}: SubjectAttendanceOverviewProps) {
  const requiredPercent =
    portal.attendancePolicy?.requiredPercentage ??
    DEFAULT_REQUIRED_ATTENDANCE_PERCENT;
  const warningMargin =
    portal.attendancePolicy?.warningMargin ?? DEFAULT_WARNING_MARGIN_PERCENT;

  const showThresholdMarker = requiredPercent > 0 && requiredPercent < 100;

  return (
    <section
      aria-label="Subject-wise attendance"
      className="rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-xs sm:p-5 dark:border-[#1F1F1F] dark:bg-[#111111]"
    >
      <h2 className="mb-3.5 text-xs font-bold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
        Subject-Wise Attendance
      </h2>

      {portal.bySubject.length === 0 ? (
        <p className="py-3 text-xs text-[#52525B] dark:text-[#9CA3AF]">
          No enrolled courses found.
        </p>
      ) : (
        <div className="space-y-4">
          {portal.bySubject.map((sub) => {
            const subInfo = formatStudentSubjectLabel({
              subjectCode: sub.code,
              subjectName: sub.name,
              shortLabel: sub.shortLabel,
            });
            const hasRecords =
              sub.summary.eligibleConducted > 0 &&
              sub.summary.percentage !== null;
            const health = evaluateAttendanceHealth({
              percentage: sub.summary.percentage,
              targetPercent: requiredPercent,
              warningMargin,
            });

            const pctColor =
              health.tier === "healthy"
                ? "text-[#166534] dark:text-[#4ADE80]"
                : health.tier === "approaching"
                  ? "text-[#92400E] dark:text-[#FBBF24]"
                  : health.tier === "below"
                    ? "text-[#B91C1C] dark:text-[#F87171]"
                    : "text-[#52525B] dark:text-[#9CA3AF]";

            const barColor =
              health.tier === "healthy"
                ? "bg-[#16A34A]"
                : health.tier === "approaching"
                  ? "bg-[#F59E0B]"
                  : health.tier === "below"
                    ? "bg-[#EF4444]"
                    : "bg-[#9CA3AF]";

            const widthPct = hasRecords
              ? Math.min(100, Math.max(0, sub.summary.percentage ?? 0))
              : 0;

            return (
              <div key={sub.subjectId} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="min-w-0 flex-1 truncate text-xs">
                    <span className="font-bold text-[#111111] dark:text-white">
                      {subInfo.label}
                    </span>
                    <span className="ml-1.5 text-[11px] font-normal text-[#52525B] dark:text-[#9CA3AF]">
                      {subInfo.detail}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-bold tabular-nums ${pctColor}`}
                  >
                    {hasRecords
                      ? sub.summary.displayPercentage
                      : "No records yet"}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[#52525B] tabular-nums dark:text-[#9CA3AF]">
                  <span>
                    {hasRecords
                      ? `${sub.summary.attendedEquivalent} / ${sub.summary.eligibleConducted} hours`
                      : "0 confirmed hours"}
                    {sub.summary.excusedCount > 0
                      ? ` · ${sub.summary.excusedCount} excused`
                      : ""}
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-label={`${subInfo.label} attendance`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={hasRecords ? Math.round(widthPct) : undefined}
                  aria-valuetext={
                    hasRecords ? sub.summary.displayPercentage : "No records yet"
                  }
                  className="relative h-2 w-full rounded-full bg-[#F5F6F8] dark:bg-[#1F1F1F]"
                >
                  {hasRecords && (
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${barColor}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  )}
                  {showThresholdMarker && (
                    <span
                      aria-hidden="true"
                      style={{ left: `${requiredPercent}%` }}
                      className="absolute -top-[3px] h-3.5 w-0.5 -translate-x-1/2 rounded-full bg-[#111111]/65 dark:bg-white/75"
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
