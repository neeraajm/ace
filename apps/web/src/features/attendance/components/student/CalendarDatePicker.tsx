// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  clampCalendarDateToRange,
  getAvailableCalendarYears,
  getMaxCalendarYear,
  MIN_CALENDAR_YEAR,
} from "@/features/timetable/schedule-resolver";
import {
  getInstitutionalDateString,
  ISO_CALENDAR_DATE_RE,
  isValidIanaTimeZone,
} from "@/lib/time/institutional-time";

const PICKER_MONTHS = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

const LONG_MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const WHEEL_ITEM_HEIGHT = 34;

interface CalendarDatePickerProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  initialDate: string;
  todayDate?: string;
  todayKolkata: string;
  institutionTimezone?: string;
  onSelectDate: (dateStr: string) => void;
  onClose: () => void;
}

function resolvePickerTodayDate(
  todayDate?: string,
  todayKolkata?: string,
  institutionTimezone?: string,
  initialDate?: string,
): string | null {
  if (todayDate && ISO_CALENDAR_DATE_RE.test(todayDate)) return todayDate;
  if (todayKolkata && ISO_CALENDAR_DATE_RE.test(todayKolkata)) return todayKolkata;
  if (institutionTimezone && isValidIanaTimeZone(institutionTimezone)) {
    return getInstitutionalDateString(new Date(), institutionTimezone);
  }
  if (initialDate && ISO_CALENDAR_DATE_RE.test(initialDate)) return initialDate;
  return null;
}

function getDaysInUtcMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseClampedDateParts(
  primary: string,
  safeToday: string,
): { year: number; month: number; day: number } {
  const clamped = clampCalendarDateToRange(primary || safeToday, safeToday);
  const [y, m, d] = clamped.split("-").map(Number);
  const maxY = getMaxCalendarYear(safeToday);
  const year = Math.min(maxY, Math.max(MIN_CALENDAR_YEAR, y || maxY));
  const month = Math.min(12, Math.max(1, m || 1));
  const maxDay = getDaysInUtcMonth(year, month);
  const day = Math.min(maxDay, Math.max(1, d || 1));
  return { year, month, day };
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

interface YearWheelProps {
  years: readonly number[];
  selectedYear: number;
  onChangeYear: (year: number) => void;
}

function YearWheel({ years, selectedYear, onChangeYear }: YearWheelProps) {
  const reactId = useId();
  const filterId = `ace-year-blur-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const wheelRef = useRef<HTMLDivElement | null>(null);
  const wheelContentRef = useRef<HTMLDivElement | null>(null);
  const yBlurElRef = useRef<SVGFEGaussianBlurElement | null>(null);
  const yOffsetElRef = useRef<SVGFEOffsetElement | null>(null);

  const programmaticTargetRef = useRef<number | null>(null);
  const programmaticTimerRef = useRef<number | null>(null);
  const settleSnapTimerRef = useRef<number | null>(null);
  const blurResetTimerRef = useRef<number | null>(null);
  const blurRafRef = useRef<number | null>(null);
  const lastScrollTopRef = useRef(0);
  const initializedRef = useRef(false);
  const selectedYearRef = useRef(selectedYear);

  useEffect(() => {
    selectedYearRef.current = selectedYear;
  }, [selectedYear]);

  const selectedIndex = Math.max(0, years.indexOf(selectedYear));

  const clearVerticalBlur = () => {
    if (blurRafRef.current !== null) {
      window.cancelAnimationFrame(blurRafRef.current);
      blurRafRef.current = null;
    }
    if (wheelContentRef.current) {
      wheelContentRef.current.style.filter = "none";
    }
    yBlurElRef.current?.setAttribute("stdDeviation", "0 0");
    yOffsetElRef.current?.setAttribute("dy", "0");
  };

  // Drive vertical directional blur via direct DOM/SVG filter refs in rAF (0 React re-renders)
  const applyDirectionalVerticalBlur = (deltaY: number) => {
    if (
      typeof window === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
    ) {
      return;
    }
    const absDelta = Math.abs(deltaY);
    if (absDelta < 1) return;

    const dir = deltaY >= 0 ? 1 : -1;
    const radiusY = Math.min(3.2, Math.max(0.9, absDelta * 0.14));
    const wakeDy = dir * Math.min(2.6, radiusY * 0.85);

    if (blurRafRef.current !== null) {
      window.cancelAnimationFrame(blurRafRef.current);
    }
    blurRafRef.current = window.requestAnimationFrame(() => {
      blurRafRef.current = null;
      yBlurElRef.current?.setAttribute("stdDeviation", `0 ${radiusY.toFixed(2)}`);
      yOffsetElRef.current?.setAttribute("dy", wakeDy.toFixed(2));
      if (wheelContentRef.current) {
        wheelContentRef.current.style.filter = `url(#${filterId})`;
      }
    });

    if (blurResetTimerRef.current !== null) {
      window.clearTimeout(blurResetTimerRef.current);
    }
    blurResetTimerRef.current = window.setTimeout(() => {
      blurResetTimerRef.current = null;
      clearVerticalBlur();
    }, 95);
  };

  // Position wheel with the initial selected year centered on mount
  useEffect(() => {
    const el = wheelRef.current;
    if (!el) return;
    const initIdx = Math.max(0, years.indexOf(selectedYearRef.current));
    const initTop = initIdx * WHEEL_ITEM_HEIGHT;
    lastScrollTopRef.current = initTop;
    el.scrollTop = initTop;
    initializedRef.current = true;

    return () => {
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current);
      }
      if (settleSnapTimerRef.current !== null) {
        window.clearTimeout(settleSnapTimerRef.current);
      }
      if (blurResetTimerRef.current !== null) {
        window.clearTimeout(blurResetTimerRef.current);
      }
      if (blurRafRef.current !== null) {
        window.cancelAnimationFrame(blurRafRef.current);
      }
    };
  }, [years]);

  const scrollToIndex = (targetIdx: number, commitImmediate = true) => {
    const bounded = Math.min(years.length - 1, Math.max(0, targetIdx));
    const el = wheelRef.current;
    const yr = years[bounded];
    const prevIdx = Math.max(0, years.indexOf(selectedYearRef.current));
    if (commitImmediate && yr !== selectedYearRef.current) {
      onChangeYear(yr);
    }
    if (!el) return;

    const targetTop = bounded * WHEEL_ITEM_HEIGHT;
    const stepDelta = (bounded - prevIdx) * 14;
    if (stepDelta !== 0) {
      applyDirectionalVerticalBlur(stepDelta);
    }

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

    programmaticTargetRef.current = bounded;
    if (programmaticTimerRef.current !== null) {
      window.clearTimeout(programmaticTimerRef.current);
    }
    programmaticTimerRef.current = window.setTimeout(() => {
      programmaticTargetRef.current = null;
      programmaticTimerRef.current = null;
    }, prefersReducedMotion ? 50 : 320);

    el.scrollTo({
      top: targetTop,
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  };

  const handleScroll = () => {
    const el = wheelRef.current;
    if (!el) return;

    const currTop = el.scrollTop;
    const delta = currTop - lastScrollTopRef.current;
    lastScrollTopRef.current = currTop;

    if (initializedRef.current) {
      applyDirectionalVerticalBlur(delta);
    }

    const nearest = Math.min(
      years.length - 1,
      Math.max(0, Math.round(currTop / WHEEL_ITEM_HEIGHT)),
    );

    if (programmaticTargetRef.current !== null) {
      if (
        nearest === programmaticTargetRef.current &&
        Math.abs(currTop - nearest * WHEEL_ITEM_HEIGHT) < 1.5
      ) {
        programmaticTargetRef.current = null;
      }
      return;
    }

    const nextYr = years[nearest];
    if (nextYr !== undefined && nextYr !== selectedYearRef.current) {
      onChangeYear(nextYr);
    }

    if (settleSnapTimerRef.current !== null) {
      window.clearTimeout(settleSnapTimerRef.current);
    }
    settleSnapTimerRef.current = window.setTimeout(() => {
      const currEl = wheelRef.current;
      if (!currEl || programmaticTargetRef.current !== null) return;
      const snapIdx = Math.min(
        years.length - 1,
        Math.max(0, Math.round(currEl.scrollTop / WHEEL_ITEM_HEIGHT)),
      );
      const exactTop = snapIdx * WHEEL_ITEM_HEIGHT;
      if (Math.abs(currEl.scrollTop - exactTop) > 1.5) {
        scrollToIndex(snapIdx, false);
      }
    }, 110);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      scrollToIndex(selectedIndex - 1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      scrollToIndex(selectedIndex + 1);
    } else if (event.key === "PageUp") {
      event.preventDefault();
      scrollToIndex(selectedIndex - 3);
    } else if (event.key === "PageDown") {
      event.preventDefault();
      scrollToIndex(selectedIndex + 3);
    } else if (event.key === "Home") {
      event.preventDefault();
      scrollToIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      scrollToIndex(years.length - 1);
    }
  };

  return (
    <div className="relative mx-auto mb-3 h-[102px] w-full max-w-[200px] select-none">
      {/* Instance-unique SVG vertical motion blur filter */}
      <svg
        aria-hidden="true"
        className="pointer-events-none fixed h-0 w-0 overflow-hidden"
      >
        <defs>
          <filter
            id={filterId}
            x="0%"
            y="-14%"
            width="100%"
            height="128%"
          >
            <feGaussianBlur
              ref={yBlurElRef}
              in="SourceGraphic"
              stdDeviation="0 0"
              result="vblur"
            />
            <feOffset
              ref={yOffsetElRef}
              in="vblur"
              dx="0"
              dy="0"
              result="vwake"
            />
            <feComponentTransfer in="vwake" result="vwakeSoft">
              <feFuncA type="linear" slope="0.34" />
            </feComponentTransfer>
            <feMerge>
              <feMergeNode in="vwakeSoft" />
              <feMergeNode in="vblur" />
            </feMerge>
          </filter>
        </defs>
      </svg>

      {/* Centered selection squircle */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 h-[34px] w-36 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] dark:border-[#262626] dark:bg-[#1F1F1F]"
      />

      <span className="sr-only" aria-live="polite">
        Selected year {selectedYear}
      </span>

      <div
        ref={wheelRef}
        role="listbox"
        tabIndex={0}
        aria-label="Select year"
        aria-activedescendant={`picker-year-${selectedYear}`}
        onScroll={handleScroll}
        onKeyDown={handleKeyDown}
        className="relative h-full w-full snap-y snap-mandatory touch-pan-y overflow-y-auto overscroll-contain focus-visible:rounded-2xl focus-visible:outline-2 focus-visible:outline-[#111111] dark:focus-visible:outline-white [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
      >
        {/* Top spacer allows minimum year to center cleanly */}
        <div aria-hidden="true" style={{ height: WHEEL_ITEM_HEIGHT }} />

        <div ref={wheelContentRef} className="will-change-[filter]">
          {years.map((yr, idx) => {
            const isSelected = yr === selectedYear;
            const isAdjacent = Math.abs(idx - selectedIndex) === 1;
            return (
              <div
                key={yr}
                id={`picker-year-${yr}`}
                role="option"
                aria-selected={isSelected}
                onClick={() => scrollToIndex(idx)}
                className={`flex h-[34px] shrink-0 cursor-pointer snap-center items-center justify-center leading-none tabular-nums transition-[opacity,transform,color] duration-150 motion-reduce:transition-none ${
                  isSelected
                    ? "scale-100 text-[21px] font-bold tracking-tight text-[#111111] opacity-100 dark:text-white"
                    : isAdjacent
                      ? "scale-95 text-sm font-medium text-[#52525B] opacity-60 hover:opacity-90 dark:text-[#9CA3AF]"
                      : "scale-90 text-xs font-medium text-[#52525B] opacity-30 hover:opacity-65 dark:text-[#9CA3AF]"
                }`}
              >
                {yr}
              </div>
            );
          })}
        </div>

        {/* Bottom spacer allows maximum year to center cleanly */}
        <div aria-hidden="true" style={{ height: WHEEL_ITEM_HEIGHT }} />
      </div>
    </div>
  );
}

function CalendarDatePickerDialog({
  anchorRef,
  initialDate,
  todayDate,
  todayKolkata,
  institutionTimezone,
  onSelectDate,
  onClose,
}: Omit<CalendarDatePickerProps, "open">) {
  const safeToday =
    resolvePickerTodayDate(
      todayDate,
      todayKolkata,
      institutionTimezone,
      initialDate,
    ) ?? "2026-01-01";

  const parsedInit = parseClampedDateParts(initialDate, safeToday);
  const [viewYear, setViewYear] = useState(parsedInit.year);
  const [viewMonth, setViewMonth] = useState(parsedInit.month);
  const [provisionalDay, setProvisionalDay] = useState(parsedInit.day);
  const [monthDir, setMonthDir] = useState<"forward" | "backward" | null>(null);

  const availableYears = useMemo(
    () => getAvailableCalendarYears(safeToday),
    [safeToday],
  );

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const triggerEl = anchorRef.current;
    closeBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      triggerEl?.focus();
    };
  }, [anchorRef, onClose]);

  const handleSelectYear = (nextYear: number) => {
    const clampedYear = Math.min(
      availableYears[availableYears.length - 1],
      Math.max(availableYears[0], nextYear),
    );
    setViewYear(clampedYear);
    setProvisionalDay((prevDay) =>
      Math.min(prevDay, getDaysInUtcMonth(clampedYear, viewMonth)),
    );
  };

  const handleSelectMonth = (nextMonth: number) => {
    if (nextMonth !== viewMonth) {
      setMonthDir(nextMonth > viewMonth ? "forward" : "backward");
    }
    setViewMonth(nextMonth);
    setProvisionalDay((prevDay) =>
      Math.min(prevDay, getDaysInUtcMonth(viewYear, nextMonth)),
    );
  };

  const { leadingBlanks, daysInMonth, trailingBlanks } = useMemo(() => {
    const totalDays = getDaysInUtcMonth(viewYear, viewMonth);
    const firstWeekday = new Date(
      Date.UTC(viewYear, viewMonth - 1, 1, 12, 0, 0),
    ).getUTCDay();
    return {
      leadingBlanks: firstWeekday,
      daysInMonth: totalDays,
      trailingBlanks: Math.max(0, 42 - (firstWeekday + totalDays)),
    };
  }, [viewYear, viewMonth]);

  const monthSlideClass =
    monthDir === "forward"
      ? "animate-cal-forward"
      : monthDir === "backward"
        ? "animate-cal-backward"
        : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="calendar-jump-date-title"
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-x border-t border-[#E5E7EB] bg-[#FFFFFF] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl transition-transform duration-150 motion-reduce:transition-none sm:max-w-sm sm:rounded-3xl sm:border sm:p-5 dark:border-[#262626] dark:bg-[#111111]"
      >
        <div
          aria-hidden="true"
          className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-[#E5E7EB] sm:hidden dark:bg-[#262626]"
        />

        {/* Dialog Header */}
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h3
            id="calendar-jump-date-title"
            className="text-sm font-bold tracking-tight"
          >
            Jump to date
          </h3>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close date picker"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] transition hover:bg-[#E5E7EB]/70 focus-visible:outline-2 focus-visible:outline-[#111111] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white dark:hover:bg-[#262626] dark:focus-visible:outline-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Inline Vertical Year Wheel (MIN_YEAR .. current institutional year) */}
        <YearWheel
          years={availableYears}
          selectedYear={viewYear}
          onChangeYear={handleSelectYear}
        />

        {/* 4x3 Month Selector Grid */}
        <div
          role="group"
          aria-label="Select month"
          className="mb-2.5 grid grid-cols-4 gap-1"
        >
          {PICKER_MONTHS.map((label, idx) => {
            const mNum = idx + 1;
            const active = viewMonth === mNum;
            return (
              <button
                key={label}
                type="button"
                aria-pressed={active}
                aria-label={LONG_MONTH_NAMES[idx]}
                onClick={() => handleSelectMonth(mNum)}
                className={`rounded-xl py-1.5 text-[11px] font-bold tracking-wider transition ${
                  active
                    ? "bg-[#111111] text-white dark:bg-white dark:text-[#111111]"
                    : "text-[#52525B] hover:bg-[#F5F6F8] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:bg-[#1F1F1F] dark:hover:text-white"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Dynamic Day Selector Grid with horizontal directional blur on month change */}
        <div className="mb-3 overflow-hidden">
          <div key={viewMonth} className={monthSlideClass}>
            {/* Weekday Header */}
            <div className="mb-1 grid grid-cols-7 text-center text-[9px] font-semibold text-[#52525B] uppercase dark:text-[#9CA3AF]">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((wd) => (
                <div key={wd} className="py-1">
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid h-[236px] grid-cols-7 grid-rows-6 gap-1 text-center">
              {Array.from({ length: leadingBlanks }).map((_, i) => (
                <div key={`blank-${i}`} />
              ))}
              {Array.from({ length: daysInMonth }, (_, idx) => {
                const dayNum = idx + 1;
                const iso = formatYmd(viewYear, viewMonth, dayNum);
                const isSelected = dayNum === provisionalDay;
                const isToday = iso === safeToday;
                return (
                  <button
                    key={iso}
                    type="button"
                    aria-label={`${dayNum} ${LONG_MONTH_NAMES[viewMonth - 1]} ${viewYear}${isToday ? " (Today)" : ""}`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectDate(iso)}
                    className={`flex h-9 w-full items-center justify-center rounded-xl text-xs font-semibold transition tabular-nums focus-visible:outline-2 focus-visible:outline-[#111111] dark:focus-visible:outline-white ${
                      isSelected
                        ? "bg-[#111111] text-white dark:bg-white dark:text-[#111111]"
                        : isToday
                          ? "border border-[#16A34A] text-[#166534] hover:bg-[#16A34A]/10 dark:text-[#4ADE80]"
                          : "text-[#111111] hover:bg-[#F5F6F8] dark:text-zinc-200 dark:hover:bg-[#1F1F1F]"
                    }`}
                  >
                    {String(dayNum).padStart(2, "0")}
                  </button>
                );
              })}
              {Array.from({ length: trailingBlanks }).map((_, i) => (
                <div key={`trail-${i}`} />
              ))}
            </div>
          </div>
        </div>

        {/* Back to Today Action */}
        <button
          type="button"
          onClick={() => onSelectDate(safeToday)}
          className="flex w-full items-center justify-center rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8] py-2.5 text-xs font-semibold text-[#111111] transition hover:bg-[#E5E7EB]/60 dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white dark:hover:bg-[#262626]"
        >
          Back to Today
        </button>
      </div>
    </div>
  );
}

export function CalendarDatePicker(props: CalendarDatePickerProps) {
  const resolvedToday = resolvePickerTodayDate(
    props.todayDate,
    props.todayKolkata,
    props.institutionTimezone,
    props.initialDate,
  );
  if (!props.open || !resolvedToday) return null;
  return (
    <CalendarDatePickerDialog
      key={`${props.initialDate}-${resolvedToday}`}
      anchorRef={props.anchorRef}
      initialDate={props.initialDate}
      todayDate={resolvedToday}
      todayKolkata={resolvedToday}
      institutionTimezone={props.institutionTimezone}
      onSelectDate={props.onSelectDate}
      onClose={props.onClose}
    />
  );
}
