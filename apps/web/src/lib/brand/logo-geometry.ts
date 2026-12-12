// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

export const BRAND_COLORS = {
  pureBlack: "#000000",
  obsidian: "#0B0B0B",
  border: "#262626",
  pureWhite: "#FFFFFF",
} as const;

export interface Point2D {
  x: number;
  y: number;
}

export interface LineSegment2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface MarkGeometry {
  viewBoxSize: number;
  top: Point2D;
  bottomLeft: Point2D;
  bottomRight: Point2D;
  apexRingRadius: number;
  apexStrokeWidth: number;
  baseNodeRadius: number;
  strutStrokeWidth: number;
  struts: readonly [LineSegment2D, LineSegment2D, LineSegment2D];
}

/**
 * Canonical 512x512 ACE (Adaptive Campus Ecosystem) application icon geometry:
 * Keystone Apex Triad — three connected equilateral nodes featuring a hollow
 * circular capstone ring at the apex, solid anchor nodes at the base, and
 * detached precision struts with uniform standoff clearance.
 */
export const CANONICAL_ICON_SPEC = {
  canvasSize: 512,
  squircle: {
    x: 16,
    y: 16,
    size: 480,
    rx: 116,
    strokeWidth: 6,
  },
  maskableSafeRadius: 204.8,
  /**
   * Inner reference square centered at (256, 256) used when projecting the
   * canonical 512-unit mark into compact standalone UI and asset viewBoxes.
   */
  markFrameSize: 324,
  mark: {
    top: { x: 256, y: 160 },
    bottomLeft: { x: 141.685, y: 358 },
    bottomRight: { x: 370.315, y: 358 },
    /** Apex ring centered radius 23 + stroke 16 => outer radius 31, void radius 15 */
    apexRingRadius: 23,
    apexStrokeWidth: 16,
    baseNodeRadius: 25,
    strutStrokeWidth: 22,
    /** Edge-to-edge negative-space clearance separating rounded strut caps from nodes */
    standoffGap: 14,
  },
} as const;

function roundCoord(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Computes trimmed line endpoints along vector A -> B so the visible rounded
 * line cap stops cleanly outside each terminal's outer radius + standoffGap.
 */
function trimStrut(
  a: Point2D,
  b: Point2D,
  outerRadiusA: number,
  outerRadiusB: number,
  standoffGap: number,
  strutStrokeWidth: number,
): LineSegment2D {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const capOffset = strutStrokeWidth / 2;
  const insetA = outerRadiusA + standoffGap + capOffset;
  const insetB = outerRadiusB + standoffGap + capOffset;

  return {
    x1: roundCoord(a.x + ux * insetA),
    y1: roundCoord(a.y + uy * insetA),
    x2: roundCoord(b.x - ux * insetB),
    y2: roundCoord(b.y - uy * insetB),
  };
}

export interface DeriveMarkOptions {
  frameSize?: number;
  apexRingRadius?: number;
  apexStrokeWidth?: number;
  baseNodeRadius?: number;
  strutStrokeWidth?: number;
  standoffGap?: number;
}

/**
 * Derives scaled Keystone Apex Triad coordinates into any square viewBox
 * while preserving exact equilateral symmetry and standoff clearances.
 */
export function deriveMarkGeometry(
  viewBoxSize: number = 24,
  options: DeriveMarkOptions = {},
): MarkGeometry {
  const frameSize = options.frameSize ?? CANONICAL_ICON_SPEC.markFrameSize;
  const scale = viewBoxSize / frameSize;
  const offset = (CANONICAL_ICON_SPEC.canvasSize - frameSize) / 2;
  const { mark } = CANONICAL_ICON_SPEC;

  const apexRingRadius = options.apexRingRadius ?? mark.apexRingRadius;
  const apexStrokeWidth = options.apexStrokeWidth ?? mark.apexStrokeWidth;
  const baseNodeRadius = options.baseNodeRadius ?? mark.baseNodeRadius;
  const strutStrokeWidth = options.strutStrokeWidth ?? mark.strutStrokeWidth;
  const standoffGap = options.standoffGap ?? mark.standoffGap;

  const apexOuterRadius = apexRingRadius + apexStrokeWidth / 2;

  const project = (pt: Point2D): Point2D => ({
    x: roundCoord((pt.x - offset) * scale),
    y: roundCoord((pt.y - offset) * scale),
  });

  const top = project(mark.top);
  const bottomLeft = project(mark.bottomLeft);
  const bottomRight = project(mark.bottomRight);

  const scaledApexR = roundCoord(apexRingRadius * scale);
  const scaledApexStroke = roundCoord(apexStrokeWidth * scale);
  const scaledBaseR = roundCoord(baseNodeRadius * scale);
  const scaledStrutStroke = roundCoord(strutStrokeWidth * scale);
  const scaledApexOuter = roundCoord(apexOuterRadius * scale);
  const scaledGap = roundCoord(standoffGap * scale);

  const leftStrut = trimStrut(
    top,
    bottomLeft,
    scaledApexOuter,
    scaledBaseR,
    scaledGap,
    scaledStrutStroke,
  );
  const baseStrut = trimStrut(
    bottomLeft,
    bottomRight,
    scaledBaseR,
    scaledBaseR,
    scaledGap,
    scaledStrutStroke,
  );
  const rightStrut = trimStrut(
    bottomRight,
    top,
    scaledBaseR,
    scaledApexOuter,
    scaledGap,
    scaledStrutStroke,
  );

  return {
    viewBoxSize,
    top,
    bottomLeft,
    bottomRight,
    apexRingRadius: scaledApexR,
    apexStrokeWidth: scaledApexStroke,
    baseNodeRadius: scaledBaseR,
    strutStrokeWidth: scaledStrutStroke,
    struts: [leftStrut, baseStrut, rightStrut],
  };
}
