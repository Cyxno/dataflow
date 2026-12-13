# Quality & Compatibility Baseline — SheetSlicer → DataFlow rebrand

- Repo: `/home/node/sheetslicer`
- Branch: `feat/dataflow-rebrand-foundation`
- Baseline commit: `bbcb20b` (`ci(0.5.0): disable build attestations for GHCR publish`), tag `v0.5.0` present
- Recorded: 2026-12-14 (Asia/Shanghai)
- Scope of this document: read-only audit except this file. No app code changed, nothing committed.
- Playwright e2e was **not** run (per tasking — the lead runs it later to avoid clashes). e2e inventory below is static only.
- All three required gates were run on the untouched tree and are green (details in §1).

## Executive summary

| Area | Verdict |
|---|---|
| Unit tests (`pnpm test`) | **31 files, 528 tests, all passed, 0 failed** |
| Types (`pnpm typecheck`) | **pass, exit 0, no diagnostics** |
| Svelte check (`pnpm check`) | **0 errors, 12 pre-existing warnings in 4 files, exit 0** |
| i18n parity (en/nl/de/fr) | **Exact parity: 969 keys in every locale, 0 missing, 0 extra, 0 placeholder mismatches** |
| Branded i18n strings | **15 keys × 4 locales = 60 entries** contain “SheetSlicer” (Appendix A). All must be reworded in all 4 locales. |
| Hardcoded UI prose | Essentially none outside i18n; only the logo wordmark, format proper-nouns and language-neutral glyphs (§2.4) |
| Persistence identifiers | IndexedDB `sheetslicer` v1 / store `projects`, plus **7 localStorage keys** — these are the data-compatibility contract (§3). **Recommendation: do not rename any of them.** |
| PWA | **There is no PWA.** No manifest, no service worker, no `public/`. Only an inline SVG favicon and `theme-color` in `index.html` (§4). |
| A11y / responsive | Landmarks, dialog focus-trapping and icon-button names are in good shape; rebrand risk is narrow (logo accessible name + title/favicon, §5). |
| Top risk | Renaming the IndexedDB name or any localStorage key silently orphans existing user workbooks/profiles (§6, R-01/R-02). |

---

## 1. Test baseline

### 1.1 Commands run and exact results

| Command | Tool | Result | Exit |
|---|---|---|---|
| `pnpm test` | vitest 4.1.12 (`vitest run`, config `vitest.config.ts`: `include: src/**/*.test.ts`, environment `node`) | **Test Files 31 passed (31); Tests 528 passed (528); Duration 15.12s** | 0 |
| `pnpm typecheck` | `tsc --noEmit` | No output (no diagnostics) | 0 |
| `pnpm check` | `svelte-check --tsconfig ./tsconfig.json` | **0 errors and 12 warnings in 4 files** | 0 |

Verbatim summaries from the runs:

```text
$ pnpm test
 Test Files  31 passed (31)
      Tests  528 passed (528)
   Start at  02:06:41
   Duration  15.12s (transform 3.21s, setup 0ms, import 6.72s, tests 34.30s, environment 4ms)

$ pnpm typecheck
$ tsc --noEmit          (exit 0, no further output)

$ pnpm check
svelte-check found 0 errors and 12 warnings in 4 files
```

The 12 `pnpm check` warnings are pre-existing and unrelated to branding; record them now so they are not later attributed to the rebrand:

- 10 × `state_referenced_locally`: `src/components/ExportWizard.svelte:98`, `src/components/TransformPanel.svelte:34`, `src/components/Editor.svelte:158,159,160,374,406,418,419`, `src/components/MergeWizard.svelte:101`.
- 2 × a11y warnings in `src/components/Editor.svelte`: `:1309` drag-and-drop `<div>` must have an ARIA role (`a11y_no_static_element_interactions`); `:1990` element with `role="menu"` must have a tabindex (`a11y_interactive_supports_focus`).

Note on counting: a static `grep` for literal `it(`/`test(` lines finds 525 starts, while vitest reports 528 tests. The difference is data-driven cases (e.g. the loop at `src/lib/formats/xml.test.ts:221` generating cases; vitest reports 32 tests for that file vs 29 literal `it(` lines). The vitest number (528) is authoritative.

### 1.2 Test inventory

Unit tests: **31 files**, all under `src/**/*.test.ts` (per `vitest.config.ts`); there are no unit tests under `tests/`. Playwright e2e: **1 file**, `tests/app.spec.ts` (1,640 lines, 78 `test(` cases; **not run** in this audit).

Per-file unit counts (from the vitest run):

| File | Tests | File | Tests |
|---|---:|---|---:|
| `src/lib/csv.test.ts` | 17 | `src/lib/i18n.test.ts` | 10 |
| `src/lib/data-engine.test.ts` | 27 | `src/lib/import-profiles.test.ts` | 15 |
| `src/lib/duplicates.test.ts` | 21 | `src/lib/merge.test.ts` | 36 |
| `src/lib/excel.test.ts` | 6 | `src/lib/preview.test.ts` | 15 |
| `src/lib/export-templates.test.ts` | 6 | `src/lib/productivity.test.ts` | 9 |
| `src/lib/group.test.ts` | 24 | `src/lib/quality.test.ts` | 12 |
| `src/lib/realworld.test.ts` | 9 | `src/lib/recipe-engine.test.ts` | 18 |
| `src/lib/recipes.test.ts` | 14 | `src/lib/save-status.test.ts` | 7 |
| `src/lib/storage.test.ts` | 12 | `src/lib/transform.test.ts` | 43 |
| `src/lib/workbook.test.ts` | 25 | `src/lib/xlsx-import.test.ts` | 7 |
| `src/lib/formats/adapter-localization.test.ts` | 4 | `src/lib/formats/flatten.test.ts` | 14 |
| `src/lib/formats/cross-format.test.ts` | 14 | `src/lib/formats/formats.test.ts` | 28 |
| `src/lib/formats/import-session.test.ts` | 6 | `src/lib/formats/integrity.test.ts` | 13 |
| `src/lib/formats/json.test.ts` | 34 | `src/lib/formats/ods.test.ts` | 23 |
| `src/lib/formats/perf.test.ts` | 4 | `src/lib/formats/tsv.test.ts` | 23 |
| `src/lib/formats/xml.test.ts` | 32 | | |

### 1.3 Coverage by area relevant to the rebrand

**Persistence / IndexedDB / localStorage**

- `src/lib/storage.test.ts` (12 tests): pure v1→v2 migration (`storedRecordToWorkbook`, lines 38–99 incl. corrupt-record rejection), the 250k-cell persistence cap (lines 102–138), frozen-column round-trips, and — important for §3 — a real `saveWorkbook → loadWorkbook` round-trip through a fake IndexedDB (lines 211–275, fake installed at lines 148–205).
- `src/lib/productivity.test.ts` (9): filter presets + cleaning profiles through a localStorage stub, incl. corrupt JSON under the literal legacy keys (lines 64, 107, 124).
- `src/lib/import-profiles.test.ts` (15): import-profile create/add/load round-trip through localStorage (line 35ff).
- `src/lib/recipes.test.ts` (14): stored-recipe round-trip (line 107) and tolerant parsing of junk/future records seeded under `sheetslicer-recipes-v1` (line 115).
- `src/lib/export-templates.test.ts` (6): template persistence describe block (line 120) incl. corrupt JSON (line 140).
- `src/lib/save-status.test.ts` (7): autosave status state machine (not storage itself).
- Playwright (not run here): legacy v1 IndexedDB migration seeded with literal DB/store names (`tests/app.spec.ts:952`), “edit → saved → persists across refresh” (`:1343`), simulated IndexedDB failure + retry (`:1358`), freeze persistence across refresh (`:1505`), import-profile persistence incl. a literal localStorage check (`:1584`, `:1607–1608`), language-choice persistence (`:1239`).

Gap: no single existing test seeds **all** storage identifiers at once and asserts the whole pre-rebrand state survives (§3.3 designs one). Also, the storage unit fake **ignores** the database name/version arguments (`open: (_name, _version)` at `storage.test.ts:195` and hardcodes the store check at `:198`), so a DB rename would **not** fail the unit suite — only the Playwright legacy test at `tests/app.spec.ts:952` (which seeds the literal `'sheetslicer'`, `1`, `'projects'`) would catch it.

**Import / export formats** — `FormatId = 'csv' | 'tsv' | 'xlsx' | 'json' | 'xml' | 'ods'` (`src/lib/types.ts:11`).

- Per-format unit suites: `csv.test.ts` (17), `tsv.test.ts` (23), `json.test.ts` (34), `xml.test.ts` (32), `ods.test.ts` (23), `xlsx-import.test.ts` (7) + `excel.test.ts` (6, ExcelJS writer path).
- Cross-cutting: `formats.test.ts` (28, detection/registry), `cross-format.test.ts` (14), `flatten.test.ts` (14), `integrity.test.ts` (13, incl. zip-bomb refusal), `import-session.test.ts` (6), `adapter-localization.test.ts` (4), `perf.test.ts` (4, scale smoke 10k→250k).
- Registry note for renames: `src/lib/formats/registry.ts:73–83` registers CSV/TSV/JSON/XLSX eagerly; XML and ODS register lazily via `ensureXmlAdaptersRegistered` / `ensureOdsAdaptersRegistered` (`src/lib/formats/xml-adapter.ts:696–697`, `src/lib/formats/ods-adapter.ts:222–223`), invoked from `src/components/ImportWizard.svelte:242,247`. File/import renames must preserve those side-effect imports or XML/ODS silently disappear from the wizard (the failure surfaces as `FormatNotRegisteredError`, `registry.ts:39–49`).
- Playwright (not run): full round-trip journeys per format (`tests/app.spec.ts:35,45,88,124,161`), multi-sheet export variants (`:209,236,760`), import-all XLSX (`:721`).

**i18n**

- `src/lib/i18n.test.ts` (10): locale resolution (regional variants, `navigator.languages` order, English fallback, manual override wins) and dictionary coverage — every English key present in nl/de/fr (lines 49–58) and no extra keys in nl/de/fr (lines 60–68), plus interpolation/plural spot checks.
- `src/lib/formats/adapter-localization.test.ts` (4): adapter error strings localized.
- Playwright (not run): de/fr hero rendering from the full dictionaries (`tests/app.spec.ts:619`), manual `nl` override (`:1218`), `de-DE` browser detection (`:1225`), `fr` selector switches and persists (`:1239`), Dutch save-status (`:1388`).
- Gap: placeholder parity (`{count}`, `{name}`, `{max}` …) inside translated strings is **not** asserted by any test — the `TranslationDict` type enforces key presence only. §2.1 verifies it manually for the baseline; re-run the script after rebrand edits (risk R-09).

---

## 2. i18n audit

### 2.1 Dictionaries and parity verdict

Dictionaries (English is the source of truth; nl/de/fr are typed `TranslationDict = Record<TranslationKey, TranslationValue>`, so `pnpm typecheck` already enforces key parity):

- `src/lib/locales/en.ts` (1,091 lines; key type derived from `en` at the foot of the file: `export type TranslationKey = keyof typeof en`)
- `src/lib/locales/nl.ts` (1,064 lines, `export const nl: TranslationDict` at line 4)
- `src/lib/locales/de.ts` (1,000 lines, `export const de: TranslationDict` at line 7)
- `src/lib/locales/fr.ts` (1,000 lines, `export const fr: TranslationDict` at line 7)

Runtime wiring: `src/lib/i18n.ts` (pure core: `resolveLocale`, fallback-to-English `translate`, `{param}` interpolation, `one/other` plurals) and `src/lib/i18n.svelte.ts` (reactive `t()`, registers nl/de/fr at lines 17–19, persists the manual choice).

Verification script (Node via bash, reading the files directly — regex key extraction per locale, then set comparison against `en`, duplicate/empty checks, and `{placeholder}` set comparison per key across locales):

```text
en: keys=969 unique=969 dups=[]
nl: keys=969 unique=969 dups=[]
de: keys=969 unique=969 dups=[]
fr: keys=969 unique=969 dups=[]

en vs en: missing=[] extra=[]
nl vs en: missing=[] extra=[]
de vs en: missing=[] extra=[]

placeholder mismatches: 0
en empty-string values: []
nl empty-string values: []
de empty-string values: []
fr empty-string values: []
```

A second cross-check evaluated each dictionary as a runtime object (`Object.keys`): 969 keys in all four locales — same result.

**Verdict: exact key parity across en/nl/de/fr — 969 keys each, 0 missing, 0 extra, 0 duplicates, 0 empty values, 0 placeholder-set mismatches.** Rebrand edits must preserve this; adding/removing a branded *value* is safe, adding/removing a *key* requires touching all four files (the type system will enforce it).

### 2.2 Every i18n string containing “SheetSlicer”

15 distinct keys contain the brand in **all four** locales (60 entries; 62 physical lines because `xlsx.formulaNote`’s `one/other` forms occupy two lines in en/nl). No lowercase `sheetslicer` occurs in any locale value (German possessives appear as “SheetSlicers”, e.g. de `adapter.jsonTooLarge`). Full text for every locale is in **Appendix A**; the keys are:

| Key | Locales | EN text (abbreviated where long — full text in Appendix A) |
|---|---|---|
| `app.home` | en, nl, de, fr | “SheetSlicer home” (accessible name of the header logo button) |
| `home.heroSub` | en, nl, de, fr | “Drop in a messy CSV file. SheetSlicer cleans it up, …” |
| `app.toastOldXls` | en, nl, de, fr | “That is the old .xls Excel format, which SheetSlicer cannot open. …” |
| `app.toastTooBig` | en, nl, de, fr | “That file is larger than 100 MB. SheetSlicer is built for everyday spreadsheets …” |
| `xlsx.formulaNote` | en, nl, de, fr | “… SheetSlicer imports the last calculated values …” (`one`/`other` forms) |
| `adapter.jsonTooLarge` | en, nl, de, fr | “… above SheetSlicer’s safety limit. …” |
| `adapter.xmlTooLarge` | en, nl, de, fr | “… above SheetSlicer’s safety limit. …” |
| `adapter.xmlEntitiesRefused` | en, nl, de, fr | “… which SheetSlicer refuses for safety. …” |
| `adapter.xmlExternalDtd` | en, nl, de, fr | “… which SheetSlicer refuses for safety …” |
| `adapter.odsTooLarge` | en, nl, de, fr | “… above SheetSlicer’s safety limit. …” |
| `adapter.odsEntities` | en, nl, de, fr | “… which SheetSlicer refuses for safety. …” |
| `adapter.odsTooWide` | en, nl, de, fr | “Worksheet "{name}" is wider than SheetSlicer’s limit ({max} columns).” |
| `adapter.odsTooManyRows` | en, nl, de, fr | “Worksheet "{name}" is larger than SheetSlicer’s limit ({max} rows). …” |
| `adapter.xlsxTooLarge` | en, nl, de, fr | “This worksheet is larger than SheetSlicer’s limit ({max} rows). …” |
| `cat.changeType.desc` | en, nl, de, fr | “Tell SheetSlicer how to interpret this column.” |

Notes for the lead’s wording pass (no translations proposed here, per tasking):

- `app.home` differs in shape per locale already (en/nl “SheetSlicer home”, de “SheetSlicer Start”, fr “Accueil SheetSlicer”) — it is the logo button’s accessible name, so it should stay a short brand+home label in each locale.
- German uses the possessive/clitic form “SheetSlicers …” in several adapter strings; French uses “la limite de SheetSlicer”; Dutch “de veiligheidslimiet van SheetSlicer” — the replacement must fit each grammar, a mechanical find/replace will produce broken possessives in de/en (“DataFlow’s” vs “DataFlows”).
- `xlsx.formulaNote` is pluralized (`{count}`) in all locales — keep `{count}` intact in both forms.

### 2.3 i18n mechanism (what the rebrand can safely touch)

- Values only: changing the 60 values above is a zero-risk edit for types/parity as long as `{placeholders}` are preserved.
- Keys (`app.home`, `adapter.*`, …) are internal identifiers referenced from components; renaming keys is unnecessary churn and would require touching every call site (864 `t()` calls, §2.4). **Recommendation: keep all keys unchanged.**
- The runtime English fallback (`src/lib/i18n.ts:99`) means a missing translation degrades to English rather than crashing — convenient during the transition, but it can also mask a forgotten locale edit; the Appendix A checklist (grep each locale file for `sheetslicer` until zero hits) is the reliable gate.

### 2.4 Hardcoded visible strings in `.svelte` files (i18n bypasses)

Method: sampled all components + `App.svelte` — counted `t()` call sites (**857 `t('…')` + 7 dynamic `t(\`…\`)` = 864**) and extracted literal text nodes (`>text<`) and literal `title=`/`placeholder=`/`aria-label=` attributes.

Findings — prose coverage is effectively complete; the only bypasses are:

| Location | Literal | Assessment |
|---|---|---|
| `src/App.svelte:560` | `Sheet<span class="text-accent">Slicer</span>` (header logo wordmark) | **Must change with the rebrand.** This is the one hardcoded brand string in components. It is *separate* from `app.home` (`src/App.svelte:555`, the button’s `aria-label={t('app.home')}`) — both must be updated together or visible name and accessible name diverge (§5). |
| `src/components/ExportWizard.svelte:435,440,445,450,455,460` | `Excel (.xlsx)`, `CSV (.csv)`, `TSV (.tsv)`, `JSON (.json)`, `XML (.xml)`, `ODS (.ods)` | Format proper-nouns as option titles (subtitles are localized via `export.*Sub`). Acceptable; no brand content. |
| `src/components/Editor.svelte:1772` | `—` (empty-cell placeholder) | Language-neutral glyph. Same glyph also at `ImportWizard.svelte:1127,1223,1354,1418`, `MergeWizard.svelte:855`, `RecipesPanel.svelte:549`. |
| `src/components/Editor.svelte:1969–1970` | `‹` / `›` (move-column buttons) | Glyph content, but the buttons carry localized `title` + `aria-label` (`editor.moveLeftAria` etc.) on the same lines — accessible name is fine. |
| `src/components/ImportWizard.svelte:1113,1211,1351,1415` / `MergeWizard.svelte:843` / `PreviewDialog.svelte:124` | `#` (row-number header) | Symbolic, not prose. |
| `src/components/MergeWizard.svelte:458`, `PreviewDialog.svelte:83` | `→` | Symbolic. |
| `src/components/SplitMergeDialog.svelte:265–266` | `↑` / `↓` | Symbolic. |
| `src/components/ImportWizard.svelte:1059–1068` | `,` / `.` (separator picker options) | Functional literals (actual characters inserted), must stay literal. |

No literal `title=`, `placeholder=` or `aria-label=` prose attributes were found — every such attribute in components is a `t(…)` binding. No English sentences are hardcoded in components. Two non-component hardcoded brand surfaces sit outside `.svelte` files and are easy to miss in a components-only sweep: `index.html` (title/description/favicon, §4) and the header logo above.

---

## 3. Persistence compatibility audit

### 3.1 What exists

**IndexedDB** (`src/lib/storage.ts`):

- Database name: **`sheetslicer`** (`storage.ts:56`, `const DB_NAME = 'sheetslicer'`)
- Database version: **1** (`storage.ts:295`, `indexedDB.open(DB_NAME, 1)`)
- Object store: **`projects`** (`storage.ts:57`), created on upgrade with `{ keyPath: 'id' }` (`storage.ts:296–299`)
- Record schema: v2 workbooks (`StoredWorkbook`, `storage.ts:31–41`, `version: 2`, `sheets[]` with `columns`/`rows`/`frozenColumnIds?`/`source?`); legacy v1 single-dataset “project” records (no `version`, top-level `columns`/`rows`) are migrated on read (`storage.ts:209–224`) — the record *shape* is therefore also a compat surface.
- Persistence cap: workbooks over `PERSIST_CELL_CAP = 250_000` cells are session-only (`storage.ts:54,285–287`) — unchanged by branding, but seeded regression data must stay under the cap (§3.3).

**localStorage keys (7)** — every key in the app:

| Key | Defined at | Holds |
|---|---|---|
| `sheetslicer-theme` | `src/App.svelte:127` (write); **`index.html:13` (pre-paint read — a second, easily missed copy)** | `light`/`dark` theme choice |
| `sheetslicer-locale` | `src/lib/i18n.svelte.ts:21` | manual language override (`en`/`nl`/`de`/`fr`) |
| `sheetslicer-filter-presets-v1` | `src/lib/presets.ts:18` | view presets (JSON array, max 30) |
| `sheetslicer-cleaning-profiles-v1` | `src/lib/profiles.ts:42` | cleaning profiles (JSON, max 20) |
| `sheetslicer-import-profiles-v1` | `src/lib/import-profiles.ts:52` | import profiles, payload `version: 1` (`import-profiles.ts:48`) |
| `sheetslicer-recipes-v1` | `src/lib/recipes.ts:348` | recipes; payload carries `formatVersion: 1` + `version: 1` (`recipes.ts:91–93`), future versions rejected (`recipes.ts:274–280`) |
| `sheetslicer-export-templates-v1` | `src/lib/export-templates.ts:48` | export templates (JSON, max 30) |

There is no `sessionStorage` use anywhere in `src/` or `index.html`. All reads are wrapped in try/catch (storage-unavailable degradation), which is precisely why a wrong rename fails *silently* — the app boots, shows empty state, and user data “disappears” with no error.

### 3.2 Identifiers that MUST NOT change (data compatibility)

**Must not change — renaming orphans user data:**

1. IndexedDB name `sheetslicer`, version `1`, store `projects`, `keyPath: 'id'` (`storage.ts:56–57,295,298`). A renamed DB is a brand-new empty database; every saved workbook vanishes from the user’s perspective. (Raising the version with a migration that copies stores would be a deliberate data-migration project — not a rebrand task.)
2. All 7 localStorage keys listed above. Renaming any of them resets that preference/library to empty (theme flashes/resets, language override lost, presets/profiles/recipes/templates gone). The theme key is doubly dangerous: it is read by the inline pre-paint script in `index.html:13` *and* written from `App.svelte:127` — a one-sided rename breaks theme persistence in a way unit tests won’t see.
3. Stored payload shapes: `StoredWorkbook.version === 2` discriminator and the v1-record tolerance in `storedRecordToWorkbook` (`storage.ts:166–227`); profile/recipe `version`/`formatVersion` fields (`import-profiles.ts:48`, `recipes.ts:91–93`). Changing write shapes without keeping read tolerance breaks round-trips of existing data.

**Should not change silently — exported-file compatibility (not user storage):**

4. XML generated-namespace URN `urn:sheetslicer:namespace:{prefix}` (`src/lib/formats/xml-writer.ts:409`; asserted by `src/lib/formats/xml.test.ts:397`). The importer preserves arbitrary namespace URIs, so old files still import either way — but changing the URN changes the semantics of every exported file that relied on a generated declaration, and breaks the golden expectation. Change only as a deliberate, tested decision.
5. Default sheet/workbook fallback name `SheetSlicer data` (`csv-adapter.ts:81`, `json-adapter.ts:119`, `ods-adapter.ts:79`, `xlsx-adapter.ts:139`, `xml-adapter.ts:417`, `ImportWizard.svelte:161,881`, `xlsx-writer.ts:33,448`, `excel.ts:143`, `ods-writer.ts:243,247`). Cosmetic and safe to rebrand — it only surfaces when a file/sheet has no name — but it changes exported filenames/sheet names for empty-name inputs.

**Safe to rebrand (no reader depends on them):**

6. XLSX core/app properties `<Application>SheetSlicer</Application>`, creator “SheetSlicer”, title “Exported with SheetSlicer” (`src/lib/xlsx-writer.ts:237,241`) and ODS `<meta:generator>SheetSlicer</meta:generator>` (`src/lib/formats/ods-writer.ts:224`). Verified: no import path reads Application/Creator/generator values back (grep of `xlsx-import.ts`, `xlsx-adapter.ts`, `ods-import.ts`, `ods-adapter.ts` — no hits). Changing them only changes file metadata.
7. Download fallback filenames `sheetslicer-export` (`Editor.svelte:1230`, `ExportWizard.svelte:316`) and `sheetslicer-recipes.json` (`RecipesPanel.svelte:289`). Cosmetic.
8. Package/deployment identifiers: `package.json` name/description (`package.json:2,5`), Docker service/container/image `sheetslicer` and env `SHEETSLICER_PORT` (`docker-compose.yml:11–18`, `README.md:97,101`). No user *data* depends on these, but renaming breaks existing `docker compose` users’ commands/env and the GHCR package — treat as a deployment-migration decision, not part of the app rebrand (risk R-07).

Existing tests that pin the old identifiers (they will fail loudly if src changes without test changes — useful canaries, but note they are *updated* alongside any intentional rename, which is why §3.3’s seed-with-literals test matters): `tests/app.spec.ts:952–984` (literal DB name/version/store), `:14,1219,1230,1243,1389,1608` (literal `sheetslicer-locale` / `sheetslicer-import-profiles-v1`), `src/lib/storage.test.ts:148–205` (fake IDB — but see the gap noted in §1.3), `src/lib/productivity.test.ts:64,107,124`, `src/lib/recipes.test.ts:115`, `src/lib/export-templates.test.ts:140`, `src/lib/formats/xml.test.ts:397`.

### 3.3 Designed regression test (textual design — not implemented)

Purpose: prove that a browser profile carrying pre-rebrand SheetSlicer data works unchanged under the DataFlow build. Best home: a new Playwright spec (e.g. `tests/rebrand-compat.spec.ts`, or appended to `tests/app.spec.ts`) run by the lead’s e2e pass, **plus** a cheap unit assertion (step 0). Seed values must be **string literals in the test**, never imported app constants — otherwise renaming the constants renames the seed too and the test proves nothing.

0. **Unit guard (cheap, runs in `pnpm test`):** extend the fake IndexedDB in `src/lib/storage.test.ts` to record the arguments of `indexedDB.open(...)` and assert `open` was called with `('sheetslicer', 1)` and that transactions target store `'projects'`. (Today the fake discards both — `storage.test.ts:195`.)
1. **Seed pre-rebrand state** via `page.addInitScript` (runs before app code), using literals:
   - IndexedDB: open `'sheetslicer'` version `1`; on upgrade create store `'projects'` (`keyPath: 'id'`); `put` (a) a v2 workbook record (`id: 'wb-rebrand-1'`, two sheets, columns/rows, a `frozenColumnIds` entry, an active sheet) and (b) a legacy v1 project record (`id: 'legacy-1'`, top-level `columns`/`rows`, no `version` field) — same shape as `tests/app.spec.ts:952–984`. Keep both well under the 250k-cell cap.
   - localStorage: set all 7 keys — `sheetslicer-theme = 'dark'`, `sheetslicer-locale = 'nl'`, and one valid entry each under `sheetslicer-filter-presets-v1`, `sheetslicer-cleaning-profiles-v1`, `sheetslicer-import-profiles-v1`, `sheetslicer-recipes-v1` (with `formatVersion: 1`), `sheetslicer-export-templates-v1`, shaped to each module’s accepted stored format (see `parseStoredProfiles` at `import-profiles.ts:105`, `parseStoredRecipes` at `recipes.ts:351`, and the load/parse helpers in `presets.ts`, `profiles.ts`, `export-templates.ts`).
2. **Load** `/` and assert visibility: recents on Home show both seeded workbooks; the document is in dark theme (`data-theme="dark"` on `<html>` — proves the `index.html` pre-paint read still finds the theme key); the UI renders in Dutch (proves `sheetslicer-locale` survived). Open the v2 workbook: assert both sheet tabs, seeded cell values, and the frozen column; assert the seeded preset/profile/recipe/template appear in their respective panels/menus.
3. **Edit → reload:** change a cell, wait for `data-testid="save-status"` to reach `data-status="saved"`, reload the page, reopen the workbook, assert the edited value persisted. (This proves the write path still targets the same DB/store the seed used.)
4. **Export:** export to CSV (and/or XLSX) and assert a non-empty download containing the edited value.
5. **No-orphan assertion:** assert `indexedDB.databases()` (Chromium) still contains a database named `'sheetslicer'` holding the records — i.e. no shadow empty database was created under a new name. (Guard with a skip on engines without `databases()`.)
6. **Negative control (one-time, manual during development):** temporarily rename `DB_NAME` in a scratch checkout and confirm this test fails at step 2 — proving the test actually guards the contract.

If the lead ever *does* migrate identifiers (not recommended for a rebrand), the same seed becomes the migration fixture: assert old storage is read, copied to the new identifiers, and only then cleaned up.

---

## 4. PWA audit

**There is no PWA in this app.** Evidence:

- No `public/` directory; no `*.webmanifest`/`manifest.json` anywhere in the repo (source or `dist/` — `dist/` contains only `index.html` + `assets/`).
- No `vite-plugin-pwa`, workbox, or `registerSW` in `package.json` / `vite.config.ts` (plugins are only `@sveltejs/vite-plugin-svelte` and `@tailwindcss/vite`, `vite.config.ts:6`); no `navigator.serviceWorker` registration anywhere in `src/`; the only “manifest” hits in the codebase are ODS container entries (`META-INF/manifest.xml`, `src/lib/formats/ods-writer.ts:200–208`) and CI container-image manifests — unrelated.
- Nginx (`nginx/default.conf.template`) serves hashed `/assets/` as immutable (`max-age=31536000`), `/index.html` as `no-cache`, with an SPA fallback at `/` — a hosting cache strategy, not a service-worker strategy.

The only install/metadata surface today is in `index.html`:

| Element | Location | Rebrand action |
|---|---|---|
| `<title>SheetSlicer — From raw data to polished spreadsheets</title>` | `index.html:9` | **Must change** (browser tab, history, bookmarks). |
| `<meta name="description" content="SheetSlicer — …">` | `index.html:6` | **Must change.** |
| `<link rel="icon" … href="data:image/svg+xml,…">` (inline blue rounded-square grid glyph; accent `#2563eb`) | `index.html:8` | **Must change** if the logo/glyph changes. Note it is a data-URI — there is no icon file to rename, and no `apple-touch-icon` exists. |
| `<meta name="theme-color" content="#0b1220">` | `index.html:7` | Change **only if** the palette changes; `#0b1220` equals the dark `--bg` token (`src/app.css:33`), so keep the two in sync. |
| Pre-paint theme script reading `sheetslicer-theme` | `index.html:11–17` | **Must stay** keyed to the same localStorage key (§3.1) — it is not PWA metadata, but it sits in the same `<head>` sweep and is the easiest line to break accidentally. |

Manifest fields (`name`/`short_name`/`theme_color` vs `scope`/`start_url`): **none exist to change or preserve.** If a manifest is introduced as part of — or after — the rebrand, `name`/`short_name` should carry the new brand while `scope`/`start_url` should be `/` (the app is a single-route SPA served from root with an SPA fallback; there are no deep links to preserve). Adding a service worker is out of scope for a rename and would interact with the current immutable-assets/`no-cache`-HTML nginx rules — flag as a separate decision, not a rebrand task.

---

## 5. Accessibility / responsive quick scan (rebrand-regression lens)

Scope note: only issues a *rebrand* could plausibly cause are flagged; pre-existing findings are recorded as baseline.

**Baseline (good, and already covered by tests):**

- Landmarks: `<header>` (`src/App.svelte:554`) and `<main>` (`src/App.svelte:627`); toast region `role="status"` (`src/App.svelte:767`); labelled `<aside>` panels (`Editor.svelte:1817,1928`, `RecipesPanel.svelte:324`, `TransformPanel.svelte:149`); dialogs use `role="dialog"` + `aria-modal` + labelled title with a focus trap and focus restoration (`src/components/Dialog.svelte:27–57`). Playwright covers focus-trapping (`tests/app.spec.ts:336`), Escape handling (`:604`), and 320px no-overflow (`:313`).
- Icon buttons: 163 `<button>` elements across `App.svelte` + components; a scripted scan found **0 icon-only buttons without an accessible name** (every icon-only button has `aria-label` and/or `title`, typically a localized `t(…)`; 133 `aria-label` occurrences across `App.svelte` + components). The shared close button in `Dialog.svelte` uses `aria-label={t('common.close')}`.
- Focus styles: there is **no global `:focus-visible` rule** in `src/app.css` (145 lines; the only explicit outline is `.cell-input` at `app.css:141–142`, plus an inline `outline-accent` on the rename input at `Editor.svelte:1679`). Buttons rely on browser defaults — this is pre-existing, not a rebrand regression, unless the logo/header restyle removes outlines.
- Breakpoints: stock Tailwind (no custom `screens` in `app.css`): `sm:` ×39, `md:` ×1 (`App.svelte:565`, the “files stay on your device” span), `lg:` ×3 (`Editor.svelte:1804` type chips, `MergeWizard.svelte:693` grid, `SheetTabs.svelte:146` hint). One arbitrary media query: `[@media(hover:none)]` on the column-menu button (`Editor.svelte:1711`).

**Rebrand-specific flags:**

1. **Logo accessible name vs visible name (the one real risk).** The header logo is a `<button aria-label={t('app.home')}>` (`App.svelte:555`) wrapping the *hardcoded* visible wordmark `Sheet<span>Slicer</span>` (`App.svelte:560`). `app.home`’s text (“SheetSlicer home” etc., Appendix A) is the accessible name. If only one of the two is rebranded, screen-reader name and visible text diverge (WCAG “label in name” concern) and voice-control users saying the visible name won’t match. **Update both together.** There is currently no `<img>` logo and no `alt` text anywhere in the header (the mark is a Lucide `Table2` icon component + text span) — if the rebrand replaces it with an `<img>`, the image must get `alt=""` (decorative, since the button is named) or a matching descriptive `alt`; do not ship an unlabelled `<img>` inside the button.
2. **`<title>` / language.** `index.html:9` title is hardcoded (change with the brand). `<html lang="en">` (`index.html:2`) is corrected at runtime to the active locale (`i18n.svelte.ts:29,53`) — no change needed, but don’t let the rebrand “fix” it by hardcoding the new brand language.
3. **Header width at 320px.** The header is a non-wrapping flex row (`App.svelte:554`). “DataFlow” is shorter than “SheetSlicer”, so risk is low — but if the new lockup adds a wider icon/badge, re-check the existing 320px overflow tests (`tests/app.spec.ts:313`) before/after.
4. **Two pre-existing `pnpm check` a11y warnings** (`Editor.svelte:1309` drag div, `:1990` menu tabindex) are baseline noise; the rebrand should neither fix nor worsen them, and the warning count staying at 12 is a cheap regression signal.

---

## 6. Risk register

Severity = impact on users/data if it happens unnoticed. Likelihood assumes a straightforward rename sweep without the mitigations.

| ID | Risk | Severity | Evidence | Mitigation |
|---|---|---|---|---|
| R-01 | Renaming IndexedDB `sheetslicer` / store `projects` / version `1` orphans **all** saved workbooks (silent: app boots to empty state, no error) | **Critical** | `storage.ts:56–57,295,298`; all reads fail-soft (`storage.ts:345–358` return `[]`/`null`) | Keep the literals forever (brand ≠ identifier). Add the §3.3 seed-with-literals regression test (Playwright + unit `open()`-args guard, step 0). |
| R-02 | Renaming any of the 7 `sheetslicer-*` localStorage keys resets that data; theme key has **two** copies (`index.html:13` pre-paint read + `App.svelte:127` write) so a one-sided rename breaks dark-mode persistence invisibly | **High** | §3.1 table; try/catch-swallowed reads throughout | Keep all keys. If migration is ever required: read old → write new → verify → delete old, in *both* theme locations atomically, validated by the §3.3 test. |
| R-03 | Tests updated in lockstep with a rename mask data loss (seeds use the same literals as the app); also the storage unit fake ignores DB name/version, so `pnpm test` alone would stay green through an R-01 accident | **High** | `storage.test.ts:195,198`; literal seeds in `tests/app.spec.ts:952,1219,1608` | §3.3 test seeds with *hardcoded literals independent of app constants*; add the `open('sheetslicer', 1)` assertion to the unit fake. |
| R-04 | Branded i18n value missed in one locale → mixed-brand UI; grammar traps (de “SheetSlicers”, fr word order in `app.home`, en possessive “SheetSlicer’s”) make blind find/replace produce broken strings | **Medium** | Appendix A (60 entries, 15 keys × 4 locales) | Work from the Appendix A checklist; finish with `grep -ri sheetslicer src/lib/locales/` = 0 hits; consider a guard test asserting no `/sheetslicer/i` match in any dictionary value after the rebrand. |
| R-05 | Hardcoded brand surfaces outside the locale files are missed: header wordmark (`App.svelte:560`), `index.html` title/description/favicon | **Medium** | §2.4, §4 | Include `App.svelte`, `index.html` in the sweep grep (`grep -rni sheetslicer src index.html`) and re-run `pnpm test`/`pnpm check`. |
| R-06 | Exported-file identity inconsistency: docProps/ODS generator/default sheet names/`urn:sheetslicer:namespace:` still say SheetSlicer (or, conversely, the XML URN is changed casually and breaks `xml.test.ts:397` semantics) | **Medium–Low** | `xlsx-writer.ts:237,241`, `ods-writer.ts:224`, `xml-writer.ts:409`, `xml.test.ts:397`; fallback names §3.2 item 5–6 | Decide per identifier using §3.2: metadata/fallback names = safe to rebrand; XML URN = change only deliberately with writer+test updated together. |
| R-07 | Deployment identifiers renamed (`package.json` name, Docker service/container/image, `SHEETSLICER_PORT`) break existing compose/GHCR users and scripts | **Medium–Low** | `package.json:2`, `docker-compose.yml:11–18`, `README.md:97,101` | Treat as a separate deployment migration (aliases/docs), not bundled silently into the app rename. |
| R-08 | File/import renames break lazy XML/ODS adapter registration → formats vanish from the wizard | **Low** (but confusing failure) | `registry.ts:73–83`, `xml-adapter.ts:696–697`, `ods-adapter.ts:222–223`, `ImportWizard.svelte:242,247` | Prefer no file renames in the rebrand; if files move, verify `formats.test.ts` + the per-format Playwright journeys (`tests/app.spec.ts:88,124,161`). |
| R-09 | Placeholder/plural breakage during i18n rewording (`{count}`, `{name}`, `{max}` dropped in one locale/form) — not enforced by types or existing tests | **Low** | `i18n.test.ts` (key presence only); baseline script §2.1 found 0 mismatches | Re-run the §2.1 parity+placeholder script after edits; keep placeholders byte-identical. |
| R-10 | Logo restyle regresses a11y: accessible name (`app.home`) diverges from visible wordmark, or a new `<img>` ships with missing/wrong `alt`; header overflows at 320px if lockup widens | **Low** | §5 flags 1 & 3; `App.svelte:554–561` | Update `app.home` + wordmark together; decorative `alt=""` for img-in-button; re-run 320px + focus Playwright tests (`tests/app.spec.ts:313,336,604`). |
| R-11 | Stale docs/screenshots/README alt text (“SheetSlicer editor”, `README.md:17`) undermine the rebrand cosmetically | **Low** | `README.md:1,5,17,…` | Docs sweep separate from code; screenshots in `docs/*.png` retain old branding until re-shot. |

**Bottom line for the lead:** the rebrand is safe as a *presentation-layer* change — 60 i18n values, the header wordmark, `index.html` title/description/favicon, exported-file metadata, and docs. It becomes data-destructive only if it touches the storage identifiers in §3.2 (items 1–3) or the deployment identifiers (item 8). Recommended invariants: keep DB name/version/store, all 7 localStorage keys, all i18n keys, and all payload `version`/`formatVersion` fields byte-identical; add the §3.3 regression test before any rename lands.

---

## Appendix A — Every “SheetSlicer” i18n string, by locale

Generated by script from the dictionary objects (keys whose value contains `/sheetslicer/i` in any locale). 15 keys × 4 locales = 60 entries. Rebrand gate: after editing, this list must be empty in all four files.

| Key | Locale | Line in `src/lib/locales/<locale>.ts` | Text |
|---|---|---|---|
| `adapter.jsonTooLarge` | en | 620 | This JSON file is larger than 100 MB, above SheetSlicer’s safety limit. Split it into smaller files first. |
| `adapter.jsonTooLarge` | nl | 599 | Dit JSON-bestand is groter dan 100 MB, boven de veiligheidslimiet van SheetSlicer. Splits het in kleinere bestanden. |
| `adapter.jsonTooLarge` | de | 768 | Diese JSON-Datei ist größer als 100 MB und überschreitet SheetSlicers Sicherheitslimit. Teile sie in kleinere Dateien. |
| `adapter.jsonTooLarge` | fr | 768 | Ce fichier JSON dépasse 100 Mo, la limite de sécurité de SheetSlicer. Divisez-le en fichiers plus petits. |
| `adapter.odsEntities` | en | 666 | This spreadsheet declares XML entities, which SheetSlicer refuses for safety. Re-save the file from your spreadsheet application and try again. |
| `adapter.odsEntities` | nl | 645 | Deze spreadsheet declareert XML-entiteiten, wat SheetSlicer om veiligheidsredenen weigert. Sla het bestand opnieuw op vanuit je spreadsheetprogramma. |
| `adapter.odsEntities` | de | 814 | Diese Tabelle deklariert XML-Entitäten, was SheetSlicer aus Sicherheitsgründen ablehnt. Speichere die Datei erneut aus deiner Tabellenanwendung. |
| `adapter.odsEntities` | fr | 814 | Ce tableur déclare des entités XML, ce que SheetSlicer refuse pour des raisons de sécurité. Réenregistrez le fichier depuis votre application de tableur. |
| `adapter.odsTooLarge` | en | 661 | This ODS file is larger than 100 MB, above SheetSlicer’s safety limit. Split it into smaller files first. |
| `adapter.odsTooLarge` | nl | 640 | Dit ODS-bestand is groter dan 100 MB, boven de veiligheidslimiet van SheetSlicer. Splits het in kleinere bestanden. |
| `adapter.odsTooLarge` | de | 809 | Diese ODS-Datei ist größer als 100 MB und überschreitet SheetSlicers Sicherheitslimit. Teile sie in kleinere Dateien. |
| `adapter.odsTooLarge` | fr | 809 | Ce fichier ODS dépasse 100 Mo, la limite de sécurité de SheetSlicer. Divisez-le en fichiers plus petits. |
| `adapter.odsTooManyRows` | en | 669 | Worksheet "{name}" is larger than SheetSlicer’s limit ({max} rows). Split it into smaller sheets first. |
| `adapter.odsTooManyRows` | nl | 648 | Werkblad "{name}" is groter dan de limiet van SheetSlicer ({max} rijen). Splits het in kleinere werkbladen. |
| `adapter.odsTooManyRows` | de | 817 | Blatt "{name}" ist größer als SheetSlicers Limit ({max} Zeilen). Teile es in kleinere Blätter. |
| `adapter.odsTooManyRows` | fr | 817 | La feuille "{name}" dépasse la limite de SheetSlicer ({max} lignes). Divisez-la en feuilles plus petites. |
| `adapter.odsTooWide` | en | 668 | Worksheet "{name}" is wider than SheetSlicer’s limit ({max} columns). |
| `adapter.odsTooWide` | nl | 647 | Werkblad "{name}" is breder dan de limiet van SheetSlicer ({max} kolommen). |
| `adapter.odsTooWide` | de | 816 | Blatt "{name}" ist breiter als SheetSlicers Limit ({max} Spalten). |
| `adapter.odsTooWide` | fr | 816 | La feuille "{name}" est plus large que la limite de SheetSlicer ({max} colonnes). |
| `adapter.xlsxTooLarge` | en | 680 | This worksheet is larger than SheetSlicer’s limit ({max} rows). Split it into smaller sheets first. |
| `adapter.xlsxTooLarge` | nl | 659 | Dit werkblad is groter dan de limiet van SheetSlicer ({max} rijen). Splits het in kleinere werkbladen. |
| `adapter.xlsxTooLarge` | de | 828 | Dieses Blatt ist größer als SheetSlicers Limit ({max} Zeilen). Teile es in kleinere Blätter. |
| `adapter.xlsxTooLarge` | fr | 828 | Cette feuille dépasse la limite de SheetSlicer ({max} lignes). Divisez-la en feuilles plus petites. |
| `adapter.xmlEntitiesRefused` | en | 644 | This XML declares entities (<!ENTITY>), which SheetSlicer refuses for safety. Remove the DOCTYPE entity declarations and inline the values, then try again. |
| `adapter.xmlEntitiesRefused` | nl | 623 | Dit XML-bestand declareert entiteiten (<!ENTITY>), wat SheetSlicer om veiligheidsredenen weigert. Verwijder de DOCTYPE-entiteitdeclaraties en voeg de waarden inline in. |
| `adapter.xmlEntitiesRefused` | de | 792 | Dieses XML deklariert Entitäten (<!ENTITY>), was SheetSlicer aus Sicherheitsgründen ablehnt. Entferne die DOCTYPE-Entity-Deklarationen und füge die Werte inline ein. |
| `adapter.xmlEntitiesRefused` | fr | 792 | Ce XML déclare des entités (<!ENTITY>), ce que SheetSlicer refuse pour des raisons de sécurité. Supprimez les déclarations d’entités DOCTYPE et intégrez les valeurs en ligne. |
| `adapter.xmlExternalDtd` | en | 645 | This XML references an external DTD, which SheetSlicer refuses for safety (external resources are never fetched). Remove the DOCTYPE reference and try again. |
| `adapter.xmlExternalDtd` | nl | 624 | Dit XML-bestand verwijst naar een externe DTD, wat SheetSlicer om veiligheidsredenen weigert (externe bronnen worden nooit opgehaald). Verwijder de DOCTYPE-verwijzing. |
| `adapter.xmlExternalDtd` | de | 793 | Dieses XML verweist auf eine externe DTD, was SheetSlicer aus Sicherheitsgründen ablehnt (externe Ressourcen werden nie abgerufen). Entferne den DOCTYPE-Verweis. |
| `adapter.xmlExternalDtd` | fr | 793 | Ce XML référence une DTD externe, ce que SheetSlicer refuse pour des raisons de sécurité (les ressources externes ne sont jamais récupérées). Supprimez la référence DOCTYPE. |
| `adapter.xmlTooLarge` | en | 643 | This XML file is larger than 100 MB, above SheetSlicer’s safety limit. Split it into smaller files first. |
| `adapter.xmlTooLarge` | nl | 622 | Dit XML-bestand is groter dan 100 MB, boven de veiligheidslimiet van SheetSlicer. Splits het in kleinere bestanden. |
| `adapter.xmlTooLarge` | de | 791 | Diese XML-Datei ist größer als 100 MB und überschreitet SheetSlicers Sicherheitslimit. Teile sie in kleinere Dateien. |
| `adapter.xmlTooLarge` | fr | 791 | Ce fichier XML dépasse 100 Mo, la limite de sécurité de SheetSlicer. Divisez-le en fichiers plus petits. |
| `app.home` | en | 12 | SheetSlicer home |
| `app.home` | nl | 7 | SheetSlicer home |
| `app.home` | de | 10 | SheetSlicer Start |
| `app.home` | fr | 10 | Accueil SheetSlicer |
| `app.toastOldXls` | en | 67 | That is the old .xls Excel format, which SheetSlicer cannot open. In Excel, choose “Save as” → Excel Workbook (.xlsx), then try again. |
| `app.toastOldXls` | nl | 58 | Dat is het oude .xls Excel-formaat, dat SheetSlicer niet kan openen. Kies in Excel “Opslaan als” → Excel-werkmap (.xlsx) en probeer het opnieuw. |
| `app.toastOldXls` | de | 365 | Das ist das alte .xls-Excel-Format, das SheetSlicer nicht öffnen kann. Wähle in Excel „Speichern unter“ → Excel-Arbeitsmappe (.xlsx) und versuche es erneut. |
| `app.toastOldXls` | fr | 365 | C’est l’ancien format Excel .xls, que SheetSlicer ne peut pas ouvrir. Dans Excel, choisissez « Enregistrer sous » → Classeur Excel (.xlsx), puis réessayez. |
| `app.toastTooBig` | en | 70 | That file is larger than 100 MB. SheetSlicer is built for everyday spreadsheets — try splitting the file first. |
| `app.toastTooBig` | nl | 61 | Dat bestand is groter dan 100 MB. SheetSlicer is gemaakt voor alledaagse spreadsheets — splits het bestand eerst. |
| `app.toastTooBig` | de | 366 | Diese Datei ist größer als 100 MB. SheetSlicer ist für alltägliche Tabellen gedacht — teile die Datei evtl. zuerst. |
| `app.toastTooBig` | fr | 366 | Ce fichier dépasse 100 Mo. SheetSlicer est conçu pour les tableurs du quotidien — essayez d’abord de diviser le fichier. |
| `cat.changeType.desc` | en | 752 | Tell SheetSlicer how to interpret this column. |
| `cat.changeType.desc` | nl | 730 | Vertel SheetSlicer hoe deze kolom geïnterpreteerd moet worden. |
| `cat.changeType.desc` | de | 898 | SheetSlicer sagen, wie diese Spalte zu interpretieren ist. |
| `cat.changeType.desc` | fr | 898 | Indiquer à SheetSlicer comment interpréter cette colonne. |
| `home.heroSub` | en | 31 | Drop in a messy CSV file. SheetSlicer cleans it up, lets you sort, filter and tidy the columns — then exports a professional Excel file. No formulas, no menus, no account. |
| `home.heroSub` | nl | 24 | Sleep een rommelig CSV-bestand naar binnen. SheetSlicer maakt het schoon, laat je sorteren, filteren en kolommen ordenen — en exporteert daarna een professioneel Excel-bestand. Geen formules, geen menu’s, geen account. |
| `home.heroSub` | de | 319 | Wirf eine unordentliche CSV-Datei hinein. SheetSlicer bereinigt sie, lässt dich sortieren, filtern und Spalten ordnen — und exportiert dann eine professionelle Excel-Datei. Keine Formeln, keine Menüs, kein Konto. |
| `home.heroSub` | fr | 319 | Déposez un fichier CSV en désordre. SheetSlicer le nettoie, vous laisse trier, filtrer et ranger les colonnes — puis exporte un fichier Excel professionnel. Aucune formule, aucun menu, aucun compte. |
| `xlsx.formulaNote` | en | 157 | one: “This worksheet contains {count} formula cell. SheetSlicer imports the last calculated values — formulas themselves are not kept.” / other: “This worksheet contains {count} formula cells. SheetSlicer imports the last calculated values — formulas themselves are not kept.” |
| `xlsx.formulaNote` | nl | 145 | one: “Dit werkblad bevat {count} formulecel. SheetSlicer importeert de laatst berekende waarden — formules zelf worden niet bewaard.” / other: “Dit werkblad bevat {count} formulecellen. SheetSlicer importeert de laatst berekende waarden — formules zelf worden niet bewaard.” |
| `xlsx.formulaNote` | de | 400 | one: “Dieses Blatt enthält {count} Formelzelle. SheetSlicer importiert die zuletzt berechneten Werte — Formeln selbst werden nicht behalten.” / other: “Dieses Blatt enthält {count} Formelzellen. SheetSlicer importiert die zuletzt berechneten Werte — Formeln selbst werden nicht behalten.” |
| `xlsx.formulaNote` | fr | 400 | one: “Cette feuille contient {count} cellule de formule. SheetSlicer importe les dernières valeurs calculées — les formules elles-mêmes ne sont pas conservées.” / other: “Cette feuille contient {count} cellules de formule. SheetSlicer importe les dernières valeurs calculées — les formules elles-mêmes ne sont pas conservées.” |

## Appendix B — Evidence index

| Claim | Evidence |
|---|---|
| 528 unit tests pass; typecheck clean; svelte-check 0 errors / 12 warnings | §1.1 command outputs (this session, untouched tree at `bbcb20b`) |
| 969-key parity, 0 placeholder mismatches | §2.1 script (Node, regex extraction over `src/lib/locales/*.ts`) + runtime `Object.keys` cross-check; also `src/lib/i18n.test.ts:49–68`, `TranslationDict` in `src/lib/locales/nl.ts:4`, `de.ts:7`, `fr.ts:7` |
| 864 `t()` call sites; hardcoded-string findings | §2.4 scan of `src/App.svelte` + `src/components/*.svelte` |
| DB `sheetslicer` v1, store `projects`, keyPath `id` | `src/lib/storage.ts:56–57,295–299` |
| 7 localStorage keys | `src/lib/presets.ts:18`, `profiles.ts:42`, `import-profiles.ts:52`, `recipes.ts:348`, `export-templates.ts:48`, `i18n.svelte.ts:21`, `App.svelte:127` + `index.html:13` |
| No manifest / service worker / `public/` | §4 (repo + `dist/` listing, `vite.config.ts:6`, `package.json` dependencies) |
| 163 buttons, 0 icon-only without a name | §5 scripted scan of `src/App.svelte` + `src/components/*.svelte` |
| Breakpoints `sm`×39 / `md`×1 / `lg`×3 | §5 grep over components; no custom `screens` in `src/app.css` |
