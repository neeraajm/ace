// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useRef } from "react";
import { ExternalLink, X } from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import {
  ACE_LICENSE_NAME,
  ACE_LICENSE_SPDX,
  resolveSourceCodeDisclosure,
} from "@/lib/legal/source-code";

interface AboutAceDialogProps {
  open: boolean;
  appVersion?: string | null;
  onClose: () => void;
}

export function AboutAceDialog({
  open,
  appVersion,
  onClose,
}: AboutAceDialogProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const sourceDisclosure = resolveSourceCodeDisclosure(
    process.env.NEXT_PUBLIC_SOURCE_CODE_URL,
    appVersion,
  );

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-ace-title"
        className="w-full max-w-md rounded-t-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 pb-7 shadow-2xl sm:rounded-3xl sm:pb-5 dark:border-[#262626] dark:bg-[#111111]"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
            About
          </span>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close about dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[#52525B] transition hover:bg-[#F5F6F8] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:bg-[#1F1F1F] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-3.5 pb-4">
          <BrandMark size="md" />
          <div>
            <h2
              id="about-ace-title"
              className="text-base font-bold tracking-tight text-[#111111] dark:text-white"
            >
              ACE
            </h2>
            <p className="text-xs font-medium text-[#4B5563] dark:text-[#D4D4D8]">
              Adaptive Campus Ecosystem
            </p>
            {appVersion && (
              <p className="mt-0.5 text-xs text-[#52525B] tabular-nums dark:text-[#9CA3AF]">
                Version {appVersion}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-3 border-t border-[#E5E7EB] pt-3.5 text-xs leading-relaxed text-[#4B5563] dark:border-[#262626] dark:text-[#A1A1AA]">
          <p>
            1-tap classroom roll call, live faculty class synchronization, and a
            responsive student portal designed for clarity and speed.
          </p>
          <p>
            Independent open-source project created by Neeraj M. Academic and
            identity details remain scoped strictly to authorized account owners
            and faculty.
          </p>
          <p>
            Zero advertising, third-party analytics, or behavioral tracking.
          </p>
        </div>

        <div className="mt-3.5 rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-3 text-xs dark:border-[#262626] dark:bg-[#171717]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[#52525B] dark:text-[#9CA3AF]">
              License
            </span>
            <span className="font-semibold text-[#111111] dark:text-white">
              {ACE_LICENSE_NAME} ({ACE_LICENSE_SPDX})
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#E5E7EB] pt-2 dark:border-[#262626]">
            <span className="font-medium text-[#52525B] dark:text-[#9CA3AF]">
              Open-source software
            </span>
            {sourceDisclosure.isConfigured && sourceDisclosure.href ? (
              <a
                href={sourceDisclosure.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#111111] underline decoration-[#D1D5DB] underline-offset-3 transition hover:opacity-80 focus-visible:rounded focus-visible:outline-2 focus-visible:outline-[#111111] dark:text-white dark:decoration-[#3F3F46] dark:focus-visible:outline-white"
              >
                <span>Source code</span>
                <ExternalLink aria-hidden="true" className="h-3 w-3" />
              </a>
            ) : (
              <span className="text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                {sourceDisclosure.status === "invalid"
                  ? "Invalid source URL config"
                  : "Source URL not configured"}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
