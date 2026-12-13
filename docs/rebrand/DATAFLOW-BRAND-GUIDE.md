# DataFlow Brand Guide

SheetSlicer → **DataFlow** · Tagline: **“Your data. Your workflow.”**

> Positioning: *DataFlow is a privacy-first data workspace that lets you import,
> connect, explore, transform and export data — entirely in your browser.*

This guide defines the DataFlow identity and accompanies the original SVG
assets in [`assets/`](assets/). It **evolves the existing “Precision Calm”
design language** found in `src/app.css` — no new hues were invented. Every
color below already exists in the app’s light/dark token sets; the brand
tile is a flat fill of the existing light-theme accent (`#2563eb`).

**Status:** brand assets + guide delivered, and integrated into the
application in the same sprint (favicon, header/hero tiles, titles, PWA
manifest, package name — see `IMPLEMENTATION-PLAN.md`). Storage keys were
deliberately *not* migrated; see `REBRAND-INVENTORY.md` §3.

**Contents**

1. Product identity & voice
2. Logo concept rationale
3. Variants, placement & sizing
4. Brand color tokens (exact hex)
5. Typography
6. Spacing & radii
7. Iconography (Lucide rules)
8. Accessibility & contrast
9. Do / Don’t
10. Wordmark usage
11. Asset inventory
12. Implementation next steps (not done here)

---

## 1. Product identity & voice

### 1.1 What DataFlow is

DataFlow is a privacy-first data workspace. The user imports data (CSV, TSV,
TXT, JSON, XML, ODS, XLSX…), connects and combines sources, explores and
cleans it, applies transformations, and exports polished files — **entirely
in the browser**. No account, no server round-trip for the data: files stay
on the user’s device (the current app already says this in its header:
*“Your files stay on your device”*).

### 1.2 Name & tagline

- **Name:** `DataFlow` — one word, capital D, capital F. Never `Dataflow`,
  `DATAFLOW`, `data-flow`, or `Data Flow` in the wordmark. (Lowercase
  `dataflow` is fine for file names, URLs, and code identifiers.)
- **Tagline:** “Your data. Your workflow.” Use it in titles, hero copy, and
  app-store/social lines. Do **not** set the tagline inside the lockup
  artwork; pair it as separate text when needed.
- The old tagline *“From raw data to polished spreadsheets”* describes the
  previous, spreadsheet-only scope. DataFlow is broader (import → connect →
  explore → transform → export), so retire the old line with the rebrand
  rather than carrying it into the new lockup context.

### 1.3 Voice

Precision Calm, in words as well as visuals: calm, plain, precise,
privacy-forward. Short declarative sentences. Concrete verbs. No hype, no
superlatives, no exclamation marks.

- **Use the five positioning verbs** when describing capability:
  *import · connect · explore · transform · export*.
- Privacy is the trust anchor — say it plainly and early
  (“Your files stay on your device”, “entirely in your browser”), the way
  the current home screen already does next to its shield icon.
- Prefer “you” + verb (“Drop a file to begin”) over feature nouns
  (“Seamless ingestion pipeline”).
- Numbers and states stay exact (row/column counts, saved/dirty/saving —
  the app already pairs every status with an icon **and** a text label;
  keep that pattern).

**Say / don’t say**

| Say | Don’t say |
| --- | --- |
| Your files stay on your device | Blazing-fast cloud sync (there is no cloud) |
| Import, connect, explore, transform, export | Ingest, ETL, synergize, leverage |
| Drop a file to get started | Supercharge your spreadsheets! |
| Saved · Saving… · Not saved yet | Done!! ✅ |

### 1.4 Brand essence in one line

Many messy sources in → calm, ordered, yours out. The mark (§2) draws
exactly that sentence.

---

## 2. Logo concept rationale

### 2.1 The symbol: streams → transform → ordered rows

The DataFlow symbol is read left to right, like the workflow and like the
wordmark:

1. **Three source nodes with streams (left).** Three filled nodes, each on
   its own flowing stroke, curve inward. They stand for the many formats
   and files you can bring in — no single source is privileged.
2. **Transform hub (centre-right).** The streams converge into one solid
   hub node: the moment data is connected, cleaned, and reshaped inside
   DataFlow. A solid disc — not an open ring — reads instantly at small
   sizes and keeps the silhouette calm.
3. **Two output nodes (right).** Flow leaves the hub along two short,
   gently diverging strokes, each ending in a single bold node — the
   explored, structured result, ready to export. Diverging arms replace
   the old bordered grid: order without the spreadsheet cliché.

Every stroke terminates **inside** its node, and nodes are bold enough to
survive simplification: remove detail and the story survives as
“converge → hub → flow out” (see the favicon, §3.3).

> **Integration note (2026-12-13):** the geometry above was refined during
> integration from the first exploration, whose open-ring + beaded-rails
> construction rendered plug-like at large sizes and illegible at 16 px
> (verified by raster inspection at 16/32/256 px). The adopted geometry
> is §2.3 below; the concept and tokens are unchanged.

### 2.2 Why not the old direction

- **No spreadsheet green, no table grid.** The outgoing favicon and header
  glyph (`Table2`) depict a ruled cell grid. That narrows the product to
  “Excel maker” and borrows the visual language of incumbent spreadsheet
  suites. DataFlow handles many formats and non-spreadsheet flows; the
  mark must not promise a spreadsheet.
- **No generic “share/nodes” clipart.** A plain triangle of dots reads as
  social sharing. Directional flow (many → one → ordered many) is the
  differentiator.
- **No gradients, no mascots, no letterform-in-a-box gimmicks.**
  Precision Calm is flat, quiet surfaces with one confident accent. The
  app tile is a flat fill of the existing accent token (§4.4); the symbol
  itself is always flat.

### 2.3 Construction (48-unit grid)

All primary artwork is authored on a **48 × 48 grid** so it scales cleanly
to the 24-unit grid used by Lucide icons:

| Parameter | Value | Equivalent @24 grid |
| --- | --- | --- |
| Stroke weight | 3.2 units | 1.6 |
| Source/output node diameter | 6.8 units (r 3.4) | 3.4 |
| Transform hub | solid disc r 4.8 | r 2.4 |
| Caps & joins | round, everywhere | — |
| Output arms | diverge to (41, 12.5) / (41, 35.5) | — |
| Source nodes | (7, 10), (7, 24), (7, 38) | — |
| Output nodes | (41, 12.5), (41, 35.5) | — |
| Transform hub centre | (28.5, 24) | (14.25, 12) |

- Stroke weight 1.7 @24 deliberately matches the app’s large-display icon
  optical weight (hero glyph 1.8, feature glyphs 1.7 — §7), so the brand
  mark and UI icons look like one family at header/hero sizes.
- Lines always terminate **inside** their node/ring, so no loose round
  caps are ever visible as stray bumps; the silhouette stays clean at
  small sizes.
- The mark is horizontally proportioned (wider than tall). That is
  intentional: it mirrors reading direction and sits naturally beside the
  wordmark in the lockup.

---

## 3. Variants, placement & sizing

### 3.1 Variant map

| Variant | Asset | Use when |
| --- | --- | --- |
| Primary symbol (standalone) | `dataflow-mark.svg` | In-app theming via `currentColor`; single-colour contexts; header/hero tile glyph |
| Colour symbol (tile) | `dataflow-mark-color.svg` | Any background; avatars, social, docs headers |
| Compact / small-size | `dataflow-favicon.svg` | Below 24 px, esp. 16 × 16 browser tabs |
| App icon | `dataflow-app-icon.svg` | OS/app-store icon (512), install surfaces |
| Lockup (light bg) | `dataflow-lockup-light.svg` | Light pages/documents: tile + wordmark |
| Lockup (dark bg) | `dataflow-lockup-dark.svg` | Dark pages/documents: tile + wordmark |

### 3.2 Primary symbol — `dataflow-mark.svg`

- Transparent background. All strokes/nodes use `currentColor`, so it
  themes with CSS `color` (e.g. `#2563eb` on light surfaces, `#3b82f6` on
  dark surfaces, white `#ffffff` inside an accent tile — the direct
  replacement for the current white `Table2` glyph in the header tile).
- **Minimum size: 24 px** digital (print: 8 mm). Below 24 px use the
  favicon variant.
- Never redraw, re-space, or substitute a similar Lucide icon
  (`waypoints`, `share-2`, `git-fork`, `workflow`…). Use the supplied
  paths. In code, inline the same path data or reference the asset —
  do not hand-copy a lookalike.

### 3.3 Compact / favicon — `dataflow-favicon.svg`

Simplified for 16 × 16: two inflow streams (instead of three) converge on
a **solid** transform hub, then fork to two output nodes. Flat `#2563eb`
tile at rx 7 (keeps the outgoing favicon’s tile proportion), white mark,
no gradient — gradients muddy at tab size.

- Designed for **16 × 16 and 32 × 32**. At 32 px it also works as a
  compact avatar; at ≥ 48 px switch to the colour mark for full detail.
- This is the only variant permitted below 24 px.

### 3.4 Colour tile — `dataflow-mark-color.svg`

Tile + white mark, safe on any background (including photos and
mid-tone surfaces where the bare symbol would disappear). Tile radius
10 units on the 48 grid matches the app’s `--radius: 10px` token
proportion. **Minimum size: 24 px.**

### 3.5 App icon — `dataflow-app-icon.svg`

- 512 × 512 viewBox, **no text** (platform rule). Rounded tile rx 107
  (≈ 21 % of canvas, standard app-icon proportion), flat `#2563eb` fill
  (§4.4), white mark optically centred.
- All artwork sits inside a centred 80 % safe zone, so platform masks
  (squircle, circle, rounded square) never clip the symbol.
- Export platform sizes (180, 192, 512, …) from this master; do not
  re-typeset per size.

### 3.6 Lockups — `dataflow-lockup-light.svg` / `dataflow-lockup-dark.svg`

Horizontal tile + “DataFlow” wordmark (§10). Tile is **brand-constant**
(flat `#2563eb` + white mark) in both lockups; only the wordmark colours
change with the background:

- Light: “Data” `#131a26`, “Flow” `#2563eb` — for light backgrounds.
- Dark: “Data” `#e7edf6`, “Flow” `#3b82f6` — for dark backgrounds.

**Minimum width: 120 px** digital (tile ≈ 20 px). Below that, use the
mark alone. The lockup wordmark is live SVG `<text>` with the app font
stack — see the font dependency note in §5.3/§10 before using it in
pixel-locked contexts.

### 3.7 Clear space & placement

- **Mark clear space:** ⅛ of the mark’s width on all sides (6 units on
  the 48 grid). Nothing — type, rules, other logos, page edges — enters.
- **Lockup clear space:** 20 % of lockup height on all sides
  (≈ 14 units on the 72-unit lockup grid).
- The colour tile and app icon carry their own internal padding; their
  clear space is measured from the **tile edge**.
- On busy imagery use the colour tile or lockup only; never place the
  bare `currentColor` symbol on imagery unless a solid scrim guarantees
  the contrast in §8.
- Minimum contrast for the symbol: ≥ 3 : 1 against its immediate
  background (non-text graphic guideline). Current pairings:
  `#2563eb` on light surface 5.17 : 1 · `#3b82f6` on dark surface
  4.73 : 1 · white on the flat `#2563eb` tile 5.17 : 1 (§8).

---

## 4. Brand color tokens (exact hex)

Source of truth: `src/app.css` (“Precision Calm” tokens, `:root` +
`[data-theme='dark']`, exposed to Tailwind 4 via `@theme inline`).
**DataFlow introduces no new hues.** The brand accent *is* the app accent;
the brand tile (§4.4) is a flat fill of the light-theme accent.

### 4.1 Light theme

| Token (CSS var) | Tailwind | Hex | Role |
| --- | --- | --- | --- |
| `--bg` | `bg-bg` | `#f6f7f9` | App background |
| `--surface` | `bg-surface` | `#ffffff` | Cards, header, dialogs |
| `--surface-2` | `bg-surface2` | `#eef1f5` | Hover/secondary surface |
| `--surface-3` | `bg-surface3` | `#e3e9f0` | Pressed/tertiary surface |
| `--line` | `border-line` | `#dce2ea` | Decorative borders |
| `--line-strong` | `border-linestrong` | `#b9c4d4` | Stronger borders, scrollbars |
| `--fg` | `text-fg` | `#131a26` | Primary text; “Data” wordmark |
| `--muted` | `text-muted` | `#5b6a7f` | Secondary text |
| `--faint` | `text-faint` | `#8a97a9` | De-emphasised meta (see §8 caveat) |
| `--accent` | `bg-accent` / `text-accent` | `#2563eb` | **Brand accent**; “Flow” wordmark; tile |
| `--accent-fg` | `text-accentfg` | `#ffffff` | Text/mark on accent |
| `--accent-soft` | `bg-accentsoft` | `#dbeafe` | Selected/soft accent wash |
| `--success` | `text-success` | `#15803d` | Success (semantic only — **not brand**) |
| `--success-soft` | `bg-successsoft` | `#dcfce7` | Success wash |
| `--warning` | `text-warning` | `#b45309` | Warning (semantic only) |
| `--warning-soft` | `bg-warningsoft` | `#fef3c7` | Warning wash |
| `--danger` | `text-danger` | `#b91c1c` | Danger (semantic only) |
| `--danger-soft` | `bg-dangersoft` | `#fee2e2` | Danger wash |

Shadows: `--shadow: 0 8px 30px rgb(15 23 42 / 0.08), 0 2px 8px rgb(15 23 42 / 0.06)`;
`--shadow-sm: 0 1px 3px rgb(15 23 42 / 0.08)` (Tailwind: `shadow-card`, `shadow-pop`).

### 4.2 Dark theme

| Token (CSS var) | Tailwind | Hex | Role |
| --- | --- | --- | --- |
| `--bg` | `bg-bg` | `#0b1220` | App background (also `theme-color` in `index.html`) |
| `--surface` | `bg-surface` | `#111a2b` | Cards, header, dialogs |
| `--surface-2` | `bg-surface2` | `#16223a` | Hover/secondary surface |
| `--surface-3` | `bg-surface3` | `#1e2e4a` | Pressed/tertiary surface |
| `--line` | `border-line` | `#233350` | Decorative borders |
| `--line-strong` | `border-linestrong` | `#33496f` | Stronger borders, scrollbars |
| `--fg` | `text-fg` | `#e7edf6` | Primary text; “Data” wordmark (dark) |
| `--muted` | `text-muted` | `#9db0c7` | Secondary text |
| `--faint` | `text-faint` | `#647a97` | De-emphasised meta (see §8 caveat) |
| `--accent` | `bg-accent` / `text-accent` | `#3b82f6` | **Brand accent (dark)**; “Flow” wordmark (dark) |
| `--accent-fg` | `text-accentfg` | `#ffffff` | Text/mark on accent (see §8 caveat for small text) |
| `--accent-soft` | `bg-accentsoft` | `#1e3a5f` | Selected/soft accent wash |
| `--success` | `text-success` | `#4ade80` | Success (semantic only) |
| `--success-soft` | `bg-successsoft` | `#14532d` | Success wash |
| `--warning` | `text-warning` | `#fbbf24` | Warning (semantic only) |
| `--warning-soft` | `bg-warningsoft` | `#453108` | Warning wash |
| `--danger` | `text-danger` | `#f87171` | Danger (semantic only) |
| `--danger-soft` | `bg-dangersoft` | `#451a1a` | Danger wash |

Shadows: `--shadow: 0 8px 30px rgb(0 0 0 / 0.45), 0 2px 8px rgb(0 0 0 / 0.35)`;
`--shadow-sm: 0 1px 3px rgb(0 0 0 / 0.4)`.

### 4.3 Semantic colours are not brand colours

`--success` green (`#15803d` / `#4ade80`) is reserved for success states,
paired with an icon and text. **Never** use green for the logo, wordmark,
primary buttons, or brand surfaces — that is precisely the
spreadsheet-suite cliché this rebrand moves away from. Same for warning
amber and danger red: meaning only, never decoration.

### 4.4 The brand tile (flat)

Used **only** on the colour tile (`dataflow-mark-color.svg`), app icon
(`dataflow-app-icon.svg`), favicon, and lockup tiles: a flat fill of
`#2563eb` (the light-theme accent token).

```
#2563eb  (light-theme accent, flat)
```

- Rationale: Precision Calm is flat surfaces with one confident accent.
  An early exploration used a two-stop accent gradient on the tile only;
  it was dropped at integration — flat renders cleaner at small sizes
  and keeps one unambiguous brand colour. White mark on `#2563eb`
  measures 5.17 : 1 — compliant for a graphic.
- No gradients anywhere in the brand: not on the symbol, wordmark,
  tiles, favicon, lockups, or UI surfaces.
- `theme-color` for the web app stays `#0b1220` (dark `--bg`) as already
  set in `index.html`; do not replace it with the accent.

### 4.5 Colour rules summary

- Brand accent: `#2563eb` (light) / `#3b82f6` (dark). Wordmark “Flow” and
  interactive emphasis use it; body text stays `--fg`.
- Tile constant: `#2563eb` with white mark in lockups/favicon; gradient
  tile only for the colour mark and app icon at display sizes.
- Text on `accent-soft` washes is `--fg`, not accent (§8: accent on its
  own soft wash drops to 4.24 : 1 in light mode).

---

## 5. Typography

### 5.1 Font stack actually used by the app

From `src/app.css` (`@theme inline`), verbatim — **this is the stack to
use; do not add webfont downloads**:

```css
--font-sans: 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
--font-mono: ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace;
```

**Important honesty note:** `Inter` is named first, but the app currently
bundles/downloads **no font files** (no `@font-face`, no font `<link>` in
`index.html`). On a typical machine the UI therefore renders in the OS
system sans. That is fine — it is fast, private, and consistent with
“entirely in your browser” — but brand artwork must not pretend Inter is
guaranteed. Rules:

- UI/brand text uses the stack above as-is. Sans for everything;
  mono (`font-mono`) only for data-adjacent literals: keyboard keys,
  JSON paths, match patterns — exactly its current uses.
- If Inter is ever bundled in future, the stack already prefers it; no
  brand change is needed. Until then, never specify Inter alone.

### 5.2 Type scale in use (Tailwind defaults)

| Role | Classes | Size / weight | Notes |
| --- | --- | --- | --- |
| Hero heading | `text-3xl sm:text-4xl font-bold tracking-tight` | 30/36 px, 700 | Tight tracking −0.025em |
| Page / wizard title | `text-2xl font-bold tracking-tight` | 24 px, 700 | |
| Dialog title | `text-base font-semibold` | 16 px, 600 | |
| **Wordmark** | `text-base font-bold tracking-tight` | 16 px, 700, −0.025em | §10 |
| Body / UI text | `text-sm` (+ `leading-relaxed` for prose) | 14 px, 400/500 | Prose in `--muted` |
| Labels | `text-sm font-medium/semibold` | 14 px, 500/600 | |
| Meta / hints | `text-xs` | 12 px | Prefer `--muted` over `--faint` (§8) |
| Micro chips | `text-[11px] font-medium` | 11 px | Badges only |
| Eyebrow labels | `text-xs/sm font-semibold tracking-wide uppercase` | 12/14 px, +0.025em | Section kickers |

Weights in use: 400 regular, 500 medium, 600 semibold, 700 bold. No
light (300) or black (900) weights. Headings are tight-tracked; body
prose uses relaxed leading. The browser sets line-height from the text
size unless `leading-relaxed` is applied — follow the existing screens
rather than inventing new leading values.

### 5.3 Wordmark type spec (lockups)

- Font: app sans stack (§5.1), **700**, `letter-spacing: -1` at 40 px
  (= −0.025em, Tailwind `tracking-tight`), two-tone fills per §3.6.
- The supplied lockups keep the wordmark as live SVG `<text>` — editable
  and font-stack-honest, but glyph widths vary by platform font. Their
  viewBoxes (360 wide for ~200 units of text) carry generous spare width
  for wider system fonts. For pixel-locked production artwork (print,
  app-store screenshots, partner logos), convert the text to outlines
  once a brand font is actually bundled, and re-check clear space.
- Never letterspace the wordmark positively, never set it in mono,
  serif, italic, or all-caps.

---

## 6. Spacing & radii

### 6.1 Radii

Tokens: `--radius: 10px`, `--radius-sm: 7px`. In practice the UI uses
Tailwind radius utilities consistently — adopt this mapping for all new
brand surfaces instead of inventing values:

| UI element | Radius | Tailwind |
| --- | --- | --- |
| Small icon buttons, `kbd`, compact inputs | 6 px | `rounded-md` |
| Buttons, inputs, selects, **header logo tile (32 px)** | 8 px | `rounded-lg` |
| Cards, dialogs, panels, toasts | 12 px | `rounded-xl` |
| Hero logo tile (56 px), drop zone | 16 px | `rounded-2xl` |
| Pills, steppers, badges | full | `rounded-full` |

Brand tiles express the same system proportionally: colour-mark tile
rx 10/48 (≈ 21 %), lockup tile rx 13/60 (≈ 22 %), app icon rx 112/512
(≈ 22 %), favicon rx 7/32 (≈ 22 %). One proportion, every size.

### 6.2 Spacing

4 px base rhythm (Tailwind spacing scale), as used throughout:

- Inline icon+label gaps: `gap-1.5` (6 px) – `gap-2.5` (10 px);
  header lockup gap is `gap-2.5`.
- Control padding: `px-4 py-2` buttons, `px-2.5 py-2` inputs,
  `px-5 py-2.5` primary actions.
- Card padding: `p-4` (16 px) panels, `p-5` (20 px) feature cards.
- Gutters: `px-4 sm:px-6`; content stacks `gap-3` (12 px) grids,
  `mt-3/mt-4` section offsets; header bar `px-4 py-2.5`.
- Brand clear space (§3.7) follows the same rhythm: 6 units on the
  48-grid ≈ one `gap-1.5` step at nominal size.

Motion (for completeness): `fade-up` 0.25 s / `pop-in` 0.18 s, small
6 px / 4 px offsets — calm and short. Brand animation, if ever added,
must stay in this register and respect `prefers-reduced-motion`.

---

## 7. Iconography (Lucide rules)

The app uses **Lucide via `lucide-svelte` ^0.469.0** (ISC licensed).
Brand alignment rules:

### 7.1 Lucide defaults (do not fight them)

24-unit grid · `fill: none` · stroke `currentColor` · stroke-width **2** ·
round caps and joins. Icons inherit colour — never hard-code icon colour
except through the token classes (`text-accent`, `text-muted`, …).

### 7.2 App overrides (observed)

Stroke thins slightly as display size grows (optical weight):

| Context | Size | Stroke |
| --- | --- | --- |
| Header chrome glyphs (theme, keyboard) | 16 px | 2 (default) |
| Inline status/action icons | 13–18 px | 2 (default) |
| Header logo glyph (`Table2`, outgoing) | 18 px | 1.9 |
| Feature icons (home steps) | 22 px | 1.7 |
| Hero logo glyph (`Table2`, outgoing) | 28 px | 1.8 |
| Drop-zone upload | 40 px | 1.5 |

### 7.3 Rules for brand + UI icons

- Never fill Lucide icons; never mix stroke weights at the same size in
  one view; never stretch icons non-uniformly.
- The DataFlow mark follows the same grammar: stroked (not filled)
  construction, round caps/joins, currentColor-ready, weight 1.7 @24
  for display sizes. The favicon strokes bolder (2.6/32 ≈ 1.95 @24) so
  it survives 16 px — the standard small-size exception, codified here
  rather than improvised per placement.
- After migration, `Table2`/`FileSpreadsheet` remain fine as **UI**
  icons (file rows, sheet tabs) but must no longer serve as the **logo**.
  The logo is the supplied symbol or nothing.
- Always pair state icons with text (saved/warning/error) — colour or
  icon alone never carries meaning (§8).

---

## 8. Accessibility & contrast

Ratios below are WCAG 2.x contrast ratios computed from the exact hex
tokens in §4. Thresholds: AA normal text 4.5 : 1 · AA large text
(≥ 24 px, or ≥ 18.66 px bold) 3 : 1 · AAA normal 7 : 1 · non-text
graphics/UI boundaries 3 : 1.

### 8.1 Verified pairings

| Pairing | Ratio | Verdict |
| --- | --- | --- |
| Light `--fg` on `--surface` (`#131a26`/`#ffffff`) | 17.45 | AAA |
| Light `--muted` on `--surface` | 5.51 | AA normal |
| Light `--muted` on `--bg` | 5.14 | AA normal |
| Light white on `--accent` `#2563eb` | 5.17 | AA normal |
| Light `--accent` text on `--surface` | 5.17 | AA normal |
| Light `--accent` on `--accent-soft` | 4.24 | AA large only — use `--fg` text on soft wash (14.30, AAA) |
| Light `--success` / `--warning` on `--surface` | 5.02 / 5.02 | AA normal |
| Light `--danger` on `--surface` | 6.47 | AA normal |
| Dark `--fg` on `--surface` (`#e7edf6`/`#111a2b`) | 14.79 | AAA |
| Dark `--muted` on `--surface` | 7.85 | AAA |
| Dark `--accent` `#3b82f6` on `--surface` | 4.73 | AA normal |
| Dark `--accent` on `--bg` | 5.09 | AA normal |
| Dark `--success` / `--warning` on `--surface` | 9.99 / 10.43 | AAA |
| Dark `--danger` on `--surface` | 6.29 | AA normal |
| Dark `--fg` on `--accent-soft` | 9.77 | AAA |
| Brand tile `#2563eb` boundary vs dark `--surface` | 3.37 | Graphic OK (≥ 3) |
| White mark on tile gradient | 3.68 – 5.17 | Graphic OK (≥ 3) |
| Focus outline (`--accent` 2 px) vs `--bg` | 4.82 LX / 5.09 DK | OK (≥ 3) |

### 8.2 Known issues & required mitigations (carried into the rebrand)

1. **`--faint` fails for normal text in both themes** (2.97 : 1 light on
   surface; 3.96 : 1 dark on surface — the light value fails even large
   text). **Rule:** `--faint` only for non-essential decoration or large
   ghost labels. Anything a user must read — timestamps, hints, counts,
   placeholders that convey content — uses `--muted` (5.51 LX / 7.85 DK).
   Existing screens use `text-faint` for some meta text; migrating those
   to `text-muted` is recommended rebrand hygiene.
2. **White small text on dark `--accent` `#3b82f6` is 3.68 : 1 — fails AA
   normal text.** Dark-mode primary buttons currently use
   `bg-accent text-accentfg` at 14 px semibold, which is large-text
   territory only if ≥ 18.66 px bold — it is not. **Fix (token-derived,
   no new colours):** in dark mode, primary-button fill uses the light
   accent `#2563eb` with white text (5.17 : 1, AA normal); keep
   `#3b82f6` for text/icons/links on dark surfaces (4.73–5.09 : 1, AA
   normal) and for graphics. Alternative compliant pairing:
   `#0b1220` text on `#3b82f6` (5.09 : 1) — acceptable, but the
   `#2563eb`+white button matches the brand tile and is preferred.
   The white **mark** on `#3b82f6` (gradient end / lockup context) is a
   graphic, not text, and passes at 3.68 : 1 — no change needed there.
3. **Borders are decorative, not indicators.** `--line` (1.30–1.38 : 1)
   and `--line-strong` (1.64–2.07 : 1) never reach 3 : 1. That is fine
   where labels, text, or focus outlines carry the meaning (the app’s
   pattern), but never use border colour/presence as the *only* signal
   (e.g. invalid field, selected tab) — pair with text, icon, or fill.
4. **Never colour alone.** Success/warning/danger always ship with icon
   + text (existing toast pattern). The brand accent never encodes state
   by itself.
5. **Focus stays visible:** 2 px accent outline (see `.cell-input`).
   Brand placements must not clip or cover focus rings.
6. **Logo text alternatives:** lockup SVGs carry `<title>DataFlow</title>`;
   in-app, the header tile button already has an accessible name
   (“SheetSlicer home” → becomes “DataFlow home” on migration). When the
   mark is decorative beside a visible wordmark, hide it from AT
   (`aria-hidden`) and let the text speak.
7. **Motion:** honour `prefers-reduced-motion` for any logo/hero
   animation; keep the existing short fade/pop register (§6.2).

---

## 9. Do / Don’t

**Do**

- Use the supplied assets as-is (inline paths or file reference); scale
  proportionally only.
- Theme the standalone symbol with `currentColor` + token colours.
- Give the mark its clear space (§3.7); use tile/lockup on busy or
  mid-tone backgrounds.
- Use `#2563eb` tiles + white mark at small sizes; gradient tile only
  for colour mark / app icon.
- Pair every status colour with icon + text.
- Write “DataFlow”, “Your data. Your workflow.”, and the five verbs
  (import · connect · explore · transform · export) exactly.

**Don’t**

- Don’t use spreadsheet green, cell-grid/table glyphs (`Table2` as logo),
  or bordered-cell illustrations as the brand mark.
- Don’t substitute a Lucide lookalike (`waypoints`, `share-2`,
  `workflow`, `git-fork`, …) for the symbol.
- Don’t stretch, rotate, outline, shadow, recolour, or rearrange the
  symbol or wordmark; don’t add gradients beyond §4.4.
- Don’t set the wordmark in all-caps, mono, italic, or a downloaded
  display font; don’t letterspace it positively.
- Don’t use `--success` green (or warning/danger) for brand emphasis.
- Don’t use `--faint` for essential small text, or white small text on
  dark `#3b82f6` (§8.2) — use the stated compliant pairings.
- Don’t place the bare symbol on photos/busy backgrounds without a scrim
  or tile; don’t crop the tile corners (platform masks handle that).
- Don’t put the tagline inside the lockup artwork, and don’t keep using
  “SheetSlicer”/“From raw data to polished spreadsheets” in new brand
  contexts after migration.

---

## 10. Wordmark usage

- **Form:** `Data` + `Flow`, one word, camel-capped. In the lockups and
  UI wordmark, “Data” takes `--fg` and “Flow” takes `--accent`
  (light `#131a26` + `#2563eb`; dark `#e7edf6` + `#3b82f6`) — the direct
  evolution of the current header treatment (“Sheet” + accent
  “Slicer”).
- **Single-colour fallback:** all `--fg` (or all white on dark imagery /
  accent tiles). Use it when two-tone would fail contrast or clash
  (e.g. single-colour print, embossing, monochrome contexts). Never set
  the wordmark in accent alone on light `--accent-soft`, or in
  `#3b82f6` at small sizes on dark surfaces (see §8).
- **Setting:** sans stack (§5.1), weight 700, tracking −0.025em.
  Baseline optically centred against the tile in the lockups.
- **Lockup geometry:** tile 60 × 60 (rx 13) at left, 18-unit gap, text
  from x = 80 on the 360 × 72 grid in the supplied files. Minimum width
  120 px (§3.6). Clear space per §3.7.
- **Font dependency (must be understood by anyone shipping the lockup):**
  the wordmark is live `<text>` requesting
  `'Inter', ui-sans-serif, system-ui, …`. Inter is **not** currently
  bundled (§5.1), so most viewers see the OS sans and widths vary —
  spare viewBox width absorbs this. For pixel-locked uses, convert to
  outlines after a brand font is bundled; until then, verify each
  lockup render at final size.

---

## 11. Asset inventory

All files live in `docs/rebrand/assets/`. Every SVG is valid standalone
XML (strict-parsed and rasterised during delivery), self-contained (no
external references; the only `http` string is each file’s `xmlns`), and
carries a `<title>` for assistive tech.

| File | ViewBox | Background | Purpose | Min size |
| --- | --- | --- | --- | --- |
| `dataflow-mark.svg` | `0 0 48 48` | Transparent, `currentColor` | Primary symbol; in-app theming, header/hero glyphs | 24 px |
| `dataflow-mark-color.svg` | `0 0 48 48` | Brand-gradient tile (rx 10) | Colour symbol on any background | 24 px |
| `dataflow-app-icon.svg` | `0 0 512 512` | Brand-gradient tile (rx 112), no text | OS / app-store icon master | 180 px export |
| `dataflow-favicon.svg` | `0 0 32 32` | Flat `#2563eb` tile (rx 7) | Browser tab / compact icon, simplified | 16 px (designed 16 & 32) |
| `dataflow-lockup-light.svg` | `0 0 360 72` | Transparent; flat tile + two-tone text | Light-background lockup | 120 px wide |
| `dataflow-lockup-dark.svg` | `0 0 360 72` | Transparent; flat tile + two-tone text | Dark-background lockup | 120 px wide |

Shared construction: same path data in every variant (transform-scaled
per file); stroke 3.4 @48 (favicon 2.6 @32); round caps/joins; nodes
r 2.3 @48 (favicon sources r 1.9, centre r 3.2, outputs r 2.3 @32).
Comments inside each SVG record its role, colours, and minimum size —
keep them when copying the artwork into code.

---

## 12. Implementation next steps (not done here)

This delivery touches **only** `docs/rebrand/`. Suggested follow-up
migration (separate workstream, needs its own tests):

1. `index.html`: replace the inline SVG favicon data-URI with
   `dataflow-favicon.svg`; keep `theme-color` `#0b1220`; update title /
   meta description to DataFlow + “Your data. Your workflow.”
2. `src/App.svelte` header: swap the `Table2` glyph for the symbol
   (white `currentColor` mark inside the existing `bg-accent` tile,
   paths from `dataflow-mark.svg`); wordmark becomes “Data” + accent
   “Flow”; accessible name “DataFlow home”.
3. `src/components/Home.svelte` hero: same swap in the 56 px tile.
4. Token hygiene from §8.2: `text-faint` → `text-muted` for essential
   meta text; dark-mode primary buttons to `#2563eb` fill + white text.
5. Copy/i18n: replace `app.tagline` / `home.heroTitle` strings
   (“From raw data…”) with positioning copy; update all locales.
6. Identifiers: package name, `localStorage` theme key
   (`sheetslicer-theme` — needs a backwards-compatible alias/migration,
   never a hard rename), README/docs references.
7. Verify with the project’s own checks (`pnpm check`, `pnpm test`,
   e2e) and screenshot the header/hero in both themes.

---

*Precision Calm, evolved: same blues, same radii, same calm — a clearer
story. Many sources in, ordered data out, entirely yours.*
