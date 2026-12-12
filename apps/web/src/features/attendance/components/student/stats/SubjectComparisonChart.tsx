// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useMemo, useState } from "react";
import {
  DEFAULT_REQUIRED_ATTENDANCE_PERCENT,
  DEFAULT_WARNING_MARGIN_PERCENT,
  evaluateAttendanceHealth,
} from "@/features/attendance/metrics";
import { formatStudentSubjectLabel } from "@/features/timetable/schedule-resolver";
import type { StudentPortalPayload } from "../types";

interface SubjectComparisonChartProps {
  portal: StudentPortalPayload;
}

const CHART_WIDTH = 340;
const CHART_HEIGHT = 186;
// Reserve room for the widest percentage tick in Zalando Sans Expanded.
const PLOT_LEFT = 44;
const PLOT_RIGHT = 330;
const PLOT_TOP = 12;
const PLOT_BOTTOM = 152;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;
const PLOT_WIDTH = PLOT_RIGHT - PLOT_LEFT;

function abbreviateAxisLabel(label: string): string {
  const upper = label.trim().toUpperCase();
  if (upper === "MAJOR") return "MAJ";
  if (upper === "MAJOR LAB") return "MJL";
  if (upper === "MINOR 1") return "MIN1";
  if (upper === "MINOR 2") return "MIN2";
  if (upper === "MDC") return "MDC";
  if (upper === "AEC") return "AEC";
  if (upper === "MALAYALAM") return "MAL";
  if (upper === "HINDI") return "HIN";
  return upper.replace(/\s+/g, "").slice(0, 4);
}

function roundedTopBarPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(6, w / 2, h);
  if (h <= r) {
    return `M${x},${y + h} V${y} H${x + w} V${y + h} Z`;
  }
  return [
    `M${x},${y + h}`,
    `V${y + r}`,
    `Q${x},${y} ${x + r},${y}`,
    `H${x + w - r}`,
    `Q${x + w},${y} ${x + w},${y + r}`,
    `V${y + h}`,
    "Z",
  ].join(" ");
}

export function SubjectComparisonChart({
  portal,
}: SubjectComparisonChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const requiredPercent =
    portal.attendancePolicy?.requiredPercentage ??
    DEFAULT_REQUIRED_ATTENDANCE_PERCENT;
  const warningMargin =
    portal.attendancePolicy?.warningMargin ?? DEFAULT_WARNING_MARGIN_PERCENT;

  const bars = useMemo(() => {
    const count = portal.bySubject.length;
    if (count === 0) return [];
    const slotWidth = PLOT_WIDTH / count;
    const barWidth = Math.min(30, Math.max(16, slotWidth * 0.56));

    return portal.bySubject.map((sub, idx) => {
      const subInfo = formatStudentSubjectLabel({
        subjectCode: sub.code,
        subjectName: sub.name,
        shortLabel: sub.shortLabel,
      });
      const hasRecords =
        sub.summary.eligibleConducted > 0 && sub.summary.percentage !== null;
      const pct = hasRecords
        ? Math.min(100, Math.max(0, sub.summary.percentage ?? 0))
        : 0;
      const health = evaluateAttendanceHealth({
        percentage: sub.summary.percentage,
        targetPercent: requiredPercent,
        warningMargin,
      });
      const fill =
        health.tier === "healthy"
          ? "#16A34A"
          : health.tier === "approaching"
            ? "#F59E0B"
            : health.tier === "below"
              ? "#EF4444"
              : "#9CA3AF";
      const centerX = PLOT_LEFT + slotWidth * idx + slotWidth / 2;
      const x = centerX - barWidth / 2;
      const barH = hasRecords ? Math.max(pct > 0 ? 4 : 2, (pct / 100) * PLOT_HEIGHT) : 0;
      const y = PLOT_BOTTOM - barH;
      return {
        subjectId: sub.subjectId,
        shortAxis: abbreviateAxisLabel(subInfo.label),
        subInfo,
        summary: sub.summary,
        hasRecords,
        pct,
        fill,
        x,
        y,
        barWidth,
        barH,
        centerX,
      };
    });
  }, [portal.bySubject, requiredPercent, warningMargin]);

  const anyRecorded = bars.some((b) => b.hasRecords);
  const thresholdY = PLOT_BOTTOM - (requiredPercent / 100) * PLOT_HEIGHT;
  const activeBar = activeIndex !== null ? bars[activeIndex] ?? null : null;

  return (
    <section
      aria-label="Subject comparison bar chart"
      className="rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-xs sm:p-5 dark:border-[#1F1F1F] dark:bg-[#111111]"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-bold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
          Subject Comparison
        </h2>
        {requiredPercent > 0 && requiredPercent < 100 && (
          <span className="text-[10px] font-semibold text-[#52525B] tabular-nums dark:text-[#9CA3AF]">
            Target {requiredPercent}%
          </span>
        )}
      </div>

      {bars.length === 0 ? (
        <p className="py-6 text-center text-xs text-[#52525B] dark:text-[#9CA3AF]">
          No enrolled courses to compare.
        </p>
      ) : (
        <div
          className="relative"
          onPointerLeave={() => setActiveIndex(null)}
        >
          {activeBar && (
            <div
              role="status"
              style={{
                left: `${Math.min(72, Math.max(28, (activeBar.centerX / CHART_WIDTH) * 100))}%`,
              }}
              className="pointer-events-none absolute -top-1 z-20 -translate-x-1/2 rounded-xl border border-[#E5E7EB] bg-[#111111] px-2.5 py-1.5 text-[11px] whitespace-nowrap text-white shadow-lg dark:border-[#262626] dark:bg-[#FFFFFF] dark:text-[#111111]"
            >
              <div className="font-bold">
                {activeBar.subInfo.label} ·{" "}
                {activeBar.hasRecords
                  ? activeBar.summary.displayPercentage
                  : "No records"}
              </div>
              <div className="text-[10px] opacity-80 tabular-nums">
                {activeBar.hasRecords
                  ? `${activeBar.summary.attendedEquivalent} / ${activeBar.summary.eligibleConducted} hours`
                  : activeBar.subInfo.detail}
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              className="h-auto w-full select-none"
              role="group"
              aria-label={
                anyRecorded
                  ? `Bar chart comparing attendance across ${bars.length} subjects with ${requiredPercent}% target line`
                  : "Subject comparison chart awaiting confirmed attendance records"
              }
            >
              {/* Horizontal Percentage Gridlines (0%, 25%, 50%, 75%, 100%) */}
              {[0, 25, 50, 75, 100].map((tick) => {
                const y = PLOT_BOTTOM - (tick / 100) * PLOT_HEIGHT;
                return (
                  <g key={tick}>
                    <line
                      x1={PLOT_LEFT}
                      x2={PLOT_RIGHT}
                      y1={y}
                      y2={y}
                      className={
                        tick === 0
                          ? "stroke-[#D1D5DB] dark:stroke-[#262626]"
                          : "stroke-[#E5E7EB]/80 dark:stroke-[#1F1F1F]"
                      }
                      strokeWidth="1"
                      strokeDasharray={tick === 0 ? undefined : "3 3"}
                    />
                    <text
                      x={PLOT_LEFT - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-[#6B7280] text-[9px] font-medium tabular-nums dark:fill-[#9CA3AF]"
                    >
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {/* Authoritative Required Threshold Reference Line */}
              {requiredPercent > 0 && requiredPercent < 100 && (
                <line
                  x1={PLOT_LEFT}
                  x2={PLOT_RIGHT}
                  y1={thresholdY}
                  y2={thresholdY}
                  className="stroke-[#111111]/45 dark:stroke-white/45"
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                />
              )}

              {/* Subject Bars */}
              {bars.map((b, idx) => {
                const isActive = activeIndex === idx;
                return (
                  <g
                    key={b.subjectId}
                    tabIndex={0}
                    role="button"
                    aria-label={`${b.subInfo.label} (${b.subInfo.detail}): ${
                      b.hasRecords
                        ? `${b.summary.displayPercentage}, ${b.summary.attendedEquivalent} of ${b.summary.eligibleConducted} hours`
                        : "No records yet"
                    }`}
                    onPointerEnter={() => setActiveIndex(idx)}
                    onFocus={() => setActiveIndex(idx)}
                    onBlur={() =>
                      setActiveIndex((curr) => (curr === idx ? null : curr))
                    }
                    onClick={() =>
                      setActiveIndex((curr) => (curr === idx ? null : idx))
                    }
                    className="cursor-pointer focus:outline-none"
                  >
                    {/* Transparent hit column for generous touch targets */}
                    <rect
                      x={b.centerX - 22}
                      y={PLOT_TOP}
                      width="44"
                      height={PLOT_HEIGHT + 24}
                      fill="transparent"
                    />

                    {b.hasRecords ? (
                      <path
                        d={roundedTopBarPath(b.x, b.y, b.barWidth, b.barH)}
                        fill={b.fill}
                        opacity={isActive ? 1 : 0.9}
                        className="transition-opacity duration-150 motion-reduce:transition-none"
                      />
                    ) : (
                      /* Unrecorded subject indicator: subtle dashed slot at baseline (not 0%) */
                      <rect
                        x={b.x}
                        y={PLOT_BOTTOM - 6}
                        width={b.barWidth}
                        height="6"
                        rx="2"
                        fill="none"
                        className="stroke-[#9CA3AF]/60 dark:stroke-[#52525B]"
                        strokeWidth="1"
                        strokeDasharray="2 2"
                      />
                    )}

                    {isActive && (
                      <rect
                        x={b.x - 2}
                        y={PLOT_TOP}
                        width={b.barWidth + 4}
                        height={PLOT_HEIGHT}
                        rx="6"
                        fill="none"
                        className="stroke-[#111111]/25 dark:stroke-white/30"
                        strokeWidth="1"
                      />
                    )}

                    <text
                      x={b.centerX}
                      y={PLOT_BOTTOM + 16}
                      textAnchor="middle"
                      className={`text-[9px] font-bold tracking-tight ${
                        isActive
                          ? "fill-[#111111] dark:fill-white"
                          : "fill-[#6B7280] dark:fill-[#9CA3AF]"
                      }`}
                    >
                      {b.shortAxis}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </section>
  );
}
