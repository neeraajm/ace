# ACE (Adaptive Campus Ecosystem) — Brand Assets & Usage Guide

![ACE Brand Asset Contact Sheet](../assets/brand-asset-preview.png)

---

## 1. Product Naming System

- **Primary Product Name:** **ACE**
- **Expanded Full Form:** **Adaptive Campus Ecosystem**

### Naming Usage Rules

- Use **ACE** in application UI headers, navigation bars, browser tab short labels, compact login/drawer headers, mobile PWA titles (`manifest` `short_name`), and standalone **ACE** horizontal wordmarks.
- Use **Adaptive Campus Ecosystem** alongside or beneath **ACE** in full documentation (`README.md`), About dialogs (`AboutAceDialog`), browser/PWA metadata (`manifest` `name`, HTML `<title>`), formal specifications, and expanded brand lockups (`ace-lockup-*.svg`).
- Keep functional domain words accurate: refer to the roll-call and attendance tracking feature set as "attendance", "roll call", or "attendance overview" rather than treating "Attendance" as the software product brand.

---

## 2. Remastered Logo Concept: Keystone Apex Triad

ACE preserves the core 3-node equilateral network silhouette while refining its proportions and negative space into the **Keystone Apex Triad**:

- **Apex Capstone Ring:** A hollow circular ring at the top vertex (`outer radius = 31`, `stroke = 16`, `void radius = 15`), symbolizing the adaptive coordinating core and subtle monogram alignment with "A" in ACE.
- **Solid Anchor Base:** Two equal solid circular nodes (`r = 25`) grounding the baseline corners.
- **Detached Precision Struts:** Three uniform straight struts (`strokeWidth = 22`, rounded line caps) connected cleanly with **`14px` edge-to-edge architectural standoff clearance** around every node terminal inside the `512 × 512` coordinate system.
- **Enclosure Surface:** Hosted inside an `#0B0B0B` obsidian rounded squircle with hairline `#262626` frame border for application icons, and rendered cleanly with `currentColor` inside light/dark UI surfaces.

---

## 3. Canonical Geometry

Single geometric source of truth: [`apps/web/src/lib/brand/logo-geometry.ts`](../../apps/web/src/lib/brand/logo-geometry.ts) (`CANONICAL_ICON_SPEC` & `deriveMarkGeometry`).

| Property | Canonical `512 × 512` Icon Value | Standalone `24 × 24` Projection (`frameSize = 324`) |
|---|---|---|
| Top vertex (Apex ring center) | `(256, 160)` | `(12, 4.741)` |
| Bottom-left vertex | `(141.685, 358)` | `(3.532, 19.407)` |
| Bottom-right vertex | `(370.315, 358)` | `(20.468, 19.407)` |
| Apex ring radius / stroke | `r = 23`, `stroke = 16` (outer `31`) | `r = 1.704`, `stroke = 1.185` |
| Base anchor node radius | `r = 25` | `r = 1.852` |
| Strut stroke width | `22` (`round` caps) | `1.63` |
| Edge-to-edge standoff clearance | `14` | `1.037` |
| Outer squircle frame | `x=16, y=16, 480×480, rx=116, stroke=6` | N/A |

- **16 × 16 Favicon Tuning:** At `16 × 16` inside `favicon.ico`, the generator applies subtle optical reinforcement (`apexRingRadius = 24`, `apexStrokeWidth = 18`, `baseNodeRadius = 28`, `strutStrokeWidth = 25`, `standoffGap = 11` in 512-unit space) so the open capstone ring and standoff gaps remain sharp against `16px` raster grids.

---

## 4. Typography & Monochrome Colour System

- **Brand Typeface:** **Zalando Sans Expanded** (`700` Bold for `ACE`, `500` Medium for `Adaptive Campus Ecosystem`). Exported wordmark and lockup SVGs contain pre-outlined vector `<path>` glyphs derived directly from the local `.woff2` variable font so rendering never depends on system-installed fonts.
- **Capitalization:** Always uppercase **`ACE`**, title case **`Adaptive Campus Ecosystem`**.

| Colour Token | Hex | Usage |
|---|---|---|
| Pure Black | `#000000` | Dark-theme canvas, black marks, black wordmarks & lockups |
| Obsidian | `#0B0B0B` | Primary app icon tile, maskable PWA canvas, Apple touch canvas |
| Border | `#262626` | Subtle squircle tile border |
| Pure White | `#FFFFFF` | Primary mark on obsidian, white marks, white wordmarks & lockups |

Semantic status colours (`#16A34A`, `#F59E0B`, `#EF4444`, `#3B82F6`) are strictly for UI attendance indicators—never apply them to the ACE logo.

---

## 5. Complete Asset Inventory

All static assets reside in [`apps/web/public/assets/`](../../apps/web/public/assets/); Next.js App Router metadata icon routes reside in [`apps/web/src/app/`](../../apps/web/src/app/).

| File | Format | Purpose |
|---|---|---|
| `apps/web/public/assets/ace-logo.svg` | SVG (`512×512`) | Primary squircle application icon |
| `apps/web/public/assets/ace-logo-maskable.svg` | SVG (`512×512`) | Opaque full-bleed vector source for maskable PWA icons |
| `apps/web/public/assets/ace-mark.svg` | SVG (`24×24`) | Theme-aware (`currentColor`) standalone mark |
| `apps/web/public/assets/ace-mark-white.svg` | SVG (`24×24`) | White standalone mark for dark surfaces |
| `apps/web/public/assets/ace-mark-black.svg` | SVG (`24×24`) | Black standalone mark for light surfaces |
| `apps/web/public/assets/ace-mark-white-512.png` | PNG (`512×512`) | Transparent high-res white mark |
| `apps/web/public/assets/ace-mark-black-512.png` | PNG (`512×512`) | Transparent high-res black mark |
| `apps/web/public/assets/ace-wordmark-white.svg` | SVG (vector paths) | Horizontal `Mark + ACE` white wordmark |
| `apps/web/public/assets/ace-wordmark-black.svg` | SVG (vector paths) | Horizontal `Mark + ACE` black wordmark |
| `apps/web/public/assets/ace-lockup-white.svg` | SVG (vector paths) | Expanded white lockup (`ACE` + `Adaptive Campus Ecosystem`) |
| `apps/web/public/assets/ace-lockup-black.svg` | SVG (vector paths) | Expanded black lockup (`ACE` + `Adaptive Campus Ecosystem`) |
| `apps/web/public/assets/ace-mask-icon.svg` | SVG (`512×512`) | Safari pinned-tab monochrome mask silhouette |
| `apps/web/public/assets/ace-logo-192.png` | PNG (`192×192`) | Standard PWA icon (`purpose: "any"`) |
| `apps/web/public/assets/ace-logo-512.png` | PNG (`512×512`) | Standard PWA icon (`purpose: "any"`) |
| `apps/web/public/assets/ace-logo-maskable-192.png` | PNG (`192×192`) | Maskable PWA icon (`purpose: "maskable"`) |
| `apps/web/public/assets/ace-logo-maskable-512.png` | PNG (`512×512`) | Maskable PWA icon (`purpose: "maskable"`) |
| `apps/web/src/app/icon.svg` | SVG (`512×512`) | Modern browser tab vector icon |
| `apps/web/src/app/favicon.ico` | ICO (`16`, `32`, `48`) | Multi-resolution fallback browser favicon |
| `apps/web/src/app/apple-icon.png` | PNG (`180×180`) | Opaque iOS home-screen touch icon |
| `docs/assets/brand-asset-preview.png` | PNG (2x sheet) | Visual verification contact sheet |

---

## 6. App Icon, Wordmark & PWA Safe-Zone Usage

- **In-App Components:** Navigation headers render [`AceLogo`](../../apps/web/src/components/brand/BrandMark.tsx) inline with `currentColor` (`#111111` light / `#FFFFFF` dark) so theme switching incurs zero extra asset requests. Framed badges (landing hero, login, Class Hub sidebar, About ACE dialog) use [`BrandMark`](../../apps/web/src/components/brand/BrandMark.tsx).
- **Maskable Safe Zone (`80%` Rule):** On `512 × 512`, OS adaptive masks guarantee full visibility within radius `204.8px` from `(256, 256)`. At `bottomLeft (141.685, 358)` + `baseNodeRadius (25)`, the farthest pixel of ACE's Keystone Apex Triad reaches **`178.21px`**, safely inside circular, squircle, and rounded-square OS masks. Both `ace-logo-maskable-*.png` and `apple-icon.png` omit rounded corner transparency and outer borders so operating systems mask cleanly.
- **Web Metadata & Manifest:** [`apps/web/src/app/layout.tsx`](../../apps/web/src/app/layout.tsx) declares `applicationName: "ACE"`, `title: "ACE — Adaptive Campus Ecosystem"`, and binds `ace-mask-icon.svg`; [`apps/web/src/app/manifest.ts`](../../apps/web/src/app/manifest.ts) separates standard (`purpose: "any"`) and `maskable` icon entries with `short_name: "ACE"` and `name: "Adaptive Campus Ecosystem"`.

---

## 7. Regenerating Brand Assets

Ensure `npm run build` has run at least once so Next.js has cached the `Zalando Sans Expanded` `.woff2` variable font under `apps/web/.next/`:

```bash
npm run brand:assets
```

This executes [`scripts/generate-brand-assets.mjs`](../../scripts/generate-brand-assets.mjs) and [`scripts/outline-wordmark.py`](../../scripts/outline-wordmark.py) to deterministically rebuild all SVGs, Chromium-rasterized PNGs, `favicon.ico`, and [`docs/assets/brand-asset-preview.png`](../assets/brand-asset-preview.png), which are validated by `tests/brand-assets.test.ts`.

---

## 8. Incorrect Usage (Do Not)

- Do not remove the nodes, convert the keystone apex ring into a closed circle, or close the `14px` standoff gaps.
- Do not rotate, stretch, skew, or unevenly scale individual axes of the triad.
- Do not add green/accent node colors, gradients, drop shadows, or blur glows.
- Do not place white marks/wordmarks on light backgrounds or black marks/wordmarks on dark backgrounds.
- Do not pass pre-rounded `ace-logo.svg` or `ace-logo-512.png` into `purpose: "maskable"` or Apple touch slots.
- Do not substitute another typeface in ACE wordmarks or lockups instead of **Zalando Sans Expanded**.
