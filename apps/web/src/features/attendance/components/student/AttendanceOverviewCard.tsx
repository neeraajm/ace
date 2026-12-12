// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { ChevronRight } from "lucide-react";
import {
  type AttendanceHealthTier,
  DEFAULT_REQUIRED_ATTENDANCE_PERCENT,
  DEFAULT_WARNING_MARGIN_PERCENT,
  evaluateAttendanceHealth,
} from "@/features/attendance/metrics";
import type { StudentPortalPayload } from "./types";

interface AttendanceOverviewCardProps {
  portal: StudentPortalPayload | null;
  loading: boolean;
  onOpenCourses: () => void;
}

const TIER_STYLES: Record<
  AttendanceHealthTier,
  { badge: string; bar: string }
> = {
  healthy: {
    badge: "text-[#166534] dark:text-[#4ADE80]",
    bar: "bg-[#16A34A]",
  },
  approaching: {
    badge: "text-[#92400E] dark:text-[#FBBF24]",
    bar: "bg-[#F59E0B]",
  },
  below: {
    badge: "text-[#B91C1C] dark:text-[#F87171]",
    bar: "bg-[#EF4444]",
  },
  empty: {
    badge: "text-[#52525B] dark:text-[#9CA3AF]",
    bar: "bg-[#9CA3AF]",
  },
};

export function AttendanceOverviewCard({
  portal,
  loading,
  onOpenCourses,
}: AttendanceOverviewCardProps) {
  if (loading && !portal) {
    return (
      <section
        aria-label="Attendance overview loading"
        className="animate-pulse rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 dark:border-[#1F1F1F] dark:bg-[#111111]"
      >
        <div className="h-4 w-40 rounded bg-[#E5E7EB] dark:bg-[#262626]" />
        <div className="mt-3 h-7 w-24 rounded bg-[#E5E7EB] dark:bg-[#262626]" />
        <div className="mt-3 h-2 w-full rounded-full bg-[#E5E7EB] dark:bg-[#262626]" />
      </section>
    );
  }

  if (!portal) return null;

  const targetPct =
    portal.attendancePolicy?.requiredPercentage ??
    DEFAULT_REQUIRED_ATTENDANCE_PERCENT;
  const warningMargin =
    portal.attendancePolicy?.warningMargin ?? DEFAULT_WARNING_MARGIN_PERCENT;

  const { overall } = portal;
  const hasRecords = overall.eligibleConducted > 0 && overall.percentage !== null;
  const health = evaluateAttendanceHealth({
    percentage: overall.percentage,
    targetPercent: targetPct,
    warningMargin,
  });
  const styles = TIER_STYLES[health.tier];
  const anySubjectBelowTarget = portal.bySubject.some(
    (s) => s.summary.percentage !== null && s.summary.percentage < targetPct,
  );
  const clampedPct =
    overall.percentage !== null
      ? Math.min(100, Math.max(0, overall.percentage))
      : 0;

  return (
    <section
      aria-label="Attendance Overview"
      className="rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]"
    >
      <button
        type="button"
        onClick={onOpenCourses}
        className="flex w-full items-center justify-between gap-2 text-left transition hover:opacity-80"
      >
        <h2 className="text-sm font-bold tracking-tight">Attendance Overview</h2>
        <ChevronRight className="h-4 w-4 text-[#52525B] dark:text-[#9CA3AF]" />
      </button>

      {!hasRecords ? (
        <div className="mt-3 rounded-2xl bg-[#F5F6F8] px-3.5 py-3 text-xs text-[#52525B] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]">
          <div className="font-semibold text-[#111111] dark:text-white">
            No official attendance records yet
          </div>
          <div className="mt-0.5 text-[11px]">
            Minimum requirement: {targetPct}%
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold tracking-tight tabular-nums">
              {overall.displayPercentage}
            </span>
            <div className="text-right">
              <span className={`text-xs font-semibold ${styles.badge}`}>
                {health.label}
              </span>
              {health.tier !== "below" && anySubjectBelowTarget && (
                <div className="text-[10px] font-medium text-[#92400E] dark:text-[#FBBF24]">
                  Subject below {targetPct}%
                </div>
              )}
            </div>
          </div>

          {/* Horizontal Progress Bar with Threshold Marker */}
          <div>
            <div
              role="progressbar"
              aria-label="Overall attendance against threshold"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(clampedPct)}
              className="relative h-2 w-full rounded-full bg-[#E5E7EB] dark:bg-[#262626]"
            >
              <div
                className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${styles.bar}`}
                style={{ width: `${clampedPct}%` }}
              />
              <span
                aria-hidden="true"
                className="absolute -top-0.5 h-3 w-0.5 rounded-full bg-[#111111] dark:bg-white"
                style={{ left: `calc(${targetPct}% - 1px)` }}
              />
            </div>

            <div className="relative mt-1 h-3.5 text-[10px] font-semibold text-[#52525B] dark:text-[#9CA3AF]">
              <span
                className="absolute -translate-x-1/2 font-mono tabular-nums"
                style={{ left: `${targetPct}%` }}
              >
                {targetPct}%
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#166534] dark:text-[#4ADE80]">
              {overall.attendedEquivalent} Present
              {overall.lateCount > 0 ? ` (${overall.lateCount} Late)` : ""}
            </span>
            <span className="font-semibold text-[#B91C1C] dark:text-[#F87171]">
              {overall.absentCount} Absent
              {overall.excusedCount > 0
                ? ` · ${overall.excusedCount} Excused`
                : ""}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
