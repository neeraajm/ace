// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { User } from "lucide-react";
import { extractUserInitials } from "@/features/attendance/metrics";

interface InitialsAvatarProps {
  displayName?: string | null;
  onClick?: () => void;
  isActive?: boolean;
  size?: "sm" | "lg";
  className?: string;
}

const AVATAR_SIZE_CLASSES = {
  sm: "h-9 w-9 rounded-xl text-xs",
  lg: "h-[84px] w-[84px] rounded-[22px] text-[32px] leading-none",
} as const;

const AVATAR_ICON_CLASSES = {
  sm: "h-4 w-4",
  lg: "h-9 w-9",
} as const;

/**
 * Squircle monochrome initials avatar reused in header navigation ("sm")
 * and centered Student Profile identity ("lg").
 * Light mode: black background, white initials.
 * Dark mode: white background, black initials.
 */
export function InitialsAvatar({
  displayName,
  onClick,
  isActive = false,
  size = "sm",
  className = "",
}: InitialsAvatarProps) {
  const initials = extractUserInitials(displayName);
  const label = displayName
    ? `Profile for ${displayName.trim()}`
    : "Profile";

  // Single restrained outer ring when active (no heavy double gap/moat).
  const interactiveState = onClick
    ? isActive
      ? "ring-[2.5px] ring-[#111111]/25 dark:ring-white/35"
      : "hover:opacity-90 active:scale-95"
    : "";

  const baseClass = `inline-flex shrink-0 items-center justify-center bg-[#111111] font-bold tracking-tight text-white transition select-none dark:bg-white dark:text-[#111111] ${AVATAR_SIZE_CLASSES[size]} ${interactiveState} ${className}`;

  const content = initials ? (
    <span aria-hidden="true">{initials}</span>
  ) : (
    <User aria-hidden="true" className={AVATAR_ICON_CLASSES[size]} />
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={
          displayName ? `Open profile for ${displayName.trim()}` : "Open profile"
        }
        aria-current={isActive ? "page" : undefined}
        className={`${baseClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] dark:focus-visible:outline-white`}
      >
        {content}
      </button>
    );
  }

  return (
    <span role="img" aria-label={label} className={baseClass}>
      {content}
    </span>
  );
}
