// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  GraduationCap,
  LayoutDashboard,
  Play,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { StatusPill } from "@/components/ui/StatusPill";
import type { SessionLifecycle } from "@/features/attendance/session-lifecycle";
import {
  flushAllPendingSessionsForUserDetailed,
  purgeForeignUserQueues,
} from "@/features/attendance/client/attendance-sync-queue";
import type { PublicUser } from "@/features/auth/types";
import { readJsonSafely } from "@/lib/http";

interface DashboardPeriod {
  periodSeq: number;
  slotLabel: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  teacherUserId: string;
  teacherName: string;
  enrolledCount: number;
  startLocalTime: string;
  endLocalTime: string;
  origin: "rule" | "exception";
  cancelled: boolean;
  cancellationReason?: string;
  isOwnPeriod: boolean;
  isActiveNow: boolean;
  isNext: boolean;
  session: {
    id: string;
    status: "collecting" | "finalized" | "cancelled";
    lifecycle?: SessionLifecycle;
    version: number;
    rosterSize: number;
    presentCount: number;
    absentCount: number;
    lateCount: number;
    excusedCount: number;
  } | null;
}

interface DashboardPayload {
  todayDate?: string;
  todayKolkata: string;
  academicDate: string;
  institutionTimezone?: string;
  institutionShortName?: string;
  classroom: { id: string; code: string; name: string };
  subjects: { id: string; code: string; name: string }[];
  isHoliday: boolean;
  holidayReason?: string;
  periods: DashboardPeriod[];
  pendingCorrections: number;
}

export default function TeacherDashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [ownOnly, setOwnOnly] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [busyPeriodKey, setBusyPeriodKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const authRes = await fetch("/api/v1/auth/me");
      if (!authRes.ok || cancelled) {
        if (authRes.status === 401 && !cancelled) {
          router.replace("/login");
        }
        return;
      }
      const authData = await readJsonSafely<{ user?: PublicUser | null }>(authRes);
      if (!authData?.user) {
        router.replace("/login");
        return;
      }
      if (authData.user.role === "student") {
        router.replace("/student");
        return;
      }
      await purgeForeignUserQueues(
        authData.user.id,
        authData.user.institutionId
      );
      if (cancelled) return;
      setUser(authData.user);

      // Flush any offline-queued changes belonging strictly to this user
      const flushRes = await flushAllPendingSessionsForUserDetailed(
        authData.user.id,
        { institutionId: authData.user.institutionId }
      );
      if (flushRes.authExpired) {
        router.replace("/login");
        return;
      }
      const syncedCount = flushRes.syncedSessions;
      if (cancelled) return;

      const url = selectedDate
        ? `/api/v1/teacher/dashboard?date=${encodeURIComponent(selectedDate)}`
        : "/api/v1/teacher/dashboard";
      const dashRes = await fetch(url);
      if (cancelled) return;
      if (dashRes.status === 401) {
        router.replace("/login");
        return;
      }
      const dashData = await readJsonSafely<DashboardPayload & { error?: string }>(
        dashRes
      );
      if (!dashRes.ok || !dashData) {
        setError(dashData?.error ?? "Failed to load schedule");
        return;
      }
      setDashboard(dashData);
      if (!selectedDate) {
        setSelectedDate(dashData.academicDate);
      }
      if (syncedCount > 0) {
        setError(null);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [router, selectedDate]);

  const handleOpenPeriod = async (p: DashboardPeriod) => {
    if (!dashboard) return;
    const key = `${p.periodSeq}:${p.subjectId}`;
    setBusyPeriodKey(key);
    setError(null);
    try {
      const res = await fetch("/api/v1/periods/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          academicDate: dashboard.academicDate,
          periodSeq: p.periodSeq,
          subjectId: p.subjectId,
        }),
      });
      const data = await readJsonSafely<{
        session?: { id: string };
        error?: string;
      }>(res);
      if (!res.ok || !data?.session) {
        setError(data?.error ?? "Could not open hour");
        return;
      }
      router.push(`/teach/session/${data.session.id}`);
    } finally {
      setBusyPeriodKey(null);
    }
  };

  const visiblePeriods = (dashboard?.periods ?? []).filter(
    (p) => !ownOnly || p.isOwnPeriod,
  );

  return (
    <AppShell
      user={user}
      classBadge={dashboard?.classroom.name}
      institutionLabel={dashboard?.institutionShortName}
    >
      <div className="space-y-5">
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8]/80 p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
              <GraduationCap className="h-3.5 w-3.5 text-[#3B82F6]" />
              <span>
                Teacher Session Workflow
                {dashboard?.classroom.code ? ` • ${dashboard.classroom.code}` : ""}
              </span>
            </div>
            <h1 className="text-xl font-bold tracking-tight">
              Start Attendance Session
            </h1>
            <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
              Elective and parallel courses automatically filter to each session&apos;s enrolled students.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOwnOnly((v) => !v)}
              className={`rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                ownOnly
                  ? "bg-[#111111] text-white dark:bg-white dark:text-[#111111]"
                  : "border border-[#E5E7EB] bg-[#FFFFFF] text-[#111111] hover:bg-[#F5F6F8] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white"
              }`}
            >
              {ownOnly ? "My Courses Only" : "All Class Courses"}
            </button>

            <label className="inline-flex items-center gap-2 rounded-full border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium dark:border-[#262626] dark:bg-[#1F1F1F]">
              <Calendar className="h-3.5 w-3.5 text-[#52525B]" />
              <input
                type="date"
                aria-label="Academic date"
                value={selectedDate || dashboard?.academicDate || ""}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent outline-none"
              />
            </label>

            {user?.isClassTeacher && (
              <Link
                href="/class-teacher"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1D4ED8]"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                Class Hub
                {dashboard && dashboard.pendingCorrections > 0 && (
                  <span className="rounded-full bg-white/25 px-1.5 py-0.5 text-[10px]">
                    {dashboard.pendingCorrections}
                  </span>
                )}
              </Link>
            )}
          </div>
        </section>

        {error && (
          <div className="rounded-2xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-4 py-3 text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">
            {error}
          </div>
        )}

        {dashboard?.isHoliday ? (
          <div className="rounded-2xl border border-[#3B82F6]/30 bg-[#3B82F6]/10 p-6 text-center">
            <StatusPill variant="holiday" className="mb-2" />
            <div className="text-sm font-semibold text-[#1D4ED8] dark:text-[#60A5FA]">
              {dashboard.holidayReason ?? "Confirmed Holiday — No classes scheduled"}
            </div>
          </div>
        ) : dashboard && visiblePeriods.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#E5E7EB] bg-[#F5F6F8]/50 p-8 text-center text-sm text-[#52525B] dark:border-[#1F1F1F] dark:bg-[#111111]/60 dark:text-[#9CA3AF]">
            No scheduled hours on {dashboard.academicDate}.{" "}
            {user?.isClassTeacher
              ? "Add a special session from Class Hub → Calendar Exceptions."
              : "Ask the Class Teacher to add a special session if needed."}
          </div>
        ) : (
          <div className="grid gap-3.5 md:grid-cols-2">
            {visiblePeriods.map((p) => {
              const lifecycle: SessionLifecycle | null = p.session
                ? (p.session.lifecycle ??
                  (p.session.status === "finalized" ? "recorded" : "in_progress"))
                : null;
              const isLocked = lifecycle === "locked";
              const isRecorded = lifecycle === "recorded";
              const isInProgress = lifecycle === "in_progress";
              const isNotTaken = lifecycle === "not_taken";
              const periodKey = `${p.periodSeq}:${p.subjectId}`;

              return (
                <article
                  key={periodKey}
                  className={`flex flex-col justify-between gap-4 rounded-2xl border bg-[#FFFFFF] p-5 shadow-xs transition dark:bg-[#111111] ${
                    p.isActiveNow
                      ? "border-[#16A34A] ring-2 ring-[#16A34A]/20"
                      : "border-[#E5E7EB] dark:border-[#1F1F1F]"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#3B82F6]/12 text-[#3B82F6]">
                          <GraduationCap className="h-5 w-5" />
                        </span>
                        <div>
                          <div className="text-xs font-semibold text-[#52525B] dark:text-[#9CA3AF]">
                            {dashboard?.classroom.code ? `${dashboard.classroom.code} • ` : ""}
                            H{p.periodSeq}
                            {p.slotLabel ? ` (${p.slotLabel})` : ""}
                          </div>
                          <h2 className="text-sm font-bold tracking-tight">
                            {p.subjectCode} • {p.subjectName}
                          </h2>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {p.cancelled ? (
                          <StatusPill variant="absent" label="CANCELLED" />
                        ) : isLocked ? (
                          <StatusPill variant="locked" />
                        ) : isRecorded ? (
                          <StatusPill variant="recorded" />
                        ) : isInProgress ? (
                          <StatusPill variant="in_progress" />
                        ) : isNotTaken ? (
                          <StatusPill variant="not_taken" />
                        ) : p.isActiveNow ? (
                          <StatusPill variant="active" label="NOW ACTIVE" />
                        ) : p.isNext ? (
                          <StatusPill variant="excused" label="UP NEXT" />
                        ) : (
                          <StatusPill variant="pending" label="SCHEDULED" />
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] p-3 text-xs dark:border-[#1F1F1F] dark:bg-[#1F1F1F]/70">
                      <div className="flex items-center gap-2 text-[#52525B] dark:text-[#9CA3AF]">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Hour {p.periodSeq} • {p.startLocalTime}–{p.endLocalTime}
                        </span>
                      </div>
                      <div className="flex items-center justify-end gap-1.5 font-semibold">
                        <Users className="h-3.5 w-3.5 text-[#52525B]" />
                        <span>Enrolled: {p.enrolledCount} Students</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52525B] dark:text-[#9CA3AF]">
                      <span>
                        Faculty: <strong className="text-[#111111] dark:text-white">{p.teacherName}</strong>
                        {p.isOwnPeriod ? " (You)" : ""}
                      </span>
                      {p.origin === "exception" && (
                        <StatusPill variant="partial" label="Schedule Exception" />
                      )}
                    </div>

                    {p.session && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                        <span className="rounded-lg bg-[#16A34A]/12 px-2.5 py-1 text-[#166534] dark:text-[#4ADE80]">
                          ✓ {p.session.presentCount} Present
                        </span>
                        <span className="rounded-lg bg-[#EF4444]/12 px-2.5 py-1 text-[#B91C1C] dark:text-[#F87171]">
                          × {p.session.absentCount} Absent
                        </span>
                        {(p.session.lateCount > 0 || p.session.excusedCount > 0) && (
                          <span className="rounded-lg bg-[#F59E0B]/15 px-2.5 py-1 text-[#92400E] dark:text-[#FBBF24]">
                            {p.session.lateCount + p.session.excusedCount} Late/Excused
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    {p.cancelled ? (
                      <div className="rounded-full border border-[#E5E7EB] px-4 py-2.5 text-center text-xs text-[#52525B] dark:border-[#1F1F1F]">
                        {p.cancellationReason ?? "Cancelled"}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busyPeriodKey === periodKey}
                        onClick={() => void handleOpenPeriod(p)}
                        className={`inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-xs font-semibold transition disabled:opacity-50 ${
                          isLocked || isRecorded
                            ? "border border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] hover:bg-[#E5E7EB]/60 dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white dark:hover:bg-[#262626]"
                            : "bg-[#111111] text-white hover:bg-black/85 dark:bg-white dark:text-[#111111] dark:hover:bg-zinc-200"
                        }`}
                      >
                        {isLocked ? (
                          <>
                            <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
                            View / Amend Attendance
                          </>
                        ) : isRecorded ? (
                          <>
                            <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
                            Edit Roll Call
                          </>
                        ) : isInProgress || isNotTaken ? (
                          <>
                            <ClipboardCheck className="h-4 w-4" />
                            Resume Roll Call
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 fill-current" />
                            {busyPeriodKey === periodKey
                              ? "Opening Session..."
                              : "Start Attendance"}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
