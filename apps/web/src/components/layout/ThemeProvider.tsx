// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import {
  parseStoredThemePreference,
  resolveThemePreference,
  type ResolvedTheme,
  THEME_EVENT,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "@/lib/theme-preference";

export type { ResolvedTheme, ThemePreference };
export type ThemeMode = ThemePreference;

let transitionTimeoutId: number | null = null;

function readStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    return parseStoredThemePreference(
      window.localStorage.getItem(THEME_STORAGE_KEY),
    );
  } catch {
    return "system";
  }
}

function readSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function readResolvedThemeSnapshot(): ResolvedTheme {
  return resolveThemePreference(readStoredPreference(), readSystemPrefersDark());
}

function applyDocumentTheme(resolved: ResolvedTheme, animate = false) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  if (animate && !prefersReducedMotion) {
    if (transitionTimeoutId !== null) {
      window.clearTimeout(transitionTimeoutId);
    }
    root.classList.add("theme-transitioning");
    transitionTimeoutId = window.setTimeout(() => {
      root.classList.remove("theme-transitioning");
      transitionTimeoutId = null;
    }, 220);
  }

  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
}

function subscribeTheme(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => onStoreChange();
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)") ?? null;

  window.addEventListener(THEME_EVENT, handler);
  window.addEventListener("storage", handler);
  mq?.addEventListener("change", handler);

  return () => {
    window.removeEventListener(THEME_EVENT, handler);
    window.removeEventListener("storage", handler);
    mq?.removeEventListener("change", handler);
  };
}

export function useTheme() {
  const preference = useSyncExternalStore<ThemePreference>(
    subscribeTheme,
    readStoredPreference,
    () => "system",
  );
  const resolvedTheme = useSyncExternalStore<ResolvedTheme>(
    subscribeTheme,
    readResolvedThemeSnapshot,
    () => "light",
  );

  useEffect(() => {
    applyDocumentTheme(resolvedTheme, false);
  }, [resolvedTheme]);

  const setTheme = useCallback((next: ThemePreference) => {
    const resolved = resolveThemePreference(next, readSystemPrefersDark());
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage access restrictions
    }
    applyDocumentTheme(resolved, true);
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  const toggleTheme = useCallback(() => {
    const currentResolved = readResolvedThemeSnapshot();
    setTheme(currentResolved === "dark" ? "light" : "dark");
  }, [setTheme]);

  return {
    theme: preference,
    resolvedTheme,
    setTheme,
    toggleTheme,
  };
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useTheme();
  return <>{children}</>;
}

interface ThemeToggleButtonProps {
  compact?: boolean;
  className?: string;
}

export function ThemeToggleButton({
  compact = false,
  className = "",
}: ThemeToggleButtonProps) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      title={isDark ? "Switch to light theme" : "Switch to dark theme"}
      className={`inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 py-1.5 text-xs font-medium text-[#111111] transition hover:bg-[#E5E7EB]/60 dark:border-[#1F1F1F] dark:bg-[#111111] dark:text-white dark:hover:bg-[#1F1F1F] ${className}`}
    >
      {isDark ? (
        <Sun className="h-3.5 w-3.5 text-amber-400" />
      ) : (
        <Moon className="h-3.5 w-3.5 text-[#52525B]" />
      )}
      {!compact && <span>{isDark ? "Light" : "Dark"}</span>}
    </button>
  );
}
