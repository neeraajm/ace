// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

interface SettingsGroupProps {
  title: string;
  children: ReactNode;
  className?: string;
}

export function SettingsGroup({
  title,
  children,
  className = "",
}: SettingsGroupProps) {
  return (
    <section aria-label={title} className={`space-y-1.5 ${className}`}>
      <h2 className="px-1 text-[11px] font-bold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
        {title}
      </h2>
      <div className="divide-y divide-[#E5E7EB]/80 overflow-hidden rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] dark:divide-[#1F1F1F] dark:border-[#1F1F1F] dark:bg-[#111111]">
        {children}
      </div>
    </section>
  );
}

interface SettingsActionRowProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  trailingText?: string;
}

export function SettingsActionRow({
  icon: Icon,
  label,
  onClick,
  trailingText,
}: SettingsActionRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#F5F6F8] active:bg-[#E5E7EB]/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#111111] dark:hover:bg-[#171717] dark:active:bg-[#1F1F1F] dark:focus-visible:outline-white"
    >
      <span className="flex min-w-0 items-center gap-3">
        <Icon
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-[#52525B] dark:text-[#9CA3AF]"
        />
        <span className="truncate text-xs font-medium text-[#111111] dark:text-white">
          {label}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 text-xs text-[#52525B] dark:text-[#9CA3AF]">
        {trailingText && <span>{trailingText}</span>}
        <ChevronRight aria-hidden="true" className="h-4 w-4" />
      </span>
    </button>
  );
}
