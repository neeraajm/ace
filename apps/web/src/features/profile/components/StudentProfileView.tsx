// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Info, KeyRound, LogOut } from "lucide-react";
import { AceLogo } from "@/components/brand/BrandMark";
import { SourceLicenseNotice } from "@/components/brand/SourceLicenseNotice";
import { InitialsAvatar } from "@/components/brand/InitialsAvatar";
import {
  formatStudentRollNumber,
  resolveInstitutionShortName,
  resolveStudentAcademicContext,
} from "@/features/academics/identity";
import type { StudentPortalPayload } from "@/features/attendance/components/student/types";
import { AboutAceDialog } from "./AboutAceDialog";
import { ChangePasswordDialog } from "./ChangePasswordDialog";
import { SettingsActionRow, SettingsGroup } from "./SettingsGroup";
import { ThemePreviewSelector } from "./ThemePreviewSelector";

const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? null;

interface StudentProfileViewProps {
  portal: StudentPortalPayload;
  onLogout: () => Promise<void>;
  logoutBusy?: boolean;
  logoutError?: string | null;
}

export function StudentProfileView({
  portal,
  onLogout,
  logoutBusy = false,
  logoutError = null,
}: StudentProfileViewProps) {
  const [copiedIdentifier, setCopiedIdentifier] = useState(false);
  const [copyAnnouncement, setCopyAnnouncement] = useState("");
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const academic = resolveStudentAcademicContext(portal.classroom);
  const displayRoll = formatStudentRollNumber(
    academic.classCode,
    portal.student.rollNo,
  );
  const institutionDisplay =
    portal.institution?.shortName?.trim() ||
    resolveInstitutionShortName({ name: portal.institution?.name }) ||
    "—";
  const studentIdentifierLabel =
    portal.institution?.studentIdentifierLabel?.trim() || "Student ID";
  const studentIdentifier = portal.student.studentCode?.trim() || "";

  const subtitleParts = [
    academic.programmeLabel,
    academic.semesterLabel,
  ].filter(Boolean);

  const handleCopyIdentifier = async () => {
    if (!studentIdentifier) return;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(studentIdentifier);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = studentIdentifier;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus({ preventScroll: true });
        ta.select();
        ta.setSelectionRange(0, studentIdentifier.length);
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopiedIdentifier(true);
      setCopyAnnouncement(`${studentIdentifierLabel} copied to clipboard.`);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedIdentifier(false);
      }, 2000);
    } else {
      setCopyAnnouncement(`Unable to copy ${studentIdentifierLabel} automatically.`);
    }
  };

  return (
    <div className="mx-auto max-w-lg space-y-5 pt-2 pb-4">
      <div className="sr-only" aria-live="polite">
        {copyAnnouncement}
      </div>

      {/* Centred Student Identity Section */}
      <div className="flex flex-col items-center px-2 pt-1 pb-2 text-center">
        <InitialsAvatar
          size="lg"
          displayName={portal.student.displayName}
          className="mb-3.5"
        />
        <h1 className="text-xl font-bold tracking-tight break-words text-[#111111] dark:text-white">
          {portal.student.displayName}
        </h1>
        {subtitleParts.length > 0 && (
          <p className="mt-1 text-xs font-medium text-[#52525B] dark:text-[#9CA3AF]">
            {subtitleParts.join(" · ")}
          </p>
        )}
        {academic.batchLabel && (
          <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#9CA3AF]">
            {academic.batchLabel}
          </p>
        )}
      </div>

      {/* Academic Information */}
      <SettingsGroup title="Academic Information">
        <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 text-xs">
          <span className="text-[#52525B] dark:text-[#9CA3AF]">
            Roll number
          </span>
          <span className="font-mono font-semibold text-[#111111] tabular-nums dark:text-white">
            {displayRoll}
          </span>
        </div>

        <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 text-xs">
          <span className="shrink-0 text-[#52525B] dark:text-[#9CA3AF]">
            {studentIdentifierLabel}
          </span>
          {studentIdentifier ? (
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate font-mono font-semibold text-[#111111] tabular-nums dark:text-white">
                {studentIdentifier}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyIdentifier()}
                aria-label={
                  copiedIdentifier
                    ? `${studentIdentifierLabel} copied`
                    : `Copy ${studentIdentifierLabel}`
                }
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] px-2 text-[10px] font-semibold text-[#111111] transition hover:bg-[#E5E7EB]/70 active:scale-95 focus-visible:outline-2 focus-visible:outline-[#111111] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-white dark:hover:bg-[#262626] dark:focus-visible:outline-white"
              >
                {copiedIdentifier ? (
                  <>
                    <Check
                      aria-hidden="true"
                      className="h-3 w-3 text-[#16A34A]"
                    />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy aria-hidden="true" className="h-3 w-3" />
                    <span className="sr-only sm:not-sr-only">Copy</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <span className="text-[#52525B] dark:text-[#9CA3AF]">
              Not available
            </span>
          )}
        </div>

        <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 text-xs">
          <span className="text-[#52525B] dark:text-[#9CA3AF]">
            Institution
          </span>
          <span className="font-semibold text-[#111111] dark:text-white">
            {institutionDisplay}
          </span>
        </div>
      </SettingsGroup>

      {/* Appearance */}
      <SettingsGroup title="Appearance">
        <ThemePreviewSelector />
      </SettingsGroup>

      {/* Account */}
      <SettingsGroup title="Account">
        <SettingsActionRow
          icon={KeyRound}
          label="Change password"
          onClick={() => setPasswordOpen(true)}
        />
      </SettingsGroup>

      {/* Application */}
      <SettingsGroup title="Application">
        <SettingsActionRow
          icon={Info}
          label="About ACE"
          onClick={() => setAboutOpen(true)}
        />
      </SettingsGroup>

      {/* Sign Out */}
      <div className="space-y-2 pt-1">
        {logoutError && (
          <div
            role="alert"
            className="rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 text-center text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5]"
          >
            {logoutError}
          </div>
        )}
        <button
          type="button"
          onClick={() => void onLogout()}
          disabled={logoutBusy}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-[#EF4444]/35 bg-[#EF4444]/8 px-5 py-3 text-xs font-semibold text-[#B91C1C] transition hover:bg-[#EF4444]/14 active:scale-[0.99] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EF4444] motion-reduce:active:scale-100 dark:border-[#EF4444]/30 dark:bg-[#EF4444]/10 dark:text-[#F87171] dark:hover:bg-[#EF4444]/18"
        >
          <LogOut aria-hidden="true" className="h-4 w-4" />
          {logoutBusy ? "Signing out…" : "Sign out"}
        </button>
      </div>

      {/* Subtle Brand Signature */}
      <footer className="flex flex-col items-center gap-1 pt-2 pb-1 text-center text-[#52525B] dark:text-[#9CA3AF]">
        <AceLogo className="h-4 w-4" />
        <span className="text-[11px] font-semibold tracking-tight">
          ACE
        </span>
        {APP_VERSION && (
          <span className="text-[10px] tabular-nums">v{APP_VERSION}</span>
        )}
        <SourceLicenseNotice compact className="mt-1" />
      </footer>

      <ChangePasswordDialog
        open={passwordOpen}
        onClose={() => setPasswordOpen(false)}
      />
      <AboutAceDialog
        open={aboutOpen}
        appVersion={APP_VERSION}
        onClose={() => setAboutOpen(false)}
      />
    </div>
  );
}
