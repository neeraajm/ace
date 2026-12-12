// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, LogIn, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import { SourceLicenseNotice } from "@/components/brand/SourceLicenseNotice";
import { ThemeToggleButton } from "@/components/layout/ThemeProvider";
import {
  purgeExpiredQueueEntries,
  purgeForeignUserQueues,
} from "@/features/attendance/client/attendance-sync-queue";
import type { PublicUser } from "@/features/auth/types";
import { readJsonSafely } from "@/lib/http";

export default function LoginPage() {
  const router = useRouter();
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [demoAccounts, setDemoAccounts] = useState<PublicUser[]>([]);
  const [demoHint, setDemoHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/v1/auth/me");
        if (cancelled) return;
        const data = await readJsonSafely<{
          user?: PublicUser | null;
          demoAccounts?: PublicUser[];
          demoHint?: string;
          error?: string;
        }>(res);
        if (cancelled) return;
        if (!res.ok) {
          setError(
            data?.error ??
              "Authentication service is currently unavailable. Check storage configuration."
          );
          return;
        }
        if (data?.user) {
          await purgeForeignUserQueues(
            data.user.id,
            data.user.institutionId
          );
          const dest =
            data.user.role === "student"
              ? "/student"
              : data.user.isClassTeacher || data.user.role === "admin"
                ? "/class-teacher"
                : "/teach";
          router.replace(dest);
          return;
        }
        await purgeExpiredQueueEntries();
        setDemoAccounts(data?.demoAccounts ?? []);
        setDemoHint(data?.demoHint ?? null);
      } catch {
        if (!cancelled) {
          setError("Unable to reach authentication service.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const submitLogin = async (id: string, pass: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loginIdentifier: id, password: pass }),
      });
      const data = await readJsonSafely<{ user?: PublicUser; error?: string }>(res);
      if (!res.ok || !data?.user) {
        setError(
          data?.error ??
            (res.status >= 500
              ? "Authentication service is unavailable or database is not initialized."
              : "Sign-in failed.")
        );
        return;
      }
      const user = data.user;
      await purgeForeignUserQueues(user.id, user.institutionId);
      const dest =
        user.role === "student"
          ? "/student"
          : user.isClassTeacher || user.role === "admin"
            ? "/class-teacher"
            : "/teach";
      router.push(dest);
      router.refresh();
    } catch {
      setError("Network error while signing in. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#FFFFFF] px-4 py-10 text-[#111111] dark:bg-[#000000] dark:text-[#FFFFFF]">
      <div
        className="pointer-events-none absolute -top-32 right-0 h-80 w-80 rounded-full bg-[#3B82F6]/10 blur-3xl dark:bg-[#3B82F6]/15"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-32 left-0 h-80 w-80 rounded-full bg-[#16A34A]/10 blur-3xl dark:bg-[#16A34A]/15"
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-md space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandMark size="md" />
            <div>
              <div className="text-base font-bold tracking-tight">ACE</div>
              <div className="text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                Adaptive Campus Ecosystem
              </div>
            </div>
          </div>
          <ThemeToggleButton />
        </div>

        <div className="rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-6 shadow-sm dark:border-[#1F1F1F] dark:bg-[#111111]">
          <div className="mb-5">
            <h1 className="text-lg font-bold tracking-tight">Sign In</h1>
            <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#9CA3AF]">
              Adaptive Campus Ecosystem — Roll Call, Class Sync &amp; Student Portal
            </p>
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitLogin(loginIdentifier, password);
            }}
            className="space-y-3.5"
          >
            <div>
              <label htmlFor="login-identifier" className="mb-1.5 block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                Student ID or Staff Login ID
              </label>
              <input
                id="login-identifier"
                autoComplete="username"
                type="text"
                required
                value={loginIdentifier}
                onChange={(e) => setLoginIdentifier(e.target.value)}
                placeholder="ID or username"
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#111111] placeholder-[#9CA3AF] focus:border-[#111111] focus:outline-none dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white dark:focus:border-white"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                Password
              </label>
              <input
                id="login-password"
                autoComplete="current-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#111111] placeholder-[#9CA3AF] focus:border-[#111111] focus:outline-none dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white dark:focus:border-white"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#111111] px-4 py-3 text-sm font-semibold text-white transition hover:bg-black/85 disabled:opacity-50 dark:bg-white dark:text-[#111111] dark:hover:bg-zinc-200"
            >
              <LogIn className="h-4 w-4" />
              {busy ? "Signing in..." : "Sign In"}
            </button>
          </form>
        </div>

        {demoAccounts.length > 0 && demoHint && (
          <div className="rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-5 shadow-sm dark:border-[#1F1F1F] dark:bg-[#111111]">
            <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
              <KeyRound className="h-3.5 w-3.5 text-[#F59E0B]" />
              <span>Demo Quick Access • Synthetic Environment</span>
            </div>
            <div className="grid gap-2">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void submitLogin(acc.loginIdentifier, demoHint)}
                  className="flex items-center justify-between rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 py-2.5 text-left text-xs transition hover:border-[#111111]/40 dark:border-[#262626] dark:bg-[#1F1F1F] dark:hover:border-white/40"
                >
                  <div>
                    <div className="font-semibold">{acc.displayName}</div>
                    <div className="font-mono text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                      {acc.loginIdentifier}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${
                      acc.isClassTeacher
                        ? "bg-[#16A34A]/15 text-[#166534] dark:text-[#4ADE80]"
                        : acc.role === "student"
                          ? "bg-[#3B82F6]/15 text-[#1D4ED8] dark:text-[#60A5FA]"
                          : "bg-[#F5F6F8] text-[#111111] dark:bg-[#111111] dark:text-zinc-300"
                    }`}
                  >
                    {acc.isClassTeacher ? "Class Teacher" : acc.role}
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#16A34A]" />
              Quick login pills hide automatically when ATTENDANCE_POC_MODE=false.
            </p>
          </div>
        )}

        <SourceLicenseNotice className="pt-1" />
      </div>
    </div>
  );
}
