# Documentation Audit — SheetSlicer → DataFlow Rebrand (Agent E)

> Scope: read-only audit on branch `feat/dataflow-rebrand-foundation` (base
> `bbcb20b`). This file is the **only** deliverable written. No README/docs
> were edited; Phase C applies the changes below.
>
> Categories: **current-product** = describes the product as it exists today →
> MUST become DataFlow. **historical** = records of 0.1–0.5.0 releases/plans →
> MUST stay "SheetSlicer" verbatim. **neutral** = no brand reference.
> **compat** = storage/identifier keys that must not change without a migration.

## Counts at a glance

| Surface | SheetSlicer hits | Must-change | Must-stay / compat |
|---|---|---|---|
| `README.md` | 8 occurrences / 8 lines | 8 | — (Roadmap/Architecture history has no brand strings) |
| `CHANGELOG.md` | 1 | 1 (L3) | all 0.1.0–0.5.0-rc.1 entries verbatim |
| `CONTRIBUTING.md` | 3 | 3 | — |
| `LICENSE` | 1 | 0 (pending legal decision, §3) | 1 |
| `index.html` | 3 | 2 (L6, L9) | 1 compat (L13 localStorage key) |
| `package.json` | 2 | 2 | — |
| `docker-compose.yml` | 6 | 6 | — |
| `Dockerfile` | 0 | 0 (optional new LABELs, §3) | — |
| `.github/ISSUE_TEMPLATE/*` | 2 | 2 | — |
| `.github/workflows/ci.yml` + `publish-ghcr.yml` | 4 lines | 4 | — |
| `.github/workflows/rc-*.yml` (×2) | many | 0 | all (pedigree-locked RC records) |
| `docs/*.md` (12 files) | 42 occurrences in 11 files | 0 | 42 — all historical |
| i18n locales `en/nl/de/fr.ts` | 15 keys × 4 locales = 60 values | 60 (+ tagline, §4) | — |

**Broken links found: none.** All relative links resolve today (details §5).
Main link *risks* are the branded screenshot and any temptation to rename
historical `docs/0.x.y-*` files — both flagged below.

## Verified feature facts (basis for all proposed copy)

Checked against `src/` rather than invented — all of these exist:
CSV/TSV/XLSX/JSON/XML/ODS import **and** export (`src/lib/formats/` registry +
per-format adapters), multi-sheet workbooks (`workbook.ts`, SheetTabs),
file merging incl. append + joins (`MergeWizard.svelte`, `merge.ts`),
JSON flatten/reconstruct (`src/lib/formats/flatten.ts`),
26-operation transformation engine (`transform.ts`, per README/catalog),
advanced duplicate detection (`duplicates.ts`), group & aggregate
(`group.ts`), multi-key joins, Transformation Recipes (`recipes.ts`),
undo/redo (`workbook.ts` snapshot stacks, `Editor.svelte`),
frozen columns (`workbook.ts:58-102`), autosave to IndexedDB
(`App.svelte:138 scheduleSave`, `storage.ts`), import profiles
(`import-profiles.ts`), EN/NL/DE/FR at 969-key parity (counted in all four
locale files). **No backend, no accounts, no API connectors, no telemetry**
— proposed copy must never claim them.

Proposed product description (reuse verbatim wherever a one-liner is needed):

> DataFlow turns messy data files — CSV, TSV, Excel (`.xlsx`), JSON, XML and
> OpenDocument (`.ods`) — into clean, professional spreadsheets, entirely in
> your browser. Open a file, tidy it with plain-language controls, export in
> any of the six formats.

Proposed tagline (everywhere): **`Your data. Your workflow.`**

---

## 1. README.md (281 lines)

| Line | Current text | Category | Proposed replacement |
|---|---|---|---|
| 1 | `# SheetSlicer` | current | `# DataFlow` |
| 3 | `**From raw data to polished spreadsheets.**` | current (tagline) | `**Your data. Your workflow.**` |
| 5–9 | `SheetSlicer turns messy data files … That's it.` | current | Proposed description above (same 6 formats, same "no formulas/pivot/ribbon" sense; keep "That's it." if desired) |
| 17 | `![SheetSlicer editor](docs/screenshot.png)` | current + image risk | `![DataFlow editor](docs/screenshot.png)` **and re-shoot the image** (§5) |
| 97 | `docker run -d -p 8080:8080 sheetslicer` | current (infra) | `docker run -d -p 8080:8080 dataflow` (coordinate with compose/image rename, §3) |
| 101 | `` `SHEETSLICER_PORT=9090 …` `` | current (infra) | `` `DATAFLOW_PORT=9090 …` `` — **flag:** breaking env rename; Phase C lead decides whether to keep a `SHEETSLICER_PORT` fallback note for existing Unraid installs |
| 126 | `SheetSlicer has **no backend**.` | current | `DataFlow has **no backend**.` |
| 128 | `export uses SheetSlicer's own serializer` | current | `export uses DataFlow's own serializer` |
| 218 | `SheetSlicer's needs (sorting/filtering …)` | current (rationale prose) | `DataFlow's needs (sorting/filtering …)` |

Everything else in README is **neutral or historical and stays**: Features
(L19–90, incl. "0.5.0:"/"0.4.0" version tags and the six-format claims — they
match the verified facts above), Quick start/Privacy/Technology/Architecture/
Scripts/Known limitations (L92–254; the `docs/0.5.0-INTEGRATION-SECURITY-AUDIT.md`
reference at L244 stays), Roadmap L258–272 (0.2–0.5 history stays SheetSlicer-era
by version; only the "[release candidate]" link target must keep resolving).

### Proposed new README structure (keep good bones, rewrite only the marked parts)

| Section | Action |
|---|---|
| Title + tagline + description + 3 bullets (L1–15) | **Rewrite** (texts above) |
| Screenshot (L17) | **Replace image**, keep path |
| Features (L19–90) | **Keep**, light touch: update the intro line to lead with DataFlow; keep version tags (0.4.0/0.5.0) as history |
| Quick start (L92–122) | **Keep**, swap image/env names per table |
| Privacy (L124–135) | **Keep** (name swaps L126/L128 only) |
| Technology + Architecture (L137–221) | **Keep** (name swap L218 only) |
| Scripts (L223–232) | Keep verbatim |
| Known limitations (L234–254) | Keep verbatim |
| Roadmap (L256–272) | **Keep + append** a new bullet: `- **Next** — DataFlow rebrand: SheetSlicer became DataFlow; same browser-only app, new name.` (historical bullets untouched) |
| Contributing / License (L274–281) | Keep (link targets unchanged) |

## 2. CHANGELOG.md (181 lines)

- **L3** `All notable changes to SheetSlicer are documented here.` → current →
  `All notable changes to DataFlow are documented here.`
- **Must stay verbatim:** the entire `[0.5.0-rc.1]` block (L6–45), `[Unreleased]`
  0.4.0 block (L47–96), `[0.2.0]` (L98–133), `[0.1.1]` (L135–151), `[0.1.0]`
  (L153–181). They contain no brand string except historically-correct
  references; do not retrofit "DataFlow" into them, and do not rename the
  `docs/0.5.0-RC-VALIDATION.md` path referenced at L9.
- **Ordering anomaly for lead:** `[0.5.0-rc.1] — UNRELEASED` (L6) currently sits
  *above* `[Unreleased]` (L47), inverting Keep-a-Changelog order. Phase C should
  move `[Unreleased]` to the top when inserting the rebrand entry (draft §6).

## 3. Root files & metadata

### CONTRIBUTING.md (43 lines) — 3 must-change
- L1 `# Contributing to SheetSlicer` → `# Contributing to DataFlow`
- L7 `SheetSlicer must never upload user files` → `DataFlow must never upload user files`
- L12 `SheetSlicer is a static client-side app` → `DataFlow is a static client-side app`
- Rest neutral. L38 "Update CHANGELOG.md under *Unreleased*" stays correct.

### LICENSE (21 lines) — 1 must-stay (pending lead/legal decision)
- L3 `Copyright (c) 2026 SheetSlicer contributors` — this is a legal
  attribution, not marketing copy. **Default: keep verbatim.** Changing the
  copyright holder name is a rights-holder decision, not a rebrand sweep;
  flag for lead. Do not block Phase C on it.

### SECURITY.md — does not exist
No broken link (nothing references it). Recommend creating one in Phase C
(optional, lead's call):

> `# Security` / `DataFlow runs entirely in your browser: files are never
> uploaded and there is no backend, account or telemetry. Report
> vulnerabilities via a private GitHub Security Advisory (or email the
> maintainers) — please do not open a public issue with exploit details.`
> (Add the actual contact channel; do not invent an email address.)

### index.html (23 lines) — 2 must-change, 1 compat
- L6 meta description → `<meta name="description" content="DataFlow — Your data. Your workflow. Turn raw CSV, TSV, Excel, JSON, XML and ODS files into clean spreadsheets, entirely in your browser." />`
- L9 `<title>SheetSlicer — From raw data to polished spreadsheets</title>` →
  `<title>DataFlow — Your data. Your workflow.</title>`
- L13 `localStorage.getItem('sheetslicer-theme')` → **compat: MUST STAY**
  unless a migration is implemented (same warning for every
  `sheetslicer-*` storage key in `src/`; see §4 note). The inline SVG favicon
  (L8) is brand-neutral — keep.

### package.json — 2 must-change
- L2 `"name": "sheetslicer"` → `"name": "dataflow"` (**flag:** private package,
  so no registry breakage; lockfile/workspace name follows automatically —
  lead verifies `pnpm install` after).
- L5 `"description"` → `"DataFlow — Your data. Your workflow. Turn messy CSV, TSV, Excel, JSON, XML and ODS files into clean spreadsheets, entirely in your browser."`
- L3 `"version": "0.5.0-rc.1"` — unchanged by docs; version decision in §6.

### Dockerfile (33 lines) — 0 hits, neutral
No `LABEL` instructions exist. Optional Phase-C addition (lead's call, harmless):

```dockerfile
LABEL org.opencontainers.image.title="DataFlow" \
      org.opencontainers.image.description="Your data. Your workflow. Private, browser-only spreadsheet tool (CSV/TSV/XLSX/JSON/XML/ODS)." \
      org.opencontainers.image.licenses="MIT"
```

### docker-compose.yml — 6 must-change (coordinated rename)
L1 comment title → `# DataFlow — single-container deployment …`;
L6 `SHEETSLICER_PORT` → `DATAFLOW_PORT` (see README L101 flag);
L9 service `sheetslicer:` → `dataflow:`; L11 `image: sheetslicer:latest` →
`dataflow:latest`; L12 `container_name: sheetslicer` → `dataflow`;
L18 `${SHEETSLICER_PORT:-8080}` → `${DATAFLOW_PORT:-8080}`.
**Flag:** renaming service/container/image is a breaking change for existing
Unraid/Compose installs (orphaned old container) — lead decides whether to
note the migration in release notes (§6).

### nginx / misc config — neutral
`nginx/default.conf.template`, `vite.config.ts`, `svelte.config.js`,
`playwright.config.ts`, `tsconfig.json` contain no brand strings. **No PWA
manifest exists** (no `manifest.webmanifest`, service worker, or `public/`
dir anywhere in the repo) — nothing to rename; note PWA is still only a
Roadmap "Later" item, so proposed copy must not claim install/offline support.

## 4. In-app strings (cite-only — translations are Phase C/lead work)

### i18n keys containing the product name (15 keys × EN/NL/DE/FR = 60 values)

Files: `src/lib/locales/en.ts`, `nl.ts`, `de.ts`, `fr.ts` (969 keys each, parity).

| Key | EN location | Kind |
|---|---|---|
| `app.home` | en.ts:12 | brand (aria/home label) |
| `home.heroSub` | en.ts:31–32 | product description — **also stale**: says "messy CSV … exports … Excel file" though 6 formats exist; lead should refresh EN copy in all 4 locales, not just the name swap |
| `app.toastOldXls` | en.ts:68 | brand in error text |
| `app.toastTooBig` | en.ts:71 | brand in error text |
| `xlsx.formulaNote` (`one`/`other`) | en.ts:158–159 | brand in warning text |
| `adapter.jsonTooLarge` | en.ts:620 | brand |
| `adapter.xmlTooLarge` | en.ts:643 | brand |
| `adapter.xmlEntitiesRefused` | en.ts:644 | brand |
| `adapter.xmlExternalDtd` | en.ts:645 | brand |
| `adapter.odsTooLarge` | en.ts:661 | brand |
| `adapter.odsEntities` | en.ts:666 | brand |
| `adapter.odsTooWide` | en.ts:668 | brand |
| `adapter.odsTooManyRows` | en.ts:669 | brand |
| `adapter.xlsxTooLarge` | en.ts:680 | brand |
| `cat.changeType.desc` | en.ts:752 | brand |

Plus two tagline-bearing keys with **no brand name but stale tagline**:
`app.tagline` (en.ts:10) and `home.heroTitle` (en.ts:30), both
`"From raw data to polished spreadsheets"` → proposed EN: `"Your data. Your workflow."`
(rendered in `App.svelte:563` and `Home.svelte:72`). NL/DE/FR equivalents sit at
the mirrored lines (e.g. `app.home`: nl.ts:7, de.ts:10, fr.ts:10;
`home.heroSub`: nl.ts:25, de.ts:319, fr.ts:319). **Do not machine-translate in
Phase C without review** — this audit deliberately proposes EN text only.

### Non-i18n user-visible defaults (for lead's Phase C checklist, not docs)
- Sheet/workbook default name `'SheetSlicer data'`: `ImportWizard.svelte:161,881`,
  `excel.ts:143`, `xlsx-writer.ts:33,448`, `formats/{csv-adapter.ts:81,
  json-adapter.ts:119, ods-adapter.ts:79, ods-writer.ts:243,247,
  xlsx-adapter.ts:139, xml-adapter.ts:417}` → proposed `'DataFlow data'`.
- Export filename fallbacks `'sheetslicer-export'`: `Editor.svelte:1230`,
  `ExportWizard.svelte:316`; recipe download `'sheetslicer-recipes.json'`:
  `RecipesPanel.svelte:289` → `dataflow-export` / `dataflow-recipes.json`.
- File metadata: `xlsx-writer.ts:237,241` (`<Application>SheetSlicer</Application>`,
  creator/title), `ods-writer.ts:224` (`<meta:generator>SheetSlicer</meta:generator>`)
  → `DataFlow` / `Exported with DataFlow`.
- XML namespace generator `urn:sheetslicer:namespace:` (`xml-writer.ts:409`,
  asserted in `xml.test.ts:397`) → **decision needed**: changing it renames
  namespaces in exported XML; keep-or-change is lead's call, tests follow.

### Compat keys — MUST STAY unless migrated (do not sweep-rename)
IndexedDB database name `sheetslicer` (`storage.ts:56`) and all localStorage
keys: `sheetslicer-theme` (`index.html:13`, `App.svelte:127`),
`sheetslicer-locale` (`i18n.svelte.ts:21`), `sheetslicer-filter-presets-v1`
(`presets.ts:18`), `sheetslicer-cleaning-profiles-v1` (`profiles.ts:42`),
`sheetslicer-export-templates-v1` (`export-templates.ts:48`),
`sheetslicer-recipes-v1` (`recipes.ts:348`), `sheetslicer-import-profiles-v1`
(`import-profiles.ts:52`). Renaming any of these without a read-old/write-new
migration silently wipes users' recents, profiles, recipes and theme.

## 5. GitHub surfaces, workflows, links & images

### Issue templates — 2 must-change
- `.github/ISSUE_TEMPLATE/bug_report.md`: `SheetSlicer version or commit:` → `DataFlow version or commit:` (also consider adding JSON/XML/ODS to its "CSV separator" prompt — lead's call).
- `.github/ISSUE_TEMPLATE/feature_request.md`: `…what SheetSlicer makes hard?` → `…what DataFlow makes hard?`

### Workflow display names — neutral, no change
`ci.yml` = "CI", `publish-ghcr.yml` = "Publish GHCR image",
`rc-*.yml` = "RC Docker Validation". None mention the product. **But:**
- `ci.yml` smoke test asserts `grep -q "SheetSlicer"` on the served page and
  builds `sheetslicer:ci` — **must flip to `"DataFlow"` in lockstep** with the
  `<title>` change or CI goes red. Container name `sheetslicer-ci` rename optional.
- `publish-ghcr.yml` default `ghcr.io/cyxno/sheetslicer-web` (header comment
  says "keeps the legacy package") — **lead decision:** keep publishing to the
  legacy GHCR package (zero user breakage) or switch the default to a
  `dataflow` package and update README/compose accordingly. Docs must match
  whichever is chosen; do not leave them split.
- `rc-docker-validation.yml` & `rc-0.5.0-docker-validation.yml` — **must stay
  byte-identical**: each verifies every commit since its RC SHA touches only
  itself (pedigree check). They assert `"SheetSlicer"` and `sheetslicer:*`
  tags for frozen RCs 0.4.0/0.5.0-rc.1. Historical, like `docs/0.x.*`.

### Link audit (all relative links in all Markdown)
Only 5 relative links exist repo-wide, all in README, all resolving:
L17 `docs/screenshot.png` ✓, L244/L270 `docs/0.5.0-…` ✓ (L270 target
`docs/0.5.0-RC-VALIDATION.md` exists), L276 `CONTRIBUTING.md` ✓,
L277 `.github/ISSUE_TEMPLATE/` ✓, L281 `LICENSE` ✓. No links use anchors, so
no anchor-breakage risk. `CHANGELOG.md:4` and `[Unreleased]` cross-refs are
external/Keep-a-Changelog — fine. **Rule for Phase C: never rename
`docs/0.x.y-*` files** — `docs/0.5.0-RC-VALIDATION.md:23,63` cross-references
`docs/0.5.0-ARCHITECTURE-PLAN.md` / `…-INTEGRATION-SECURITY-AUDIT.md`, and
README/CHANGELOG point into them.

### Images / screenshots with old branding
- `docs/screenshot.png` — **referenced** (README L17 alt text). Almost
  certainly shows the SheetSlicer header/tagline. Phase C: re-shoot after the
  rebrand, **keep the same filename/path** so the README link cannot break.
- 18 orphan evidence screenshots, **referenced nowhere** (grep-verified):
  `docs/phase-{a,b,c,d,e,f,g}-*.png` (home-de/fr/nl, workspace, frozen,
  transform-panel, etc.). They document 0.3-era phases and show old branding.
  Treat like historical docs: keep as-is (they are evidence for 0.3.x–0.5.0),
  or move to an `docs/archive/` folder in a separate chore — do **not** delete
  or re-shoot silently; no link depends on them either way.
- No other images exist (no `public/`, no `src/assets/`, favicon is an inline
  neutral SVG data-URI in `index.html:8`).

### docs/*.md detail (all historical — MUST STAY verbatim, 0 must-change)
12 files; 42 SheetSlicer occurrences across 11 (only `MEMORY-UNDO-0.3.md` has
none). Every hit is a title (`# SheetSlicer 0.3.1 — …`, L1 of each), an RC image
tag/digest (`sheetslicer:0.3.1-rc1`, sha256…), a storage-key mention
(`sheetslicer-recipes-v1`, DB `sheetslicer`), or an Unraid path from the era —
i.e. the historical record of what shipped. Per-file hit counts:
`0.3.1-QOL-AUDIT-PLAN` 3, `0.3.1-RC1-VALIDATION` 8, `0.4.0-RC-VALIDATION` 10,
`0.5.0-ARCHITECTURE-PLAN` 2, `0.5.0-INTEGRATION-SECURITY-AUDIT` 5,
`0.5.0-RC-VALIDATION` 1, `0.5.0-RELEASE-GATE-CLOSURE` 3, `0.5.0-UX-AUDIT` 1,
`ARCHITECTURE-0.3` 2, `ROADMAP-0.3` 2, `UX-0.3` 2. Add a one-line rebrand note
to `docs/rebrand/` only (this file); do not annotate the old files.

---

## 6. CHANGELOG "Unreleased" draft + release-notes structure

### ⚑ Decision for lead: 0.5.1 vs 0.6.0
A pure rename is a behaviour-visible change (title, exports, Docker names)
with **zero feature change**, and `0.5.0` itself is still only `0.5.0-rc.1`
UNRELEASED in the changelog. Two honest options:
- **(A) Ship the rebrand inside 0.5.0** (drop `-rc.1`, rename before the first
  stable 0.5.0): cleanest — no released SheetSlicer 0.5.0 ever exists, so no
  version needs a "renamed from" note beyond the Unreleased entry. **Recommended
  if 0.5.0 has not shipped publicly yet.**
- **(B) 0.5.1** if 0.5.0 ships as SheetSlicer first: patch-level rename release.
- **(C) 0.6.0** only if lead wants the rename to anchor a new minor line
  (implies feature expectations a rename doesn't meet — avoid).
This audit cannot see the ship state — flagging for lead, per instructions.

### Draft entry (insert under a topmost `[Unreleased]`; adjust heading per decision)

```markdown
## [Unreleased]

### Changed
- **Rebrand: SheetSlicer is now DataFlow.** Same browser-only app, new name
  and tagline ("Your data. Your workflow."). No features were added or
  removed: CSV/TSV/XLSX/JSON/XML/ODS import and export, multi-sheet
  workbooks, merging and joins, JSON flatten/reconstruct, transformations,
  duplicate detection, grouping/aggregation, recipes, undo/redo, frozen
  columns, autosave (IndexedDB) and import profiles all work as before, in
  English, Nederlands, Deutsch and Français. There is still no backend,
  account or telemetry.
- Docker: image/container renamed `sheetslicer` → `dataflow` and port
  variable `SHEETSLICER_PORT` → `DATAFLOW_PORT` (existing installs: recreate
  the container with the new name — see README Quick start). Stored browser
  data (recent files, profiles, recipes, theme, language) is untouched.
```

Adapt the Docker bullet to the actual Phase-C choices (env fallback? legacy
GHCR package kept?) — the draft above assumes the full rename.

### Proposed `docs/release-notes/` structure (new, optional)
One file per release, generated from the CHANGELOG entry at release time —
not a replacement for CHANGELOG:

```
docs/release-notes/
  README.md          # how to read these files; link to ../../CHANGELOG.md as source of truth
  0.5.0.md           # title, date, "what's new" (user-facing only), upgrade notes, known issues
  TEMPLATE.md        # sections: Highlights / Added / Changed / Fixed / Upgrade notes / Known limitations
```

Rules: release-notes files are **point-in-time snapshots** (brand name as of
that release — a future 0.5.0.md stays "DataFlow" from birth under option A;
under B a hypothetical SheetSlicer 0.5.0.md would stay SheetSlicer). Keep them
short and user-facing; validation/audit detail stays in the existing
`docs/0.x.y-*` files. GitHub Releases should mirror the same text.

## 7. Phase C checklist (summary for lead)

1. README/CONTRIBUTING/index.html/package.json/compose: apply §1–§3 swaps; re-shoot `docs/screenshot.png` (same path).
2. `ci.yml`: flip the `"SheetSlicer"` grep (and tag names) with the title. Decide GHCR package + `DATAFLOW_PORT` fallback story; make README/compose/changelog agree.
3. i18n: 15 brand keys + `app.tagline`/`home.heroTitle` in 4 locales (EN proposed above; NL/DE/FR need reviewed translations, incl. refreshing the CSV-only `home.heroSub`).
4. Code defaults: `'DataFlow data'`, `dataflow-export`, file metadata (§4); decide XML namespace URN.
5. Do **not** touch: `docs/0.x*`/`docs/*-0.3.md`, RC workflows, historical CHANGELOG blocks, `LICENSE` L3 (pending decision), and every `sheetslicer-*` storage key / IndexedDB name (compat).
6. CHANGELOG: new `[Unreleased]` rebrand entry (§6) + version decision (0.5.0 vs 0.5.1); optionally create `SECURITY.md` and `docs/release-notes/`.
