# Mercadin Design System (`DESIGN.md`)

A disciplined, editorial, local-first POS design contract tailored for neighborhood grocery stores. Built for speed, legibility, and tactile clarity on tablets and desktops.

---

## 1. Palette — Warm 60-30-10

| Share | Role | Token / Hex | Usage |
| --- | --- | --- | --- |
| **60%** | Dominant Canvas | `#F6F5F1` (Warm Paper) | Main workspace background across all screens |
| **30%** | Structure & Surfaces | `#161614` (Deep Charcoal) / `#FFFFFF` / `#E5E3DC` (Hairline) | Left sidebar (`#161614`), flat white register/content surfaces (`#FFFFFF`), 1px architectural hairlines (`#E5E3DC` / `border-stone-200`) |
| **10%** | Accent | Dynamic `brand-*` RGB CSS variables (default deep forest `#0F766E` / `#047857`) | Active sidebar accent bar, primary action CTAs, key monetary figures |

All 6 Admin theme presets (`emerald`, `blue`, `violet`, `amber`, `rose`, `slate`) and custom hex colors update `--brand-50` through `--brand-900` dynamically at runtime.

---

## 2. Typography

- **UI & Headings**: `DM Sans` (`400`, `500`, `600`, `700`), tight tracking (`-0.025em`) on page titles and key headings.
- **Numeric / Data**: `JetBrains Mono` (`500`, `600`, `700`) with `tabular-nums` for all prices, cart totals, weights, EAN barcodes, stock quantities, and ledger timestamps.

---

## 3. Disciplined Geometry

- **Primary surfaces, cards, buttons, modals**: `rounded-lg` (`8px`).
- **Inputs, badges, chips, segmented controls**: `rounded-md` (`6px`).
- Avoid bubbly `rounded-2xl` containers and pill clutter on operational rows.

---

## 4. Anti-Slop Negative Constraints

1. **No card-inside-a-card nesting**: Separate internal regions with hairline dividers (`divide-y divide-stone-200`, `border-b border-stone-200`, or dashed receipt rules) instead of nested gray boxes.
2. **No floating pastel KPI boxes with corner icon tiles**: Use unified horizontal ledger bands (`grid divide-x divide-stone-200`) with quiet uppercase labels and crisp `font-mono` figures.
3. **No chunky neon active nav pills**: Active sidebar items use a quiet `bg-white/[0.08]` tint, crisp white text, and a `3px` left accent bar (`bg-brand-500`).
4. **No gradients, decorative glows, or heavy drop shadows**: Surfaces rely on contrast (`#F6F5F1` vs `#FFFFFF` vs `#161614`) and clean 1px hairlines.
5. **Docked register rail**: On desktop POS (`Caixa`), the cart docks full-height edge-to-edge on the right (`lg:w-[400px] border-l border-stone-200`) with a dashed receipt hairline (`border-dashed border-stone-300`) above the total.
6. **Toast placement**: Bottom-center (`fixed bottom-5 left-1/2 -translate-x-1/2`), dark charcoal (`bg-[#161614]`) with a subtle semantic status dot — never overlapping the checkout button or top controls.
