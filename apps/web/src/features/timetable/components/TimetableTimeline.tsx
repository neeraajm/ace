// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { ChevronDown, Clock, Coffee, Utensils } from "lucide-react";
import {
  type BreakTier,
  formatStudentSubjectLabel,
  type StudentDayTimelineEntry,
} from "@/features/timetable/schedule-resolver";
import type { WeeklyRuleItem } from "../types";

interface TimetableTimelineProps {
  entries: StudentDayTimelineEntry<WeeklyRuleItem>[];
  activePeriodSeq: number | null;
  expandedRuleIds: Record<string, boolean>;
  onToggleExpand: (ruleId: string) => void;
}

type NodeVariant = "active" | "inactive" | "break" | "break-lunch";

const NODE_OFFSET_CLASS: Record<
  NodeVariant,
  { upBottom: string; downTop: string; branchLeft: string; dot: string }
> = {
  active: {
    upBottom: "bottom-[calc(50%+6px)]",
    downTop: "top-[calc(50%+6px)]",
    branchLeft: "left-[calc(50%+6px)]",
    dot: "h-3 w-3 bg-[#16A34A] ring-4 ring-[#16A34A]/20",
  },
  inactive: {
    upBottom: "bottom-[calc(50%+5px)]",
    downTop: "top-[calc(50%+5px)]",
    branchLeft: "left-[calc(50%+5px)]",
    dot: "h-2.5 w-2.5 border-2 border-[#9CA3AF] dark:border-[#52525B]",
  },
  break: {
    upBottom: "bottom-[calc(50%+4px)]",
    downTop: "top-[calc(50%+4px)]",
    branchLeft: "left-[calc(50%+4px)]",
    dot: "h-2 w-2 border border-[#9CA3AF] bg-[#F5F6F8] dark:border-[#52525B] dark:bg-[#1F1F1F]",
  },
  "break-lunch": {
    upBottom: "bottom-[calc(50%+4px)]",
    downTop: "top-[calc(50%+4px)]",
    branchLeft: "left-[calc(50%+4px)]",
    dot: "h-2 w-2 border border-[#F59E0B] bg-[#F59E0B]/25",
  },
};

function TimelineNodeGutter({
  variant,
  isFirst,
  isLast,
}: {
  variant: NodeVariant;
  isFirst: boolean;
  isLast: boolean;
}) {
  const tokens = NODE_OFFSET_CLASS[variant];
  const branchColor =
    variant === "active"
      ? "border-[#16A34A]/50 dark:border-[#16A34A]/55"
      : "border-[#D1D5DB] dark:border-[#2E2E32]";

  return (
    <div
      aria-hidden="true"
      className="relative flex w-5 shrink-0 items-center justify-center"
    >
      {!isFirst && (
        <span
          className={`absolute top-0 ${tokens.upBottom} left-1/2 -translate-x-1/2 border-l border-dashed border-[#D1D5DB] dark:border-[#2E2E32]`}
        />
      )}

      {!isLast && (
        <span
          className={`absolute ${tokens.downTop} bottom-0 left-1/2 -translate-x-1/2 border-l border-dashed border-[#D1D5DB] dark:border-[#2E2E32]`}
        />
      )}

      <span
        className={`absolute top-1/2 -translate-y-1/2 ${tokens.branchLeft} -right-2.5 border-t border-dashed ${branchColor}`}
      />

      <span className={`relative z-10 shrink-0 rounded-full ${tokens.dot}`} />
    </div>
  );
}

function TimelineStem({ heightClass = "" }: { heightClass?: string }) {
  return (
    <div aria-hidden="true" className="relative w-5 shrink-0">
      <span
        className={`absolute inset-y-0 left-1/2 -translate-x-1/2 border-l border-dashed border-[#D1D5DB] dark:border-[#2E2E32] ${heightClass}`}
      />
    </div>
  );
}

function TimestampRail({
  startLocalTime,
  endLocalTime,
  isActive,
}: {
  startLocalTime: string;
  endLocalTime: string;
  isActive: boolean;
}) {
  return (
    <div
      aria-label={
        isActive
          ? `Current active hour, ${startLocalTime} to ${endLocalTime}`
          : `${startLocalTime} to ${endLocalTime}`
      }
      className={`flex h-7 w-full items-center justify-between gap-2 rounded-full border px-3.5 text-[11px] font-medium tabular-nums transition-colors sm:text-xs ${
        isActive
          ? "border-[#16A34A]/45 bg-[#16A34A]/10 text-[#166534] dark:border-[#16A34A]/50 dark:bg-[#16A34A]/15 dark:text-[#4ADE80]"
          : "border-[#E5E7EB] bg-[#F5F6F8] text-[#4B5563] dark:border-[#1F1F1F] dark:bg-[#111111] dark:text-[#9CA3AF]"
      }`}
    >
      <span className="font-mono tracking-tight">
        {startLocalTime} — {endLocalTime}
      </span>
      {isActive && (
        <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold tracking-wider uppercase">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-[#16A34A]"
          />
          Live
        </span>
      )}
    </div>
  );
}

function BreakIcon({ tier }: { tier: BreakTier }) {
  if (tier === "lunch") {
    return <Utensils aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />;
  }
  if (tier === "short") {
    return (
      <Clock aria-hidden="true" className="h-3 w-3 shrink-0 opacity-80" />
    );
  }
  return <Coffee aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />;
}

export function TimetableTimeline({
  entries,
  activePeriodSeq,
  expandedRuleIds,
  onToggleExpand,
}: TimetableTimelineProps) {
  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[#E5E7EB] p-8 text-center text-xs text-[#52525B] dark:border-[#262626] dark:text-[#9CA3AF]">
        No classes scheduled for this day.
      </div>
    );
  }

  return (
    <ol aria-label="Daily schedule timeline" className="min-w-0">
      {entries.map((entry, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === entries.length - 1;

        if (entry.kind === "break") {
          const isLunch = entry.tier === "lunch";
          const breakClasses =
            entry.tier === "lunch"
              ? "min-h-[34px] rounded-2xl border border-dashed border-[#F59E0B]/40 bg-[#F5F6F8]/90 px-3 py-2 text-xs font-medium text-[#92400E] dark:border-[#F59E0B]/35 dark:bg-[#F59E0B]/10 dark:text-[#FBBF24]"
              : entry.tier === "short"
                ? "min-h-[28px] rounded-xl border border-dashed border-[#E5E7EB] bg-[#F5F6F8]/80 px-3 py-1.5 text-[11px] text-[#52525B] dark:border-[#262626] dark:bg-[#111111] dark:text-[#9CA3AF]"
                : "min-h-[30px] rounded-xl border border-dashed border-[#E5E7EB] bg-[#F5F6F8]/85 px-3 py-1.5 text-xs text-[#52525B] dark:border-[#262626] dark:bg-[#111111] dark:text-[#9CA3AF]";

          return (
            <li key={entry.id} className="min-w-0">
              <div className="flex gap-2.5">
                <TimelineNodeGutter
                  variant={isLunch ? "break-lunch" : "break"}
                  isFirst={isFirst}
                  isLast={isLast}
                />
                <div className="min-w-0 flex-1">
                  <div
                    className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 ${breakClasses}`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5 font-medium">
                      <BreakIcon tier={entry.tier} />
                      <span className="truncate">{entry.label}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] whitespace-nowrap tabular-nums sm:text-[11px]">
                      {entry.startLocalTime} — {entry.endLocalTime} ·{" "}
                      {entry.durationMinutes}m
                    </span>
                  </div>
                </div>
              </div>
              {!isLast && (
                <div aria-hidden="true" className="flex gap-2.5">
                  <TimelineStem />
                  <div className="h-3 flex-1" />
                </div>
              )}
            </li>
          );
        }

        const { rule } = entry;
        const ruleSub = formatStudentSubjectLabel(rule);
        const isActive = activePeriodSeq === rule.periodSeq;
        const isExpanded = Boolean(expandedRuleIds[rule.id]);
        const panelId = `timetable-panel-${rule.id}`;

        return (
          <li
            key={rule.id}
            aria-current={isActive ? "time" : undefined}
            className="min-w-0"
          >
            {/* Timestamp Rail aligned with Timeline Node */}
            <div className="flex gap-2.5">
              <TimelineNodeGutter
                variant={isActive ? "active" : "inactive"}
                isFirst={isFirst}
                isLast={isLast}
              />
              <div className="min-w-0 flex-1">
                <TimestampRail
                  startLocalTime={rule.startLocalTime}
                  endLocalTime={rule.endLocalTime}
                  isActive={isActive}
                />
              </div>
            </div>

            {/* Expandable Subject Card + dynamic vertical stem below node */}
            <div className="flex gap-2.5">
              {!isLast ? (
                <TimelineStem />
              ) : (
                <div aria-hidden="true" className="w-5 shrink-0" />
              )}

              <div className={`min-w-0 flex-1 pt-1.5 ${!isLast ? "pb-3" : ""}`}>
                <article
                  className={`overflow-hidden rounded-2xl border bg-[#FFFFFF] transition-colors dark:bg-[#111111] ${
                    isActive
                      ? "border-[#16A34A]/35 dark:border-[#16A34A]/40"
                      : "border-[#E5E7EB] dark:border-[#1F1F1F]"
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={panelId}
                    onClick={() => onToggleExpand(rule.id)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-[#F5F6F8]/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#111111] dark:hover:bg-[#1F1F1F]/60 dark:focus-visible:outline-white"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#111111] text-xs font-bold text-white dark:bg-white dark:text-[#111111]">
                        H{rule.periodSeq}
                      </span>
                      <div className="min-w-0 flex-1 truncate text-sm leading-tight font-bold tracking-tight text-[#111111] dark:text-white">
                        {ruleSub.label}
                      </div>
                    </div>

                    <ChevronDown
                      aria-hidden="true"
                      className={`h-4 w-4 shrink-0 text-[#52525B] transition-transform duration-200 motion-reduce:transition-none dark:text-[#9CA3AF] ${
                        isExpanded ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  <div
                    id={panelId}
                    role="region"
                    aria-hidden={!isExpanded}
                    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
                      isExpanded
                        ? "grid-rows-[1fr] opacity-100"
                        : "grid-rows-[0fr] opacity-0"
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="space-y-2 border-t border-[#E5E7EB]/80 px-3.5 py-3 text-xs dark:border-[#1F1F1F]">
                        <div>
                          <div className="font-mono text-[11px] font-semibold text-[#52525B] dark:text-[#9CA3AF]">
                            {rule.subjectCode}
                          </div>
                          <div className="mt-0.5 font-medium wrap-break-word text-[#111111] dark:text-zinc-100">
                            {ruleSub.detail}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                            Faculty
                          </div>
                          <div className="mt-0.5 wrap-break-word text-[#111111] dark:text-zinc-200">
                            {rule.teacherName}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
