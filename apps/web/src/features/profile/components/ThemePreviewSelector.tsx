// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { Check } from "lucide-react";
import { useTheme, type ThemePreference } from "@/components/layout/ThemeProvider";

const THEME_OPTIONS: Array<{
  id: ThemePreference;
  label: string;
}> = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

function ThemeMiniPreview({ mode }: { mode: ThemePreference }) {
  if (mode === "light") {
    return (
      <div
        aria-hidden="true"
        className="flex h-16 w-full flex-col justify-between overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-2"
      >
        <div className="flex items-center justify-between">
          <span className="h-1.5 w-6 rounded-full bg-[#111111]" />
          <span className="h-2 w-2 rounded-[3px] bg-[#111111]" />
        </div>
        <div className="space-y-1">
          <div className="h-3 w-full rounded-md bg-[#F5F6F8] ring-1 ring-[#E5E7EB]" />
          <div className="flex gap-1">
            <div className="h-2.5 flex-1 rounded-md bg-[#F5F6F8]" />
            <div className="h-2.5 flex-1 rounded-md bg-[#F5F6F8]" />
          </div>
        </div>
      </div>
    );
  }

  if (mode === "dark") {
    return (
      <div
        aria-hidden="true"
        className="flex h-16 w-full flex-col justify-between overflow-hidden rounded-xl border border-[#262626] bg-[#0B0B0B] p-2"
      >
        <div className="flex items-center justify-between">
          <span className="h-1.5 w-6 rounded-full bg-[#FFFFFF]" />
          <span className="h-2 w-2 rounded-[3px] bg-[#FFFFFF]" />
        </div>
        <div className="space-y-1">
          <div className="h-3 w-full rounded-md bg-[#18181B] ring-1 ring-[#262626]" />
          <div className="flex gap-1">
            <div className="h-2.5 flex-1 rounded-md bg-[#18181B]" />
            <div className="h-2.5 flex-1 rounded-md bg-[#18181B]" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="grid h-16 w-full grid-cols-2 overflow-hidden rounded-xl border border-[#D1D5DB] dark:border-[#262626]"
    >
      <div className="flex flex-col justify-between bg-[#FFFFFF] p-1.5 pr-1">
        <span className="h-1.5 w-4 rounded-full bg-[#111111]" />
        <div className="space-y-1">
          <div className="h-3 w-full rounded-l bg-[#F5F6F8] ring-1 ring-[#E5E7EB]" />
          <div className="h-2.5 w-full rounded-l bg-[#F5F6F8]" />
        </div>
      </div>
      <div className="flex flex-col justify-between bg-[#0B0B0B] p-1.5 pl-1">
        <span className="ml-auto h-2 w-2 rounded-[3px] bg-[#FFFFFF]" />
        <div className="space-y-1">
          <div className="h-3 w-full rounded-r bg-[#18181B] ring-1 ring-[#262626]" />
          <div className="h-2.5 w-full rounded-r bg-[#18181B]" />
        </div>
      </div>
    </div>
  );
}

export function ThemePreviewSelector() {
  const { theme, setTheme } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Theme preference"
      className="grid grid-cols-3 gap-2.5 p-3.5"
    >
      {THEME_OPTIONS.map((opt) => {
        const selected = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setTheme(opt.id)}
            className={`group flex flex-col items-center gap-2 rounded-2xl p-1.5 transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] motion-reduce:active:scale-100 dark:focus-visible:outline-white ${
              selected
                ? "ring-2 ring-[#111111] dark:ring-white"
                : "ring-1 ring-[#E5E7EB] hover:ring-[#9CA3AF] dark:ring-[#262626] dark:hover:ring-[#52525B]"
            }`}
          >
            <ThemeMiniPreview mode={opt.id} />
            <span className="inline-flex items-center gap-1 pb-0.5 text-[11px]">
              <span
                className={
                  selected
                    ? "font-bold text-[#111111] dark:text-white"
                    : "font-medium text-[#52525B] dark:text-[#9CA3AF]"
                }
              >
                {opt.label}
              </span>
              {selected && (
                <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#111111] text-white dark:bg-white dark:text-[#111111]">
                  <Check aria-hidden="true" className="h-2.5 w-2.5 stroke-[3]" />
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
