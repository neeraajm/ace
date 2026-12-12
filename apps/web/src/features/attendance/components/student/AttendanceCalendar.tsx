// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { computeCalendarMonthSummary } from "@/features/attendance/metrics";
import { canShiftCalendarMonth } from "@/features/timetable/schedule-resolver";
import { CalendarDatePicker } from "./CalendarDatePicker";
import { MotionBlurDefs } from "./MotionBlurDefs";
import {
  CALENDAR_CIRCLE_STYLE,
  type CalendarDayItem,
  formatFullDateLongMonth,
  formatMonthLabel,
} from "./types";

interface AttendanceCalendarProps {
  mode: "preview" | "full";
  month: string;
  todayDate?: string;
  todayKolkata: string;
  institutionTimezone?: string;
  days: CalendarDayItem[];
  selectedDate?: string | null;
  loading?: boolean;
  error?: string | null;
  showMonthNavigation?: boolean;
  transitionDirection?: "forward" | "backward" | null;
  onShiftMonth?: (delta: number) => void;
  onSelectDay?: (day: CalendarDayItem) => void;
  onJumpToDate?: (dateStr: string) => void;
  onViewCalendar?: () => void;
  onRetry?: () => void;
}

const PREVIEW_LEGEND = [
  { label: "Present", swatchClass: "bg-[#16A34A]" },
  { label: "Partial", swatchClass: "bg-[#F59E0B]" },
  { label: "Absent", swatchClass: "bg-[#EF4444]" },
  { label: "Holiday", swatchClass: "bg-[#3B82F6]" },
] as const;

const FULL_LEGEND = [
  ...PREVIEW_LEGEND,
  {
    label: "Pending",
    swatchClass:
      "border border-dashed border-[#9CA3AF] bg-[#F5F6F8] dark:border-[#52525B] dark:bg-[#1F1F1F]",
  },
] as const;

const DAY_KIND_LABEL: Record<CalendarDayItem["kind"], string> = {
  full_present: "All hours present",
  partial: "Partial attendance",
  half_day: "Half day",
  full_absent: "All hours absent",
  holiday: "Holiday",
  pending: "Attendance pending",
  future: "Upcoming classes",
  no_classes: "No classes scheduled",
};

export function AttendanceCalendar({
  mode,
  month,
  todayDate,
  todayKolkata,
  institutionTimezone,
  days,
  selectedDate,
  loading = false,
  error = null,
  showMonthNavigation = mode === "full",
  transitionDirection = null,
  onShiftMonth,
  onSelectDay,
  onJumpToDate,
  onViewCalendar,
  onRetry,
}: AttendanceCalendarProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const jumpBtnRef = useRef<HTMLButtonElement | null>(null);

  const effectiveToday = todayDate || todayKolkata;
  const leadingBlanks = useMemo(() => {
    if (days.length === 0) return 0;
    return days[0].dayOfWeek % 7;
  }, [days]);

  const isPreview = mode === "preview";
  const legendItems = isPreview ? PREVIEW_LEGEND : FULL_LEGEND;
  const canGoPrev = effectiveToday
    ? canShiftCalendarMonth(month, -1, effectiveToday, institutionTimezone)
    : false;
  const canGoNext = effectiveToday
    ? canShiftCalendarMonth(month, 1, effectiveToday, institutionTimezone)
    : false;

  const monthSummary = useMemo(
    () => (isPreview ? null : computeCalendarMonthSummary(days)),
    [days, isPreview],
  );

  const recordedBarTotal = monthSummary
    ? monthSummary.presentCount +
      monthSummary.lateCount +
      monthSummary.excusedCount +
      monthSummary.absentCount
    : 0;

  const monthSlideClass =
    !isPreview && transitionDirection === "forward"
      ? "animate-cal-forward"
      : !isPreview && transitionDirection === "backward"
        ? "animate-cal-backward"
        : "";

  return (
    <section
      aria-label={
        isPreview
          ? "This month attendance preview"
          : "Monthly attendance calendar"
      }
      className="min-w-0 overflow-hidden rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-xs sm:p-5 dark:border-[#1F1F1F] dark:bg-[#111111]"
    >
      {!isPreview && <MotionBlurDefs />}
      {/* Card Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        {isPreview ? (
          <>
            <h2 className="text-xs font-bold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
              This Month
            </h2>
            <span className="text-xs font-semibold">
              {formatMonthLabel(month, true)}
            </span>
          </>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-1.5">
              <CalendarDays
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#111111] dark:text-white"
              />
              <h2 className="truncate text-sm font-bold tracking-tight">
                Calendar
              </h2>
            </div>

            {onJumpToDate && (
              <button
                ref={jumpBtnRef}
                type="button"
                aria-label="Jump to date"
                aria-haspopup="dialog"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen(true)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] transition hover:bg-[#E5E7EB]/70 active:scale-95 focus-visible:outline-2 focus-visible:outline-[#111111] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white dark:hover:bg-[#262626] dark:focus-visible:outline-white"
              >
                <CalendarDays aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
          </>
        )}
      </div>

      {/* Month Stepper Sub-Row (Calendar tab only) */}
      {!isPreview && showMonthNavigation && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={!canGoPrev}
            onClick={() => onShiftMonth?.(-1)}
            aria-label="Previous month"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] transition hover:bg-[#E5E7EB]/60 disabled:cursor-not-allowed disabled:opacity-35 dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white"
          >
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          </button>
          <span className="text-center text-xs font-bold tracking-tight whitespace-nowrap sm:text-sm">
            {formatMonthLabel(month, true)}
          </span>
          <button
            type="button"
            disabled={!canGoNext}
            onClick={() => onShiftMonth?.(1)}
            aria-label="Next month"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] transition hover:bg-[#E5E7EB]/60 disabled:cursor-not-allowed disabled:opacity-35 dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white"
          >
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      )}

      {error ? (
        <div className="rounded-2xl bg-[#F5F6F8] px-3.5 py-4 text-center text-xs text-[#52525B] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]">
          <p>{error}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 font-semibold text-[#111111] underline dark:text-white"
            >
              Retry
            </button>
          )}
        </div>
      ) : loading && days.length === 0 ? (
        <div className="animate-pulse space-y-2 py-2">
          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: 28 }).map((_, i) => (
              <div
                key={i}
                className="mx-auto h-7 w-7 rounded-full bg-[#F5F6F8] dark:bg-[#1F1F1F]"
              />
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="overflow-hidden">
            <div
              key={days.length > 0 ? month : "loading"}
              className={monthSlideClass}
            >
              <div className="mb-1.5 grid grid-cols-7 text-center text-[9px] font-semibold text-[#52525B] uppercase sm:text-[10px] dark:text-[#9CA3AF]">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-y-1.5 text-center">
                {Array.from({ length: leadingBlanks }).map((_, i) => (
                  <div key={`blank-${i}`} />
                ))}
                {days.map((day) => {
                  const isToday = day.academicDate === effectiveToday;
                  const isSelected =
                    !isPreview && selectedDate === day.academicDate;
                  const previewRing = isPreview && isToday;
                  const dateNum = Number(day.academicDate.slice(8, 10));
                  const stateText = DAY_KIND_LABEL[day.kind];
                  const a11yLabel = `${formatFullDateLongMonth(day.academicDate)} — ${stateText}${
                    isToday ? ", Today" : ""
                  }${isSelected ? ", Selected" : ""}`;

                  return (
                    <div key={day.academicDate} className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => onSelectDay?.(day)}
                        aria-label={a11yLabel}
                        aria-current={isToday ? "date" : undefined}
                        aria-pressed={!isPreview ? isSelected : undefined}
                        title={a11yLabel}
                        className={`relative flex items-center justify-center rounded-full font-semibold transition tabular-nums focus-visible:outline-2 focus-visible:outline-[#111111] dark:focus-visible:outline-white ${
                          isPreview
                            ? "h-7 w-7 text-[11px] sm:h-8 sm:w-8"
                            : "h-8 w-8 text-[11px] sm:h-9 sm:w-9 sm:text-xs"
                        } ${CALENDAR_CIRCLE_STYLE[day.kind]} ${
                          isSelected || previewRing
                            ? "ring-2 ring-[#111111] ring-offset-2 ring-offset-white dark:ring-white dark:ring-offset-[#111111]"
                            : isToday
                              ? "ring-1 ring-[#6B7280]/80 ring-offset-1 ring-offset-white dark:ring-[#9CA3AF] dark:ring-offset-[#111111]"
                              : "hover:scale-105"
                        }`}
                      >
                        {String(dateNum).padStart(2, "0")}
                        {!isPreview && isToday && !isSelected && (
                          <span
                            aria-hidden="true"
                            className="absolute -bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#111111] dark:bg-white"
                          />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Squircle Color Legend */}
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 border-t border-[#E5E7EB]/80 pt-2.5 text-[10px] font-medium text-[#52525B] dark:border-[#1F1F1F] dark:text-[#9CA3AF]">
            {legendItems.map((item) => (
              <span
                key={item.label}
                className="inline-flex items-center gap-1.5"
              >
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${item.swatchClass}`}
                />
                {item.label}
              </span>
            ))}
          </div>

          {/* Integrated Monthly Attendance Summary (Calendar tab only) */}
          {!isPreview && monthSummary && (
            <div className="mt-3 space-y-2 border-t border-[#E5E7EB]/80 pt-3 dark:border-[#1F1F1F]">
              {monthSummary.eligibleConducted === 0 ||
              monthSummary.percentage === null ? (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#52525B] dark:text-[#9CA3AF]">
                    Monthly attendance
                  </span>
                  <span className="font-medium text-[#52525B] dark:text-[#9CA3AF]">
                    No recorded attendance
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[#52525B] dark:text-[#9CA3AF]">
                      Monthly attendance
                    </span>
                    <span className="font-display text-lg font-bold tracking-tight tabular-nums">
                      {monthSummary.displayPercentage}
                    </span>
                  </div>

                  {/* Proportional Distribution Bar */}
                  <div
                    role="img"
                    aria-label={`Monthly distribution: ${monthSummary.presentCount} present, ${monthSummary.absentCount} absent${
                      monthSummary.lateCount > 0
                        ? `, ${monthSummary.lateCount} late`
                        : ""
                    }${
                      monthSummary.excusedCount > 0
                        ? `, ${monthSummary.excusedCount} excused`
                        : ""
                    }`}
                    className="flex h-2 w-full overflow-hidden rounded-full bg-[#F5F6F8] dark:bg-[#1F1F1F]"
                  >
                    {recordedBarTotal > 0 && monthSummary.presentCount > 0 && (
                      <div
                        className="h-full bg-[#16A34A]"
                        style={{
                          width: `${(monthSummary.presentCount / recordedBarTotal) * 100}%`,
                        }}
                      />
                    )}
                    {recordedBarTotal > 0 && monthSummary.lateCount > 0 && (
                      <div
                        className="h-full bg-[#F59E0B]"
                        style={{
                          width: `${(monthSummary.lateCount / recordedBarTotal) * 100}%`,
                        }}
                      />
                    )}
                    {recordedBarTotal > 0 && monthSummary.excusedCount > 0 && (
                      <div
                        className="h-full bg-[#3B82F6]"
                        style={{
                          width: `${(monthSummary.excusedCount / recordedBarTotal) * 100}%`,
                        }}
                      />
                    )}
                    {recordedBarTotal > 0 && monthSummary.absentCount > 0 && (
                      <div
                        className="h-full bg-[#EF4444]"
                        style={{
                          width: `${(monthSummary.absentCount / recordedBarTotal) * 100}%`,
                        }}
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium tabular-nums">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[#166534] dark:text-[#4ADE80]">
                        {monthSummary.presentCount} Present
                      </span>
                      {monthSummary.lateCount > 0 && (
                        <span className="text-[#92400E] dark:text-[#FBBF24]">
                          · {monthSummary.lateCount} Late
                        </span>
                      )}
                      {monthSummary.excusedCount > 0 && (
                        <span className="text-[#1D4ED8] dark:text-[#60A5FA]">
                          · {monthSummary.excusedCount} Excused
                        </span>
                      )}
                    </div>
                    <span className="text-[#B91C1C] dark:text-[#F87171]">
                      {monthSummary.absentCount} Absent
                    </span>
                  </div>
                </>
              )}
            </div>
          )}

          {isPreview && onViewCalendar && (
            <button
              type="button"
              onClick={onViewCalendar}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 border-t border-[#E5E7EB]/80 pt-2.5 text-xs font-semibold text-[#111111] transition hover:opacity-75 dark:border-[#1F1F1F] dark:text-white"
            >
              <span>View Calendar</span>
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          )}
        </>
      )}

      {!isPreview && onJumpToDate && (
        <CalendarDatePicker
          open={pickerOpen}
          anchorRef={jumpBtnRef}
          initialDate={selectedDate || effectiveToday || `${month}-01`}
          todayDate={effectiveToday}
          todayKolkata={effectiveToday}
          institutionTimezone={institutionTimezone}
          onSelectDate={(dateStr) => {
            setPickerOpen(false);
            onJumpToDate(dateStr);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </section>
  );
}
