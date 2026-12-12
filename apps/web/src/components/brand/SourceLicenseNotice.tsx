// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { ExternalLink } from "lucide-react";
import {
  ACE_LICENSE_NAME,
  ACE_LICENSE_SPDX,
  resolveSourceCodeDisclosure,
} from "@/lib/legal/source-code";

interface SourceLicenseNoticeProps {
  compact?: boolean;
  className?: string;
}

/**
 * Monochrome license & Corresponding Source disclosure component for AGPL-3.0-only.
 * Displays `Source code` link when NEXT_PUBLIC_SOURCE_CODE_URL is safely configured,
 * and handles missing/invalid dev configs gracefully without placeholder links.
 */
export function SourceLicenseNotice({
  compact = false,
  className = "",
}: SourceLicenseNoticeProps) {
  const disclosure = resolveSourceCodeDisclosure(
    process.env.NEXT_PUBLIC_SOURCE_CODE_URL,
    process.env.NEXT_PUBLIC_APP_VERSION,
  );

  return (
    <div
      className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-[#52525B] dark:text-[#9CA3AF] ${className}`}
    >
      <span>Open-source software</span>
      <span aria-hidden="true">·</span>
      <span>
        Licensed under {ACE_LICENSE_NAME} ({ACE_LICENSE_SPDX})
      </span>
      <span aria-hidden="true">·</span>
      {disclosure.isConfigured && disclosure.href ? (
        <a
          href={disclosure.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium text-[#111111] underline decoration-[#D1D5DB] underline-offset-3 transition hover:opacity-80 focus-visible:rounded focus-visible:outline-2 focus-visible:outline-[#111111] dark:text-white dark:decoration-[#3F3F46] dark:focus-visible:outline-white"
        >
          <span>Source code</span>
          <ExternalLink aria-hidden="true" className="h-3 w-3" />
        </a>
      ) : (
        <span className="text-[#52525B] dark:text-[#9CA3AF]">
          {disclosure.status === "invalid"
            ? "Invalid source URL config"
            : compact
              ? "Source URL unconfigured"
              : "Corresponding Source URL unconfigured"}
        </span>
      )}
    </div>
  );
}
