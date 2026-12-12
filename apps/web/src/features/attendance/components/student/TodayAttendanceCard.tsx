// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { Ban, Check, Clock, ShieldCheck, X } from "lucide-react";
import {
  formatStudentSubjectLabel,
  parseLocalTimeMinutes,
} from "@/features/timetable/schedule-resolver";
import { formatShortDayMonth, type StudentPortalPayload } from "./types";

interface TodayAttendanceCardProps {
  portal: StudentPortalPayload | null;
  nowMinutesKolkata: number | null;
  loading: boolean;
  onSelectHour: () => void;
}

type TileVisualState =
  | "present"
  | "absent"
  | "late"
  | "excused"
  | "awaiting"
  | "upcoming"
  | "cancelled";

function resolveTileState(params: {
  status: StudentPortalPayload["todayPeriods"][number]["status"];
  startLocalTime: string;
  nowMinutesKolkata: number | null;
}): TileVisualState {
  if (params.status === "cancelled") return "cancelled";
  if (params.status === "present") return "present";
  if (params.status === "absent") return "absent";
  if (params.status === "late") return "late";
  if (params.status === "excused") return "excused";

  if (
    params.nowMinutesKolkata !== null &&
    params.nowMinutesKolkata < parseLocalTimeMinutes(params.startLocalTime)
  ) {
    return "upcoming";
  }
  return "awaiting";
}

const TILE_VISUAL: Record<
  TileVisualState,
  {
    wrapper: string;
    label: string;
  }
> = {
  present: {
    wrapper:
      "border-[#16A34A]/30 bg-[#16A34A]/12 text-[#166534] dark:border-[#16A34A]/35 dark:bg-[#16A34A]/18 dark:text-[#4ADE80]",
    label: "Present",
  },
  absent: {
    wrapper:
      "border-[#EF4444]/35 bg-[#EF4444]/12 text-[#B91C1C] dark:border-[#EF4444]/40 dark:bg-[#EF4444]/18 dark:text-[#F87171]",
    label: "Absent",
  },
  late: {
    wrapper:
      "border-[#F59E0B]/35 bg-[#F59E0B]/15 text-[#92400E] dark:border-[#F59E0B]/40 dark:bg-[#F59E0B]/18 dark:text-[#FBBF24]",
    label: "Late",
  },
  excused: {
    wrapper:
      "border-[#3B82F6]/30 bg-[#3B82F6]/12 text-[#1D4ED8] dark:border-[#3B82F6]/35 dark:bg-[#3B82F6]/18 dark:text-[#60A5FA]",
    label: "Excused",
  },
  awaiting: {
    wrapper:
      "border-[#E5E7EB] bg-[#F5F6F8] text-[#52525B] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]",
    label: "Awaiting roll call",
  },
  upcoming: {
    wrapper:
      "border-dashed border-[#E5E7EB] bg-transparent text-[#4B5563] dark:border-[#262626] dark:text-[#9CA3AF]",
    label: "Upcoming",
  },
  cancelled: {
    wrapper:
      "border-dashed border-[#E5E7EB] bg-[#F5F6F8]/50 text-[#4B5563] line-through dark:border-[#262626] dark:bg-[#111111] dark:text-[#9CA3AF]",
    label: "Cancelled",
  },
};

export function TodayAttendanceCard({
  portal,
  nowMinutesKolkata,
  loading,
  onSelectHour,
}: TodayAttendanceCardProps) {
  if (loading && !portal) {
    return (
      <section
        aria-label="Today's attendance loading"
        className="animate-pulse rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 dark:border-[#1F1F1F] dark:bg-[#111111]"
      >
        <div className="flex justify-between">
          <div className="h-4 w-36 rounded bg-[#E5E7EB] dark:bg-[#262626]" />
          <div className="h-4 w-12 rounded bg-[#E5E7EB] dark:bg-[#262626]" />
        </div>
        <div className="mt-3 grid grid-cols-5 gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-14 rounded-2xl bg-[#F5F6F8] dark:bg-[#1F1F1F]"
            />
          ))}
        </div>
      </section>
    );
  }

  if (!portal) return null;

  const periods = portal.todayPeriods
    .slice()
    .sort((a, b) => a.periodSeq - b.periodSeq);

  const tiles = periods.map((p) => {
    const state = resolveTileState({
      status: p.cancelled ? "cancelled" : p.status,
      startLocalTime: p.startLocalTime,
      nowMinutesKolkata,
    });
    const sub = formatStudentSubjectLabel(p);
    return { period: p, state, subjectLabel: sub.label };
  });

  const activeTiles = tiles.filter((t) => t.state !== "cancelled");
  const presentCount = activeTiles.filter((t) => t.state === "present").length;
  const absentCount = activeTiles.filter((t) => t.state === "absent").length;
  const lateCount = activeTiles.filter((t) => t.state === "late").length;
  const excusedCount = activeTiles.filter((t) => t.state === "excused").length;
  const pendingCount = activeTiles.filter(
    (t) => t.state === "awaiting" || t.state === "upcoming",
  ).length;

  const summaryParts: string[] = [];
  if (presentCount > 0) summaryParts.push(`${presentCount} Present`);
  if (absentCount > 0) summaryParts.push(`${absentCount} Absent`);
  if (lateCount > 0) summaryParts.push(`${lateCount} Late`);
  if (excusedCount > 0) summaryParts.push(`${excusedCount} Excused`);
  if (pendingCount > 0) summaryParts.push(`${pendingCount} Pending`);

  return (
    <section
      aria-label="Today's Attendance"
      className="rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold tracking-tight">
          Today&apos;s Attendance
        </h2>
        <span className="text-[11px] font-medium text-[#52525B] dark:text-[#9CA3AF]">
          {formatShortDayMonth(portal.todayDate ?? portal.todayKolkata)}
        </span>
      </div>

      {portal.todayHoliday ? (
        <div className="rounded-2xl bg-[#3B82F6]/10 px-3.5 py-2.5 text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA]">
          Holiday{portal.todayHolidayReason ? ` · ${portal.todayHolidayReason}` : ""}
        </div>
      ) : tiles.length === 0 ? (
        <div className="rounded-2xl bg-[#F5F6F8] px-3.5 py-2.5 text-xs text-[#52525B] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]">
          No classes scheduled today.
        </div>
      ) : (
        <>
          <div
            className="grid gap-1.5 sm:gap-2"
            style={{
              gridTemplateColumns: `repeat(${Math.min(tiles.length, 6)}, minmax(0, 1fr))`,
            }}
          >
            {tiles.map(({ period, state, subjectLabel }) => {
              const cfg = TILE_VISUAL[state];
              return (
                <button
                  key={`${period.periodSeq}-${period.subjectCode}`}
                  type="button"
                  onClick={onSelectHour}
                  aria-label={`Hour ${period.periodSeq} ${subjectLabel}: ${cfg.label}`}
                  title={`H${period.periodSeq} ${subjectLabel} (${cfg.label})`}
                  className={`flex flex-col items-center justify-center gap-1 rounded-2xl border px-1.5 py-2.5 transition hover:scale-[1.02] active:scale-95 ${cfg.wrapper}`}
                >
                  <span className="font-mono text-[11px] font-bold">
                    H{period.periodSeq}
                  </span>
                  {state === "present" && (
                    <Check className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                  )}
                  {state === "absent" && (
                    <X className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                  )}
                  {state === "late" && (
                    <Clock className="h-4 w-4" aria-hidden="true" />
                  )}
                  {state === "excused" && (
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  )}
                  {state === "awaiting" && (
                    <Clock className="h-4 w-4" aria-hidden="true" />
                  )}
                  {state === "upcoming" && (
                    <span
                      aria-hidden="true"
                      className="my-1.5 h-1.5 w-1.5 rounded-full bg-current"
                    />
                  )}
                  {state === "cancelled" && (
                    <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>

          {summaryParts.length > 0 && (
            <p className="mt-2.5 text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
              {summaryParts.join(" · ")}
            </p>
          )}
        </>
      )}
    </section>
  );
}
