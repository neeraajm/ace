// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BRAND_COLORS,
  CANONICAL_ICON_SPEC,
  deriveMarkGeometry,
} from "../apps/web/src/lib/brand/logo-geometry.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const WEB_DIR = path.join(REPO_ROOT, "apps/web");
const PUBLIC_ASSETS_DIR = path.join(WEB_DIR, "public/assets");
const APP_DIR = path.join(WEB_DIR, "src/app");
const DOCS_ASSETS_DIR = path.join(REPO_ROOT, "docs/assets");
const OUTLINE_WORDMARK_PY = path.join(REPO_ROOT, "scripts/outline-wordmark.py");

const CDP_PORT = Number(process.env.BRAND_ASSETS_CDP_PORT ?? 9239);

function buildMarkElements(geometry, colorAttr) {
  const {
    top,
    bottomLeft,
    bottomRight,
    apexRingRadius,
    apexStrokeWidth,
    baseNodeRadius,
    strutStrokeWidth,
    struts,
  } = geometry;

  return [
    `  <g>`,
    ...struts.map(
      (seg) =>
        `    <line x1="${seg.x1}" y1="${seg.y1}" x2="${seg.x2}" y2="${seg.y2}" stroke="${colorAttr}" stroke-width="${strutStrokeWidth}" stroke-linecap="round" />`,
    ),
    `    <circle cx="${top.x}" cy="${top.y}" r="${apexRingRadius}" stroke="${colorAttr}" stroke-width="${apexStrokeWidth}" fill="none" />`,
    `    <circle cx="${bottomLeft.x}" cy="${bottomLeft.y}" r="${baseNodeRadius}" fill="${colorAttr}" />`,
    `    <circle cx="${bottomRight.x}" cy="${bottomRight.y}" r="${baseNodeRadius}" fill="${colorAttr}" />`,
    `  </g>`,
  ].join("\n");
}

function getFullCanvasMarkGeometry(overrides = {}) {
  return deriveMarkGeometry(CANONICAL_ICON_SPEC.canvasSize, {
    frameSize: CANONICAL_ICON_SPEC.canvasSize,
    ...overrides,
  });
}

function buildPrimaryIconSvg({
  ariaLabel = "ACE logo",
  geometryOverrides = {},
} = {}) {
  const { canvasSize, squircle } = CANONICAL_ICON_SPEC;
  const geom = getFullCanvasMarkGeometry(geometryOverrides);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvasSize} ${canvasSize}" fill="none" role="img" aria-label="${ariaLabel}">`,
    `  <rect x="${squircle.x}" y="${squircle.y}" width="${squircle.size}" height="${squircle.size}" rx="${squircle.rx}" fill="${BRAND_COLORS.obsidian}" stroke="${BRAND_COLORS.border}" stroke-width="${squircle.strokeWidth}" />`,
    buildMarkElements(geom, BRAND_COLORS.pureWhite),
    `</svg>`,
    ``,
  ].join("\n");
}

function buildMaskableIconSvg() {
  const { canvasSize } = CANONICAL_ICON_SPEC;
  const geom = getFullCanvasMarkGeometry();

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvasSize} ${canvasSize}" fill="none" role="img" aria-label="ACE maskable icon">`,
    `  <rect x="0" y="0" width="${canvasSize}" height="${canvasSize}" fill="${BRAND_COLORS.obsidian}" />`,
    buildMarkElements(geom, BRAND_COLORS.pureWhite),
    `</svg>`,
    ``,
  ].join("\n");
}

function buildStandaloneMarkSvg(colorAttr, ariaLabel) {
  const geom = deriveMarkGeometry(24);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${geom.viewBoxSize} ${geom.viewBoxSize}" fill="none" role="img" aria-label="${ariaLabel}">`,
    buildMarkElements(geom, colorAttr),
    `</svg>`,
    ``,
  ].join("\n");
}

function buildSafariMaskIconSvg() {
  const { canvasSize, squircle } = CANONICAL_ICON_SPEC;
  const inset = 44;
  const size = canvasSize - inset * 2;
  const geom = getFullCanvasMarkGeometry();
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvasSize} ${canvasSize}" fill="none">`,
    `  <rect x="${inset}" y="${inset}" width="${size}" height="${size}" rx="${squircle.rx - 12}" stroke="${BRAND_COLORS.pureBlack}" stroke-width="28" />`,
    buildMarkElements(geom, BRAND_COLORS.pureBlack),
    `</svg>`,
    ``,
  ].join("\n");
}

function extractTextOutlineData(text, weight, trackingEm) {
  const raw = execFileSync(
    "python3",
    [
      OUTLINE_WORDMARK_PY,
      REPO_ROOT,
      text,
      String(weight),
      String(trackingEm),
    ],
    { encoding: "utf8" },
  );
  return JSON.parse(raw);
}

function buildWordmarkSvg(colorHex, aceData) {
  const height = 64;
  const markSize = 64;
  const markGeom = deriveMarkGeometry(markSize);
  const fontSize = 40;
  const scale = fontSize / aceData.upem;
  const gapAfterMark = 16;
  const textX = markSize + gapAfterMark;
  const capMidFromBaseline = (aceData.capHeight / 2) * scale;
  const baselineY =
    Math.round((height / 2 + capMidFromBaseline + 2.5) * 100) / 100;
  const textAdvancePx = aceData.bounds.maxX * scale;
  const width = Math.ceil(textX + textAdvancePx + 8);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none" role="img" aria-label="ACE">`,
    buildMarkElements(markGeom, colorHex),
    `  <g transform="translate(${textX}, ${baselineY}) scale(${scale.toFixed(6)})" fill="${colorHex}">`,
    `    <path d="${aceData.pathD}" />`,
    `  </g>`,
    `</svg>`,
    ``,
  ].join("\n");
}

function buildExpandedLockupSvg(colorHex, aceData, subtitleData) {
  const height = 76;
  const markSize = 72;
  const markY = 2;
  const markGeom = deriveMarkGeometry(markSize);
  const gapAfterMark = 18;
  const textX = markSize + gapAfterMark;

  const aceFontSize = 36;
  const aceScale = aceFontSize / aceData.upem;
  const aceBaselineY = 39;

  const subFontSize = 13.5;
  const subScale = subFontSize / subtitleData.upem;
  const subBaselineY = 60;

  const aceWidth = aceData.bounds.maxX * aceScale;
  const subWidth = subtitleData.bounds.maxX * subScale;
  const width = Math.ceil(textX + Math.max(aceWidth, subWidth) + 10);

  const shiftStrut = (seg) =>
    `    <line x1="${seg.x1}" y1="${seg.y1 + markY}" x2="${seg.x2}" y2="${seg.y2 + markY}" stroke="${colorHex}" stroke-width="${markGeom.strutStrokeWidth}" stroke-linecap="round" />`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none" role="img" aria-label="ACE — Adaptive Campus Ecosystem">`,
    `  <g>`,
    ...markGeom.struts.map(shiftStrut),
    `    <circle cx="${markGeom.top.x}" cy="${markGeom.top.y + markY}" r="${markGeom.apexRingRadius}" stroke="${colorHex}" stroke-width="${markGeom.apexStrokeWidth}" fill="none" />`,
    `    <circle cx="${markGeom.bottomLeft.x}" cy="${markGeom.bottomLeft.y + markY}" r="${markGeom.baseNodeRadius}" fill="${colorHex}" />`,
    `    <circle cx="${markGeom.bottomRight.x}" cy="${markGeom.bottomRight.y + markY}" r="${markGeom.baseNodeRadius}" fill="${colorHex}" />`,
    `  </g>`,
    `  <g transform="translate(${textX}, ${aceBaselineY}) scale(${aceScale.toFixed(6)})" fill="${colorHex}">`,
    `    <path d="${aceData.pathD}" />`,
    `  </g>`,
    `  <g transform="translate(${textX}, ${subBaselineY}) scale(${subScale.toFixed(6)})" fill="${colorHex}" fill-opacity="0.72">`,
    `    <path d="${subtitleData.pathD}" />`,
    `  </g>`,
    `</svg>`,
    ``,
  ].join("\n");
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve());
      this.ws.addEventListener("error", (err) => reject(err));
    });
    this.ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }

  async call(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    this.ws.close();
  }
}

function buildIco(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(16 * count);
  let offset = 6 + dir.length;

  entries.forEach((entry, idx) => {
    const pos = idx * 16;
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, pos);
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, pos + 1);
    dir.writeUInt8(0, pos + 2);
    dir.writeUInt8(0, pos + 3);
    dir.writeUInt16LE(1, pos + 4);
    dir.writeUInt16LE(32, pos + 6);
    dir.writeUInt32LE(entry.png.length, pos + 8);
    dir.writeUInt32LE(offset, pos + 12);
    offset += entry.png.length;
  });

  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

function buildContactSheetHtml({
  primarySvg,
  maskableSvg,
  whiteMarkSvg,
  blackMarkSvg,
  whiteWordmarkSvg,
  blackWordmarkSvg,
  whiteLockupSvg,
  blackLockupSvg,
  maskIconSvg,
  png16B64,
  png32B64,
  png48B64,
  apple180B64,
  png192B64,
  maskable512B64,
}) {
  const safeRadiusPct = (
    ((CANONICAL_ICON_SPEC.maskableSafeRadius * 2) /
      CANONICAL_ICON_SPEC.canvasSize) *
    100
  ).toFixed(1);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1240px;
    background: #F5F6F8;
    color: #111111;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    padding: 36px;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    padding-bottom: 20px;
    border-bottom: 1px solid #E5E7EB;
    margin-bottom: 24px;
  }
  .header h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  .header p { font-size: 12px; color: #6B7280; font-family: monospace; }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 18px;
  }
  .card {
    background: #FFFFFF;
    border: 1px solid #E5E7EB;
    border-radius: 20px;
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .card.span-3 { grid-column: span 3; }
  .label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #6B7280; }
  .meta { font-size: 11px; color: #6B7280; font-family: monospace; }
  .stage {
    border-radius: 14px;
    min-height: 120px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 18px;
    position: relative;
  }
  .stage.light { background: #FFFFFF; border: 1px solid #E5E7EB; }
  .stage.dark { background: #0B0B0B; border: 1px solid #262626; }
  .stage.checker {
    background-image:
      linear-gradient(45deg, #F3F4F6 25%, transparent 25%),
      linear-gradient(-45deg, #F3F4F6 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, #F3F4F6 75%),
      linear-gradient(-45deg, transparent 75%, #F3F4F6 75%);
    background-size: 16px 16px;
    background-position: 0 0, 0 8px, 8px -8px, -8px 0;
    background-color: #FFFFFF;
    border: 1px solid #E5E7EB;
  }
  .row { display: flex; align-items: center; gap: 22px; flex-wrap: wrap; }
  .favicon-box {
    display: flex; flex-direction: column; align-items: center; gap: 6px;
    font-size: 10px; font-family: monospace; color: #6B7280;
  }
  .zoom-pixel { image-rendering: pixelated; border: 1px solid #E5E7EB; border-radius: 4px; background: #FFFFFF; padding: 4px; }
  .safe-zone-wrap {
    position: relative;
    width: 112px;
    height: 112px;
    overflow: hidden;
    border-radius: 14px;
    border: 1px solid #262626;
  }
  .safe-zone-wrap img { width: 100%; height: 100%; display: block; }
  .safe-circle {
    position: absolute;
    top: 50%;
    left: 50%;
    width: ${safeRadiusPct}%;
    height: ${safeRadiusPct}%;
    transform: translate(-50%, -50%);
    border-radius: 9999px;
    border: 1.5px dashed rgba(255,255,255,0.55);
    pointer-events: none;
  }
  .apple-mask {
    width: 96px;
    height: 96px;
    border-radius: 22px;
    overflow: hidden;
    box-shadow: 0 4px 16px rgba(0,0,0,0.16);
  }
  .apple-mask img { width: 100%; height: 100%; display: block; }
  .wordmark-wrap svg { height: 44px; width: auto; display: block; }
  .lockup-wrap svg { height: 52px; width: auto; display: block; }
  .primary-icon svg { width: 108px; height: 108px; display: block; }
  .mark-preview svg { width: 56px; height: 56px; display: block; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>ACE (Adaptive Campus Ecosystem) — Brand Asset Package</h1>
      <p>Keystone Apex Triad · 512x512 Canonical Geometry · #0B0B0B / #FFFFFF / #000000 / #262626 · Zalando Sans Expanded</p>
    </div>
    <p>Deterministic output from scripts/generate-brand-assets.mjs</p>
  </div>

  <div class="grid">
    <div class="card">
      <div class="label">Primary Application Icon</div>
      <div class="stage checker primary-icon">${primarySvg}</div>
      <div class="meta">ace-logo.svg · 512x512 squircle</div>
    </div>

    <div class="card">
      <div class="label">White Mark (Dark Surface)</div>
      <div class="stage dark mark-preview">${whiteMarkSvg}</div>
      <div class="meta">ace-mark-white.svg · #FFFFFF</div>
    </div>

    <div class="card">
      <div class="label">Black Mark (Light Surface)</div>
      <div class="stage light mark-preview">${blackMarkSvg}</div>
      <div class="meta">ace-mark-black.svg · #000000</div>
    </div>

    <div class="card span-3">
      <div class="label">Horizontal Wordmarks &amp; Expanded Lockups (Outlined Zalando Sans Expanded)</div>
      <div class="row" style="width:100%;">
        <div class="stage dark wordmark-wrap" style="flex:1; min-height:88px;">${whiteWordmarkSvg}</div>
        <div class="stage light wordmark-wrap" style="flex:1; min-height:88px;">${blackWordmarkSvg}</div>
      </div>
      <div class="row" style="width:100%; margin-top:4px;">
        <div class="stage dark lockup-wrap" style="flex:1; min-height:96px;">${whiteLockupSvg}</div>
        <div class="stage light lockup-wrap" style="flex:1; min-height:96px;">${blackLockupSvg}</div>
      </div>
      <div class="meta">ace-wordmark-{white,black}.svg · ace-lockup-{white,black}.svg</div>
    </div>

    <div class="card">
      <div class="label">PWA Standard &amp; Maskable (80% Safe Zone)</div>
      <div class="stage checker">
        <div class="row">
          <div class="favicon-box">
            <img src="data:image/png;base64,${png192B64}" width="84" height="84" alt="PWA 192" />
            <span>192x192 std</span>
          </div>
          <div class="favicon-box">
            <div class="safe-zone-wrap">
              <img src="data:image/png;base64,${maskable512B64}" width="112" height="112" alt="Maskable 512" />
              <div class="safe-circle"></div>
            </div>
            <span>512x512 maskable</span>
          </div>
        </div>
      </div>
      <div class="meta">ace-logo-maskable.svg · ${maskableSvg.length}B source</div>
    </div>

    <div class="card">
      <div class="label">Apple Touch &amp; Safari Pinned Tab</div>
      <div class="stage checker">
        <div class="row">
          <div class="favicon-box">
            <div class="apple-mask">
              <img src="data:image/png;base64,${apple180B64}" width="96" height="96" alt="Apple touch 180" />
            </div>
            <span>apple-icon.png (180x180)</span>
          </div>
          <div class="favicon-box">
            <div style="width:76px;height:76px;padding:8px;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:12px;">
              ${maskIconSvg.replace("<svg ", '<svg width="60" height="60" ')}
            </div>
            <span>ace-mask-icon.svg</span>
          </div>
        </div>
      </div>
      <div class="meta">Full-bleed Apple icon + monochrome mask silhouette</div>
    </div>

    <div class="card">
      <div class="label">Browser Favicons (Actual &amp; 4x Zoom)</div>
      <div class="stage light">
        <div class="row">
          <div class="favicon-box">
            <img src="data:image/png;base64,${png16B64}" width="16" height="16" alt="16px" />
            <span>16px</span>
          </div>
          <div class="favicon-box">
            <img class="zoom-pixel" src="data:image/png;base64,${png16B64}" width="64" height="64" alt="16px 4x" />
            <span>16px (4x)</span>
          </div>
          <div class="favicon-box">
            <img src="data:image/png;base64,${png32B64}" width="32" height="32" alt="32px" />
            <span>32px</span>
          </div>
          <div class="favicon-box">
            <img src="data:image/png;base64,${png48B64}" width="48" height="48" alt="48px" />
            <span>48px</span>
          </div>
        </div>
      </div>
      <div class="meta">favicon.ico (16/32/48) · small-size stroke boost at 16px</div>
    </div>
  </div>
</body>
</html>`;
}

async function main() {
  fs.mkdirSync(PUBLIC_ASSETS_DIR, { recursive: true });
  fs.mkdirSync(APP_DIR, { recursive: true });
  fs.mkdirSync(DOCS_ASSETS_DIR, { recursive: true });

  const aceOutline = extractTextOutlineData("ACE", 700, 0.02);
  const subtitleOutline = extractTextOutlineData(
    "Adaptive Campus Ecosystem",
    500,
    0.01,
  );

  const primarySvg = buildPrimaryIconSvg({ ariaLabel: "ACE logo" });
  const browserIconSvg = buildPrimaryIconSvg({ ariaLabel: "ACE" });
  // Small-size 16x16 favicon tuning reinforces stroke weights slightly while
  // keeping equilateral vertices & apex ring aperture crisp on 16px pixel grids.
  const favicon16Svg = buildPrimaryIconSvg({
    ariaLabel: "ACE favicon 16",
    geometryOverrides: {
      apexRingRadius: 24,
      apexStrokeWidth: 18,
      baseNodeRadius: 28,
      strutStrokeWidth: 25,
      standoffGap: 11,
    },
  });
  const maskableSvg = buildMaskableIconSvg();
  const themeMarkSvg = buildStandaloneMarkSvg("currentColor", "ACE mark");
  const whiteMarkSvg = buildStandaloneMarkSvg(
    BRAND_COLORS.pureWhite,
    "ACE mark white",
  );
  const blackMarkSvg = buildStandaloneMarkSvg(
    BRAND_COLORS.pureBlack,
    "ACE mark black",
  );
  const whiteWordmarkSvg = buildWordmarkSvg(BRAND_COLORS.pureWhite, aceOutline);
  const blackWordmarkSvg = buildWordmarkSvg(BRAND_COLORS.pureBlack, aceOutline);
  const whiteLockupSvg = buildExpandedLockupSvg(
    BRAND_COLORS.pureWhite,
    aceOutline,
    subtitleOutline,
  );
  const blackLockupSvg = buildExpandedLockupSvg(
    BRAND_COLORS.pureBlack,
    aceOutline,
    subtitleOutline,
  );
  const maskIconSvg = buildSafariMaskIconSvg();

  // Write canonical ACE SVG outputs
  fs.writeFileSync(path.join(PUBLIC_ASSETS_DIR, "ace-logo.svg"), primarySvg);
  fs.writeFileSync(
    path.join(PUBLIC_ASSETS_DIR, "ace-logo-maskable.svg"),
    maskableSvg,
  );
  fs.writeFileSync(path.join(PUBLIC_ASSETS_DIR, "ace-mark.svg"), themeMarkSvg);
  fs.writeFileSync(
    path.join(PUBLIC_ASSETS_DIR, "ace-mark-white.svg"),
    whiteMarkSvg,
  );
  fs.writeFileSync(
    path.join(PUBLIC_ASSETS_DIR, "ace-mark-black.svg"),
    blackMarkSvg,
  );
  fs.writeFileSync(
    path.join(PUBLIC_ASSETS_DIR, "ace-wordmark-white.svg"),
    whiteWordmarkSvg,
  );
  fs.writeFileSync(
    path.join(PUBLIC_ASSETS_DIR, "ace-wordmark-black.svg"),
    blackWordmarkSvg,
  );
  fs.writeFileSync(
    path.join(PUBLIC_ASSETS_DIR, "ace-lockup-white.svg"),
    whiteLockupSvg,
  );
  fs.writeFileSync(
    path.join(PUBLIC_ASSETS_DIR, "ace-lockup-black.svg"),
    blackLockupSvg,
  );
  fs.writeFileSync(
    path.join(PUBLIC_ASSETS_DIR, "ace-mask-icon.svg"),
    maskIconSvg,
  );
  fs.writeFileSync(path.join(APP_DIR, "icon.svg"), browserIconSvg);

  const chromeProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-brand-"));
  let chromeProc = null;
  let cdp = null;

  try {
    chromeProc = spawn(
      "/usr/bin/google-chrome",
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${chromeProfileDir}`,
        "--window-size=512,512",
        "about:blank",
      ],
      { stdio: "ignore" },
    );

    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const targets = await (
      await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)
    ).json();
    const pageTarget = targets.find((t) => t.type === "page") ?? targets[0];
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.call("Page.enable");
    await cdp.call("Emulation.setDefaultBackgroundColorOverride", {
      color: { r: 0, g: 0, b: 0, a: 0 },
    });

    const renderSvgPng = async (svgText, width, height = width) => {
      await cdp.call("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const html = `<!DOCTYPE html><html><head><style>html,body{margin:0;padding:0;width:${width}px;height:${height}px;overflow:hidden;background:transparent;}svg{display:block;width:100%;height:100%;}</style></head><body>${svgText}</body></html>`;
      await cdp.call("Page.navigate", {
        url: `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
      });
      await sleep(120);
      const { data } = await cdp.call("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
      });
      return Buffer.from(data, "base64");
    };

    const png16 = await renderSvgPng(favicon16Svg, 16);
    const png32 = await renderSvgPng(primarySvg, 32);
    const png48 = await renderSvgPng(primarySvg, 48);
    const png192 = await renderSvgPng(primarySvg, 192);
    const png512 = await renderSvgPng(primarySvg, 512);
    const pngMaskable192 = await renderSvgPng(maskableSvg, 192);
    const pngMaskable512 = await renderSvgPng(maskableSvg, 512);
    const pngApple180 = await renderSvgPng(maskableSvg, 180);
    const pngMarkWhite512 = await renderSvgPng(whiteMarkSvg, 512);
    const pngMarkBlack512 = await renderSvgPng(blackMarkSvg, 512);

    fs.writeFileSync(
      path.join(APP_DIR, "favicon.ico"),
      buildIco([
        { size: 16, png: png16 },
        { size: 32, png: png32 },
        { size: 48, png: png48 },
      ]),
    );
    fs.writeFileSync(path.join(APP_DIR, "apple-icon.png"), pngApple180);
    fs.writeFileSync(path.join(PUBLIC_ASSETS_DIR, "ace-logo-192.png"), png192);
    fs.writeFileSync(path.join(PUBLIC_ASSETS_DIR, "ace-logo-512.png"), png512);
    fs.writeFileSync(
      path.join(PUBLIC_ASSETS_DIR, "ace-logo-maskable-192.png"),
      pngMaskable192,
    );
    fs.writeFileSync(
      path.join(PUBLIC_ASSETS_DIR, "ace-logo-maskable-512.png"),
      pngMaskable512,
    );
    fs.writeFileSync(
      path.join(PUBLIC_ASSETS_DIR, "ace-mark-white-512.png"),
      pngMarkWhite512,
    );
    fs.writeFileSync(
      path.join(PUBLIC_ASSETS_DIR, "ace-mark-black-512.png"),
      pngMarkBlack512,
    );

    // Render static contact sheet preview PNG in docs/assets/
    const contactHtml = buildContactSheetHtml({
      primarySvg,
      maskableSvg,
      whiteMarkSvg,
      blackMarkSvg,
      whiteWordmarkSvg,
      blackWordmarkSvg,
      whiteLockupSvg,
      blackLockupSvg,
      maskIconSvg,
      png16B64: png16.toString("base64"),
      png32B64: png32.toString("base64"),
      png48B64: png48.toString("base64"),
      apple180B64: pngApple180.toString("base64"),
      png192B64: png192.toString("base64"),
      maskable512B64: pngMaskable512.toString("base64"),
    });
    await cdp.call("Emulation.setDefaultBackgroundColorOverride", {
      color: { r: 245, g: 246, b: 248, a: 1 },
    });
    await cdp.call("Emulation.setDeviceMetricsOverride", {
      width: 1240,
      height: 860,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await cdp.call("Page.navigate", {
      url: `data:text/html;charset=utf-8,${encodeURIComponent(contactHtml)}`,
    });
    await sleep(220);
    const { data: previewB64 } = await cdp.call("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
    });
    fs.writeFileSync(
      path.join(DOCS_ASSETS_DIR, "brand-asset-preview.png"),
      Buffer.from(previewB64, "base64"),
    );

    console.log("BRAND_ASSETS_GENERATED_OK");
  } finally {
    cdp?.close();
    if (chromeProc) {
      chromeProc.kill("SIGTERM");
      await Promise.race([
        new Promise((resolve) => chromeProc.once("exit", resolve)),
        sleep(1500),
      ]);
    }
    fs.rmSync(chromeProfileDir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
}

void main();
