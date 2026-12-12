// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  BRAND_COLORS,
  CANONICAL_ICON_SPEC,
  deriveMarkGeometry,
} from "../apps/web/src/lib/brand/logo-geometry.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PUBLIC_ASSETS_DIR = path.join(REPO_ROOT, "apps/web/public/assets");
const APP_DIR = path.join(REPO_ROOT, "apps/web/src/app");

function readPngDimensions(filePath: string): {
  width: number;
  height: number;
  colorType: number;
} {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf.readUInt8(25),
  };
}

function readIcoSizes(filePath: string): { width: number; height: number }[] {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.readUInt16LE(0), 0);
  assert.equal(buf.readUInt16LE(2), 1);
  const count = buf.readUInt16LE(4);
  const entries: { width: number; height: number }[] = [];
  for (let i = 0; i < count; i++) {
    const pos = 6 + i * 16;
    const w = buf.readUInt8(pos) || 256;
    const h = buf.readUInt8(pos + 1) || 256;
    entries.push({ width: w, height: h });
  }
  return entries;
}

test("canonical ACE Keystone Apex Triad geometry is strictly equilateral, symmetrically padded, and inside maskable safe zone", () => {
  const {
    top,
    bottomLeft,
    bottomRight,
    apexRingRadius,
    apexStrokeWidth,
    baseNodeRadius,
  } = CANONICAL_ICON_SPEC.mark;
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);

  const s1 = dist(top, bottomLeft);
  const s2 = dist(bottomLeft, bottomRight);
  const s3 = dist(top, bottomRight);

  assert.ok(Math.abs(s1 - s2) < 0.02);
  assert.ok(Math.abs(s2 - s3) < 0.02);

  // Verify symmetric vertical bounds inside 512x512 frame
  const apexOuterR = apexRingRadius + apexStrokeWidth / 2;
  const topEdge = top.y - apexOuterR;
  const bottomMargin = CANONICAL_ICON_SPEC.canvasSize - (bottomLeft.y + baseNodeRadius);
  assert.equal(topEdge, bottomMargin);

  // Verify maskable 80% safe zone clearance
  const center = CANONICAL_ICON_SPEC.canvasSize / 2;
  const maxReach = Math.max(
    dist(top, { x: center, y: center }) + apexOuterR,
    dist(bottomLeft, { x: center, y: center }) + baseNodeRadius,
    dist(bottomRight, { x: center, y: center }) + baseNodeRadius,
  );
  assert.ok(
    maxReach <= CANONICAL_ICON_SPEC.maskableSafeRadius,
    `Mark extends outside maskable safe radius: ${maxReach} > ${CANONICAL_ICON_SPEC.maskableSafeRadius}`,
  );

  // Derived 24px geometry preserves strict standoff separation and non-overlapping struts
  const scaled = deriveMarkGeometry(24);
  assert.equal(scaled.viewBoxSize, 24);
  assert.equal(scaled.struts.length, 3);
  for (const seg of scaled.struts) {
    assert.ok(Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1) > 4);
  }
});

test("complete ACE SVG, raster PNG, and ICO brand asset inventory exists cleanly with zero legacy product files", () => {
  const svgExpectations: [string, string[]][] = [
    [
      path.join(PUBLIC_ASSETS_DIR, "ace-logo.svg"),
      [BRAND_COLORS.obsidian, BRAND_COLORS.border, BRAND_COLORS.pureWhite],
    ],
    [
      path.join(PUBLIC_ASSETS_DIR, "ace-logo-maskable.svg"),
      [BRAND_COLORS.obsidian, BRAND_COLORS.pureWhite],
    ],
    [path.join(PUBLIC_ASSETS_DIR, "ace-mark.svg"), ["currentColor"]],
    [
      path.join(PUBLIC_ASSETS_DIR, "ace-mark-white.svg"),
      [BRAND_COLORS.pureWhite],
    ],
    [
      path.join(PUBLIC_ASSETS_DIR, "ace-mark-black.svg"),
      [BRAND_COLORS.pureBlack],
    ],
    [
      path.join(PUBLIC_ASSETS_DIR, "ace-wordmark-white.svg"),
      [BRAND_COLORS.pureWhite, "<path d=", 'aria-label="ACE"'],
    ],
    [
      path.join(PUBLIC_ASSETS_DIR, "ace-wordmark-black.svg"),
      [BRAND_COLORS.pureBlack, "<path d=", 'aria-label="ACE"'],
    ],
    [
      path.join(PUBLIC_ASSETS_DIR, "ace-lockup-white.svg"),
      [
        BRAND_COLORS.pureWhite,
        "<path d=",
        'aria-label="ACE — Adaptive Campus Ecosystem"',
      ],
    ],
    [
      path.join(PUBLIC_ASSETS_DIR, "ace-lockup-black.svg"),
      [
        BRAND_COLORS.pureBlack,
        "<path d=",
        'aria-label="ACE — Adaptive Campus Ecosystem"',
      ],
    ],
    [
      path.join(PUBLIC_ASSETS_DIR, "ace-mask-icon.svg"),
      [BRAND_COLORS.pureBlack],
    ],
    [
      path.join(APP_DIR, "icon.svg"),
      [BRAND_COLORS.obsidian, BRAND_COLORS.pureWhite],
    ],
  ];

  for (const [filePath, requiredTokens] of svgExpectations) {
    assert.equal(fs.existsSync(filePath), true, `Missing SVG: ${filePath}`);
    const content = fs.readFileSync(filePath, "utf8").trim();
    assert.ok(content.startsWith("<svg "), `Invalid SVG root: ${filePath}`);
    assert.equal(content.includes("#16A34A"), false, `Unexpected green hue in ${filePath}`);
    assert.equal(content.includes("<text"), false, `Unoutlined text node found in ${filePath}`);
    for (const token of requiredTokens) {
      assert.equal(
        content.includes(token),
        true,
        `Expected "${token}" inside ${filePath}`,
      );
    }
  }

  // Ensure deprecated Attendance-prefixed brand assets were removed cleanly
  const leftoverOld = fs
    .readdirSync(PUBLIC_ASSETS_DIR)
    .filter((name) => name.startsWith("attendance-"));
  assert.deepEqual(leftoverOld, [], `Unexpected legacy assets: ${leftoverOld.join(", ")}`);

  const pngExpectations: [string, number, number][] = [
    [path.join(PUBLIC_ASSETS_DIR, "ace-logo-192.png"), 192, 192],
    [path.join(PUBLIC_ASSETS_DIR, "ace-logo-512.png"), 512, 512],
    [path.join(PUBLIC_ASSETS_DIR, "ace-logo-maskable-192.png"), 192, 192],
    [path.join(PUBLIC_ASSETS_DIR, "ace-logo-maskable-512.png"), 512, 512],
    [path.join(PUBLIC_ASSETS_DIR, "ace-mark-white-512.png"), 512, 512],
    [path.join(PUBLIC_ASSETS_DIR, "ace-mark-black-512.png"), 512, 512],
    [path.join(APP_DIR, "apple-icon.png"), 180, 180],
  ];

  for (const [filePath, width, height] of pngExpectations) {
    assert.equal(fs.existsSync(filePath), true, `Missing PNG: ${filePath}`);
    const dim = readPngDimensions(filePath);
    assert.equal(dim.width, width, `${path.basename(filePath)} width`);
    assert.equal(dim.height, height, `${path.basename(filePath)} height`);
  }

  const icoPath = path.join(APP_DIR, "favicon.ico");
  assert.equal(fs.existsSync(icoPath), true, "Missing favicon.ico");
  const icoSizes = readIcoSizes(icoPath);
  assert.deepEqual(icoSizes, [
    { width: 16, height: 16 },
    { width: 32, height: 32 },
    { width: 48, height: 48 },
  ]);

  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, "docs/design/BRAND_ASSETS.md")),
    true,
  );
  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, "docs/assets/brand-asset-preview.png")),
    true,
  );
});
