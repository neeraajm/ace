// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { AlertCircle, RefreshCw } from "lucide-react";
import type { StudentPortalPayload } from "../types";
import { AttendanceTrendChart } from "./AttendanceTrendChart";
import { SubjectAttendanceOverview } from "./SubjectAttendanceOverview";
import { SubjectComparisonChart } from "./SubjectComparisonChart";

interface StudentStatsViewProps {
  portal: StudentPortalPayload | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

export function StudentStatsView({
  portal,
  loading,
  error,
  onRetry,
}: StudentStatsViewProps) {
  if (loading && !portal) {
    return (
      <div aria-label="Stats loading" className="animate-pulse space-y-4">
        <div className="h-56 rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 dark:border-[#1F1F1F] dark:bg-[#111111]" />
        <div className="h-52 rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 dark:border-[#1F1F1F] dark:bg-[#111111]" />
        <div className="h-52 rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 dark:border-[#1F1F1F] dark:bg-[#111111]" />
      </div>
    );
  }

  if (!portal) {
    return (
      <section className="rounded-3xl border border-[#EF4444]/30 bg-[#EF4444]/8 p-5 text-center text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
        <AlertCircle className="mx-auto mb-2 h-5 w-5" aria-hidden="true" />
        <p className="font-medium">
          {error ?? "Unable to load attendance statistics."}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-[#111111]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="sr-only">Stats</h1>

      <SubjectAttendanceOverview portal={portal} />
      <SubjectComparisonChart portal={portal} />
      <AttendanceTrendChart
        portal={portal}
        onRetry={onRetry}
        refreshing={loading}
        syncError={error}
      />
    </div>
  );
}
