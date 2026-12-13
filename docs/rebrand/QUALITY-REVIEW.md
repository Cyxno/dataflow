# Quality Review — DataFlow rebrand implementation (Phase E)

- Repo: `/home/node/sheetslicer`, branch `feat/dataflow-rebrand-foundation`, uncommitted changes on top of baseline `bbcb20b` + tag `v0.5.0` (42 files changed per `git diff HEAD --stat`, plus untracked `public/`, `src/components/DataFlowMark.svelte`, `src/lib/storage-compat.test.ts`, `tests/rebrand-compat.spec.ts`)
- Baseline for comparison: `docs/rebrand/QUALITY-BASELINE.md` (528 tests passed, typecheck clean, svelte-check 0 errors / 12 warnings)
- Method: read-only review. Ran `pnpm test`, `pnpm typecheck`, `pnpm check`; re-ran the i18n parity/placeholder/brand script; grepped the full tree; read the new tests, manifest, and icon files (PNG headers + visual check). **Playwright e2e not run** (per tasking — lead runs it); one finding below (M-1) is a static prediction about that run.
- Note on timing: the working tree was still being edited during this review (the legacy-URN regression test in §4 appeared mid-review). All statements below describe the tree as verified at the end of the review (`git diff HEAD --stat`: 42 files, 215 insertions).

## Verdict: **approve-with-fixes**

No critical findings, no app-code blockers. The compatibility contract (IndexedDB + all 7 localStorage keys) is intact, i18n parity is exact with zero branded strings left, the XML URN change is safe and now regression-tested, and the manifest/icons are valid. One **major** defect must be fixed in the *new test* before the lead’s e2e run (M-1, a locator that will very likely trip Playwright strict mode); the remaining items are minor polish.

| ID | Severity | Finding |
|---|---|---|
| M-1 | **Major** | `tests/rebrand-compat.spec.ts:80` — `getByText('Jouw data. Jouw workflow.')` matches two visible elements (header tagline `App.svelte:565` + hero `h1` `Home.svelte:72`); existing suite uses `.first()` for this exact string (`tests/app.spec.ts:626,1221`). Likely strict-mode failure on the lead’s e2e run. Fix: add `.first()`. |
| m-1 | Minor | NL `home.heroSub` verb parallelism: “…laat je het verkennen, verbinden en transformeren in je browser — **en exporteer** het daarna strak.” The imperative breaks the “laat je …” construction. Native-speaker fix suggested in §2. |
| m-2 | Minor | `public/icons/icon-maskable-512.png` renders the mark’s nodes **black**, while `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon.svg` and `DataFlowMark.svelte` all draw them white (visually verified). Regenerate the maskable icon from the same artwork (with safe-zone padding). |
| m-3 | Minor | Compat coverage is split, not consolidated: new unit test guards DB constants + 1 of 7 keys; the other keys are guarded only by pre-existing suites/e2e (details §1.3). All keys are currently correct — this is a guard-strength nit, not a breakage. |
| m-4 | Minor | `src/app.css:3` — stale comment `/* SheetSlicer design tokens … */` missed by the sweep. Non-visible cosmetic. |
| — | None | Everything else in the checklist verified clean (§§1–6). |

---

## 1. Compatibility — storage identifiers frozen ✅

### 1.1 IndexedDB and localStorage keys (all literally unchanged)

| Identifier | Current code | Baseline value | ✓ |
|---|---|---|---|
| DB name | `export const DB_NAME = 'sheetslicer'` — `src/lib/storage.ts:63` | `'sheetslicer'` (`storage.ts:56` at baseline) | ✓ |
| Store | `export const STORE = 'projects'` — `src/lib/storage.ts:64`; opened with `indexedDB.open(DB_NAME, 1)` at `:302` | `'projects'`, version 1 | ✓ |
| `sheetslicer-theme` | `src/App.svelte:129` write; `index.html:20` pre-paint read — **both copies still the literal legacy key**, each with a “kept verbatim” comment | same | ✓ |
| `sheetslicer-locale` | `src/lib/i18n.svelte.ts:21` (`STORAGE_KEY`) | same | ✓ |
| `sheetslicer-filter-presets-v1` | `src/lib/presets.ts:18` | same | ✓ |
| `sheetslicer-cleaning-profiles-v1` | `src/lib/profiles.ts:42` | same | ✓ |
| `sheetslicer-import-profiles-v1` | `src/lib/import-profiles.ts:52` | same | ✓ |
| `sheetslicer-recipes-v1` | `src/lib/recipes.ts:348` | same | ✓ |
| `sheetslicer-export-templates-v1` | `src/lib/export-templates.ts:48` | same | ✓ |

Each key definition now carries a `// Legacy SheetSlicer-era key — FROZEN` comment — good.

**No shadow keys:** every `localStorage.getItem/setItem` in app code goes through the constants above or the two literal theme sites; there is no `dataflow-*` storage key anywhere in `src/`. The only `dataflow-` strings in app code are cosmetic download filenames (`dataflow-export` in `Editor.svelte:1230` / `ExportWizard.svelte:316`, `dataflow-recipes.json` in `RecipesPanel.svelte:289`) — intended and safe. (`__df-seeded` in `tests/rebrand-compat.spec.ts:36–37` is a test-only `sessionStorage` guard, not app code.)

### 1.2 New tests genuinely seed with literals ✅ (with the m-3 caveat)

- `src/lib/storage-compat.test.ts` (2 tests, both pass): asserts `DB_NAME === 'sheetslicer'` / `STORE === 'projects'` (`:17–20`) — importing the constants as the *assertion target* is correct here (a rename of the value fails the test); and seeds localStorage with the **literal** `'sheetslicer-import-profiles-v1'` (`:35–36`) then calls the real loader `loadImportProfiles()` (`:52`) — genuinely independent: renaming the app’s `KEY` constant would make the loader read a different key and this test would fail.
- `tests/rebrand-compat.spec.ts`: seeds **literals throughout** — `localStorage.setItem('sheetslicer-theme', …)` (`:15`), `('sheetslicer-locale', …)` (`:16`), profiles key (`:18`), `indexedDB.open('sheetslicer', 1)` + store `'projects'` (`:62–69`) — no imports of app constants (it opens the DB with raw literals, exactly the §3.3 design from the baseline). It asserts recents visibility, dark theme via the pre-paint key, Dutch UI from the locale key, edit→autosave→reload persistence, export, and `indexedDB.databases()` equals `['sheetslicer']` (no shadow DB, `:114–117`). The `sessionStorage` seed-once guard (`:36–37`) correctly prevents the reload re-seed from clobbering the edit. **Not run by this reviewer** (lead’s e2e pass) — and see M-1 for one likely failure in it.

### 1.3 Coverage split (m-3, minor)

Across all suites the 7 keys are guarded, but not by one consolidated test: presets/cleaning-profiles are seeded literally in `src/lib/productivity.test.ts:64,107,124`; recipes in `src/lib/recipes.test.ts:115`; export-templates in `src/lib/export-templates.test.ts:140`; locale/theme/import-profiles in `tests/rebrand-compat.spec.ts` + `tests/app.spec.ts` (`:14,963,1219,1608`). A future rename of e.g. the recipes key would fail `recipes.test.ts`, but nothing *labels* that as the compat contract. Optional hardening: extend `rebrand-compat.spec.ts` to seed/assert the remaining four keys, or cross-reference comments. Not a blocker — current values verified correct in §1.1.

## 2. i18n — parity exact, placeholders intact, no brand left ✅ (one grammar nit)

Re-ran the baseline Node method (evaluate each dictionary, compare key sets vs `en`, placeholder sets per key, empty values, brand scan):

```text
en: keys=969   nl: keys=969   de: keys=969   fr: keys=969
nl vs en: missing=[] extra=[]    de vs en: missing=[] extra=[]    fr vs en: missing=[] extra=[]
placeholder mismatches: 0
en/nl/de/fr empty values: [] (all four)
SheetSlicer hits in locale VALUES: 0
regex key extraction: 969 keys, 0 duplicates (all four locales)
```

- **Placeholders:** 0 mismatches across all 969 keys — specifically the reworded branded keys keep `{count}` in both `one/other` forms of `xlsx.formulaNote`, and `{name}`/`{max}` in `adapter.odsTooWide`, `adapter.odsTooManyRows`, `adapter.xlsxTooLarge` in every locale.
- **Brand:** every one of the 60 baseline entries (Appendix A of the baseline) is reworded; `grep -ri sheetslicer src/lib/locales/` = 0 value hits. Keys themselves (`app.home`, `adapter.*`, …) correctly unchanged.
- **Slogan change propagated consistently:** `app.tagline` + `home.heroTitle` now read “Your data. Your workflow.” / “Jouw data. Jouw workflow.” / “Deine Daten. Dein Workflow.” / “Vos données. Votre workflow.” in all locales, and the dependent tests were updated in lockstep (`src/lib/i18n.test.ts:79–80`, `tests/app.spec.ts:622,626,1221,1236,1241`); no occurrence of the old slogans remains in `src/`, `tests/`, or `index.html`.

**Translation reading (all 17 changed keys per locale read):**

- **DE — correct, including the possessive trap handled properly:** “SheetSlicers Sicherheitslimit/Limit” became “das Sicherheitslimit **von DataFlow**” / “das Limit **von DataFlow**” (`adapter.jsonTooLarge`, `adapter.odsTooWide`, `adapter.odsTooManyRows`, `adapter.xlsxTooLarge` et al.) — no broken “DataFlows”. `heroSub` hyphenation (“CSV-, Excel-, JSON-, XML- oder ODS-Datei”, feminine “sie” for *Datei*) is correct.
- **FR — correct:** “la limite de DataFlow”, “Accueil DataFlow” (word order preserved), `heroSub` pronouns agree with masculine *fichier* (“de l’explorer, de le connecter…”, “l’exporter soigné”).
- **EN — correct:** possessive standardized to “DataFlow’s”, `heroSub` coherent. (“export it polished” is mildly marketing-flavoured but grammatical — no action.)
- **NL — one nit (m-1):** adapter strings are clean (“de veiligheidslimiet van DataFlow”), but `home.heroSub` reads “…DataFlow laat je het verkennen, verbinden en transformeren in je browser — **en exporteer** het daarna strak.” The imperative “exporteer” breaks the parallel “laat je …” infinitive construction. Suggested shape (lead/native to finalize): “… — en laat je het daarna strak exporteren.” Everything else in NL reads fine.

## 3. User-visible branding sweep ✅ (one stale comment)

`grep -rni sheetslicer src/` (non-test, `.ts`/`.svelte`/`.css`) returns exactly **12 lines** — every one judged:

| Location | Occurrence | Judgment |
|---|---|---|
| `src/lib/storage.ts:63` | `DB_NAME = 'sheetslicer'` | **Intentional-compat** (frozen identifier) |
| `src/lib/storage.ts:58` | comment “SheetSlicer-era workbooks…” | Intentional-compat (historical note explaining the freeze) |
| `src/lib/presets.ts:18`, `profiles.ts:42`, `import-profiles.ts:52`, `recipes.ts:348`, `export-templates.ts:48` | five `KEY = 'sheetslicer-…'` literals (+ FROZEN comments) | **Intentional-compat** |
| `src/lib/i18n.svelte.ts:21` (+ doc comment `:6`) | `STORAGE_KEY = 'sheetslicer-locale'` | **Intentional-compat** |
| `src/App.svelte:129` (+ comment `:128`) | `localStorage.setItem('sheetslicer-theme', …)` | **Intentional-compat** (matches `index.html:20` read) |
| `src/app.css:3` | `/* SheetSlicer design tokens — "Precision Calm" */` | **Missed (m-4, minor)** — comment only, not user-visible; update for consistency |

No other occurrence exists in non-test `src/` — in particular **none user-visible**. Verified surfaces:

- `index.html`: description (`:6`), `og:title/description` (`:8–9`), `<title>` (`:14`) all DataFlow; favicon now `/favicon.svg` (`:11`, see §5); the only “SheetSlicer” left is the explanatory comment at `:17` above the frozen theme key at `:20` — intentional.
- `src/App.svelte` header: wordmark now `Data<span>Flow</span>` (`:562`) **and** icon swapped `Table2` → `DataFlowMark` (`:559`, `aria-hidden="true"`, decorative inside the labelled button); accessible name `aria-label={t('app.home')}` (`:557`) now resolves to “DataFlow home / DataFlow Start / Accueil DataFlow / DataFlow home” — visible name and accessible name rebranded **together**, as the baseline required.
- Home hero (`src/components/Home.svelte`): mark swapped to `DataFlowMark size={32}`, hero text via `t('home.heroTitle'/'home.heroSub')` (§2).
- Writers’ metadata: XLSX `<Application>DataFlow</Application>`, creator “DataFlow”, title “Exported with DataFlow” (`src/lib/xlsx-writer.ts:237,241`); ODS `<meta:generator>DataFlow</meta:generator>` (`src/lib/formats/ods-writer.ts:224`); all `'… data'` fallbacks renamed to `'DataFlow data'` (adapters `csv/json/ods/xml/xlsx`, `ImportWizard.svelte`, `excel.ts:143`, `xlsx-writer.ts:33,448`, `ods-writer.ts:243,247`). No reader depends on creator/generator (verified in baseline, import paths unchanged).

(Outside `src/`, for completeness: `docker-compose.yml:19` even keeps backwards compat by accepting legacy `SHEETSLICER_PORT` as fallback to `DATAFLOW_PORT` — a nice touch; `Dockerfile:33` still labels `org.opencontainers.image.source` with the `Cyxno/sheetslicer` GitHub repo, which is correct until/unless the repo itself is renamed — no action.)

## 4. XML URN change ✅ (importer accepts old URNs; regression test now exists)

- Change: `src/lib/formats/xml-writer.ts:409` now generates `urn:dataflow:namespace:${prefix}` (was `urn:sheetslicer:namespace:`); golden expectation updated at `src/lib/formats/xml.test.ts:397`.
- **Importer accepts old URNs — by code reading:** there is no URN whitelist/blacklist anywhere. `rootElementOf` (`src/lib/formats/xml-adapter.ts:210–222`) captures *any* `xmlns:*` declaration verbatim into `source.namespaces` (and record-level declarations merge at `:568–585`); the writer re-emits a known URI verbatim (`xml-writer.ts:406–408`, `const uri = nsUris.get(prefix)`). So a SheetSlicer-0.5.0 file declaring `xmlns:zz="urn:sheetslicer:namespace:zz"` imports with the URI preserved as provenance metadata, and re-export keeps that old URN rather than rewriting it — data-preserving behavior, exactly right for provenance metadata. (Side effect, acceptable: such files keep the old URN on re-export forever; semantics are preserved, which is the point of the metadata.)
- **Regression test: present.** `src/lib/formats/xml.test.ts:402` — “imports files written with the legacy SheetSlicer namespace URN” — parses a literal old-URN document, asserts both rows’ data survives and `source.namespaces` contains `{prefix: 'zz', uri: 'urn:sheetslicer:namespace:zz'}` (`:409–420`). Transparency note: this test was added to the tree *during* this review (the file’s test count went 32 → 33 between my baseline run and the review run, both explained in §6); it was present and passing in the final verified state. The earlier “missing test” concern is therefore **closed — no finding**.

## 5. Manifest / icons ✅ (one visual nit, m-2)

`public/manifest.webmanifest` is **valid JSON** (parsed successfully): `name` “DataFlow — Your data. Your workflow.”, `short_name` “DataFlow”, `description`, `id`/`start_url`/`scope` all `"."` (valid relative references resolving to `/` against the manifest URL — functionally correct; explicit `"/"` would be marginally clearer, no action required), `display: "standalone"`, `background_color`/`theme_color` `#0b1220` (matches `index.html:7` theme-color and the dark `--bg` token).

| Manifest claim | File | Verified |
|---|---|---|
| `icons/icon-192.png`, sizes `192x192` | `public/icons/icon-192.png` (5,193 B) | PNG signature ✓, IHDR **192×192** ✓ |
| `icons/icon-512.png`, sizes `512x512` | `public/icons/icon-512.png` (15,802 B) | PNG ✓, **512×512** ✓ |
| `icons/icon-maskable-512.png`, `512x512`, purpose maskable | `public/icons/icon-maskable-512.png` (12,917 B) | PNG ✓, **512×512** ✓ — but artwork anomaly, m-2 |
| `favicon.svg`, sizes `any` | `public/favicon.svg` (650 B) | exists, valid SVG with `<title>DataFlow favicon</title>` ✓ |

`index.html` links are correct: `<link rel="icon" href="/favicon.svg">` (`:11`), `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">` (`:12` — file verified **180×180** PNG, the conventional apple size), `<link rel="manifest" href="/manifest.webmanifest">` (`:13`). Vite copies `public/` to the dist root, and icon paths in the manifest are correctly relative to `/`. Visual check: `icon-512`, `icon-192`, and apple-touch all render the blue rounded-square DataFlow mark with white nodes, consistent with `favicon.svg`/`DataFlowMark.svelte`. The maskable variant instead renders **black** nodes (m-2) — regenerate from the same artwork.

## 6. Regressions vs baseline ✅ (no regressions; +3 tests, all passing)

| Gate | Baseline (`bbcb20b`) | Now (rebrand tree) | Δ |
|---|---|---|---|
| `pnpm test` | 31 files, **528 passed** | 32 files, **531 passed**, exit 0, 17.14s | +1 file (`storage-compat.test.ts`, 2 tests), +1 test (`xml.test.ts` 32→33, legacy-URN test §4); **0 failures** |
| `pnpm typecheck` | exit 0, no diagnostics | exit 0, no diagnostics (`tsc --noEmit`) | none |
| `pnpm check` | **0 errors, 12 warnings / 4 files** | **0 errors, 12 warnings / 4 files**, exit 0 | none — same warnings, same locations (`ExportWizard.svelte:98`, `TransformPanel.svelte:34`, `Editor.svelte:158,159,160,374,406,418,419,1309,1990`, `MergeWizard.svelte:101`); `DataFlowMark.svelte` introduces no new warning |

Targeted confirmations from the test run: `storage-compat.test.ts (2 tests)` ✓, `i18n.test.ts (10 tests)` ✓, `xml.test.ts (33 tests)` ✓ — all green.

---

## Required before approve (lead)

1. **M-1 (major, test-only):** add `.first()` at `tests/rebrand-compat.spec.ts:80` (mirror `tests/app.spec.ts:626`) — otherwise the lead’s e2e run will likely fail on strict-mode violation before reaching the compat assertions. (Static prediction; not run here per instructions.)
2. Optional minors, batchable: m-1 NL `heroSub` verb fix; m-2 regenerate maskable icon white-on-blue; m-3 (optional) consolidate all-7-keys seeding in `rebrand-compat.spec.ts`; m-4 `app.css:3` comment.

**Verdict: approve-with-fixes** — fix M-1, run the lead’s Playwright pass (including the new `rebrand-compat.spec.ts`) green, and this is ready to land. No changes to app code are needed for compatibility, i18n, branding, URN, or manifest correctness.
