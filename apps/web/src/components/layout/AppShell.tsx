// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  ClipboardCheck,
  GraduationCap,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import {
  countPendingForUser,
  flushAllPendingSessionsForUserDetailed,
  purgeUserQueue,
} from "@/features/attendance/client/attendance-sync-queue";
import type { PublicUser } from "@/features/auth/types";
import { AceLogo, BrandMark } from "../brand/BrandMark";
import { InitialsAvatar } from "../brand/InitialsAvatar";
import { SourceLicenseNotice } from "../brand/SourceLicenseNotice";
import { ThemeToggleButton } from "./ThemeProvider";

export interface ShellNavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string | number;
}

interface AppShellProps {
  user: PublicUser | null;
  children: React.ReactNode;
  variant?: "default" | "sidebar" | "student";
  classBadge?: string;
  institutionLabel?: string;
  sidebarItems?: ShellNavItem[];
  activeSidebarId?: string;
  onSelectSidebarId?: (id: string) => void;
  pendingAlertCount?: number;
  onAlertClick?: () => void;
  notificationsOpen?: boolean;
  notificationMenu?: React.ReactNode;
  onAvatarClick?: () => void;
  isProfileActive?: boolean;
  bottomNavItems?: ShellNavItem[];
  activeBottomNavId?: string;
  onSelectBottomNavId?: (id: string) => void;
}

function getInitials(name: string): string {
  const cleaned = name
    .replace(/^(Ms\.|Mr\.|Mrs\.|Dr\.?)\s+/i, "")
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function AppShell({
  user,
  children,
  variant = "default",
  classBadge,
  institutionLabel,
  sidebarItems,
  activeSidebarId,
  onSelectSidebarId,
  pendingAlertCount = 0,
  onAlertClick,
  notificationsOpen = false,
  notificationMenu,
  onAvatarClick,
  isProfileActive = false,
  bottomNavItems,
  activeBottomNavId,
  onSelectBottomNavId,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutConfirmState, setLogoutConfirmState] = useState<{
    pendingCount: number;
    sessionCount: number;
    errorText: string | null;
  } | null>(null);
  const logoutDialogTitleId = useId();
  const staySignedInBtnRef = useRef<HTMLButtonElement | null>(null);

  const finalizeServerLogout = useCallback(
    async (userIdToPurge?: string) => {
      if (userIdToPurge) {
        await purgeUserQueue(userIdToPurge);
      }
      try {
        await fetch("/api/v1/auth/logout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
      } finally {
        setLogoutConfirmState(null);
        setLogoutBusy(false);
        router.replace("/login");
        router.refresh();
      }
    },
    [router]
  );

  const handleLogout = async () => {
    if (logoutBusy) return;
    setMobileMenuOpen(false);
    setLogoutBusy(true);

    try {
      if (!user?.id) {
        await finalizeServerLogout();
        return;
      }

      const pendingBefore = await countPendingForUser(
        user.id,
        user.institutionId
      );
      if (pendingBefore.totalEntries === 0) {
        await finalizeServerLogout(user.id);
        return;
      }

      const flushResult = await flushAllPendingSessionsForUserDetailed(
        user.id,
        {
          institutionId: user.institutionId,
          purgeOnAuthError: true,
        }
      );

      if (flushResult.authExpired || flushResult.remainingSessions === 0) {
        await finalizeServerLogout(user.id);
        return;
      }

      const pendingAfter = await countPendingForUser(
        user.id,
        user.institutionId
      );
      setLogoutConfirmState({
        pendingCount: pendingAfter.totalEntries,
        sessionCount: pendingAfter.sessionCount,
        errorText:
          typeof navigator !== "undefined" && !navigator.onLine
            ? "Your device is currently offline."
            : "Pending roll-call changes could not be synced right now.",
      });
    } finally {
      setLogoutBusy(false);
    }
  };

  const handleRetrySyncAndLogout = async () => {
    if (!user?.id || logoutBusy) return;
    setLogoutBusy(true);
    try {
      const flushResult = await flushAllPendingSessionsForUserDetailed(
        user.id,
        {
          institutionId: user.institutionId,
          purgeOnAuthError: true,
        }
      );
      if (flushResult.authExpired || flushResult.remainingSessions === 0) {
        await finalizeServerLogout(user.id);
        return;
      }
      const pendingAfter = await countPendingForUser(
        user.id,
        user.institutionId
      );
      setLogoutConfirmState({
        pendingCount: pendingAfter.totalEntries,
        sessionCount: pendingAfter.sessionCount,
        errorText:
          typeof navigator !== "undefined" && !navigator.onLine
            ? "Still offline. Reconnect or discard local changes to sign out."
            : "Sync still failed. Stay signed in or discard local changes.",
      });
    } finally {
      setLogoutBusy(false);
    }
  };

  const handleDiscardAndLogout = async () => {
    if (logoutBusy) return;
    setLogoutBusy(true);
    await finalizeServerLogout(user?.id);
  };

  useEffect(() => {
    if (!logoutConfirmState) return;
    staySignedInBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !logoutBusy) {
        setLogoutConfirmState(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [logoutBusy, logoutConfirmState]);

  const logoutDialogNode = logoutConfirmState ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={logoutDialogTitleId}
        className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 text-[#111111] shadow-xl dark:border-[#262626] dark:bg-[#111111] dark:text-white"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <AlertTriangle aria-hidden="true" className="h-5 w-5" />
          </span>
          <div className="space-y-1.5">
            <h2 id={logoutDialogTitleId} className="text-sm font-bold">
              Unsynced roll-call changes
            </h2>
            <p className="text-xs leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
              You have{" "}
              <strong className="text-[#111111] dark:text-white">
                {logoutConfirmState.pendingCount}
              </strong>{" "}
              unsynced attendance change
              {logoutConfirmState.pendingCount === 1 ? "" : "s"} across{" "}
              <strong className="text-[#111111] dark:text-white">
                {logoutConfirmState.sessionCount}
              </strong>{" "}
              session{logoutConfirmState.sessionCount === 1 ? "" : "s"}.{" "}
              {logoutConfirmState.errorText}
            </p>
            <p className="text-[11px] leading-relaxed text-[#52525B] dark:text-[#9CA3AF]">
              To protect student attendance records on shared devices, unsynced
              local edits cannot stay queued after signing out.
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={staySignedInBtnRef}
            type="button"
            disabled={logoutBusy}
            onClick={() => setLogoutConfirmState(null)}
            className="inline-flex min-h-10 items-center justify-center rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-4 py-2 text-xs font-semibold text-[#111111] transition hover:bg-[#E5E7EB] disabled:opacity-50 dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white dark:hover:bg-[#2A2A2A]"
          >
            Stay Signed In
          </button>
          <button
            type="button"
            disabled={logoutBusy}
            onClick={() => void handleRetrySyncAndLogout()}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1D4ED8] disabled:opacity-50"
          >
            {logoutBusy ? (
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            ) : null}
            <span>Retry Sync</span>
          </button>
          <button
            type="button"
            disabled={logoutBusy}
            onClick={() => void handleDiscardAndLogout()}
            className="inline-flex min-h-10 items-center justify-center rounded-full bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#B91C1C] disabled:opacity-50"
          >
            Discard &amp; Sign Out
          </button>
        </div>
      </div>
    </div>
  ) : null;

  const roleLabel = user
    ? user.isClassTeacher
      ? "Class Teacher"
      : user.role === "teacher"
        ? "Subject Teacher"
        : user.role === "admin"
          ? "Admin"
          : "Student"
    : "";

  const topNavItems =
    user?.role === "student"
      ? []
      : user
        ? [
            {
              href: "/teach",
              label: "Roll Call",
              icon: ClipboardCheck,
            },
            ...(user.isClassTeacher || user.role === "admin"
              ? [
                  {
                    href: "/class-teacher",
                    label: "Class Hub",
                    icon: LayoutDashboard,
                  },
                ]
              : []),
          ]
        : [];

  if (variant === "sidebar" && sidebarItems && sidebarItems.length > 0) {
    return (
      <div className="flex min-h-screen bg-[#FFFFFF] text-[#111111] dark:bg-[#000000] dark:text-[#FFFFFF]">
        {/* Persistent Dark Desktop Sidebar */}
        <aside className="hidden w-60 shrink-0 flex-col justify-between overflow-hidden bg-[#111111] text-white lg:sticky lg:top-0 lg:flex lg:h-dvh dark:border-r dark:border-[#1F1F1F]">
          <div
            className="pointer-events-none absolute -bottom-24 -left-20 h-64 w-64 rounded-full bg-[#3B82F6]/20 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
            <Link href="/" className="flex items-center gap-3">
              <BrandMark size="md" className="ring-white/20" />
              <div>
                <div className="text-sm font-bold tracking-tight text-white">
                  ACE
                </div>
                <div className="text-[10px] font-medium tracking-widest text-zinc-400 uppercase">
                  {institutionLabel || "Academic Platform"}
                </div>
              </div>
            </Link>

            <nav className="flex flex-col gap-1" aria-label="Class Hub Navigation">
              {sidebarItems.map((item) => {
                const Icon = item.icon;
                const active = activeSidebarId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectSidebarId?.(item.id)}
                    className={`flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-xs font-medium transition ${
                      active
                        ? "bg-white font-semibold text-[#111111] shadow-sm"
                        : "text-zinc-400 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && Number(item.badge) > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                          active
                            ? "bg-[#111111] text-white"
                            : "bg-amber-500/20 text-amber-300"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="relative z-10 shrink-0 border-t border-white/10 p-4">
            <Link
              href="/teach"
              className="mb-2 flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
            >
              <ClipboardCheck className="h-4 w-4 text-[#4ADE80]" />
              <span>Teacher Roll Call</span>
            </Link>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-zinc-400 transition hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative z-10 flex w-72 flex-col justify-between bg-[#111111] p-5 text-white">
              <div className="flex flex-col gap-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <BrandMark size="sm" />
                    <span className="text-sm font-bold">ACE</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                    aria-label="Close navigation menu"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <nav className="flex flex-col gap-1">
                  {sidebarItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeSidebarId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onSelectSidebarId?.(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-medium ${
                          active
                            ? "bg-white font-semibold text-[#111111]"
                            : "text-zinc-300 hover:bg-white/10"
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="h-4 w-4" />
                          <span>{item.label}</span>
                        </span>
                        {item.badge !== undefined && Number(item.badge) > 0 && (
                          <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="border-t border-white/10 pt-4">
                <Link
                  href="/teach"
                  className="mb-2 flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-zinc-200"
                >
                  <ClipboardCheck className="h-4 w-4 text-[#4ADE80]" />
                  <span>Teacher Roll Call</span>
                </Link>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Main Hub Area */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-[#FFFFFF]/90 backdrop-blur dark:border-[#1F1F1F] dark:bg-[#000000]/90">
            <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] lg:hidden dark:border-[#1F1F1F] dark:bg-[#111111] dark:text-white"
                  aria-label="Open navigation menu"
                >
                  <Menu className="h-4 w-4" />
                </button>
                <div className="inline-flex items-center gap-2 rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-1.5 text-xs font-semibold text-[#111111] dark:border-[#1F1F1F] dark:bg-[#111111] dark:text-white">
                  <GraduationCap className="h-4 w-4 text-[#3B82F6]" />
                  <span>{classBadge}</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {user && (
                  <div className="hidden items-center gap-2.5 rounded-full border border-[#E5E7EB] bg-[#F5F6F8] py-1 pr-3 pl-1.5 sm:flex dark:border-[#1F1F1F] dark:bg-[#111111]">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#111111] text-[11px] font-bold text-white dark:bg-white dark:text-[#111111]">
                      {getInitials(user.displayName)}
                    </span>
                    <div className="leading-tight">
                      <div className="text-xs font-semibold">
                        {user.displayName}
                      </div>
                      <div className="text-[10px] text-[#52525B] dark:text-[#9CA3AF]">
                        {roleLabel}
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={onAlertClick}
                  aria-label="Notifications and pending reviews"
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] transition hover:bg-[#E5E7EB]/60 dark:border-[#1F1F1F] dark:bg-[#111111] dark:text-white dark:hover:bg-[#1F1F1F]"
                >
                  <Bell className="h-4 w-4" />
                  {pendingAlertCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#EF4444]" />
                  )}
                </button>

                <ThemeToggleButton compact />

                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  aria-label="Sign out"
                  title="Sign out"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-3 text-xs font-medium text-[#52525B] transition hover:text-[#111111] lg:hidden dark:border-[#1F1F1F] dark:bg-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
            {children}
            <footer className="mt-8 border-t border-[#E5E7EB]/80 pt-4 dark:border-[#1F1F1F]">
              <SourceLicenseNotice compact />
            </footer>
          </main>
        </div>
        {logoutDialogNode}
      </div>
    );
  }

  if (variant === "student") {
    return (
      <div className="min-h-screen bg-[#FFFFFF] text-[#111111] dark:bg-[#000000] dark:text-[#FFFFFF]">
        <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-[#FFFFFF]/90 backdrop-blur dark:border-[#1F1F1F] dark:bg-[#000000]/90">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <button
              type="button"
              onClick={() => onSelectBottomNavId?.("home")}
              aria-label="ACE Home"
              className="flex items-center gap-2 text-left font-bold text-[#111111] transition hover:opacity-80 focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-[#111111] dark:text-white dark:focus-visible:outline-white"
            >
              <AceLogo className="h-6 w-6 shrink-0" />
              <span className="text-sm tracking-tight sm:text-base">
                ACE
              </span>
            </button>

            <div className="flex items-center gap-2">
              <div className="relative">
                <button
                  type="button"
                  onClick={onAlertClick}
                  aria-label={
                    pendingAlertCount > 0
                      ? `Notifications (${pendingAlertCount} unread)`
                      : "Notifications"
                  }
                  aria-expanded={notificationsOpen}
                  aria-haspopup="dialog"
                  className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] transition hover:bg-[#E5E7EB]/70 active:scale-95 focus-visible:outline-2 focus-visible:outline-[#111111] dark:border-[#262626] dark:bg-[#111111] dark:text-white dark:hover:bg-[#1F1F1F] dark:focus-visible:outline-white"
                >
                  <Bell aria-hidden="true" className="h-4 w-4" />
                  {pendingAlertCount > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#EF4444]"
                    />
                  )}
                </button>
                {notificationMenu}
              </div>

              <InitialsAvatar
                displayName={user?.displayName}
                onClick={onAvatarClick}
                isActive={isProfileActive}
              />
            </div>
          </div>
        </header>

        <main
          className={`mx-auto max-w-6xl px-3 py-5 sm:px-6 ${
            bottomNavItems ? "pb-24 sm:pb-8" : ""
          }`}
        >
          {children}
          <footer className="mt-8 border-t border-[#E5E7EB]/80 pt-4 dark:border-[#1F1F1F]">
            <SourceLicenseNotice compact />
          </footer>
        </main>

        {bottomNavItems && bottomNavItems.length > 0 && (
          <nav
            aria-label="Student Portal Bottom Navigation"
            className="fixed right-0 bottom-0 left-0 z-30 border-t border-[#E5E7EB] bg-[#FFFFFF]/95 px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] backdrop-blur sm:hidden dark:border-[#1F1F1F] dark:bg-[#111111]/95"
          >
            <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
              {bottomNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeBottomNavId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectBottomNavId?.(item.id)}
                    aria-current={active ? "page" : undefined}
                    className={`relative flex flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[10px] font-medium transition ${
                      active
                        ? "bg-[#16A34A]/15 font-semibold text-[#166534] dark:text-[#4ADE80]"
                        : "text-[#52525B] dark:text-[#9CA3AF]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                    {item.badge !== undefined && Number(item.badge) > 0 && (
                      <span className="absolute top-1 right-3 h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                    )}
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#111111] dark:bg-[#000000] dark:text-[#FFFFFF]">
      <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-[#FFFFFF]/90 backdrop-blur dark:border-[#1F1F1F] dark:bg-[#000000]/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-bold">
            <AceLogo className="h-6 w-6 text-[#111111] dark:text-white" />
            <span className="text-sm tracking-tight sm:text-base">
              ACE
            </span>
            <span className="hidden rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#52525B] uppercase sm:inline dark:border-[#1F1F1F] dark:bg-[#111111] dark:text-[#9CA3AF]">
              {classBadge}
            </span>
          </Link>

          <div className="flex items-center gap-2">
            {user && topNavItems.length > 0 && (
              <nav className="flex items-center gap-1">
                {topNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-label={item.label}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? "bg-[#111111] text-white dark:bg-white dark:text-[#111111]"
                          : "text-[#52525B] hover:bg-[#F5F6F8] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:bg-[#111111] dark:hover:text-white"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            )}

            <ThemeToggleButton compact />

            {user && (
              <>
                <div className="hidden items-center gap-2 rounded-full border border-[#E5E7EB] bg-[#F5F6F8] py-1 pr-2.5 pl-1.5 sm:flex dark:border-[#1F1F1F] dark:bg-[#111111]">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#111111] text-[10px] font-bold text-white dark:bg-white dark:text-[#111111]">
                    {getInitials(user.displayName)}
                  </span>
                  <span className="text-xs font-medium">{user.displayName}</span>
                  <span className="rounded-full bg-[#16A34A]/15 px-2 py-0.5 text-[10px] font-semibold text-[#166534] dark:text-[#4ADE80]">
                    {roleLabel}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 text-xs font-medium text-[#52525B] transition hover:text-[#111111] dark:border-[#1F1F1F] dark:bg-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Sign Out</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3 py-5 sm:px-6">
        {children}
        <footer className="mt-8 border-t border-[#E5E7EB]/80 pt-4 dark:border-[#1F1F1F]">
          <SourceLicenseNotice compact />
        </footer>
      </main>
      {logoutDialogNode}
    </div>
  );
}
