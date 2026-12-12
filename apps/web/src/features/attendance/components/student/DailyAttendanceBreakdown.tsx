// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useState } from "react";
import {
  Ban,
  Check,
  ChevronDown,
  Clock,
  ShieldCheck,
  X,
} from "lucide-react";
import { formatStudentSubjectLabel } from "@/features/timetable/schedule-resolver";
import {
  type CalendarDayItem,
  formatFullDateLongMonth,
  FULL_DAY_NAMES,
  type StudentCorrectionItem,
} from "./types";

interface DailyAttendanceBreakdownProps {
  selectedDay: CalendarDayItem | null;
  todayDate?: string;
  todayKolkata: string;
  corrections?: readonly StudentCorrectionItem[];
  loading?: boolean;
  error?: string | null;
  onCorrectionSubmitted?: () => void;
}

type HourDisplayStatus =
  | "present"
  | "absent"
  | "pending"
  | "late"
  | "excused"
  | "upcoming"
  | "cancelled";

function resolveHourDisplayStatus(
  period: CalendarDayItem["periods"][number],
  academicDate: string,
  todayKolkata: string,
): HourDisplayStatus {
  if (period.cancelled) return "cancelled";
  if (period.status === "pending" && academicDate > todayKolkata) {
    return "upcoming";
  }
  return period.status;
}

const HOUR_STATUS_CONFIG: Record<
  HourDisplayStatus,
  { label: string; textClass: string; Icon: typeof Check }
> = {
  present: {
    label: "Present",
    textClass: "text-[#166534] dark:text-[#4ADE80]",
    Icon: Check,
  },
  absent: {
    label: "Absent",
    textClass: "text-[#B91C1C] dark:text-[#F87171]",
    Icon: X,
  },
  late: {
    label: "Late",
    textClass: "text-[#92400E] dark:text-[#FBBF24]",
    Icon: Clock,
  },
  excused: {
    label: "Excused",
    textClass: "text-[#1D4ED8] dark:text-[#60A5FA]",
    Icon: ShieldCheck,
  },
  pending: {
    label: "Pending",
    textClass: "text-[#52525B] dark:text-[#9CA3AF]",
    Icon: Clock,
  },
  upcoming: {
    label: "Upcoming",
    textClass: "text-[#52525B] dark:text-[#9CA3AF]",
    Icon: Clock,
  },
  cancelled: {
    label: "Cancelled",
    textClass: "text-[#52525B] dark:text-[#9CA3AF]",
    Icon: Ban,
  },
};

export function DailyAttendanceBreakdown({
  selectedDay,
  todayDate,
  todayKolkata,
  corrections = [],
  loading = false,
  error = null,
  onCorrectionSubmitted,
}: DailyAttendanceBreakdownProps) {
  const effectiveToday = todayDate || todayKolkata;
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [activeDraftKey, setActiveDraftKey] = useState<string | null>(null);
  const [draftReason, setDraftReason] = useState("");
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  if (loading && !selectedDay) {
    return (
      <section
        aria-label="Daily attendance loading"
        className="min-w-0 animate-pulse space-y-3"
      >
        <div className="flex items-center justify-between">
          <div className="h-5 w-44 rounded bg-[#E5E7EB] dark:bg-[#262626]" />
          <div className="h-4 w-20 rounded bg-[#E5E7EB] dark:bg-[#262626]" />
        </div>
        <div className="h-14 rounded-2xl bg-[#F5F6F8] dark:bg-[#111111]" />
        <div className="h-14 rounded-2xl bg-[#F5F6F8] dark:bg-[#111111]" />
      </section>
    );
  }

  if (!selectedDay) {
    if (error) {
      return (
        <section
          aria-label="Selected day attendance"
          className="rounded-2xl border border-[#EF4444]/30 bg-[#EF4444]/8 px-4 py-3 text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
        >
          Unable to load attendance details for this month.
        </section>
      );
    }
    return null;
  }

  const isFutureDate =
    Boolean(effectiveToday) && selectedDay.academicDate > effectiveToday;

  const statuses = selectedDay.periods.map((p) =>
    resolveHourDisplayStatus(p, selectedDay.academicDate, effectiveToday),
  );
  const presentCount = statuses.filter((s) => s === "present").length;
  const absentCount = statuses.filter((s) => s === "absent").length;
  const pendingCount = statuses.filter((s) => s === "pending").length;
  const lateCount = statuses.filter((s) => s === "late").length;
  const excusedCount = statuses.filter((s) => s === "excused").length;
  const cancelledCount = statuses.filter((s) => s === "cancelled").length;
  const upcomingCount = statuses.filter((s) => s === "upcoming").length;

  const isPureFutureSchedule =
    isFutureDate &&
    presentCount === 0 &&
    absentCount === 0 &&
    lateCount === 0 &&
    excusedCount === 0 &&
    upcomingCount > 0;

  const summaryColumns: {
    label: string;
    value: number;
    valueClass: string;
  }[] = [
    {
      label: "Present",
      value: presentCount,
      valueClass: "text-[#166534] dark:text-[#4ADE80]",
    },
    {
      label: "Absent",
      value: absentCount,
      valueClass: "text-[#B91C1C] dark:text-[#F87171]",
    },
    {
      label: "Pending",
      value: pendingCount,
      valueClass: "text-[#111111] dark:text-white",
    },
    ...(lateCount > 0
      ? [
          {
            label: "Late",
            value: lateCount,
            valueClass: "text-[#92400E] dark:text-[#FBBF24]",
          },
        ]
      : []),
    ...(excusedCount > 0
      ? [
          {
            label: "Excused",
            value: excusedCount,
            valueClass: "text-[#1D4ED8] dark:text-[#60A5FA]",
          },
        ]
      : []),
    ...(cancelledCount > 0
      ? [
          {
            label: "Cancelled",
            value: cancelledCount,
            valueClass: "text-[#52525B] dark:text-[#9CA3AF]",
          },
        ]
      : []),
  ];

  const handleToggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSubmitCorrection = async (
    cardKey: string,
    sessionId: string,
  ) => {
    const trimmed = draftReason.trim();
    if (trimmed.length < 4) {
      setSubmitError("Please enter at least 4 characters explaining why.");
      return;
    }

    setSubmittingKey(cardKey);
    setSubmitError(null);
    try {
      const res = await fetch("/api/v1/me/corrections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, reason: trimmed }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setSubmitError(body?.error ?? "Could not submit correction request.");
        setSubmittingKey(null);
        return;
      }
      setDraftReason("");
      setActiveDraftKey(null);
      setSubmittingKey(null);
      onCorrectionSubmitted?.();
    } catch {
      setSubmitError("Connection unavailable. Please retry when online.");
      setSubmittingKey(null);
    }
  };

  return (
    <section
      aria-label="Daily attendance breakdown"
      className="min-w-0 space-y-3"
    >
      {/* Selected Date Header */}
      <div className="flex items-baseline justify-between gap-3 px-0.5">
        <h2 className="text-sm font-bold tracking-tight sm:text-base">
          {formatFullDateLongMonth(selectedDay.academicDate)}
        </h2>
        <span className="shrink-0 text-xs font-semibold text-[#52525B] dark:text-[#9CA3AF]">
          {FULL_DAY_NAMES[selectedDay.dayOfWeek]}
        </span>
      </div>

      {/* Special Date States */}
      {selectedDay.kind === "holiday" ? (
        <div className="rounded-2xl border border-[#3B82F6]/30 bg-[#3B82F6]/10 px-4 py-3.5 text-center text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA]">
          Holiday · {selectedDay.holidayReason ?? "Institution Holiday"}
        </div>
      ) : selectedDay.periods.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#E5E7EB] px-4 py-6 text-center text-xs text-[#52525B] dark:border-[#262626] dark:text-[#9CA3AF]">
          No classes scheduled on this day.
        </div>
      ) : (
        <>
          {/* Compact Single-Row Summary (omitted on pure future schedule) */}
          {isPureFutureSchedule ? (
            <p className="px-0.5 text-xs text-[#52525B] dark:text-[#9CA3AF]">
              Scheduled · {upcomingCount} Upcoming
            </p>
          ) : (
            <div
              className="grid divide-x divide-[#E5E7EB] rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8]/60 text-center dark:divide-[#1F1F1F] dark:border-[#1F1F1F] dark:bg-[#111111]"
              style={{
                gridTemplateColumns: `repeat(${summaryColumns.length}, minmax(0, 1fr))`,
              }}
            >
              {summaryColumns.map((col) => (
                <div key={col.label} className="px-2 py-2">
                  <div
                    className={`font-display text-sm font-bold tabular-nums ${col.valueClass}`}
                  >
                    {col.value}
                  </div>
                  <div className="text-[10px] font-medium text-[#52525B] dark:text-[#9CA3AF]">
                    {col.label}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Expandable Hourly Attendance Cards */}
          <div className="space-y-2">
            {selectedDay.periods.map((p) => {
              const cardKey = `${selectedDay.academicDate}-${p.periodSeq}-${p.subjectCode}`;
              const subInfo = formatStudentSubjectLabel(p);
              const displayStatus = resolveHourDisplayStatus(
                p,
                selectedDay.academicDate,
                effectiveToday,
              );
              const statusCfg = HOUR_STATUS_CONFIG[displayStatus];
              const StatusIcon = statusCfg.Icon;
              const isExpanded = Boolean(expandedKeys[cardKey]);
              const panelId = `calendar-hour-panel-${cardKey}`;

              const matchingCorrection = p.sessionId
                ? corrections.find((c) => c.sessionId === p.sessionId)
                : undefined;
              const canRequestCorrection =
                !p.cancelled &&
                Boolean(p.sessionId) &&
                (p.status === "absent" || p.status === "late") &&
                matchingCorrection?.status !== "pending";
              const draftOpen = activeDraftKey === cardKey;

              return (
                <article
                  key={cardKey}
                  className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] dark:border-[#1F1F1F] dark:bg-[#111111]"
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={panelId}
                    onClick={() => handleToggleExpand(cardKey)}
                    className="flex w-full items-center justify-between gap-2.5 px-3 py-2.5 text-left transition hover:bg-[#F5F6F8]/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#111111] dark:hover:bg-[#1F1F1F]/60 dark:focus-visible:outline-white"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#111111] text-xs font-bold text-white dark:bg-white dark:text-[#111111]">
                        H{p.periodSeq}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-bold tracking-tight text-[#111111] dark:text-white">
                        {subInfo.label}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${statusCfg.textClass}`}
                      >
                        <StatusIcon
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0 stroke-[2.25]"
                        />
                        <span>{statusCfg.label}</span>
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`h-4 w-4 text-[#52525B] transition-transform duration-200 motion-reduce:transition-none dark:text-[#9CA3AF] ${
                          isExpanded ? "rotate-180" : ""
                        }`}
                      />
                    </div>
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
                      <div className="space-y-2.5 border-t border-[#E5E7EB]/80 px-3.5 py-3 text-xs dark:border-[#1F1F1F]">
                        <div>
                          <div className="font-mono text-[11px] font-semibold text-[#52525B] dark:text-[#9CA3AF]">
                            {p.subjectCode}
                          </div>
                          <div className="mt-0.5 font-medium wrap-break-word text-[#111111] dark:text-zinc-100">
                            {subInfo.detail}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[#52525B] tabular-nums dark:text-[#9CA3AF]">
                            {p.startLocalTime} — {p.endLocalTime}
                          </div>
                        </div>

                        <div>
                          <div className="text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                            Faculty
                          </div>
                          <div className="mt-0.5 wrap-break-word text-[#111111] dark:text-zinc-200">
                            {p.teacherName}
                          </div>
                        </div>

                        {p.cancelled && p.cancellationReason && (
                          <div className="rounded-xl bg-[#F5F6F8] px-3 py-2 text-[11px] text-[#52525B] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]">
                            Cancelled: {p.cancellationReason}
                          </div>
                        )}

                        {matchingCorrection && (
                          <div
                            className={`rounded-xl border px-3 py-2 text-[11px] ${
                              matchingCorrection.status === "approved"
                                ? "border-[#16A34A]/30 bg-[#16A34A]/8 text-[#166534] dark:text-[#4ADE80]"
                                : matchingCorrection.status === "rejected"
                                  ? "border-[#EF4444]/30 bg-[#EF4444]/8 text-[#B91C1C] dark:text-[#FCA5A5]"
                                  : "border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#92400E] dark:text-[#FBBF24]"
                            }`}
                          >
                            <div className="font-semibold capitalize">
                              Correction {matchingCorrection.status}
                            </div>
                            {(matchingCorrection.resolutionNote ||
                              matchingCorrection.reason) && (
                              <div className="mt-0.5 opacity-90">
                                {matchingCorrection.resolutionNote ??
                                  matchingCorrection.reason}
                              </div>
                            )}
                          </div>
                        )}

                        {canRequestCorrection && p.sessionId && (
                          <div>
                            {!draftOpen ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveDraftKey(cardKey);
                                  setDraftReason("");
                                  setSubmitError(null);
                                }}
                                className="inline-flex items-center rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-1.5 text-[11px] font-semibold text-[#111111] transition hover:bg-[#E5E7EB]/70 dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white dark:hover:bg-[#262626]"
                              >
                                Request Correction
                              </button>
                            ) : (
                              <div className="space-y-2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/60 p-2.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
                                <label
                                  htmlFor={`corr-reason-${cardKey}`}
                                  className="block text-[11px] font-semibold text-[#111111] dark:text-zinc-200"
                                >
                                  Correction reason
                                </label>
                                <textarea
                                  id={`corr-reason-${cardKey}`}
                                  rows={2}
                                  maxLength={400}
                                  value={draftReason}
                                  onChange={(e) =>
                                    setDraftReason(e.target.value)
                                  }
                                  placeholder="Explain why this attendance record needs review..."
                                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#111111] placeholder-[#9CA3AF] focus:border-[#111111] focus:outline-none dark:border-[#262626] dark:bg-[#111111] dark:text-white dark:focus:border-white"
                                />
                                {submitError && (
                                  <p className="text-[11px] text-[#B91C1C] dark:text-[#FCA5A5]">
                                    {submitError}
                                  </p>
                                )}
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveDraftKey(null);
                                      setSubmitError(null);
                                    }}
                                    className="rounded-xl px-2.5 py-1 text-[11px] font-medium text-[#52525B] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={submittingKey === cardKey}
                                    onClick={() =>
                                      p.sessionId &&
                                      void handleSubmitCorrection(
                                        cardKey,
                                        p.sessionId,
                                      )
                                    }
                                    className="rounded-xl bg-[#111111] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:opacity-90 disabled:opacity-50 dark:bg-white dark:text-[#111111]"
                                  >
                                    {submittingKey === cardKey
                                      ? "Submitting…"
                                      : "Submit Request"}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
