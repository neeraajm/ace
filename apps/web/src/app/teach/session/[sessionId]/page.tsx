// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import {
  Suspense,
  use,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Edit3,
  Grid,
  History,
  List,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  WifiOff,
  X,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { StatusPill } from "@/components/ui/StatusPill";
import type { AcademicStatus } from "@/features/attendance/metrics";
import type { SessionLifecycle } from "@/features/attendance/session-lifecycle";
import type { DirectAttendanceStatus } from "@/features/attendance/sync-math";
import {
  type SyncDisplayState,
  useSessionSync,
} from "@/features/attendance/client/use-session-sync";
import { formatInstitutionalTime } from "@/lib/time/institutional-time";

interface StudentTarget {
  studentId: string;
  rollNo: number;
  displayName: string;
  studentCode?: string;
  currentStatus: AcademicStatus;
}

const AMEND_PRESET_REASONS = [
  "Medical / Health Issue",
  "Late arrival with faculty permission",
  "Recording error during roll call",
  "Representing college / OD leave",
];

function formatCompactDate(yyyyMmDd: string): string {
  const parts = yyyyMmDd.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return yyyyMmDd;
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
}

function formatLifecycleLabel(lifecycle: SessionLifecycle): string {
  switch (lifecycle) {
    case "not_taken":
      return "Not taken";
    case "in_progress":
      return "In progress";
    case "recorded":
      return "Recorded";
    case "locked":
      return "Locked";
    case "cancelled":
      return "Cancelled";
  }
}

export default function RollCallSessionPage(props: {
  params: Promise<{ sessionId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FFFFFF] p-4 text-xs text-[#52525B] dark:bg-[#000000] dark:text-[#9CA3AF]">
          Loading roll call...
        </div>
      }
    >
      <RollCallSessionContent params={props.params} />
    </Suspense>
  );
}

function SyncStatusBadge({
  state,
  pendingCount,
  onRetry,
}: {
  state: SyncDisplayState;
  pendingCount: number;
  onRetry: () => void;
}) {
  if (state === "locked") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 py-0.5 text-[11px] font-medium text-[#52525B] dark:border-[#262626] dark:bg-[#111111] dark:text-[#9CA3AF]">
        <Lock className="h-3 w-3 shrink-0" />
        <span>Attendance locked</span>
      </span>
    );
  }
  if (state === "offline") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#F59E0B]/35 bg-[#F59E0B]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#92400E] dark:text-[#FBBF24]">
        <WifiOff className="h-3 w-3 shrink-0" />
        <span>
          {pendingCount > 0 ? "Offline · Changes queued" : "Offline"}
        </span>
      </span>
    );
  }
  if (state === "error") {
    return (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#EF4444]/40 bg-[#EF4444]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#B91C1C] transition hover:bg-[#EF4444]/20 dark:text-[#F87171]"
      >
        <AlertTriangle className="h-3 w-3 shrink-0" />
        <span>Sync failed · Retry</span>
        <RefreshCw className="h-2.5 w-2.5 shrink-0" />
      </button>
    );
  }
  if (state === "saving") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-1.5 py-0.5 text-[11px] font-medium text-[#52525B] dark:text-[#9CA3AF]">
        <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
        <span>Saving…</span>
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-1.5 py-0.5 text-[11px] font-medium text-[#166534] dark:text-[#4ADE80]">
      <Check className="h-3 w-3 shrink-0 stroke-[2.5]" />
      <span>All changes saved</span>
    </span>
  );
}

function RollCallSessionContent(props: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = use(props.params);
  const router = useRouter();

  const handleUnauthorized = useCallback(() => {
    router.replace("/login");
  }, [router]);

  const handleStudentRedirect = useCallback(() => {
    router.replace("/student");
  }, [router]);

  const {
    user,
    detail,
    loadError,
    effectiveStatuses,
    effectiveLifecycle,
    syncDisplayState,
    syncError,
    pendingCount,
    busyMutation,
    togglePresentAbsent,
    queueStudentStatus,
    confirmSession,
    markAllPresent,
    retrySync,
    submitAmendment,
  } = useSessionSync({
    sessionId,
    onUnauthorized: handleUnauthorized,
    onStudentRedirect: handleStudentRedirect,
  });

  const [viewMode, setViewMode] = useState<"cards" | "grid">("grid");
  const [filterMode, setFilterMode] = useState<
    "all" | "present" | "absent" | "other"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showDetails, setShowDetails] = useState(false);

  // Student action sheet (long-press / right-click for Late, Excused & details)
  const [sheetTarget, setSheetTarget] = useState<StudentTarget | null>(null);

  // Amendment modal (for locked periods requiring audit reason)
  const [amendTarget, setAmendTarget] = useState<StudentTarget | null>(null);
  const [amendStatus, setAmendStatus] =
    useState<DirectAttendanceStatus>("present");
  const [amendReason, setAmendReason] = useState("");

  // Long-press pointer tracking so scrolling never triggers a false hold
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressedStudentRef = useRef<string | null>(null);

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  const stats = useMemo(() => {
    const snap = detail?.session.snapshot ?? [];
    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    const absentRolls: number[] = [];

    for (const stu of snap) {
      const st = effectiveStatuses[stu.studentId] ?? "present";
      if (st === "present") present++;
      else if (st === "absent") {
        absent++;
        absentRolls.push(stu.rollNo);
      } else if (st === "late") late++;
      else if (st === "excused") excused++;
    }
    return {
      total: snap.length,
      present,
      absent,
      late,
      excused,
      other: late + excused,
      absentRolls,
    };
  }, [detail, effectiveStatuses]);

  const filteredStudents = useMemo(() => {
    const snap = detail?.session.snapshot ?? [];
    const q = searchQuery.trim().toLowerCase();
    return snap.filter((stu) => {
      const st = effectiveStatuses[stu.studentId] ?? "present";
      if (filterMode === "present" && st !== "present") return false;
      if (filterMode === "absent" && st !== "absent") return false;
      if (filterMode === "other" && st !== "late" && st !== "excused") {
        return false;
      }
      if (!q) return true;
      const paddedRoll = String(stu.rollNo).padStart(2, "0");
      return (
        stu.displayName.toLowerCase().includes(q) ||
        String(stu.rollNo).includes(q) ||
        paddedRoll.includes(q)
      );
    });
  }, [detail, effectiveStatuses, filterMode, searchQuery]);

  const toggleFilter = (target: "all" | "present" | "absent" | "other") => {
    if (target === "all") {
      setFilterMode("all");
      return;
    }
    setFilterMode((prev) => (prev === target ? "all" : target));
  };

  const openStudentSheet = (stu: {
    studentId: string;
    rollNo: number;
    displayName: string;
    studentCode?: string;
  }) => {
    setSheetTarget({
      studentId: stu.studentId,
      rollNo: stu.rollNo,
      displayName: stu.displayName,
      studentCode: stu.studentCode,
      currentStatus: effectiveStatuses[stu.studentId] ?? "present",
    });
  };

  const handleTileClick = (stu: {
    studentId: string;
    rollNo: number;
    displayName: string;
    studentCode?: string;
  }) => {
    if (longPressedStudentRef.current === stu.studentId) {
      longPressedStudentRef.current = null;
      return;
    }
    const currentStatus = effectiveStatuses[stu.studentId] ?? "present";
    if (detail?.canEditDirect) {
      togglePresentAbsent(stu.studentId);
      return;
    }
    if (detail?.canAmend) {
      setAmendTarget({
        studentId: stu.studentId,
        rollNo: stu.rollNo,
        displayName: stu.displayName,
        studentCode: stu.studentCode,
        currentStatus,
      });
      setAmendStatus(currentStatus === "absent" ? "present" : "absent");
    }
  };

  const handleAmendSubmit = async () => {
    if (!amendTarget) return;
    const res = await submitAmendment({
      studentId: amendTarget.studentId,
      newStatus: amendStatus,
      reason: amendReason,
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(
      `Amended Roll #${String(amendTarget.rollNo).padStart(2, "0")} to ${amendStatus.toUpperCase()}`,
    );
    setAmendTarget(null);
    setAmendReason("");
  };

  const handleConfirmClick = async () => {
    await confirmSession();
  };

  const classCompactLabel = useMemo(() => {
    if (!detail) return "Back";
    return detail.classroom.code || detail.classroom.name;
  }, [detail]);

  return (
    <AppShell user={user} classBadge={detail?.classroom.name}>
      <div className="space-y-3 pb-6">
        {/* 2.1 Compact Session Header */}
        <header className="border-b border-[#E5E7EB]/80 pb-2.5 dark:border-[#1F1F1F]">
          <div className="flex items-center justify-between gap-2">
            <Link
              href={user?.isClassTeacher ? "/class-teacher" : "/teach"}
              className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[#52525B] transition hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span className="truncate">{classCompactLabel}</span>
            </Link>

            <SyncStatusBadge
              state={syncDisplayState}
              pendingCount={pendingCount}
              onRetry={retrySync}
            />
          </div>

          <h1 className="mt-1 text-base leading-snug font-bold tracking-tight sm:text-lg">
            {detail ? detail.subjectName : "Loading session…"}
          </h1>

          {detail && (
            <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-[#52525B] dark:text-[#9CA3AF]">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium text-[#111111] dark:text-zinc-200">
                  Hour {detail.session.periodSeq} ·{" "}
                  {formatCompactDate(detail.session.academicDate)}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-semibold tracking-wide uppercase ${
                    effectiveLifecycle === "recorded" ||
                    effectiveLifecycle === "locked"
                      ? "text-[#166534] dark:text-[#4ADE80]"
                      : effectiveLifecycle === "in_progress"
                        ? "text-[#92400E] dark:text-[#FBBF24]"
                        : "text-[#52525B] dark:text-[#9CA3AF]"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  {formatLifecycleLabel(effectiveLifecycle)}
                </span>
              </div>

              <button
                type="button"
                aria-expanded={showDetails}
                aria-label="Toggle session details"
                onClick={() => setShowDetails((prev) => !prev)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#52525B] transition hover:bg-[#F5F6F8] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:bg-[#1F1F1F] dark:hover:text-white"
              >
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${
                    showDetails ? "rotate-180" : ""
                  }`}
                />
              </button>
            </div>
          )}

          {showDetails && detail && (
            <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-[#E5E7EB]/70 pt-2.5 text-[11px] text-[#52525B] sm:grid-cols-3 dark:border-[#1F1F1F] dark:text-[#9CA3AF]">
              <div className="min-w-0 truncate">
                <span>Code: </span>
                <strong className="font-mono text-[#111111] dark:text-white">
                  {detail.subjectCode}
                </strong>
              </div>
              <div className="min-w-0 truncate">
                <span>Batch: </span>
                <strong className="font-mono text-[#111111] dark:text-white">
                  {detail.classroom.code}
                </strong>
              </div>
              <div className="col-span-2 min-w-0 truncate sm:col-span-1">
                <span>Faculty: </span>
                <strong className="text-[#111111] dark:text-white">
                  {detail.teacherName}
                </strong>
              </div>
              <div className="min-w-0 truncate">
                <span>Split: </span>
                <strong className="text-[#111111] dark:text-white">
                  {stats.late} Late · {stats.excused} Excused
                </strong>
              </div>
              <div className="min-w-0 truncate">
                <span>Window: </span>
                <strong className="text-[#111111] dark:text-white">
                  {effectiveLifecycle === "locked"
                    ? "Audit only"
                    : `Until ${formatInstitutionalTime(detail.editableUntilIso, detail.institutionTimezone, { hour12: true })}`}
                </strong>
              </div>
              <div className="col-span-2 flex items-center justify-between gap-2 sm:col-span-1">
                <span>
                  <span>Rev: </span>
                  <strong className="font-mono text-[#111111] dark:text-white">
                    v{detail.session.version}
                  </strong>
                </span>
                {detail.canEditDirect &&
                  (stats.absent > 0 || stats.other > 0) && (
                    <button
                      type="button"
                      onClick={markAllPresent}
                      className="font-semibold text-[#166534] underline-offset-2 hover:underline dark:text-[#4ADE80]"
                    >
                      Mark all Present
                    </button>
                  )}
              </div>
            </div>
          )}
        </header>

        {(loadError || syncError) && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#B91C1C] dark:text-[#F87171]">
            <span>{loadError ?? syncError}</span>
            {syncError && !loadError && (
              <button
                type="button"
                onClick={retrySync}
                className="shrink-0 font-semibold underline"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {/* 2.2 & 2.3 Single-Row Interactive Statistics + Filter Toggle */}
        <section
          aria-label="Attendance summary filters"
          className="grid grid-cols-4 gap-1.5 sm:gap-2.5"
        >
          <button
            type="button"
            aria-pressed={filterMode === "all"}
            onClick={() => toggleFilter("all")}
            className={`rounded-xl border px-2 py-2 text-center transition sm:px-3 sm:py-2.5 ${
              filterMode === "all"
                ? "border-[#111111] bg-[#F5F6F8] ring-1 ring-[#111111] dark:border-white dark:bg-[#161616] dark:ring-white"
                : "border-[#E5E7EB] bg-[#F5F6F8]/70 hover:border-[#111111]/40 dark:border-[#1F1F1F] dark:bg-[#111111]"
            }`}
          >
            <div className="text-lg leading-none font-bold tabular-nums sm:text-xl">
              {stats.total}
            </div>
            <div className="mt-1 text-[10px] font-semibold text-[#52525B] dark:text-[#9CA3AF]">
              Total
            </div>
          </button>

          <button
            type="button"
            aria-pressed={filterMode === "present"}
            onClick={() => toggleFilter("present")}
            className={`rounded-xl border px-2 py-2 text-center transition sm:px-3 sm:py-2.5 ${
              filterMode === "present"
                ? "border-[#16A34A] bg-[#16A34A]/18 ring-1 ring-[#16A34A] dark:bg-[#16A34A]/24"
                : "border-[#16A34A]/25 bg-[#16A34A]/10 hover:border-[#16A34A]/60 dark:border-[#16A34A]/30 dark:bg-[#16A34A]/14"
            }`}
          >
            <div className="text-lg leading-none font-bold text-[#166534] tabular-nums sm:text-xl dark:text-[#4ADE80]">
              {stats.present}
            </div>
            <div className="mt-1 text-[10px] font-semibold text-[#166534] dark:text-[#4ADE80]">
              Present
            </div>
          </button>

          <button
            type="button"
            aria-pressed={filterMode === "absent"}
            onClick={() => toggleFilter("absent")}
            className={`rounded-xl border px-2 py-2 text-center transition sm:px-3 sm:py-2.5 ${
              filterMode === "absent"
                ? "border-[#EF4444] bg-[#EF4444]/18 ring-1 ring-[#EF4444] dark:bg-[#EF4444]/24"
                : "border-[#EF4444]/25 bg-[#EF4444]/10 hover:border-[#EF4444]/60 dark:border-[#EF4444]/30 dark:bg-[#EF4444]/14"
            }`}
          >
            <div className="text-lg leading-none font-bold text-[#B91C1C] tabular-nums sm:text-xl dark:text-[#F87171]">
              {stats.absent}
            </div>
            <div className="mt-1 text-[10px] font-semibold text-[#B91C1C] dark:text-[#F87171]">
              Absent
            </div>
          </button>

          <button
            type="button"
            aria-pressed={filterMode === "other"}
            onClick={() => toggleFilter("other")}
            className={`rounded-xl border px-2 py-2 text-center transition sm:px-3 sm:py-2.5 ${
              filterMode === "other"
                ? "border-[#F59E0B] bg-[#F59E0B]/22 ring-1 ring-[#F59E0B] dark:bg-[#F59E0B]/26"
                : "border-[#F59E0B]/25 bg-[#F59E0B]/12 hover:border-[#F59E0B]/60 dark:border-[#F59E0B]/30 dark:bg-[#F59E0B]/16"
            }`}
          >
            <div className="text-lg leading-none font-bold text-[#92400E] tabular-nums sm:text-xl dark:text-[#FBBF24]">
              {stats.other}
            </div>
            <div className="mt-1 text-[10px] font-semibold text-[#92400E] dark:text-[#FBBF24]">
              Other
            </div>
          </button>
        </section>

        {/* 2.6 Absentee Verification Line & Lightweight Inline Confirm */}
        {detail && (
          <div className="flex min-h-7 flex-wrap items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              {stats.absentRolls.length > 0 ? (
                <p className="leading-relaxed">
                  <span className="font-semibold text-[#B91C1C] dark:text-[#F87171]">
                    Absent:{" "}
                  </span>
                  <span className="font-mono font-bold text-[#111111] dark:text-white">
                    {stats.absentRolls
                      .map((r) => String(r).padStart(2, "0"))
                      .join(", ")}
                  </span>
                </p>
              ) : (
                <p className="text-[#52525B] dark:text-[#9CA3AF]">
                  No absentees
                  {stats.other > 0
                    ? ` · ${stats.late} Late, ${stats.excused} Excused`
                    : ""}
                </p>
              )}
            </div>

            {detail.canConfirm &&
            effectiveLifecycle !== "recorded" &&
            effectiveLifecycle !== "locked" ? (
              <button
                type="button"
                onClick={() => void handleConfirmClick()}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#111111] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-black/85 active:scale-95 dark:bg-white dark:text-[#111111] dark:hover:bg-zinc-200"
              >
                <Check className="h-3 w-3 stroke-[2.5]" />
                <span>
                  {stats.absent === 0 && stats.other === 0
                    ? "Confirm All Present"
                    : "Confirm Attendance"}
                </span>
              </button>
            ) : effectiveLifecycle === "recorded" ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#166534] dark:text-[#4ADE80]">
                <Check className="h-3 w-3 stroke-[2.5]" />
                Recorded
              </span>
            ) : detail.canAmend ? (
              <span className="text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                Tap student to amend
              </span>
            ) : null}
          </div>
        )}

        {/* 2.4 Standalone Search + Grid/List Toggle */}
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#52525B]" />
            <input
              type="search"
              placeholder="Search students..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/70 py-2 pr-8 pl-8.5 text-xs text-[#111111] placeholder-[#9CA3AF] focus:border-[#111111] focus:bg-[#FFFFFF] focus:outline-none dark:border-[#262626] dark:bg-[#111111] dark:text-white dark:focus:border-white"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery("")}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#52525B] hover:text-[#111111] dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="View mode"
            className="inline-flex shrink-0 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-0.5 dark:border-[#262626] dark:bg-[#111111]"
          >
            <button
              type="button"
              aria-label="Roll Grid view"
              aria-pressed={viewMode === "grid"}
              onClick={() => setViewMode("grid")}
              className={`inline-flex h-7.5 w-8 items-center justify-center rounded-lg transition ${
                viewMode === "grid"
                  ? "bg-[#111111] text-white dark:bg-white dark:text-[#111111]"
                  : "text-[#52525B] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
              }`}
            >
              <Grid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Student List view"
              aria-pressed={viewMode === "cards"}
              onClick={() => setViewMode("cards")}
              className={`inline-flex h-7.5 w-8 items-center justify-center rounded-lg transition ${
                viewMode === "cards"
                  ? "bg-[#111111] text-white dark:bg-white dark:text-[#111111]"
                  : "text-[#52525B] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 2.5 Primary Focus: Roll Number Grid / Compact List */}
        {detail && filteredStudents.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#52525B] dark:text-[#9CA3AF]">
            <p>No students match the current filter.</p>
            {filterMode !== "all" || searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setFilterMode("all");
                  setSearchQuery("");
                }}
                className="mt-2 font-semibold text-[#111111] underline dark:text-white"
              >
                Show all {stats.total} students
              </button>
            ) : null}
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 sm:gap-2 md:grid-cols-9 lg:grid-cols-12">
            {filteredStudents.map((stu) => {
              const st = effectiveStatuses[stu.studentId] ?? "present";
              const paddedRoll = String(stu.rollNo).padStart(2, "0");

              const tileStyle =
                st === "present"
                  ? "border-[#16A34A]/30 bg-[#16A34A]/12 text-[#166534] hover:bg-[#16A34A]/20 dark:border-[#16A34A]/40 dark:bg-[#16A34A]/18 dark:text-[#4ADE80]"
                  : st === "absent"
                    ? "border-[#DC2626] bg-[#DC2626] text-white shadow-xs hover:bg-[#B91C1C]"
                    : st === "late"
                      ? "border-[#D97706] bg-[#F59E0B] text-[#111111] shadow-xs hover:bg-[#D97706] hover:text-white"
                      : "border-dashed border-[#F59E0B] bg-[#F59E0B]/18 text-[#92400E] hover:bg-[#F59E0B]/28 dark:text-[#FBBF24]";

              return (
                <button
                  key={stu.studentId}
                  type="button"
                  aria-label={`Roll ${paddedRoll} — ${stu.displayName} (${st})`}
                  title={`Roll ${paddedRoll} — ${stu.displayName} (${st}) — Hold or right-click for options`}
                  onClick={() => handleTileClick(stu)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    cancelLongPress();
                    openStudentSheet(stu);
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0 && e.pointerType === "mouse") return;
                    longPressStartRef.current = { x: e.clientX, y: e.clientY };
                    longPressTimerRef.current = setTimeout(() => {
                      longPressedStudentRef.current = stu.studentId;
                      openStudentSheet(stu);
                    }, 420);
                  }}
                  onPointerMove={(e) => {
                    const start = longPressStartRef.current;
                    if (!start) return;
                    if (
                      Math.abs(e.clientX - start.x) > 8 ||
                      Math.abs(e.clientY - start.y) > 8
                    ) {
                      cancelLongPress();
                    }
                  }}
                  onPointerUp={cancelLongPress}
                  onPointerCancel={cancelLongPress}
                  className={`relative flex aspect-square select-none items-center justify-center rounded-2xl border font-mono text-sm font-bold tabular-nums transition active:scale-95 sm:text-base ${tileStyle}`}
                >
                  <span>{paddedRoll}</span>
                  {st === "absent" && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1 right-1.5 text-[9px] leading-none font-extrabold opacity-90"
                    >
                      ✕
                    </span>
                  )}
                  {st === "late" && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1 right-1.5 text-[9px] leading-none font-extrabold"
                    >
                      L
                    </span>
                  )}
                  {st === "excused" && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1 right-1.5 text-[9px] leading-none font-extrabold"
                    >
                      E
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="divide-y divide-[#E5E7EB]/80 dark:divide-[#1F1F1F]">
            {filteredStudents.map((stu) => {
              const st = effectiveStatuses[stu.studentId] ?? "present";
              const paddedRoll = String(stu.rollNo).padStart(2, "0");
              return (
                <div
                  key={stu.studentId}
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => handleTileClick(stu)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openStudentSheet(stu);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold tabular-nums ${
                        st === "absent"
                          ? "bg-[#DC2626] text-white"
                          : st === "late"
                            ? "bg-[#F59E0B] text-[#111111]"
                            : st === "excused"
                              ? "border border-dashed border-[#F59E0B] bg-[#F59E0B]/15 text-[#92400E] dark:text-[#FBBF24]"
                              : "bg-[#16A34A]/12 text-[#166534] dark:text-[#4ADE80]"
                      }`}
                    >
                      {paddedRoll}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold">
                        {stu.displayName}
                      </div>
                      {stu.studentCode && (
                        <div className="font-mono text-[10px] text-[#52525B] dark:text-[#9CA3AF]">
                          {stu.studentCode}
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <StatusPill variant={st} />
                    {(detail?.canEditDirect || detail?.canAmend) && (
                      <button
                        type="button"
                        aria-label={`More options for ${stu.displayName}`}
                        onClick={() => openStudentSheet(stu)}
                        className="rounded-lg border border-[#E5E7EB] px-2 py-1 text-[11px] font-medium text-[#52525B] hover:text-[#111111] dark:border-[#262626] dark:text-[#9CA3AF] dark:hover:text-white"
                      >
                        {detail.canAmend ? "Amend" : "Options"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Amendment Revisions (shown when audit amendments exist) */}
        {detail && detail.revisions.length > 0 && (
          <section className="mt-4 border-t border-[#E5E7EB] pt-3 dark:border-[#1F1F1F]">
            <h2 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
              <History className="h-3.5 w-3.5" />
              Amendment Revisions ({detail.revisions.length})
            </h2>
            <div className="space-y-1.5 text-xs">
              {detail.revisions.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-xl bg-[#F5F6F8]/80 px-3 py-2 dark:bg-[#111111]"
                >
                  <div className="font-semibold">
                    {rev.previousStatus.toUpperCase()} →{" "}
                    {rev.newStatus.toUpperCase()} • {rev.actorName} (
                    {rev.actorRole === "class_teacher"
                      ? "Class Teacher"
                      : rev.actorRole}
                    )
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                    Reason: {rev.reason}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Long-Press / Right-Click Student Details & Attendance Sheet */}
      {sheetTarget && detail && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-xs sm:items-center"
          onClick={() => setSheetTarget(null)}
        >
          <div
            className="w-full max-w-sm space-y-4 rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-2xl dark:border-[#262626] dark:bg-[#111111]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs font-semibold text-[#52525B] dark:text-[#9CA3AF]">
                  Roll #{String(sheetTarget.rollNo).padStart(2, "0")}
                  {sheetTarget.studentCode
                    ? ` · ${sheetTarget.studentCode}`
                    : ""}
                </div>
                <h2 className="mt-0.5 text-base font-bold">
                  {sheetTarget.displayName}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close student details"
                onClick={() => setSheetTarget(null)}
                className="rounded-full p-1 text-[#52525B] hover:bg-[#F5F6F8] dark:hover:bg-[#1F1F1F]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detail.canEditDirect ? (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                  Set Status (Auto-saves)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { key: "present", label: "Present" },
                      { key: "absent", label: "Absent" },
                      { key: "late", label: "Late" },
                      { key: "excused", label: "Excused" },
                    ] as const
                  ).map((opt) => {
                    const current =
                      effectiveStatuses[sheetTarget.studentId] ?? "present";
                    const active = current === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          queueStudentStatus(sheetTarget.studentId, opt.key);
                          setSheetTarget(null);
                        }}
                        className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                          active
                            ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#111111]"
                            : "border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] hover:border-[#111111]/40 dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : detail.canAmend ? (
              <button
                type="button"
                onClick={() => {
                  const current =
                    effectiveStatuses[sheetTarget.studentId] ?? "present";
                  setAmendTarget(sheetTarget);
                  setAmendStatus(current === "absent" ? "present" : "absent");
                  setSheetTarget(null);
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white dark:bg-white dark:text-[#111111]"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Amend Locked Record (Audit)
              </button>
            ) : (
              <StatusPill
                variant={
                  effectiveStatuses[sheetTarget.studentId] ?? "present"
                }
              />
            )}
          </div>
        </div>
      )}

      {/* Post-Lock Audit Amendment Modal */}
      {amendTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md space-y-4 rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-2xl dark:border-[#262626] dark:bg-[#111111]">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Edit3 className="h-4 w-4 text-[#3B82F6]" />
                Amend Attendance
              </h2>
              <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#9CA3AF]">
                {amendTarget.displayName} (Roll #
                {String(amendTarget.rollNo).padStart(2, "0")}) • Currently{" "}
                <strong className="uppercase">
                  {amendTarget.currentStatus}
                </strong>
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                Status
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(["present", "absent", "late", "excused"] as const).map(
                  (s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setAmendStatus(s)}
                      className={`rounded-full border py-2 text-xs font-semibold capitalize transition ${
                        amendStatus === s
                          ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#111111]"
                          : "border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white"
                      }`}
                    >
                      {s}
                    </button>
                  ),
                )}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                Reason <span className="text-[#DC2626] dark:text-[#F87171]">*</span>
              </label>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {AMEND_PRESET_REASONS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmendReason(preset)}
                    className="rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 py-1 text-[10px] font-medium text-[#52525B] hover:text-[#111111] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-[#9CA3AF] dark:hover:text-white"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                value={amendReason}
                onChange={(e) => setAmendReason(e.target.value)}
                placeholder="Enter audit reason (required)..."
                className="w-full rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 py-2.5 text-xs focus:border-[#111111] focus:outline-none dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setAmendTarget(null);
                  setAmendReason("");
                }}
                className="rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-4 py-2.5 text-xs font-semibold dark:border-[#262626] dark:bg-[#1F1F1F]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyMutation || amendReason.trim().length < 3}
                onClick={() => void handleAmendSubmit()}
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-[#111111]"
              >
                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                Update Attendance
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
