// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  LayoutDashboard,
  LogIn,
  Users,
} from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import { SourceLicenseNotice } from "@/components/brand/SourceLicenseNotice";
import { ThemeToggleButton } from "@/components/layout/ThemeProvider";
import type { PublicUser } from "@/features/auth/types";
import { readJsonSafely } from "@/lib/http";

export default function HomePage() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function checkAuth() {
      try {
        const res = await fetch("/api/v1/auth/me");
        if (res.ok && !cancelled) {
          const data = await readJsonSafely<{ user?: PublicUser | null }>(res);
          setUser(data?.user ?? null);
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }
    void checkAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  const primaryHref = !user
    ? "/login"
    : user.role === "student"
      ? "/student"
      : user.isClassTeacher || user.role === "admin"
        ? "/class-teacher"
        : "/teach";

  const primaryLabel = !user
    ? "Sign In to Get Started"
    : user.role === "student"
      ? "Open Student Portal"
      : user.isClassTeacher || user.role === "admin"
        ? "Open Class Teacher Hub"
        : "Open Teacher Roll Call";

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#FFFFFF] px-4 py-8 text-[#111111] dark:bg-[#000000] dark:text-[#FFFFFF]">
      <div
        className="pointer-events-none absolute -top-24 right-0 h-80 w-80 rounded-full bg-[#3B82F6]/10 blur-3xl dark:bg-[#3B82F6]/15"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute bottom-0 -left-24 h-80 w-80 rounded-full bg-[#16A34A]/10 blur-3xl dark:bg-[#16A34A]/15"
        aria-hidden="true"
      />

      <main className="relative z-10 mx-auto flex max-w-5xl flex-col gap-6">
        <nav className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandMark size="md" />
            <div>
              <span className="text-base font-bold tracking-tight">ACE</span>
              <span className="block text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                Adaptive Campus Ecosystem
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggleButton />
            {user ? (
              <Link
                href={primaryHref}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-2 text-xs font-semibold text-white transition hover:bg-black/85 dark:bg-white dark:text-[#111111] dark:hover:bg-zinc-200"
              >
                Open Workspace
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-2 text-xs font-semibold text-white transition hover:bg-black/85 dark:bg-white dark:text-[#111111] dark:hover:bg-zinc-200"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </Link>
            )}
          </div>
        </nav>

        <header className="flex flex-col gap-5 rounded-3xl border border-[#E5E7EB] bg-[#F5F6F8]/80 p-6 shadow-sm sm:p-10 dark:border-[#1F1F1F] dark:bg-[#111111]">
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[#16A34A]/25 bg-[#16A34A]/12 px-3 py-1 text-[11px] font-semibold tracking-wider text-[#166534] uppercase dark:border-[#16A34A]/35 dark:text-[#4ADE80]">
            Adaptive Campus Ecosystem
          </div>

          <div className="space-y-3">
            <h1 className="text-2xl font-bold tracking-tight sm:text-4xl">
              1-Tap Roll Call, Class Sync &amp; Student Attendance Portal
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-[#52525B] dark:text-[#9CA3AF]">
              Pre-marks enrolled students as Present so faculty finalize any
              hour in seconds by tapping only absences — syncing live with the
              Class Teacher Hub and every student&apos;s monthly calendar and
              course breakdown.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href={primaryHref}
              className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-6 py-3 text-sm font-semibold text-white transition hover:bg-black/85 dark:bg-white dark:text-[#111111] dark:hover:bg-zinc-200"
            >
              <LogIn className="h-4 w-4" />
              {loaded ? primaryLabel : "Open App"}
            </Link>
            {user && user.role !== "student" && (
              <Link
                href="/teach"
                className="inline-flex items-center gap-2 rounded-full border border-[#E5E7EB] bg-[#FFFFFF] px-5 py-3 text-sm font-semibold text-[#111111] transition hover:bg-[#F5F6F8] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white dark:hover:bg-[#262626]"
              >
                <ClipboardCheck className="h-4 w-4 text-[#16A34A]" />
                1-Tap Roll Call
              </Link>
            )}
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-5 dark:border-[#1F1F1F] dark:bg-[#111111]">
            <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#16A34A]/15 text-[#16A34A]">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <h2 className="text-sm font-bold">1-Tap Roll Grid</h2>
            <p className="mt-1.5 text-xs leading-5 text-[#52525B] dark:text-[#9CA3AF]">
              Switch between dense numbered tiles and full student cards, tap
              only absences, review counts, and lock the session.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-5 dark:border-[#1F1F1F] dark:bg-[#111111]">
            <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#3B82F6]/15 text-[#3B82F6]">
              <LayoutDashboard className="h-5 w-5" />
            </div>
            <h2 className="text-sm font-bold">Live Class Sync</h2>
            <p className="mt-1.5 text-xs leading-5 text-[#52525B] dark:text-[#9CA3AF]">
              Every hour submitted by any subject faculty syncs instantly to
              the Class Teacher Hub with full audit trails.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-5 dark:border-[#1F1F1F] dark:bg-[#111111]">
            <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#F59E0B]/15 text-[#F59E0B]">
              <Users className="h-5 w-5" />
            </div>
            <h2 className="text-sm font-bold">Timetable &amp; Amendments</h2>
            <p className="mt-1.5 text-xs leading-5 text-[#52525B] dark:text-[#9CA3AF]">
              Manage effective-dated timetables, exceptions, class rosters,
              and reason-tracked attendance amendments.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-5 dark:border-[#1F1F1F] dark:bg-[#111111]">
            <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#16A34A]/15 text-[#16A34A]">
              <CalendarDays className="h-5 w-5" />
            </div>
            <h2 className="text-sm font-bold">Student Portal</h2>
            <p className="mt-1.5 text-xs leading-5 text-[#52525B] dark:text-[#9CA3AF]">
              Color-coded monthly calendars, daily hour breakdowns, course
              progress bars, and correction requests on any device.
            </p>
          </div>
        </section>

        <footer className="border-t border-[#E5E7EB] pt-4 dark:border-[#1F1F1F]">
          <SourceLicenseNotice />
        </footer>
      </main>
    </div>
  );
}
