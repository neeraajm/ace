// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useState } from "react";
import { ChevronDown, Clock, Coffee, Sun, Utensils } from "lucide-react";
import { StatusPill } from "@/components/ui/StatusPill";
import {
  formatStudentSubjectLabel,
  type StudentHomeCardState,
} from "@/features/timetable/schedule-resolver";
import { format12HourTime, formatDurationMinutes } from "./types";

interface HomeLiveCardProps {
  state: StudentHomeCardState | null;
  loading: boolean;
}

export function HomeLiveCard({ state, loading }: HomeLiveCardProps) {
  const [expanded, setExpanded] = useState(false);

  if (loading && !state) {
    return (
      <section
        aria-label="Current class status loading"
        className="animate-pulse rounded-3xl border border-[#E5E7EB] bg-[#F5F6F8]/80 p-4 dark:border-[#1F1F1F] dark:bg-[#111111]"
      >
        <div className="flex items-center justify-between">
          <div className="h-5 w-28 rounded-full bg-[#E5E7EB] dark:bg-[#262626]" />
          <div className="h-5 w-24 rounded-full bg-[#E5E7EB] dark:bg-[#262626]" />
        </div>
        <div className="mt-3 h-7 w-36 rounded-lg bg-[#E5E7EB] dark:bg-[#262626]" />
        <div className="mt-2 h-4 w-48 rounded-lg bg-[#E5E7EB] dark:bg-[#262626]" />
        <div className="mt-3 h-1.5 w-full rounded-full bg-[#E5E7EB] dark:bg-[#262626]" />
      </section>
    );
  }

  if (!state) return null;

  const expandableCourse =
    state.kind === "live"
      ? {
          code: state.period.subjectCode,
          name: state.period.subjectName,
          shortLabel: state.period.shortLabel,
          faculty: state.period.teacherName,
          slotLabel: state.period.slotLabel,
        }
      : state.kind === "break"
        ? {
            code: state.nextPeriod.subjectCode,
            name: state.nextPeriod.subjectName,
            shortLabel: state.nextPeriod.shortLabel,
            faculty: state.nextPeriod.teacherName,
            slotLabel: state.nextPeriod.slotLabel,
          }
        : state.kind === "before_hours"
          ? {
              code: state.firstPeriod.subjectCode,
              name: state.firstPeriod.subjectName,
              shortLabel: state.firstPeriod.shortLabel,
              faculty: state.firstPeriod.teacherName,
              slotLabel: state.firstPeriod.slotLabel,
            }
          : null;

  const formattedCourse = expandableCourse
    ? formatStudentSubjectLabel({
        subjectCode: expandableCourse.code,
        subjectName: expandableCourse.name,
        shortLabel: expandableCourse.shortLabel,
        slotLabel: expandableCourse.slotLabel,
      })
    : null;

  const panelId = "home-live-card-details";

  return (
    <section
      aria-label="Current class status"
      className={`rounded-3xl border p-4 shadow-xs transition-colors dark:shadow-none ${
        state.kind === "live"
          ? "border-[#16A34A]/35 bg-gradient-to-br from-[#16A34A]/12 to-[#16A34A]/4 dark:border-[#16A34A]/40 dark:bg-[#16A34A]/12"
          : state.kind === "break"
            ? "border-[#F59E0B]/35 bg-[#F5F6F8]/85 dark:border-[#F59E0B]/30 dark:bg-[#111111]"
            : "border-[#E5E7EB] bg-[#F5F6F8]/80 dark:border-[#1F1F1F] dark:bg-[#111111]"
      }`}
    >
      {state.kind === "live" && formattedCourse && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#15803D] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
              Live · Hour {state.period.periodSeq}
            </span>
            <StatusPill
              variant={
                state.period.status === "pending"
                  ? "not_taken"
                  : state.period.status === "cancelled"
                    ? "absent"
                    : state.period.status
              }
              label={
                state.period.status === "pending"
                  ? "Awaiting roll call"
                  : undefined
              }
            />
          </div>

          <div>
            <h1 className="text-xl leading-tight font-bold tracking-tight sm:text-2xl">
              {formattedCourse.label}
            </h1>
            <div className="mt-1 flex items-center justify-between gap-2 text-xs font-medium text-[#166534] dark:text-[#86EFAC]">
              <span className="font-mono tabular-nums">
                {format12HourTime(state.period.startLocalTime)} –{" "}
                {format12HourTime(state.period.endLocalTime)}
              </span>
              <span className="shrink-0 font-semibold tabular-nums">
                {formatDurationMinutes(state.minutesRemaining)} left
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Current hour elapsed progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(state.progressPercent)}
              className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#16A34A]/20 dark:bg-[#16A34A]/25"
            >
              <div
                className="h-full rounded-full bg-[#16A34A] transition-[width] duration-300 motion-reduce:transition-none"
                style={{ width: `${state.progressPercent}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {state.kind === "break" && formattedCourse && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F59E0B]/18 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#92400E] uppercase dark:text-[#FBBF24]">
              {state.breakLabel.toLowerCase().includes("lunch") ? (
                <Utensils className="h-3 w-3" />
              ) : (
                <Coffee className="h-3 w-3" />
              )}
              {state.breakLabel}
            </span>
            <span className="font-mono text-[11px] font-semibold text-[#92400E] tabular-nums dark:text-[#FBBF24]">
              {formatDurationMinutes(state.minutesUntilNext)} left
            </span>
          </div>

          <div>
            <h1 className="text-lg leading-snug font-bold tracking-tight sm:text-xl">
              Next · Hour {state.nextPeriod.periodSeq}: {formattedCourse.label}
            </h1>
            <p className="mt-0.5 font-mono text-xs text-[#52525B] tabular-nums dark:text-[#9CA3AF]">
              {format12HourTime(state.nextPeriod.startLocalTime)} –{" "}
              {format12HourTime(state.nextPeriod.endLocalTime)}
            </p>
            <div
              role="progressbar"
              aria-label="Break elapsed progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(state.progressPercent)}
              className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F59E0B]/20"
            >
              <div
                className="h-full rounded-full bg-[#F59E0B] transition-[width] duration-300 motion-reduce:transition-none"
                style={{ width: `${state.progressPercent}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {state.kind === "before_hours" && formattedCourse && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3B82F6]/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#1D4ED8] uppercase dark:text-[#60A5FA]">
              <Clock className="h-3 w-3" />
              First hour at {format12HourTime(state.firstPeriod.startLocalTime)}
            </span>
            <span className="text-[11px] font-semibold text-[#52525B] tabular-nums dark:text-[#9CA3AF]">
              in {formatDurationMinutes(state.minutesUntilStart)}
            </span>
          </div>

          <div>
            <h1 className="text-lg leading-snug font-bold tracking-tight sm:text-xl">
              Hour {state.firstPeriod.periodSeq} · {formattedCourse.label}
            </h1>
            <p className="mt-0.5 font-mono text-xs text-[#52525B] tabular-nums dark:text-[#9CA3AF]">
              {format12HourTime(state.firstPeriod.startLocalTime)} –{" "}
              {format12HourTime(state.firstPeriod.endLocalTime)}
            </p>
          </div>
        </div>
      )}

      {state.kind === "after_hours" && (() => {
        const nextSub = state.nextClass
          ? formatStudentSubjectLabel(state.nextClass.period)
          : null;
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center rounded-full bg-[#111111] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase dark:bg-white dark:text-[#111111]">
                Classes Done
              </span>
              <span className="text-[11px] font-semibold text-[#52525B] dark:text-[#9CA3AF]">
                {state.recordedCount}/{state.totalHoursToday} Recorded
              </span>
            </div>

            <h1 className="text-base leading-snug font-bold tracking-tight sm:text-lg">
              {state.recordedCount === 0
                ? "Classes completed for the day"
                : state.absentCount === 0 && state.pendingCount === 0
                  ? `All ${state.totalHoursToday} hours attended today`
                  : `${state.attendedCount} Present · ${state.absentCount} Absent${
                      state.pendingCount > 0
                        ? ` · ${state.pendingCount} Pending`
                        : ""
                    }`}
            </h1>

            {state.nextClass && nextSub && (
              <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                Next: {state.nextClass.dayLabel} · Hour{" "}
                {state.nextClass.period.periodSeq} ({nextSub.label}) at{" "}
                {format12HourTime(state.nextClass.period.startLocalTime)}
              </p>
            )}
          </div>
        );
      })()}

      {state.kind === "off_day" && (() => {
        const nextSub = state.nextClass
          ? formatStudentSubjectLabel(state.nextClass.period)
          : null;
        return (
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3B82F6]/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#1D4ED8] uppercase dark:text-[#60A5FA]">
              <Sun className="h-3 w-3" />
              {state.isHoliday
                ? "Holiday"
                : state.isWeekend
                  ? "Weekend"
                  : "Off Day"}
            </span>

            <div>
              <h1 className="text-base leading-snug font-bold tracking-tight sm:text-lg">
                {state.isHoliday
                  ? "No Classes · Holiday"
                  : state.isWeekend
                    ? "No Classes Today"
                    : "No Classes Scheduled"}
              </h1>
              <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#9CA3AF]">
                {state.reason}
              </p>
            </div>

            {state.nextClass && nextSub && (
              <p className="border-t border-[#E5E7EB]/80 pt-2 text-[11px] text-[#52525B] dark:border-[#1F1F1F] dark:text-[#9CA3AF]">
                Next: {state.nextClass.dayLabel} · Hour{" "}
                {state.nextClass.period.periodSeq} ({nextSub.label}) at{" "}
                {format12HourTime(state.nextClass.period.startLocalTime)}
              </p>
            )}
          </div>
        );
      })()}

      {/* Expandable Progressive Disclosure (shared behavior with Timetable) */}
      {expandableCourse && formattedCourse && (
        <>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={panelId}
            onClick={() => setExpanded((v) => !v)}
            className="mt-3 flex w-full items-center justify-between gap-2 border-t border-black/10 pt-2.5 text-left text-[11px] text-[#52525B] transition hover:text-[#111111] dark:border-white/10 dark:text-[#9CA3AF] dark:hover:text-white"
          >
            <span className="truncate font-medium">
              {state.kind === "live"
                ? state.nextPeriod
                  ? `Next: Hour ${state.nextPeriod.periodSeq} · ${formatStudentSubjectLabel(state.nextPeriod).label} at ${format12HourTime(state.nextPeriod.startLocalTime)}`
                  : "Final hour today"
                : state.kind === "break"
                  ? "Upcoming class details"
                  : state.kind === "before_hours"
                    ? `${state.totalHoursToday} hours scheduled today`
                    : ""}
            </span>
            <ChevronDown
              aria-hidden="true"
              className={`h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                expanded ? "rotate-180" : ""
              }`}
            />
          </button>

          <div
            id={panelId}
            role="region"
            aria-hidden={!expanded}
            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
              expanded
                ? "grid-rows-[1fr] opacity-100"
                : "grid-rows-[0fr] opacity-0"
            }`}
          >
            <div className="overflow-hidden">
              <div className="space-y-2 pt-2.5 text-xs">
                <div>
                  <div className="font-mono text-[11px] font-semibold text-[#52525B] dark:text-[#9CA3AF]">
                    {expandableCourse.code}
                  </div>
                  <div className="mt-0.5 font-medium text-[#111111] dark:text-zinc-100">
                    {formattedCourse.detail}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                    Faculty
                  </div>
                  <div className="mt-0.5 text-[#111111] dark:text-zinc-200">
                    {expandableCourse.faculty}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
