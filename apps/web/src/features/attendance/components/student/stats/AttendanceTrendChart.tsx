// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, ChevronDown, RefreshCw } from "lucide-react";
import {
  DEFAULT_REQUIRED_ATTENDANCE_PERCENT,
  DEFAULT_WARNING_MARGIN_PERCENT,
  evaluateAttendanceHealth,
  resolveTrendSeriesState,
} from "@/features/attendance/metrics";
import { formatStudentSubjectLabel } from "@/features/timetable/schedule-resolver";
import {
  formatReadableDate,
  formatShortDayMonth,
  type StudentPortalPayload,
} from "../types";

interface AttendanceTrendChartProps {
  portal: StudentPortalPayload;
  onRetry?: () => void;
  refreshing?: boolean;
  syncError?: string | null;
}

const CHART_WIDTH = 340;
const CHART_HEIGHT = 186;
// Reserve room for the widest percentage tick in Zalando Sans Expanded.
const PLOT_LEFT = 44;
const PLOT_RIGHT = 328;
const PLOT_TOP = 14;
const PLOT_BOTTOM = 152;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;
const PLOT_WIDTH = PLOT_RIGHT - PLOT_LEFT;

export function AttendanceTrendChart({
  portal,
  onRetry,
  refreshing = false,
  syncError = null,
}: AttendanceTrendChartProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const areaGradientId = `trend-area-${uid}`;

  const [selectedScope, setSelectedScope] = useState<string>("overall");
  const [menuOpen, setMenuOpen] = useState(false);
  const [activePointIdx, setActivePointIdx] = useState<number | null>(null);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const triggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const requiredPercent =
    portal.attendancePolicy?.requiredPercentage ??
    DEFAULT_REQUIRED_ATTENDANCE_PERCENT;
  const warningMargin =
    portal.attendancePolicy?.warningMargin ?? DEFAULT_WARNING_MARGIN_PERCENT;

  const scopeOptions = useMemo(
    () => [
      { id: "overall", label: "Overall", detail: "All enrolled courses" },
      ...portal.bySubject.map((sub) => {
        const subInfo = formatStudentSubjectLabel({
          subjectCode: sub.code,
          subjectName: sub.name,
          shortLabel: sub.shortLabel,
        });
        return {
          id: sub.subjectId,
          label: subInfo.label,
          detail: subInfo.detail,
        };
      }),
    ],
    [portal.bySubject],
  );

  const activeScope =
    scopeOptions.find((o) => o.id === selectedScope) ?? scopeOptions[0];

  const activeSubject = useMemo(
    () =>
      selectedScope === "overall"
        ? null
        : portal.bySubject.find((s) => s.subjectId === selectedScope) ?? null,
    [portal.bySubject, selectedScope],
  );

  const trendState = useMemo(() => {
    const summary = activeSubject ? activeSubject.summary : portal.overall;
    const rawTrend = activeSubject ? activeSubject.trend : portal.trendOverall;
    return resolveTrendSeriesState({
      summary,
      trend: rawTrend,
      scopeLabel: activeScope.label,
    });
  }, [activeScope.label, activeSubject, portal.overall, portal.trendOverall]);

  const series = trendState.series;

  // Close selector menu on click outside or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        triggerBtnRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const coords = useMemo(() => {
    if (series.length === 0) return [];
    const timestamps = series.map((pt) =>
      Date.parse(`${pt.academicDate}T00:00:00Z`),
    );
    const minTs = timestamps[0];
    const maxTs = timestamps[timestamps.length - 1];
    const spanMs = maxTs - minTs;
    const innerLeft = PLOT_LEFT + 8;
    const innerWidth = Math.max(1, PLOT_WIDTH - 16);

    return series.map((pt, idx) => {
      const x =
        series.length === 1 || spanMs <= 0
          ? PLOT_LEFT + PLOT_WIDTH / 2
          : innerLeft + ((timestamps[idx] - minTs) / spanMs) * innerWidth;
      const pctClamped = Math.min(100, Math.max(0, pt.percentage));
      const y = PLOT_BOTTOM - (pctClamped / 100) * PLOT_HEIGHT;
      return { pt, x, y };
    });
  }, [series]);

  const latestPoint =
    series.length > 0 ? series[series.length - 1] : null;
  const latestHealth = evaluateAttendanceHealth({
    percentage: latestPoint?.percentage ?? null,
    targetPercent: requiredPercent,
    warningMargin,
  });

  const strokeColor =
    latestHealth.tier === "healthy"
      ? "#16A34A"
      : latestHealth.tier === "approaching"
        ? "#F59E0B"
        : latestHealth.tier === "below"
          ? "#EF4444"
          : "#6B7280";

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath =
    coords.length >= 2
      ? `M${coords[0].x.toFixed(1)},${PLOT_BOTTOM} ` +
        coords.map((c) => `L${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ") +
        ` L${coords[coords.length - 1].x.toFixed(1)},${PLOT_BOTTOM} Z`
      : "";

  const thresholdY = PLOT_BOTTOM - (requiredPercent / 100) * PLOT_HEIGHT;

  const activeCoord =
    activePointIdx !== null && coords[activePointIdx]
      ? coords[activePointIdx]
      : null;

  const selectNearestPointFromClientX = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || coords.length === 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * CHART_WIDTH;

    let bestIdx = 0;
    let bestDist = Math.abs(coords[0].x - svgX);
    for (let i = 1; i < coords.length; i++) {
      const dist = Math.abs(coords[i].x - svgX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setActivePointIdx(bestIdx);
  };

  return (
    <section
      aria-label="Attendance trend line chart"
      className="rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-xs sm:p-5 dark:border-[#1F1F1F] dark:bg-[#111111]"
    >
      {/* Header + Custom Subject Selector */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-bold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
          Attendance Trend
        </h2>

        <div ref={menuContainerRef} className="relative shrink-0">
          <button
            ref={triggerBtnRef}
            type="button"
            aria-haspopup="listbox"
            aria-expanded={menuOpen}
            aria-label={`Select trend subject, currently ${activeScope.label}`}
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex h-8 max-w-[165px] items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 text-xs font-semibold text-[#111111] transition hover:bg-[#E5E7EB]/60 focus-visible:outline-2 focus-visible:outline-[#111111] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white dark:hover:bg-[#262626] dark:focus-visible:outline-white"
          >
            <span className="truncate">{activeScope.label}</span>
            <ChevronDown
              aria-hidden="true"
              className={`h-3.5 w-3.5 shrink-0 text-[#52525B] transition-transform duration-150 motion-reduce:transition-none dark:text-[#9CA3AF] ${
                menuOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {menuOpen && (
            <div
              role="listbox"
              aria-label="Choose attendance trend subject"
              className="absolute right-0 z-30 mt-1.5 w-56 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-1.5 shadow-xl dark:border-[#262626] dark:bg-[#18181B]"
            >
              {scopeOptions.map((opt) => {
                const selected = opt.id === activeScope.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      setSelectedScope(opt.id);
                      setActivePointIdx(null);
                      setMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                      selected
                        ? "bg-[#F5F6F8] font-bold text-[#111111] dark:bg-[#27272A] dark:text-white"
                        : "text-[#4B5563] hover:bg-[#F5F6F8]/70 hover:text-[#111111] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]/60 dark:hover:text-white"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{opt.label}</div>
                      <div className="truncate text-[10px] text-[#52525B] dark:text-[#9CA3AF]">
                        {opt.detail}
                      </div>
                    </div>
                    {selected && (
                      <Check
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0 text-[#16A34A]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {trendState.status === "empty" ? (
        <div className="flex h-40 items-center justify-center rounded-2xl border border-dashed border-[#E5E7EB] px-4 text-center text-xs text-[#52525B] dark:border-[#262626] dark:text-[#9CA3AF]">
          {trendState.message}
        </div>
      ) : trendState.status === "missing" ||
        trendState.status === "inconsistent" ? (
        <div
          role="alert"
          className="flex min-h-40 flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[#F59E0B]/40 bg-[#F5F6F8]/70 px-4 py-4 text-center dark:border-[#F59E0B]/35 dark:bg-[#1A1A1A]/70"
        >
          <AlertCircle
            aria-hidden="true"
            className="h-4.5 w-4.5 text-[#92400E] dark:text-[#FBBF24]"
          />
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#111111] dark:text-white">
              {trendState.title}
            </div>
            <p className="mx-auto max-w-xs text-[11px] leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
              {syncError ?? trendState.message}
            </p>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-3.5 py-1.5 text-[11px] font-semibold text-white transition hover:opacity-90 disabled:opacity-60 dark:bg-white dark:text-[#111111]"
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`}
              />
              {refreshing ? "Refreshing…" : "Refresh attendance"}
            </button>
          )}
        </div>
      ) : (
        <div
          key={selectedScope}
          className="relative transition-opacity duration-200 motion-reduce:transition-none"
          onPointerLeave={() => setActivePointIdx(null)}
        >
          {activeCoord && (
            <div
              role="status"
              style={{
                left: `${Math.min(72, Math.max(28, (activeCoord.x / CHART_WIDTH) * 100))}%`,
              }}
              className="pointer-events-none absolute -top-1 z-20 -translate-x-1/2 rounded-xl border border-[#E5E7EB] bg-[#111111] px-2.5 py-1.5 text-[11px] whitespace-nowrap text-white shadow-lg dark:border-[#262626] dark:bg-[#FFFFFF] dark:text-[#111111]"
            >
              <div className="font-bold">
                {formatReadableDate(activeCoord.pt.academicDate)} ·{" "}
                {activeCoord.pt.displayPercentage}
              </div>
              <div className="text-[10px] opacity-80 tabular-nums">
                {activeCoord.pt.attendedEquivalent} /{" "}
                {activeCoord.pt.eligibleConducted} hours
              </div>
            </div>
          )}

          <svg
            ref={svgRef}
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            style={{ touchAction: "pan-y" }}
            onPointerDown={(e) => selectNearestPointFromClientX(e.clientX)}
            onPointerMove={(e) => selectNearestPointFromClientX(e.clientX)}
            className="h-auto w-full cursor-crosshair select-none"
            role="img"
            aria-label={
              series.length === 1
                ? `${activeScope.label} attendance on ${formatReadableDate(series[0].academicDate)}: ${series[0].displayPercentage}`
                : `${activeScope.label} cumulative attendance trend from ${formatReadableDate(series[0].academicDate)} to ${formatReadableDate(series[series.length - 1].academicDate)}, currently ${series[series.length - 1].displayPercentage}`
            }
          >
            <defs>
              <linearGradient id={areaGradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.24" />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Fixed 0-100% Gridlines */}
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

            {/* Required Threshold Line */}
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

            {/* Area Fill + Cumulative Line (linear segments prevent cubic overshoot) */}
            {coords.length >= 2 && (
              <>
                <path d={areaPath} fill={`url(#${areaGradientId})`} />
                <polyline
                  points={polylinePoints}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </>
            )}

            {/* Single-point clarity without fabricated trend line */}
            {coords.length === 1 && (
              <g>
                <circle
                  cx={coords[0].x}
                  cy={coords[0].y}
                  r="5"
                  fill={strokeColor}
                  className="stroke-[#FFFFFF] dark:stroke-[#111111]"
                  strokeWidth="2"
                />
                <text
                  x={coords[0].x}
                  y={Math.max(PLOT_TOP + 10, coords[0].y - 10)}
                  textAnchor="middle"
                  className="fill-[#111111] text-[10px] font-bold tabular-nums dark:fill-white"
                >
                  {coords[0].pt.displayPercentage}
                </text>
              </g>
            )}

            {/* Interactive Crosshair & Active Point Marker */}
            {activeCoord && (
              <g>
                <line
                  x1={activeCoord.x}
                  x2={activeCoord.x}
                  y1={PLOT_TOP}
                  y2={PLOT_BOTTOM}
                  className="stroke-[#6B7280]/60 dark:stroke-[#9CA3AF]/60"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={activeCoord.x}
                  cy={activeCoord.y}
                  r="4.5"
                  fill={strokeColor}
                  className="stroke-[#FFFFFF] dark:stroke-[#111111]"
                  strokeWidth="2"
                />
              </g>
            )}

            {/* Minimal Date Axis Bounds */}
            {series.length === 1 ? (
              <text
                x={PLOT_LEFT + PLOT_WIDTH / 2}
                y={PLOT_BOTTOM + 16}
                textAnchor="middle"
                className="fill-[#6B7280] text-[9px] font-medium dark:fill-[#9CA3AF]"
              >
                {formatShortDayMonth(series[0].academicDate)} · 1 recorded date
              </text>
            ) : (
              <>
                <text
                  x={PLOT_LEFT}
                  y={PLOT_BOTTOM + 16}
                  textAnchor="start"
                  className="fill-[#6B7280] text-[9px] font-medium dark:fill-[#9CA3AF]"
                >
                  {formatShortDayMonth(series[0].academicDate)}
                </text>
                <text
                  x={PLOT_RIGHT}
                  y={PLOT_BOTTOM + 16}
                  textAnchor="end"
                  className="fill-[#6B7280] text-[9px] font-medium dark:fill-[#9CA3AF]"
                >
                  {formatShortDayMonth(series[series.length - 1].academicDate)}
                </text>
              </>
            )}
          </svg>
        </div>
      )}
    </section>
  );
}
