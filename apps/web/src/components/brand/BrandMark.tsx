// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import React from "react";
import { deriveMarkGeometry } from "@/lib/brand/logo-geometry";

interface AceLogoProps {
  className?: string;
}

const MARK_24 = deriveMarkGeometry(24);

/**
 * Monochrome Keystone Apex Triad emblem for ACE (Adaptive Campus Ecosystem):
 * derived from CANONICAL_ICON_SPEC so all in-app marks match exported SVG/PNG assets.
 */
export function AceLogo({ className = "h-6 w-6" }: AceLogoProps) {
  const {
    viewBoxSize,
    top,
    bottomLeft,
    bottomRight,
    apexRingRadius,
    apexStrokeWidth,
    baseNodeRadius,
    strutStrokeWidth,
    struts,
  } = MARK_24;

  return (
    <svg
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {struts.map((seg, idx) => (
        <line
          key={idx}
          x1={seg.x1}
          y1={seg.y1}
          x2={seg.x2}
          y2={seg.y2}
          stroke="currentColor"
          strokeWidth={strutStrokeWidth}
          strokeLinecap="round"
        />
      ))}
      <circle
        cx={top.x}
        cy={top.y}
        r={apexRingRadius}
        stroke="currentColor"
        strokeWidth={apexStrokeWidth}
        fill="none"
      />
      <circle cx={bottomLeft.x} cy={bottomLeft.y} r={baseNodeRadius} fill="currentColor" />
      <circle cx={bottomRight.x} cy={bottomRight.y} r={baseNodeRadius} fill="currentColor" />
    </svg>
  );
}

interface BrandMarkProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandMarkProps["size"]>, string> = {
  sm: "h-8 w-8 rounded-xl",
  md: "h-10 w-10 rounded-xl",
  lg: "h-12 w-12 rounded-2xl",
};

const ICON_CLASSES: Record<NonNullable<BrandMarkProps["size"]>, string> = {
  sm: "h-4.5 w-4.5",
  md: "h-5.5 w-5.5",
  lg: "h-6.5 w-6.5",
};

/**
 * Monochrome obsidian squircle tile hosting AceLogo.
 */
export function BrandMark({ size = "md", className = "" }: BrandMarkProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border border-[#262626] bg-[#0B0B0B] text-white ${SIZE_CLASSES[size]} ${className}`}
      aria-hidden="true"
    >
      <AceLogo className={ICON_CLASSES[size]} />
    </span>
  );
}
