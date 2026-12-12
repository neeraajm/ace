# Design System

This specification documents the visual tokens, typography, geometry, theme behavior, and motion rules implemented in **ACE (Adaptive Campus Ecosystem)** (`apps/web/src/app/globals.css`, `apps/web/src/components/`).

---

## 1. Typography

- **Primary Typeface:** `Zalando Sans Expanded` loaded via `next/font/google` in [`apps/web/src/app/layout.tsx`](../../apps/web/src/app/layout.tsx) (`--font-zalando-sans-expanded`, `adjustFontFallback: false`) and bound across `--font-sans`, `--font-display`, and `--font-mono`.
- **Type Scale (`apps/web/src/app/globals.css`):** Expanded glyphs are given slightly taller sizes and generous line heights to avoid vertical crowding:

| Token | Font Size | Line Height |
|---|---|---|
| `--text-xs` | `0.8125rem` | `1.6` |
| `--text-sm` | `0.9375rem` | `1.625` |
| `--text-base` | `1.0625rem` | `1.65` |
| `--text-lg` | `1.25rem` | `1.55` |
| `--text-xl` | `1.375rem` | `1.45` |
| `--text-2xl` | `1.625rem` | `1.38` |
| `--text-4xl` | `2.375rem` | `1.28` |

Numeric counters, roll numbers (`01`, `301_01`), and percentages use `tabular-nums` (`font-variant-numeric: tabular-nums`) so numbers align without layout jitter during updates.

---

## 2. Color Tokens & Themes

ACE supports **Light**, **Dark**, and **System** themes (`ThemeProvider.tsx`, `.dark` class selector in CSS, pre-hydration inline theme script in `layout.tsx` avoiding FOUC).

### Monochrome Surfaces & Text

| CSS Token / Role | Light Mode | Dark Mode |
|---|---|---|
| `--bg-page` (Canvas) | `#FFFFFF` | `#000000` |
| `--bg-surface` (Cards / Secondary panels) | `#F5F6F8` | `#111111` |
| `--bg-elevated` (Nested inputs / Active cards) | `#FFFFFF` | `#1F1F1F` |
| `--border-subtle` | `#E5E7EB` | `#1F1F1F` / `#262626` |
| `--text-primary` | `#111111` | `#FFFFFF` |
| `--text-muted` | `#6B7280` | `#9CA3AF` |
| `--cta-bg` / `--cta-fg` | `#111111` on `#FFFFFF` | `#FFFFFF` on `#111111` |

Brand obsidian surface token for static app icon frames (`BRAND_COLORS.obsidian`): `#0B0B0B` with `#262626` frame border.

### Semantic Attendance Colors

Semantic colors are reserved strictly for status communication, never for decorative brand marks or ACE wordmarks:

| Meaning | Base Token | Light UI Text / Fill | Dark UI Text |
|---|---|---|---|
| **Present / Above target / Live** | `--accent-present` (`#16A34A`) | `#15803D` text, `#16A34A`/12% fill | `#4ADE80` |
| **Absent / Below target / Error** | `--accent-absent` (`#EF4444`) | `#B91C1C` text, `#EF4444`/12% fill (solid `#EF4444` absent grid tile) | `#F87171` |
| **Late / Excused / Partial / Pending** | `--accent-pending` (`#F59E0B`) | `#B45309` text, `#F59E0B`/15% fill | `#FBBF24` |
| **Holiday / Info / Upcoming** | `--accent-info` (`#3B82F6`) | `#1D4ED8` text, `#3B82F6`/12% fill | `#60A5FA` |

---

## 3. Geometry, Spacing & Components

- **Squircles & Containers:**
  - Action buttons / small icon tiles / initials header avatar: `rounded-xl` (`12px`) to `rounded-2xl` (`16px`), compact calendar legend swatches `rounded-[3px]`.
  - Cards and modals: `rounded-2xl` (`16px`) / `rounded-3xl` (`24px`) with hairline `1px` borders.
  - Pills, filters, search toggles, and CTAs: `rounded-full`.
- **Information Density:** High functional density with minimal nested card chrome; expandable progressive disclosure panels (`aria-expanded`, rotating `180°` chevron) keep default views scannable while exposing secondary metadata on click.
- **Reusable Core Primitives (`src/components/`):**
  - `brand/BrandMark.tsx` (`AceLogo` Keystone Apex Triad SVG + `BrandMark` squircle tile)
  - `brand/InitialsAvatar.tsx` (squircle initials badge inverting light/dark monochrome polarity)
  - `ui/StatusPill.tsx` (status badge + Lucide icon pairs so color is never the sole status indicator)
  - `layout/AppShell.tsx` (handles `default`, `sidebar`, and `student` shells including sticky headers and mobile bottom navigation)

---

## 4. Navigation & Responsive Breakpoints

- **Teacher Roll Call Grid:** `grid-cols-6` (`gap-1.5`) on mobile `< 640px`, stepping up cleanly through `sm:grid-cols-8`, `md:grid-cols-9`, and `lg:grid-cols-12`.
- **Class Teacher Hub:** Persistent `w-64` dark sidebar (`lg:block`) with slide-over drawer `< 1024px` (`lg`).
- **Student Portal:** Bottom navigation (`grid-cols-4`, safe-area inset aware `pb-[max(0.375rem,env(safe-area-inset-bottom))]`) on mobile (`< 640px`), switching cleanly to pill tab buttons on `sm:` (`>= 640px`).

---

## 5. Motion & Animation

- **Directional Calendar Motion (`globals.css` + `MotionBlurDefs.tsx`):** Month switching uses `200ms cubic-bezier(0.22, 1, 0.36, 1)` directional animations (`animate-cal-forward` / `animate-cal-backward`) paired with horizontal directional blur SVG filter defs (`#ace-blur-x-fwd` / `#ace-blur-x-bwd`), and the calendar year wheel uses directional vertical motion easing (`#ace-year-blur-*`).
- **Theme Switching:** Briefly applies `html.theme-transitioning` (`200ms` color transitions) on interactive theme changes.
- **Reduced Motion:** `@media (prefers-reduced-motion: reduce)` explicitly disables calendar and theme transition animations (`animation: none`, `transition-duration: 0ms !important`).
