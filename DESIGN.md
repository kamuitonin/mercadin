# Mercadin Design System (`DESIGN.md`)

A disciplined, editorial, local-first POS design contract tailored for neighborhood grocery stores. Built for speed, legibility, and tactile clarity on tablets and desktops.

---

## 1. Brand Identity & Logo

The Mercadin mark pairs a **neighborhood storefront roof/awning**, an **architectural M**, and **dual stacked inventory bars** — blending the warmth of a corner market (*vendinha de bairro*) with the precision of modern local-first inventory software.

### Geometry & Construction
- **Symbol Canvas:** `viewBox="0 0 256 256"`, exact 0° / 45° / 90° geometry using pure filled `<path>` and `<rect>` elements. Zero `<text>`, zero filters, zero gradients, zero strokes.
  - **Awning / Roof:** `M48 16 H208 L240 48 V64 H16 V48 Z` (`#0F766E` light / `#2DA894` dark)
  - **Architectural M:** `M32 80 H72 L128 136 L184 80 H224 V236 H192 V112 L128 176 L64 112 V236 H32 Z` (`#161614` light / `#F6F5F1` dark)
  - **Stock Bars:** two stacked rectangles at `x="80" width="96" height="18"` (`y="190"` teal + `y="218"` amber `#B45309` light / `#F59E0B` dark)
- **Wordmark (`mercadin`):** Custom geometric lowercase paths (`viewBox="0 0 600 120"`), featuring:
  - **`e` (Smart Shelf):** 3 floating horizontal bars (Ink / Teal / Ink) reading as both the letter `e` and stocked shelves.
  - **`i` (Amber Pixel):** Crisp square unit dot in Warm Amber (`#B45309` light / `#F59E0B` dark).

### Asset Inventory

| File | Usage | Colors |
| --- | --- | --- |
| [`assets/brand/mercadin-symbol-light.svg`](assets/brand/mercadin-symbol-light.svg) | Symbol on light / Warm Paper backgrounds | `#161614`, `#0F766E`, `#B45309` |
| [`assets/brand/mercadin-symbol-dark.svg`](assets/brand/mercadin-symbol-dark.svg) | Symbol on dark / Charcoal backgrounds | `#F6F5F1`, `#2DA894`, `#F59E0B` |
| [`assets/brand/mercadin-symbol-mono.svg`](assets/brand/mercadin-symbol-mono.svg) | Monochrome UI usage (`currentColor`) | `currentColor` |
| [`assets/brand/mercadin-icon-square.svg`](assets/brand/mercadin-icon-square.svg) | Square rounded app icon (`rx="48"`) | `#161614` tile, `#F6F5F1`, `#2DA894`, `#F59E0B` |
| [`assets/brand/mercadin-wordmark-light.svg`](assets/brand/mercadin-wordmark-light.svg) | Standalone wordmark on light surfaces | `#161614`, `#0F766E`, `#B45309` |
| [`assets/brand/mercadin-wordmark-dark.svg`](assets/brand/mercadin-wordmark-dark.svg) | Standalone wordmark on dark surfaces | `#F6F5F1`, `#2DA894`, `#F59E0B` |
| [`assets/brand/mercadin-lockup-light.svg`](assets/brand/mercadin-lockup-light.svg) | Horizontal lockup on light surfaces (`880×256`) | `#161614`, `#0F766E`, `#B45309` |
| [`assets/brand/mercadin-lockup-dark.svg`](assets/brand/mercadin-lockup-dark.svg) | Horizontal lockup on dark surfaces (`880×256`) | `#F6F5F1`, `#2DA894`, `#F59E0B` |
| [`assets/brand/mercadin-lockup-stacked-light.svg`](assets/brand/mercadin-lockup-stacked-light.svg) | Stacked vertical lockup on light surfaces (`640×420`) | `#161614`, `#0F766E`, `#B45309` |
| [`assets/brand/mercadin-lockup-stacked-dark.svg`](assets/brand/mercadin-lockup-stacked-dark.svg) | Stacked vertical lockup on dark surfaces (`640×420`) | `#F6F5F1`, `#2DA894`, `#F59E0B` |
| [`apps/pos/public/favicon.svg`](apps/pos/public/favicon.svg) | Primary browser SVG favicon | `#161614` tile, `#F6F5F1`, `#2DA894`, `#F59E0B` |
| [`apps/pos/public/favicon.ico`](apps/pos/public/favicon.ico) | Multi-size fallback favicon (16 / 32 / 48 px) | `#161614` tile, `#F6F5F1`, `#2DA894`, `#F59E0B` |
| [`apps/pos/public/apple-touch-icon.png`](apps/pos/public/apple-touch-icon.png) | iOS / Safari home-screen icon (`180×180`) | `#161614` tile, `#F6F5F1`, `#2DA894`, `#F59E0B` |
| [`apps/pos/public/icon-192.png`](apps/pos/public/icon-192.png) | Web App Manifest / Android icon (`192×192`) | `#161614` tile, `#F6F5F1`, `#2DA894`, `#F59E0B` |
| [`apps/pos/public/icon-512.png`](apps/pos/public/icon-512.png) | High-res Web App / PWA splash icon (`512×512`) | `#161614` tile, `#F6F5F1`, `#2DA894`, `#F59E0B` |

> In the POS sidebar (`apps/pos/src/App.tsx`), when a store has not uploaded a custom logo (`logoDataUrl`), the inline Mercadin symbol binds its roof and top stock bar to `rgb(var(--brand-400))` so it harmonizes with all 6 theme presets and custom hex colors.

### Clear Space, Minimum Size & Misuse
- **Clear space:** Maintain a minimum margin equal to **1× stem width** (`32/256 ≈ 12.5%` of the symbol height) on all four sides.
- **Minimum sizes:** `16 × 16 px` for the square icon / favicon; `24 × 24 px` for the bare symbol; `110 px` width for the horizontal lockup; `120 px` width for the stacked lockup.
- **Approved backgrounds:** Light assets on `#F6F5F1` or `#FFFFFF`; dark assets on `#161614`, `#121210`, or `#0D0D0B`; mono variant on high-contrast solid surfaces.
- **Misuse:** Never distort proportions, rotate the mark, add drop shadows/glows/gradients, place the light symbol on low-contrast mid-tones, or retype the wordmark in a different font.

---

## 2. Color System & Semantic Tokens

Source of truth: [`apps/pos/src/styles/tokens.css`](apps/pos/src/styles/tokens.css), exposed to Tailwind via [`apps/pos/tailwind.config.js`](apps/pos/tailwind.config.js).

### 60-30-10 Allocation (Default Light Mode — Warm Paper)

| Share | Role | Token | Value | Usage |
| --- | --- | --- | --- | --- |
| **60%** | Dominant Canvas | `--surface-canvas` | `#F6F5F1` (Warm Paper) | Main workspace background |
| **30%** | Structure & Surfaces | `--surface-sidebar` / `--surface-card` / `--border-hairline` | `#161614` / `#FFFFFF` / `#E5E3DC` | Sidebar, flat white surfaces, 1px hairlines |
| **10%** | Brand Accent | `--brand-50`..`--brand-900` (default Forest `#0F766E`) | RGB channels | Active nav indicator, CTAs, key figures |

### Optional Dark Mode (`Warm Charcoal`)

Activated via `data-theme="dark"` on `<html>` (or `data-theme="system"` to follow `prefers-color-scheme: dark`). Compatible with all 6 `brand-*` presets and custom hex colors without changing component code.

| Token | Light Mode | Dark Mode |
| --- | --- | --- |
| `--surface-canvas` | `#F6F5F1` | `#121210` |
| `--surface-card` | `#FFFFFF` | `#1A1A17` |
| `--surface-subtle` | `#EFECE6` | `#23231F` |
| `--surface-sidebar` | `#161614` | `#0D0D0B` |
| `--surface-toast` | `#161614` | `#262622` |
| `--text-primary` | `#181816` | `#F3F2EE` |
| `--text-secondary` | `#57534E` | `#B5B2A8` |
| `--text-muted` | `#6B665F` | `#8C897F` |
| `--border-hairline` | `#E5E3DC` | `#2C2C27` |
| `--border-strong` | `#D6D3C9` | `#3D3D36` |
| `--border-receipt` | `#D1CEC4` | `#3A3A34` |
| `--brand-accent` | `rgb(var(--brand-600))` | `rgb(var(--brand-600))` |
| `--brand-accent-soft` | `rgb(var(--brand-50))` | `rgb(var(--brand-400) / 0.14)` |
| `--brand-accent-text` | `rgb(var(--brand-700))` | `rgb(var(--brand-400))` |
| `--brand-accent-border` | `rgb(var(--brand-200))` | `rgb(var(--brand-400) / 0.30)` |

All 6 Admin theme presets (`emerald`, `blue`, `violet`, `amber`, `rose`, `slate`) and custom hex colors update `--brand-50`..`--brand-900` and `data-brand` on `<html>` at runtime (`apps/pos/src/lib/settings.tsx`).

> **Amber preset WCAG AA safeguard:** Because `#D97706` (`--brand-600`) only reaches `3.19:1` against `#FFFFFF`, `:root[data-brand="amber"]` automatically shifts `--brand-accent` to `--brand-700` (`#B45309`, `5.02:1`) and `--brand-accent-text` to `--brand-800` (`#92400E`, `7.09:1` on white).

---

## 3. WCAG AA Contrast Verification Matrix

Every ratio below was computed via WCAG 2.1 relative luminance (AA threshold: `>= 4.5:1` for normal text).

### Surfaces & Neutral Text

| Pair | Light Mode | Dark Mode | AA |
| --- | --- | --- | --- |
| `--text-primary` on `--surface-canvas` | `16.30:1` | `16.74:1` | Pass |
| `--text-primary` on `--surface-card` | `17.78:1` | `15.57:1` | Pass |
| `--text-secondary` on `--surface-canvas` | `6.99:1` | `8.84:1` | Pass |
| `--text-secondary` on `--surface-card` | `7.63:1` | `8.22:1` | Pass |
| `--text-muted` on `--surface-canvas` | `5.22:1` | `5.36:1` | Pass |
| `--text-muted` on `--surface-card` | `5.69:1` | `4.98:1` | Pass |
| `--text-inverse` on `#161614` sidebar | `16.61:1` | — | Pass |
| `--text-inverse-muted` on `#161614` sidebar | `7.18:1` | — | Pass |

### Semantic Status Tokens

| Status | Light (`fg` on tinted `bg`) | Dark (`fg` on `#1A1A17` card) | AA |
| --- | --- | --- | --- |
| Success | `5.21:1` (`#047857` / `#ECFDF5`) | `9.07:1` (`#34D399`) | Pass |
| Warning | `4.84:1` (`#B45309` / `#FFFBEB`) | `10.45:1` (`#FBBF24`) | Pass |
| Danger | `5.72:1` (`#BE123C` / `#FFF1F2`) | `6.48:1` (`#FB7185`) | Pass |
| Info | `5.57:1` (`#0369A1` / `#F0F9FF`) | `8.14:1` (`#38BDF8`) | Pass |

### Brand Presets (`brand-*`)

| Preset | `#FFFFFF` on `--brand-accent` | `--brand-accent-text` on `#FFFFFF` | `--brand-accent-text` on `#F6F5F1` | Dark `--brand-accent-text` on `#1A1A17` | Dark `--brand-accent-text` on `#121210` | AA |
| --- | --- | --- | --- | --- | --- | --- |
| `emerald` | `5.47:1` | `7.58:1` | `6.95:1` | `5.93:1` | `6.38:1` | Pass |
| `blue` | `5.17:1` | `6.70:1` | `6.14:1` | `6.86:1` | `7.38:1` | Pass |
| `violet` | `5.70:1` | `7.10:1` | `6.51:1` | `6.41:1` | `6.89:1` | Pass |
| `amber` | `5.02:1` (uses `700`) | `7.09:1` (uses `800`) | `6.50:1` (uses `800`) | `10.45:1` | `11.23:1` | Pass |
| `rose` | `4.70:1` | `6.29:1` | `5.76:1` | `6.48:1` | `6.97:1` | Pass |
| `slate` | `7.58:1` | `10.35:1` | `9.49:1` | `6.80:1` | `7.31:1` | Pass |

---

## 4. Typography & Numeric Hierarchy

- **UI & Headings (`--font-sans`):** `DM Sans` (`400`, `500`, `600`, `700`), tight tracking (`-0.025em`) on `h1`–`h3`.
- **Numeric / Operational Data (`--font-mono` + `.font-numeric`):** `JetBrains Mono` (`500`, `600`, `700`) with `font-variant-numeric: tabular-nums` mandatory for:
  - prices, subtotals, discounts, taxes, and cash change,
  - register balances and daily summaries,
  - stock quantities, weights (kg/g), EAN/SKU barcodes, and ledger timestamps.

| Role | Font | Size / Weight | Tracking |
| --- | --- | --- | --- |
| Page Title (`h1`) | `DM Sans` | `20px–24px` / `600–700` | `-0.025em` |
| Section Heading (`h2`/`h3`) | `DM Sans` | `15px–16px` / `600` | `-0.025em` |
| Body / Control Label | `DM Sans` | `13px–14px` / `400–500` | normal |
| Micro Label / Column Header | `DM Sans` | `10px–11px` / `600` uppercase | `+0.06em` |
| Hero Total / Register Balance | `JetBrains Mono` (`tabular-nums`) | `24px–32px` / `700` | `-0.02em` |
| Row Price / Qty / EAN | `JetBrains Mono` (`tabular-nums`) | `12px–14px` / `500–600` | normal |

---

## 5. Disciplined Geometry

- **Primary surfaces, cards, buttons, modals (`--radius-surface`):** `rounded-lg` (`8px`).
- **Inputs, badges, chips, segmented controls (`--radius-control`):** `rounded-md` (`6px`).
- **Tight inline toggles / swatches (`--radius-chip`):** `rounded` (`4px`).
- Avoid bubbly `rounded-2xl` containers and pill clutter on operational rows.

---

## 6. Anti-Slop Negative Constraints

1. **No card-inside-a-card nesting:** Separate internal regions with hairline dividers (`divide-y`, `border-b`, or dashed receipt rules) instead of nested gray boxes.
2. **No floating pastel KPI boxes with corner icon tiles:** Use unified horizontal ledger bands (`grid divide-x`) with quiet uppercase labels and crisp `font-mono` figures.
3. **No chunky neon active nav pills:** Active sidebar items use a quiet `bg-white/[0.08]` tint, crisp white text, and a `3px` left accent bar (`bg-brand-400`).
4. **No gradients, decorative glows, or heavy drop shadows:** Surfaces rely on value contrast and clean 1px hairlines.
5. **Docked register rail:** On desktop POS (`Caixa`), the cart docks full-height edge-to-edge on the right (`lg:w-[400px] border-l`) with a dashed receipt hairline (`border-dashed`) above the total.
6. **Toast placement:** Bottom-center (`fixed bottom-5 left-1/2 -translate-x-1/2`), dark charcoal (`--surface-toast`) with a subtle semantic status dot — never overlapping checkout or top controls.
