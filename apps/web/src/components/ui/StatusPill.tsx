// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { Check, Clock, ShieldCheck, Sun, X } from "lucide-react";

export type SemanticPillVariant =
  | "present"
  | "absent"
  | "late"
  | "excused"
  | "partial"
  | "pending"
  | "finalized"
  | "recorded"
  | "draft"
  | "in_progress"
  | "not_taken"
  | "not_started"
  | "holiday"
  | "active"
  | "superseded"
  | "locked";

interface PillConfig {
  label: string;
  classes: string;
  icon: "check" | "x" | "clock" | "holiday" | "lock" | "dot";
}

const PILL_STYLES: Record<SemanticPillVariant, PillConfig> = {
  present: {
    label: "PRESENT",
    classes:
      "border-[#16A34A]/25 bg-[#16A34A]/12 text-[#166534] dark:border-[#16A34A]/35 dark:bg-[#16A34A]/18 dark:text-[#4ADE80]",
    icon: "check",
  },
  absent: {
    label: "ABSENT",
    classes:
      "border-[#EF4444]/25 bg-[#EF4444]/12 text-[#B91C1C] dark:border-[#EF4444]/35 dark:bg-[#EF4444]/18 dark:text-[#F87171]",
    icon: "x",
  },
  late: {
    label: "LATE",
    classes:
      "border-[#F59E0B]/25 bg-[#F59E0B]/15 text-[#92400E] dark:border-[#F59E0B]/35 dark:bg-[#F59E0B]/18 dark:text-[#FBBF24]",
    icon: "clock",
  },
  excused: {
    label: "EXCUSED",
    classes:
      "border-[#3B82F6]/25 bg-[#3B82F6]/12 text-[#1D4ED8] dark:border-[#3B82F6]/35 dark:bg-[#3B82F6]/18 dark:text-[#60A5FA]",
    icon: "dot",
  },
  partial: {
    label: "PARTIAL",
    classes:
      "border-[#F59E0B]/25 bg-[#F59E0B]/15 text-[#92400E] dark:border-[#F59E0B]/35 dark:bg-[#F59E0B]/18 dark:text-[#FBBF24]",
    icon: "clock",
  },
  pending: {
    label: "PENDING",
    classes:
      "border-[#F59E0B]/25 bg-[#F59E0B]/15 text-[#92400E] dark:border-[#F59E0B]/35 dark:bg-[#F59E0B]/18 dark:text-[#FBBF24]",
    icon: "clock",
  },
  finalized: {
    label: "RECORDED",
    classes:
      "border-[#16A34A]/25 bg-[#16A34A]/12 text-[#166534] dark:border-[#16A34A]/35 dark:bg-[#16A34A]/18 dark:text-[#4ADE80]",
    icon: "check",
  },
  recorded: {
    label: "RECORDED",
    classes:
      "border-[#16A34A]/25 bg-[#16A34A]/12 text-[#166534] dark:border-[#16A34A]/35 dark:bg-[#16A34A]/18 dark:text-[#4ADE80]",
    icon: "check",
  },
  draft: {
    label: "IN PROGRESS",
    classes:
      "border-[#F59E0B]/25 bg-[#F59E0B]/15 text-[#92400E] dark:border-[#F59E0B]/35 dark:bg-[#F59E0B]/18 dark:text-[#FBBF24]",
    icon: "clock",
  },
  in_progress: {
    label: "IN PROGRESS",
    classes:
      "border-[#F59E0B]/25 bg-[#F59E0B]/15 text-[#92400E] dark:border-[#F59E0B]/35 dark:bg-[#F59E0B]/18 dark:text-[#FBBF24]",
    icon: "clock",
  },
  not_taken: {
    label: "NOT TAKEN",
    classes:
      "border-[#E5E7EB] bg-[#F5F6F8] text-[#52525B] dark:border-[#1F1F1F] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]",
    icon: "clock",
  },
  not_started: {
    label: "NOT TAKEN",
    classes:
      "border-[#E5E7EB] bg-[#F5F6F8] text-[#52525B] dark:border-[#1F1F1F] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]",
    icon: "clock",
  },
  holiday: {
    label: "HOLIDAY",
    classes:
      "border-[#3B82F6]/25 bg-[#3B82F6]/12 text-[#1D4ED8] dark:border-[#3B82F6]/35 dark:bg-[#3B82F6]/18 dark:text-[#60A5FA]",
    icon: "holiday",
  },
  active: {
    label: "ACTIVE",
    classes:
      "border-[#16A34A]/25 bg-[#16A34A]/12 text-[#166534] dark:border-[#16A34A]/35 dark:bg-[#16A34A]/18 dark:text-[#4ADE80]",
    icon: "check",
  },
  superseded: {
    label: "SUPERSEDED",
    classes:
      "border-[#E5E7EB] bg-[#F5F6F8] text-[#52525B] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]",
    icon: "dot",
  },
  locked: {
    label: "LOCKED",
    classes:
      "border-[#16A34A]/25 bg-[#16A34A]/12 text-[#166534] dark:border-[#16A34A]/35 dark:bg-[#16A34A]/18 dark:text-[#4ADE80]",
    icon: "lock",
  },
};

interface StatusPillProps {
  variant: SemanticPillVariant;
  label?: string;
  className?: string;
}

export function StatusPill({ variant, label, className = "" }: StatusPillProps) {
  const cfg = PILL_STYLES[variant];
  return (
    <span
      className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${cfg.classes} ${className}`}
    >
      {cfg.icon === "check" && <Check className="h-3 w-3 stroke-[2.5]" />}
      {cfg.icon === "x" && <X className="h-3 w-3 stroke-[2.5]" />}
      {cfg.icon === "clock" && <Clock className="h-3 w-3" />}
      {cfg.icon === "holiday" && <Sun className="h-3 w-3" />}
      {cfg.icon === "lock" && <ShieldCheck className="h-3 w-3" />}
      {cfg.icon === "dot" && (
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
      )}
      <span>{label ?? cfg.label}</span>
    </span>
  );
}

