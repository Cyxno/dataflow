# Rebrand Inventory — SheetSlicer → DataFlow (Agent A: Repository & Architecture Audit)

> **Scope.** Read-only audit of `/home/node/sheetslicer` on branch
> `feat/dataflow-rebrand-foundation`, HEAD `bbcb20b47235ff7a7beed38c432265a8c59a9f64`
> ("ci(0.5.0): disable build attestations for GHCR publish"), identical to
> `main` at audit time. Base tag `v0.5.0` = `aedd9e82f26830233a7b2692ebbaa71e7c4731fc`
> (peeled commit `835d0d6…`). This file (`docs/rebrand/REBRAND-INVENTORY.md`) is
> the **only** file created by this audit. Nothing was committed, renamed, or
> edited elsewhere; production was not touched.
>
> **Method.** `git ls-files` (153 tracked files) as the inventory universe;
> `grep -rInEi 'sheetslicer|sheet slicer'` excluding `node_modules/`, `dist/`,
> `.git/`, `test-results/`; cross-checked with the grep tool (see §2.1 for why
> its count differs) and a targeted `Slicer` fragment search that found one
> split wordmark a literal grep cannot see (§2.1). Line numbers are HEAD
> `bbcb20b` line numbers. `dist/` (untracked build output, gitignored) is
> reported separately in §2.4. The parallel sibling deliverable
> `docs/rebrand/DOCUMENTATION-AUDIT.md` (Agent E, created during this audit,
> untracked) is **excluded** from the counts below — it discusses the old name
> as its subject matter and is not part of the `bbcb20b` tree.

## Counts at a glance

| Class | Meaning | Lines |
|---|---|---:|
| 1 | User-visible branding | 95 |
| 2 | Internal technical identifier | 6 |
| 3 | Historical release reference | 36 |
| 4 | Compatibility-sensitive identifier | 29 |
| 5 | Infrastructure identifier | 24 |
| | **Total classified lines** | **190** |

190 = 189 literal-grep lines (196 occurrences of the substring) + 1 split
wordmark line (`src/App.svelte:560`) that literal grep misses. Classification
precedence (each line gets exactly one class): **4 > 5 > 3 > 1 > 2**. I.e. a
line that names a persisted key is class 4 even inside a historical doc; a
line in a live workflow/compose file is class 5 even where it greps the page
title; a line in a dated release/validation doc is class 3 even where it
quotes an old Docker image name; remaining rendered copy is class 1;
remaining code comments/package name are class 2.

---

## 1. Repository structure map

153 tracked files. Top-level areas and their purpose:

| Area | Tracked files | Purpose |
|---|---:|---|
| `src/` | 96 | The whole app: a static, backend-less Svelte 5 + Vite SPA (`src/main.ts:1-9` mounts `App.svelte` into `#app`). |
| `src/components/` | 17 `.svelte` | Thin UI components: `Home`, `ImportWizard`, `Editor`, `ExportWizard`, `MergeWizard`, `SheetTabs`, `Dialog`, `PreviewDialog`, `TransformPanel`, `FindReplace`, `DuplicateFinder`, `SplitMergeDialog`, `GroupAggregateDialog`, `RecipesPanel`, `ProfilesDialog`, `TemplatesDialog`, `ShortcutsDialog`. |
| `src/lib/` | 46 top-level `.ts` (incl. tests) | Pure domain logic + unit tests: `csv.ts`, `data-engine.ts`, `workbook.ts` (workbook model), `storage.ts` (IndexedDB), `save-status.ts` (autosave state machine), `xlsx-import.ts`/`xlsx-writer.ts`/`excel.ts`/`excel-worker.ts`, `merge.ts`, `group.ts`, `duplicates.ts`, `transform.ts`, `quality.ts`, `recipes.ts`/`recipe-engine.ts`, `presets.ts`, `profiles.ts`, `import-profiles.ts`, `export-templates.ts`, `sample.ts`, `types.ts`, `format.ts`, `preview.ts`. |
| `src/lib/formats/` | 25 files | Format adapters (CSV/TSV/JSON/XML/ODS/XLSX): `csv-adapter.ts`, `tsv-adapter.ts`, `json-adapter.ts`, `xml-adapter.ts`/`xml-writer.ts`, `ods-adapter.ts`/`ods-import.ts`/`ods-writer.ts`, `xlsx-adapter.ts`, plus `registry.ts`, `detect.ts`, `flatten.ts`, `import-session.ts`, `types.ts` and tests. |
| `src/lib/locales/` | 5 | i18n dictionaries `en.ts` (source of truth), `nl.ts`, `de.ts`, `fr.ts`, `register-for-tests.ts` (see §7). |
| `src/App.svelte`, `src/app.css`, `src/main.ts` | 3 | App shell (header wordmark, theme toggle, autosave wiring, view routing), Tailwind v4 design tokens ("Precision Calm", `src/app.css:3`), entry point. |
| `tests/` | 2 tracked (`app.spec.ts`, `fixtures/people.csv`) | Playwright e2e suite (`tests/app.spec.ts`, ~1600+ lines). Other fixtures (`big.csv`, `big250k.csv`, generated `sample*.xlsx`, `empty-sheet.xlsx`) exist on disk but are gitignored/untracked (`.gitignore:6,11-13`). |
| `docs/` | 31 (12 `.md` + 19 `.png`) | Release/architecture records: `0.3.1-QOL-AUDIT-PLAN.md`, `0.3.1-RC1-VALIDATION.md`, `0.4.0-RC-VALIDATION.md`, `0.5.0-ARCHITECTURE-PLAN.md`, `0.5.0-INTEGRATION-SECURITY-AUDIT.md`, `0.5.0-RC-VALIDATION.md`, `0.5.0-RELEASE-GATE-CLOSURE.md`, `0.5.0-UX-AUDIT.md`, `ARCHITECTURE-0.3.md`, `MEMORY-UNDO-0.3.md`, `ROADMAP-0.3.md`, `UX-0.3.md`, plus 19 screenshots (`screenshot.png` + `phase-*.png`, header wordmark visible — §6). |
| `.github/` | 6 | `workflows/ci.yml`, `workflows/publish-ghcr.yml`, `workflows/rc-docker-validation.yml`, `workflows/rc-0.5.0-docker-validation.yml`, `ISSUE_TEMPLATE/bug_report.md`, `ISSUE_TEMPLATE/feature_request.md` (§5). |
| Root configs | 18 tracked | `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `vite.config.ts`, `svelte.config.js`, `tsconfig.json`, `vitest.config.ts`, `playwright.config.ts`, `index.html`, `Dockerfile`, `docker-compose.yml`, `nginx/default.conf.template`, `.dockerignore`, `.gitignore`, `README.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `LICENSE` (§6). |
| `dist/` | 0 tracked (6 files on disk) | Untracked Vite build output (gitignored, `.gitignore:2`): `index.html`, `assets/index-ocblrRrs.js`, `assets/index-C7R-peym.css`, `assets/excel-worker-ClCL13oH.js`, `assets/ods-adapter-C2NjReM3.js`, `assets/xml-adapter-CO080uNE.js`. Contains built branding (§2.4). |
| Public assets | — | **There is no `public/` directory** and no tracked favicon/icon/manifest/logo file (verified: `git ls-files \| grep -iE 'favicon\|icon\|manifest\|logo\|\.svg$\|\.ico$'` returns only the 19 docs PNGs). The favicon is an inline SVG data URI in `index.html:8`. No PWA manifest, no service worker (§6). |

Untracked/ignored on disk (not inventoried beyond §2.4): `node_modules/`
(205 MB), `dist/` (984 KB), `test-results/` (Playwright, `.last-run.json` only).

---

## 2. Complete inventory of SheetSlicer references

### 2.1 Method and reconciliation (read this before trusting any count)

- Literal, case-insensitive grep over the tracked tree:
  `grep -rInEi 'sheetslicer|sheet slicer'` (excluding `node_modules`, `dist`,
  `.git`, `test-results`) → **189 matching lines in 59 files**, **196**
  occurrences of the substring `sheetslicer` (7 lines carry 2–3 occurrences:
  `src/lib/locales/de.ts:400`, `src/lib/locales/fr.ts:400`,
  `src/lib/xlsx-writer.ts:241`, `.github/workflows/ci.yml:47`,
  `docs/0.3.1-QOL-AUDIT-PLAN.md:16` (×3), and
  `docs/0.4.0-RC-VALIDATION.md:255` (×2)).
- Per-pattern literal lines: `SheetSlicer` 126, `sheetslicer` 60,
  `sheetslicer-web` 2 (subset of the 60), `Sheet Slicer` **0**, `sheet slicer`
  (any case) **0**. The 3 remaining lines are uppercase-only
  `SHEETSLICER_PORT` (`docker-compose.yml:6`, `docker-compose.yml:18`,
  `README.md:101`): 126 + 60 + 3 = 189. ✔ reconciles.
- The in-session grep tool returned 168 matches for the same patterns: it
  skips the hidden `.github/` tree (16 lines) and is case-sensitive here, so
  it misses the 3 uppercase `SHEETSLICER_PORT` lines and 2 more
  (168 + 16 + 3 + 2 = 189). The bash `grep -i` count is authoritative.
- **Split-wordmark miss:** a literal `sheetslicer` grep cannot see
  `src/App.svelte:560`, where the header wordmark is split by a styling span:
  `Sheet<span class="text-accent">Slicer</span>`. A fragment search for
  `Slicer` not preceded by `sheet` finds exactly this one line in `src/`,
  `index.html`, `tests/`. It is inventoried below as the 190th line
  (class 1). Any Phase C grep-based verification must search for `Slicer`
  fragments / rendered UI, not only the contiguous string.
- No tracked **filename** contains `sheetslicer` (case-insensitive) —
  `git ls-files | grep -i sheetslicer` is empty. The only tracked filename
  containing "sheet" is `src/components/SheetTabs.svelte` (generic domain
  vocabulary, §4) and the untracked fixture `tests/fixtures/empty-sheet.xlsx`.
- Binary fixtures carry no old-brand metadata: every tracked/on-disk
  `tests/fixtures/*.xlsx` inspected via `unzip -p … docProps/core.xml` +
  `docProps/app.xml` shows `<dc:creator>Unknown</dc:creator>` /
  `<Application>Microsoft Excel</Application>` — none contains `SheetSlicer`.
  (The 19 docs PNGs are different: they *picture* the brand, §6.)
- `pnpm-lock.yaml`: 0 occurrences of `sheetslicer` — the root package name is
  not recorded in the lockfile importers section, so renaming
  `package.json:2` does not by itself desync the frozen lockfile (still
  re-run `pnpm install` in Phase C to confirm).

### 2.2 Classification definitions

1. **User-visible branding** — rendered UI copy, page `<title>`/meta,
   aria-labels, exported-file-visible names/metadata, download filenames,
   public-facing docs (README/CONTRIBUTING/issue templates).
2. **Internal technical identifier** — code comments and the private package
   name; invisible in the running product.
3. **Historical release reference** — dated plans/validation reports,
   `CHANGELOG.md`, `LICENSE` attribution: records of what was true at
   0.3/0.3.1/0.4.0/0.5.0-rc.1. Freezing these is a *decision*, not a rename.
4. **Compatibility-sensitive identifier** — exact persisted literals:
   IndexedDB name, localStorage keys, and the synthetic XML namespace URN
   written into exported files; includes test lines that mirror those
   literals and docs lines that quote them verbatim (§3).
5. **Infrastructure identifier** — Docker/compose/service/container/env-var
   names, GHCR image name, live workflow image/container names and their
   title-grep smoke assertions.

### 2.3 Inventory by file (file, line, exact text, class)


#### `index.html`

- L6 [class 1] ``    <meta name="description" content="SheetSlicer — turn raw CSV data into polished Excel spreadsheets. Private, fast and entirely in your browser." />``
- L9 [class 1] ``    <title>SheetSlicer — From raw data to polished spreadsheets</title>``
- L13 [class 4] ``        var t = localStorage.getItem('sheetslicer-theme');``

#### `package.json`

- L2 [class 2] ``  "name": "sheetslicer",``
- L5 [class 1] ``  "description": "SheetSlicer — turn raw CSV into polished Excel spreadsheets, entirely in your browser.",``

#### `src/app.css`

- L3 [class 2] ``/* SheetSlicer design tokens — "Precision Calm" */``

#### `src/App.svelte`

- L127 [class 4] ``      localStorage.setItem('sheetslicer-theme', theme);``
- L560 [class 1] ``        Sheet<span class="text-accent">Slicer</span>``

#### `src/components/Editor.svelte`

- L1230 [class 1] ``        const base = config.fileName.replace(/\.[^.]+$/, '') || 'sheetslicer-export';``

#### `src/components/ExportWizard.svelte`

- L316 [class 1] ``      fileName: `${baseName.trim() || 'sheetslicer-export'}${ext}`,``

#### `src/components/ImportWizard.svelte`

- L161 [class 1] ``    return name.replace(/\.[^.]+$/, '') || 'SheetSlicer data';``
- L881 [class 1] ``    onDone({ workbookName: entries[0]?.baseName ?? 'SheetSlicer data', sheets: sheetsAll });``

#### `src/components/RecipesPanel.svelte`

- L289 [class 1] ``    downloadBlob(new Blob([serializeRecipes(recipes)], { type: 'application/json' }), 'sheetslicer-recipes.json');``

#### `src/lib/excel.ts`

- L143 [class 1] ``    [{ name: options.sheetName || 'SheetSlicer data', columns, rows }],``

#### `src/lib/export-templates.test.ts`

- L140 [class 4] ``    store.set('sheetslicer-export-templates-v1', '{oops');``

#### `src/lib/export-templates.ts`

- L48 [class 4] ``const KEY = 'sheetslicer-export-templates-v1';``

#### `src/lib/formats/csv-adapter.ts`

- L81 [class 1] ``    return fileName.replace(new RegExp(`\\.(${suffixes})$`, 'i'), '') || 'SheetSlicer data';``

#### `src/lib/formats/json-adapter.ts`

- L119 [class 1] ``  return fileName.replace(/\.json$/i, '') || 'SheetSlicer data';``

#### `src/lib/formats/ods-adapter.ts`

- L79 [class 1] ``  return fileName.replace(/\.ods$/i, '') || 'SheetSlicer data';``

#### `src/lib/formats/ods-writer.ts`

- L14 [class 2] `` * not merely a file SheetSlicer itself can re-open.``
- L224 [class 1] ``    `<meta:generator>SheetSlicer</meta:generator>` +``
- L243 [class 1] ``    : [{ name: 'SheetSlicer data', columns: [] as Column[], rows: [] as string[][] }];``
- L247 [class 1] ``    const name = uniqueSheetName(sanitizeSheetName(s.name || 'SheetSlicer data'), usedNames);``

#### `src/lib/formats/xlsx-adapter.ts`

- L139 [class 1] ``      displayName: input.fileName.replace(/\.(xlsx|xlsm)$/i, '') || 'SheetSlicer data',``

#### `src/lib/formats/xml-adapter.ts`

- L417 [class 1] ``  return fileName.replace(/\.xml$/i, '') || 'SheetSlicer data';``

#### `src/lib/formats/xml-writer.ts`

- L409 [class 4] ``      const generated = `urn:sheetslicer:namespace:${prefix}`;``

#### `src/lib/formats/xml.test.ts`

- L397 [class 4] ``    expect(text).toContain('xmlns:zz="urn:sheetslicer:namespace:zz"');``

#### `src/lib/i18n.svelte.ts`

- L6 [class 4] `` * The manual choice persists in localStorage (`sheetslicer-locale`)``
- L21 [class 4] ``const STORAGE_KEY = 'sheetslicer-locale';``

#### `src/lib/import-profiles.ts`

- L52 [class 4] ``const KEY = 'sheetslicer-import-profiles-v1';``

#### `src/lib/locales/de.ts`

- L10 [class 1] ``  'app.home': 'SheetSlicer Start',``
- L319 [class 1] ``  'home.heroSub': 'Wirf eine unordentliche CSV-Datei hinein. SheetSlicer bereinigt sie, lässt dich sortieren, filtern und Spalten ordnen — und exportiert dann eine professionelle Excel-Datei. Keine Formeln, keine Menüs, kein Konto.',``
- L365 [class 1] ``  'app.toastOldXls': 'Das ist das alte .xls-Excel-Format, das SheetSlicer nicht öffnen kann. Wähle in Excel „Speichern unter“ → Excel-Arbeitsmappe (.xlsx) und versuche es erneut.',``
- L366 [class 1] ``  'app.toastTooBig': 'Diese Datei ist größer als 100 MB. SheetSlicer ist für alltägliche Tabellen gedacht — teile die Datei evtl. zuerst.',``
- L400 [class 1] ``  'xlsx.formulaNote': { one: 'Dieses Blatt enthält {count} Formelzelle. SheetSlicer importiert die zuletzt berechneten Werte — Formeln selbst werden nicht behalten.', other: 'Dieses Blatt enthält {count} Formelzellen. SheetSlicer importiert die zuletzt berechneten Werte — Formeln selbst werden nicht behalten.' },``
- L768 [class 1] ``  'adapter.jsonTooLarge': 'Diese JSON-Datei ist größer als 100 MB und überschreitet SheetSlicers Sicherheitslimit. Teile sie in kleinere Dateien.',``
- L791 [class 1] ``  'adapter.xmlTooLarge': 'Diese XML-Datei ist größer als 100 MB und überschreitet SheetSlicers Sicherheitslimit. Teile sie in kleinere Dateien.',``
- L792 [class 1] ``  'adapter.xmlEntitiesRefused': 'Dieses XML deklariert Entitäten (<!ENTITY>), was SheetSlicer aus Sicherheitsgründen ablehnt. Entferne die DOCTYPE-Entity-Deklarationen und füge die Werte inline ein.',``
- L793 [class 1] ``  'adapter.xmlExternalDtd': 'Dieses XML verweist auf eine externe DTD, was SheetSlicer aus Sicherheitsgründen ablehnt (externe Ressourcen werden nie abgerufen). Entferne den DOCTYPE-Verweis.',``
- L809 [class 1] ``  'adapter.odsTooLarge': 'Diese ODS-Datei ist größer als 100 MB und überschreitet SheetSlicers Sicherheitslimit. Teile sie in kleinere Dateien.',``
- L814 [class 1] ``  'adapter.odsEntities': 'Diese Tabelle deklariert XML-Entitäten, was SheetSlicer aus Sicherheitsgründen ablehnt. Speichere die Datei erneut aus deiner Tabellenanwendung.',``
- L816 [class 1] ``  'adapter.odsTooWide': 'Blatt "{name}" ist breiter als SheetSlicers Limit ({max} Spalten).',``
- L817 [class 1] ``  'adapter.odsTooManyRows': 'Blatt "{name}" ist größer als SheetSlicers Limit ({max} Zeilen). Teile es in kleinere Blätter.',``
- L828 [class 1] ``  'adapter.xlsxTooLarge': 'Dieses Blatt ist größer als SheetSlicers Limit ({max} Zeilen). Teile es in kleinere Blätter.',``
- L898 [class 1] ``  'cat.changeType.desc': 'SheetSlicer sagen, wie diese Spalte zu interpretieren ist.',``

#### `src/lib/locales/en.ts`

- L12 [class 1] ``  'app.home': 'SheetSlicer home',``
- L32 [class 1] ``    'Drop in a messy CSV file. SheetSlicer cleans it up, lets you sort, filter and tidy the columns — then exports a professional Excel file. No formulas, no menus, no account.',``
- L68 [class 1] ``    'That is the old .xls Excel format, which SheetSlicer cannot open. In Excel, choose “Save as” → Excel Workbook (.xlsx), then try again.',``
- L71 [class 1] ``    'That file is larger than 100 MB. SheetSlicer is built for everyday spreadsheets — try splitting the file first.',``
- L158 [class 1] ``    one: 'This worksheet contains {count} formula cell. SheetSlicer imports the last calculated values — formulas themselves are not kept.',``
- L159 [class 1] ``    other: 'This worksheet contains {count} formula cells. SheetSlicer imports the last calculated values — formulas themselves are not kept.',``
- L620 [class 1] ``  'adapter.jsonTooLarge': 'This JSON file is larger than 100 MB, above SheetSlicer’s safety limit. Split it into smaller files first.',``
- L643 [class 1] ``  'adapter.xmlTooLarge': 'This XML file is larger than 100 MB, above SheetSlicer’s safety limit. Split it into smaller files first.',``
- L644 [class 1] ``  'adapter.xmlEntitiesRefused': 'This XML declares entities (<!ENTITY>), which SheetSlicer refuses for safety. Remove the DOCTYPE entity declarations and inline the values, then try again.',``
- L645 [class 1] ``  'adapter.xmlExternalDtd': 'This XML references an external DTD, which SheetSlicer refuses for safety (external resources are never fetched). Remove the DOCTYPE reference and try again.',``
- L661 [class 1] ``  'adapter.odsTooLarge': 'This ODS file is larger than 100 MB, above SheetSlicer’s safety limit. Split it into smaller files first.',``
- L666 [class 1] ``  'adapter.odsEntities': 'This spreadsheet declares XML entities, which SheetSlicer refuses for safety. Re-save the file from your spreadsheet application and try again.',``
- L668 [class 1] ``  'adapter.odsTooWide': 'Worksheet "{name}" is wider than SheetSlicer’s limit ({max} columns).',``
- L669 [class 1] ``  'adapter.odsTooManyRows': 'Worksheet "{name}" is larger than SheetSlicer’s limit ({max} rows). Split it into smaller sheets first.',``
- L680 [class 1] ``  'adapter.xlsxTooLarge': 'This worksheet is larger than SheetSlicer’s limit ({max} rows). Split it into smaller sheets first.',``
- L752 [class 1] ``  'cat.changeType.desc': "Tell SheetSlicer how to interpret this column.",``

#### `src/lib/locales/fr.ts`

- L10 [class 1] ``  'app.home': 'Accueil SheetSlicer',``
- L319 [class 1] ``  'home.heroSub': 'Déposez un fichier CSV en désordre. SheetSlicer le nettoie, vous laisse trier, filtrer et ranger les colonnes — puis exporte un fichier Excel professionnel. Aucune formule, aucun menu, aucun compte.',``
- L365 [class 1] ``  'app.toastOldXls': 'C’est l’ancien format Excel .xls, que SheetSlicer ne peut pas ouvrir. Dans Excel, choisissez « Enregistrer sous » → Classeur Excel (.xlsx), puis réessayez.',``
- L366 [class 1] ``  'app.toastTooBig': 'Ce fichier dépasse 100 Mo. SheetSlicer est conçu pour les tableurs du quotidien — essayez d’abord de diviser le fichier.',``
- L400 [class 1] ``  'xlsx.formulaNote': { one: 'Cette feuille contient {count} cellule de formule. SheetSlicer importe les dernières valeurs calculées — les formules elles-mêmes ne sont pas conservées.', other: 'Cette feuille contient {count} cellules de formule. SheetSlicer importe les dernières valeurs calculées — les formules elles-mêmes ne sont pas conservées.' },``
- L768 [class 1] ``  'adapter.jsonTooLarge': 'Ce fichier JSON dépasse 100 Mo, la limite de sécurité de SheetSlicer. Divisez-le en fichiers plus petits.',``
- L791 [class 1] ``  'adapter.xmlTooLarge': 'Ce fichier XML dépasse 100 Mo, la limite de sécurité de SheetSlicer. Divisez-le en fichiers plus petits.',``
- L792 [class 1] ``  'adapter.xmlEntitiesRefused': 'Ce XML déclare des entités (<!ENTITY>), ce que SheetSlicer refuse pour des raisons de sécurité. Supprimez les déclarations d’entités DOCTYPE et intégrez les valeurs en ligne.',``
- L793 [class 1] ``  'adapter.xmlExternalDtd': 'Ce XML référence une DTD externe, ce que SheetSlicer refuse pour des raisons de sécurité (les ressources externes ne sont jamais récupérées). Supprimez la référence DOCTYPE.',``
- L809 [class 1] ``  'adapter.odsTooLarge': 'Ce fichier ODS dépasse 100 Mo, la limite de sécurité de SheetSlicer. Divisez-le en fichiers plus petits.',``
- L814 [class 1] ``  'adapter.odsEntities': 'Ce tableur déclare des entités XML, ce que SheetSlicer refuse pour des raisons de sécurité. Réenregistrez le fichier depuis votre application de tableur.',``
- L816 [class 1] ``  'adapter.odsTooWide': 'La feuille "{name}" est plus large que la limite de SheetSlicer ({max} colonnes).',``
- L817 [class 1] ``  'adapter.odsTooManyRows': 'La feuille "{name}" dépasse la limite de SheetSlicer ({max} lignes). Divisez-la en feuilles plus petites.',``
- L828 [class 1] ``  'adapter.xlsxTooLarge': 'Cette feuille dépasse la limite de SheetSlicer ({max} lignes). Divisez-la en feuilles plus petites.',``
- L898 [class 1] ``  'cat.changeType.desc': 'Indiquer à SheetSlicer comment interpréter cette colonne.',``

#### `src/lib/locales/nl.ts`

- L7 [class 1] ``  'app.home': 'SheetSlicer home',``
- L25 [class 1] ``    'Sleep een rommelig CSV-bestand naar binnen. SheetSlicer maakt het schoon, laat je sorteren, filteren en kolommen ordenen — en exporteert daarna een professioneel Excel-bestand. Geen formules, geen menu’s, geen account.',``
- L59 [class 1] ``    'Dat is het oude .xls Excel-formaat, dat SheetSlicer niet kan openen. Kies in Excel “Opslaan als” → Excel-werkmap (.xlsx) en probeer het opnieuw.',``
- L62 [class 1] ``    'Dat bestand is groter dan 100 MB. SheetSlicer is gemaakt voor alledaagse spreadsheets — splits het bestand eerst.',``
- L146 [class 1] ``    one: 'Dit werkblad bevat {count} formulecel. SheetSlicer importeert de laatst berekende waarden — formules zelf worden niet bewaard.',``
- L147 [class 1] ``    other: 'Dit werkblad bevat {count} formulecellen. SheetSlicer importeert de laatst berekende waarden — formules zelf worden niet bewaard.',``
- L599 [class 1] ``  'adapter.jsonTooLarge': 'Dit JSON-bestand is groter dan 100 MB, boven de veiligheidslimiet van SheetSlicer. Splits het in kleinere bestanden.',``
- L622 [class 1] ``  'adapter.xmlTooLarge': 'Dit XML-bestand is groter dan 100 MB, boven de veiligheidslimiet van SheetSlicer. Splits het in kleinere bestanden.',``
- L623 [class 1] ``  'adapter.xmlEntitiesRefused': 'Dit XML-bestand declareert entiteiten (<!ENTITY>), wat SheetSlicer om veiligheidsredenen weigert. Verwijder de DOCTYPE-entiteitdeclaraties en voeg de waarden inline in.',``
- L624 [class 1] ``  'adapter.xmlExternalDtd': 'Dit XML-bestand verwijst naar een externe DTD, wat SheetSlicer om veiligheidsredenen weigert (externe bronnen worden nooit opgehaald). Verwijder de DOCTYPE-verwijzing.',``
- L640 [class 1] ``  'adapter.odsTooLarge': 'Dit ODS-bestand is groter dan 100 MB, boven de veiligheidslimiet van SheetSlicer. Splits het in kleinere bestanden.',``
- L645 [class 1] ``  'adapter.odsEntities': 'Deze spreadsheet declareert XML-entiteiten, wat SheetSlicer om veiligheidsredenen weigert. Sla het bestand opnieuw op vanuit je spreadsheetprogramma.',``
- L647 [class 1] ``  'adapter.odsTooWide': 'Werkblad "{name}" is breder dan de limiet van SheetSlicer ({max} kolommen).',``
- L648 [class 1] ``  'adapter.odsTooManyRows': 'Werkblad "{name}" is groter dan de limiet van SheetSlicer ({max} rijen). Splits het in kleinere werkbladen.',``
- L659 [class 1] ``  'adapter.xlsxTooLarge': 'Dit werkblad is groter dan de limiet van SheetSlicer ({max} rijen). Splits het in kleinere werkbladen.',``
- L730 [class 1] ``  'cat.changeType.desc': "Vertel SheetSlicer hoe deze kolom geïnterpreteerd moet worden.",``

#### `src/lib/presets.ts`

- L18 [class 4] ``const KEY = 'sheetslicer-filter-presets-v1';``

#### `src/lib/productivity.test.ts`

- L64 [class 4] ``    store.set('sheetslicer-filter-presets-v1', '{not json');``
- L107 [class 4] ``      'sheetslicer-cleaning-profiles-v1',``
- L124 [class 4] ``      'sheetslicer-cleaning-profiles-v1',``

#### `src/lib/profiles.ts`

- L42 [class 4] ``const KEY = 'sheetslicer-cleaning-profiles-v1';``

#### `src/lib/recipes.test.ts`

- L115 [class 4] ``    store.set('sheetslicer-recipes-v1', JSON.stringify([{ nope: true }, good, 'junk', { formatVersion: 9, name: 'Future', steps: [] }]));``

#### `src/lib/recipes.ts`

- L348 [class 4] ``const KEY = 'sheetslicer-recipes-v1';``

#### `src/lib/sample.ts`

- L1 [class 2] ``/** Built-in sample dataset so anyone can try SheetSlicer without a file. */``

#### `src/lib/storage.ts`

- L56 [class 4] ``const DB_NAME = 'sheetslicer';``

#### `src/lib/xlsx-import.test.ts`

- L109 [class 2] ``  it('round-trips SheetSlicer exports (writer → importer)', async () => {``

#### `src/lib/xlsx-import.ts`

- L12 [class 2] `` * themselves are never preserved — SheetSlicer's model is values only.``

#### `src/lib/xlsx-writer.ts`

- L33 [class 1] ``  sheetName: 'SheetSlicer data',``
- L237 [class 1] ``  `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>SheetSlicer</Application></Properties>`;``
- L241 [class 1] ``  `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>SheetSlicer</dc:creator><dc:title>Exported with SheetSlicer</dc:title></cp:coreProperties>`;``
- L448 [class 1] ``    [{ name: options.sheetName || 'SheetSlicer data', columns, rows }],``

#### `tests/app.spec.ts`

- L14 [class 4] ``      localStorage.setItem('sheetslicer-locale', 'en');``
- L963 [class 4] ``      const req = indexedDB.open('sheetslicer', 1);``
- L1219 [class 4] ``  await page.addInitScript(() => localStorage.setItem('sheetslicer-locale', 'nl'));``
- L1230 [class 4] ``      localStorage.removeItem('sheetslicer-locale');``
- L1243 [class 4] ``  const stored = await page.evaluate(() => localStorage.getItem('sheetslicer-locale'));``
- L1389 [class 4] ``  await page.addInitScript(() => localStorage.setItem('sheetslicer-locale', 'nl'));``
- L1608 [class 4] ``  const stored = await page.evaluate(() => localStorage.getItem('sheetslicer-import-profiles-v1'));``

#### `docker-compose.yml`

- L1 [class 5] ``# SheetSlicer — single-container deployment (e.g. on Unraid).``
- L6 [class 5] ``# Change the host port with SHEETSLICER_PORT (default 8080).``
- L9 [class 5] ``  sheetslicer:``
- L11 [class 5] ``    image: sheetslicer:latest``
- L12 [class 5] ``    container_name: sheetslicer``
- L18 [class 5] ``      - "${SHEETSLICER_PORT:-8080}:8080"``

#### `.github/ISSUE_TEMPLATE/bug_report.md`

- L19 [class 1] ``- SheetSlicer version or commit:``

#### `.github/ISSUE_TEMPLATE/feature_request.md`

- L8 [class 1] ``What are you trying to do today that SheetSlicer makes hard?``

#### `.github/workflows/ci.yml`

- L44 [class 5] ``        run: docker build -t sheetslicer:ci .``
- L47 [class 5] ``          docker run -d --name sheetslicer-ci -p 18080:8080 sheetslicer:ci``
- L53 [class 5] ``          curl -fs http://127.0.0.1:18080/ | grep -q "SheetSlicer"``

#### `.github/workflows/publish-ghcr.yml`

- L4 [class 5] ``# ghcr.io/cyxno/sheetslicer-web:<version>. Uses only the built-in``
- L22 [class 5] ``        default: "ghcr.io/cyxno/sheetslicer-web"``

#### `.github/workflows/rc-0.5.0-docker-validation.yml`

- L19 [class 5] ``  IMAGE_TAG: sheetslicer:0.5.0-rc.1``
- L20 [class 5] ``  CONTAINER_NAME: sheetslicer-rc-validation``
- L91 [class 5] ``          curl -fs "http://127.0.0.1:$HOST_PORT/" | grep -q "SheetSlicer"``
- L93 [class 5] ``          curl -fs "http://127.0.0.1:$HOST_PORT/some/deep/route" | grep -q "SheetSlicer"``
- L229 [class 5] ``          docker save "$IMAGE_TAG" | gzip > "$RUNNER_TEMP/rc-evidence/sheetslicer-0.5.0-rc.1.tar.gz"``
- L234 [class 5] ``          name: sheetslicer-0.5.0-rc.1-image``

#### `.github/workflows/rc-docker-validation.yml`

- L19 [class 5] ``  IMAGE_TAG: sheetslicer:0.4.0-rc.1``
- L20 [class 5] ``  CONTAINER_NAME: sheetslicer-rc-validation``
- L90 [class 5] ``          curl -fs "http://127.0.0.1:$HOST_PORT/" | grep -q "SheetSlicer"``
- L195 [class 5] ``          docker save "$IMAGE_TAG" | gzip > "$RUNNER_TEMP/rc-evidence/sheetslicer-0.4.0-rc.1.tar.gz"``
- L200 [class 5] ``          name: sheetslicer-0.4.0-rc.1-image``

#### `CONTRIBUTING.md`

- L1 [class 1] ``# Contributing to SheetSlicer``
- L7 [class 1] ``- **Privacy first:** SheetSlicer must never upload user files, phone home,``
- L12 [class 1] ``- **No backend.** SheetSlicer is a static client-side app (Vite + Svelte 5).``

#### `LICENSE`

- L3 [class 3] ``Copyright (c) 2026 SheetSlicer contributors``

#### `README.md`

- L1 [class 1] ``# SheetSlicer``
- L5 [class 1] ``SheetSlicer turns messy data files — CSV, TSV, Excel (`.xlsx`), JSON, XML``
- L17 [class 1] ``![SheetSlicer editor](docs/screenshot.png)``
- L97 [class 5] ``docker compose up -d          # or: docker run -d -p 8080:8080 sheetslicer``
- L101 [class 5] ```SHEETSLICER_PORT=9090 docker compose up -d`. No volumes or database needed —``
- L126 [class 1] ``SheetSlicer has **no backend**. CSV/TSV parsing (PapaParse), the hand-rolled``
- L128 [class 1] ``parser-only; export uses SheetSlicer's own serializer) all happen entirely``
- L218 [class 1] ``- **TanStack Table was evaluated but not used**: SheetSlicer's needs``

#### `CHANGELOG.md`

- L3 [class 3] ``All notable changes to SheetSlicer are documented here.``

#### `docs/0.3.1-QOL-AUDIT-PLAN.md`

- L1 [class 3] ``# SheetSlicer 0.3.1 — QoL Audit & Implementatieplan (Fase 0)``
- L15 [class 4] ``- Alleen **thema-toggle** (light/dark) in de header, opgeslagen als `sheetslicer-theme` in localStorage; pre-paint script in `index.html`.``
- L16 [class 4] ``- localStorage-keys verder: `sheetslicer-filter-presets-v1`, `sheetslicer-cleaning-profiles-v1`, `sheetslicer-export-templates-v1`. **Geen settings-pagina/paneel, geen taalkeuze.**``

#### `docs/0.3.1-RC1-VALIDATION.md`

- L1 [class 3] ``# SheetSlicer 0.3.1-rc1 — Integratie- & Validatierapport``
- L4 [class 3] ``RC-image: `sheetslicer:0.3.1-rc1` = `sha256:07845bfe98f64db3ffa39b1698122e9c04346871eb4cbead61d343ecbbfcbd3d` (48.8 MB)``
- L23 [class 3] ``into main — SheetSlicer 0.3.1-rc1"), daarna versie-bump `1d4d061```
- L85 [class 3] ``- Image: `sheetslicer:0.3.1-rc1`, ID `07845bfe98f6…`, 48.8 MB``
- L88 [class 3] ``- Tijdelijke container `sheetslicer-rc1-031` op poort 18081 (geen volumes,``
- L125 [class 3] ```/boot/config/plugins/compose.manager/projects/SheetSlicer/docker-compose.yml```
- L126 [class 3] ``de image-tag terugzetten naar `sheetslicer:0.3.0` (image``
- L130 [class 3] ```/mnt/cache/appdata/sheetslicer-build/backups/`. **Let op:** 0.3.0 kan``

#### `docs/0.4.0-RC-VALIDATION.md`

- L1 [class 3] ``# SheetSlicer 0.4.0-rc.1 — RC-validatierapport (Fase 8)``
- L12 [class 3] ``Productie (`sheetslicer:0.3.1` op Unraid) is in geen enkele fase``
- L53 [class 3] ``"Merge release/0.4.0-rc into main — SheetSlicer 0.4.0-rc.1" de``
- L106 [class 4] ``- **IndexedDB**: DB `sheetslicer` v1, store `projects`, record-schema``
- L115 [class 4] ``- **Recipes**: localStorage `sheetslicer-recipes-v1`, cap 50,``
- L254 [class 3] ``docker build -t sheetslicer:0.4.0-rc.1 .``
- L255 [class 3] ``docker run -d --name sheetslicer-rc -p 18080:8080 sheetslicer:0.4.0-rc.1``
- L259 [class 3] ``docker inspect --format '{{.Id}}' sheetslicer:0.4.0-rc.1   # digest vastleggen``
- L260 [class 3] ``docker rm -f sheetslicer-rc``
- L265 [class 3] ```sheetslicer:0.4.0-rc.1` — er is geen image gebouwd, gepusht of``

#### `docs/0.5.0-ARCHITECTURE-PLAN.md`

- L1 [class 3] ``# SheetSlicer 0.5.0 — Architectuurplan (Fase 0)``
- L19 [class 3] ``SheetSlicer 0.5.0 voegt TSV, JSON, XML en ODS toe **zonder** de bestaande``

#### `docs/0.5.0-INTEGRATION-SECURITY-AUDIT.md`

- L1 [class 3] ``# SheetSlicer 0.5.0 — Integratie-, regressie-, performance- en security-audit (Fase 9)``
- L212 [class 3] ``- SheetSlicer-ODS → LibreOffice: opent zonder reparatie; XLSX- en``
- L215 [class 3] ``- LibreOffice-ODS → SheetSlicer: importert schoon (werkbladen, headers,``
- L217 [class 3] ``- SheetSlicer-XLSX → LibreOffice: converteert schoon naar ODS (calc8).``
- L218 [class 3] ``- LibreOffice-XLSX (uit onze ODS) → SheetSlicer: importeert schoon,``

#### `docs/0.5.0-RC-VALIDATION.md`

- L1 [class 3] ``# SheetSlicer 0.5.0-rc.1 — Release Candidate Validation (Fase 10)``

#### `docs/0.5.0-RELEASE-GATE-CLOSURE.md`

- L1 [class 3] ``# SheetSlicer 0.5.0-rc.1 — Release Gate Closure (Fase 10.1)``
- L52 [class 3] ``- `/healthz` = 200 `ok`; `/` bevat SheetSlicer (titelcheck).``
- L121 [class 3] ``SheetSlicer 0.5.0-rc.1 is klaar voor de afzonderlijke, expliciet goed te``

#### `docs/0.5.0-UX-AUDIT.md`

- L1 [class 3] ``# SheetSlicer 0.5.0 — UX/i18n-audit (Fase 8, vóór implementatie)``

#### `docs/ARCHITECTURE-0.3.md`

- L1 [class 3] ``# SheetSlicer 0.3 — Architecture Blueprint``
- L189 [class 4] ``Application is **non-destructive**: at export time, columns are selected/reordered by label (missing labels skipped with a note), format overrides flow into the writer via a new optional `Column.formatCode` (writer's `numFmtFor` checks it first) and type overrides via the existing typed-cell conversion. Stored in localStorage (`sheetslicer-export-templates-v1`) beside presets/profiles.``

#### `docs/ROADMAP-0.3.md`

- L1 [class 3] ``# SheetSlicer 0.3 — Roadmap & Implementation Plan``
- L96 [class 3] ``and anything requiring server-side processing. SheetSlicer remains a``

#### `docs/UX-0.3.md`

- L1 [class 3] ``# SheetSlicer 0.3 — UX Concept``
- L53 [class 3] ``┌ SheetSlicer ───────────────────────────── [theme] ┐``

**Appendix totals:** class 1 = 95, class 2 = 6, class 3 = 36, class 4 = 29, class 5 = 24 — total 190 lines.

### 2.4 `dist/` built branding (excluded from counts above)

Yes — `dist/` contains the built old branding, as expected for a production
build of HEAD: 96 occurrences of `sheetslicer` (case-insensitive,
`grep -rIni -o`) across 5 files: `dist/assets/index-ocblrRrs.js` (84),
`dist/assets/ods-adapter-C2NjReM3.js` (4), `dist/index.html` (3),
`dist/assets/excel-worker-ClCL13oH.js` (3), `dist/assets/xml-adapter-CO080uNE.js`
(2). `dist/index.html:6` (meta description), `:9` (`<title>`), `:13`
(`localStorage.getItem('sheetslicer-theme')`) are byte-identical to source
`index.html`. `dist/` is rebuilt by `pnpm build` / the Dockerfile; never
hand-edit it. After the rebrand, a stale `dist/` left in a deployment volume
would keep serving the old brand until rebuilt — deployment must rebuild,
not just swap sources.

---

## 3. CRITICAL compatibility section — persistence identifiers

Every persisted identifier found in `src/`, `index.html`, `tests/`
(`localStorage` / `sessionStorage` / `indexedDB` / cookies / Cache API /
workers searched explicitly). **Renaming any row marked "Orphans data: YES"
without a read-old/write-new migration silently abandons existing users'
browser-local data.** There is no server copy — the browser is the only
store, so the loss is unrecoverable for that user.

### 3.1 IndexedDB (workbooks / autosave / recents)

| Identifier | Exact literal | Defined at | Used at | Orphans data if renamed? |
|---|---|---|---|---|
| Database name | `sheetslicer` (`const DB_NAME = 'sheetslicer'`) | `src/lib/storage.ts:56` | `indexedDB.open(DB_NAME, 1)` `src/lib/storage.ts:295`; e2e seed `indexedDB.open('sheetslicer', 1)` `tests/app.spec.ts:963` | **YES — catastrophic.** A new name opens an empty database; all saved workbooks ("Recently opened") disappear from the UI. Old DB remains on disk orphaned. |
| DB version | `1` (second arg to `indexedDB.open`) | `src/lib/storage.ts:295` | `tests/app.spec.ts:963` | n/a (version number, not a name; bumping triggers `onupgradeneeded`) |
| Object store | `projects` (`const STORE = 'projects'`) | `src/lib/storage.ts:57` | `createObjectStore(STORE, { keyPath: 'id' })` `src/lib/storage.ts:298`; `db.transaction(STORE, mode)` `:309`; test fake `stores.has('projects')` `src/lib/storage.test.ts:198` (fake `createObjectStore` `:172`); e2e `createObjectStore('projects', …)` `tests/app.spec.ts:966`, `tx.objectStore('projects')` `:971` | **YES** (same DB, wrong/missing store → empty reads). Note: `projects` is legacy v1 naming (0.1/0.2 single-dataset "projects"); it contains no brand string — safest to **keep verbatim**. |
| Record schema versions | Stored record `version: 2` (`StoredWorkbook.version`, `src/lib/storage.ts:33,206,215,237`); v1 records (no `version`, `{columns, rows}`) migrated on read (`:209-224`); read in `storedRecordToWorkbook` (`:176`) | `src/lib/storage.ts:31-41` | `workbookToStored` `:235-256`, `storedToWorkbook` `:259-282` | n/a if untouched. Do not renumber: v1→v2 migration on read is the existing compat path and the template for any future DB rename. |
| Autosave | **No separate autosave key.** Autosave writes the whole workbook via `saveWorkbook()` → IndexedDB `put` (`src/lib/storage.ts:319-327`), debounced 700 ms (`scheduleSave`, `src/App.svelte:143-148`), race-guarded by `src/lib/save-status.ts`. Workbooks over `PERSIST_CELL_CAP = 250_000` cells (`src/lib/storage.ts:54`) are deliberately **not** persisted ("session only", `save-status.ts:16`). | — | — | Renaming the DB (above) is the only autosave-relevant rename risk. |

### 3.2 localStorage keys (all brand-prefixed; all orphan on rename)

| Key (exact literal) | Defined at | Read/write sites | Content | Orphans if renamed? |
|---|---|---|---|---|
| `sheetslicer-theme` | inline literal `src/App.svelte:127` (`localStorage.setItem('sheetslicer-theme', theme)`) | pre-paint read `index.html:13` (`localStorage.getItem('sheetslicer-theme')`, before first paint, `index.html:10-17`) | `'light'` \| `'dark'` | **YES (cosmetic).** Saved theme lost; falls back to `prefers-color-scheme`. Worse: `index.html` and `App.svelte` must change **together** or theme flashes/resets every load. |
| `sheetslicer-locale` | `const STORAGE_KEY = 'sheetslicer-locale'` `src/lib/i18n.svelte.ts:21` (documented `:6`) | `localStorage.getItem(STORAGE_KEY)` `:25`; `setItem` `:49`; e2e `tests/app.spec.ts:14,1219,1230,1243,1389` | `'en'\|'nl'\|'de'\|'fr'` | **YES (cosmetic).** Manual language choice lost; browser-language detection takes over. |
| `sheetslicer-filter-presets-v1` | `const KEY = …` `src/lib/presets.ts:18` | `getItem` `:23`, `setItem` `:37` (cap 30, `MAX_PRESETS` `:19`); test seed `src/lib/productivity.test.ts:64` | JSON `FilterPreset[]` | **YES.** All saved filter presets invisible (still on disk under old key). |
| `sheetslicer-cleaning-profiles-v1` | `src/lib/profiles.ts:42` (cap 20 `:43`) | `localStorage.getItem(KEY)` `:74`, `setItem` `:100` (writes `{version: 2, …}` wrappers `:102`); test `src/lib/productivity.test.ts:107,124` | JSON cleaning-profile steps | **YES.** All cleaning profiles invisible. |
| `sheetslicer-export-templates-v1` | `src/lib/export-templates.ts:48` (cap 30 `:49`) | `getItem` `:57`, `setItem` `:76`; test `src/lib/export-templates.test.ts:140` | JSON export templates | **YES.** All export templates invisible. |
| `sheetslicer-import-profiles-v1` | `src/lib/import-profiles.ts:52` (cap 30 `:53`; record `version: 1` `:48,118,150`) | `getItem` `:132`, `setItem` `:140`; e2e read-back `tests/app.spec.ts:1608` | JSON CSV import profiles | **YES.** All import profiles invisible. |
| `sheetslicer-recipes-v1` | `src/lib/recipes.ts:348` (cap 50 `:349`; record `formatVersion: 1` + `version: 1` `:91-93,325-326,390-391`) | `getItem` `:370`, `setItem` `:378`; test `src/lib/recipes.test.ts:115` (also pins the future-version rejection: `formatVersion: 9` must stay rejected) | JSON transformation recipes | **YES.** All saved recipes invisible. |

Failure mode on rename is uniform and silent: every loader is fail-soft
(`try { JSON.parse(localStorage.getItem(KEY)) } catch { return [] }` pattern,
e.g. `src/lib/presets.ts:21-35`), so a renamed key yields an empty list —
no error, just vanished user data. The `-v1` suffixes are schema versions
independent of the brand; keep them aligned with any new prefix if a
migration is ever done.

### 3.3 Negative results (searched, absent)

| Mechanism | Result |
|---|---|
| `sessionStorage` | **None** — 0 hits in `src/`, `tests/`, `index.html`. |
| Cookies (`document.cookie`) | **None** in `src/`/`index.html`. |
| Cache Storage API (`caches.*`) | **None** in `src/`. |
| PWA manifest / service worker | **None** — no `manifest.webmanifest`/`manifest.json`, no `serviceWorker` registration, no `vite-plugin-pwa` in `package.json`/`vite.config.ts`. (ODS `META-INF/manifest.xml` hits in `src/lib/formats/` are spreadsheet-package internals, not a web app manifest.) |
| Web Worker name | `excel-worker` is a **build chunk name**, not a persisted name: `new Worker(new URL('./excel-worker.ts', import.meta.url), { type: 'module' })` at `src/lib/excel.ts:76`; built as `dist/assets/excel-worker-ClCL13oH.js`. No brand string, nothing persisted — renaming the file would only change the hashed chunk URL. |
| Other persistence | None found. View state (`SheetViewState`, undo history) is in-memory only (`src/App.svelte:59-60`); only the workbook records + the 7 keys above survive reload. |

### 3.4 Exported-file identifiers (written into user files; not browser storage)

| Identifier | Literal / site | Visible where | Rename effect |
|---|---|---|---|
| Synthetic XML namespace URN | `` `urn:sheetslicer:namespace:${prefix}` `` `src/lib/formats/xml-writer.ts:409`, pinned by `src/lib/formats/xml.test.ts:397` | Inside every exported `.xml` whose prefixes lack a known URI; also echoed in the export warning (`xml-writer.ts:411`) | Changes bytes of future exports + warning text + test. Old exports keep the old URN as an opaque namespace URI on re-import (stored via `SheetSourceMetadata.namespaces`, `src/lib/storage.ts:111-120`) — **no data orphaned**, but it is a file-format fingerprint; classify as compatibility-sensitive (class 4) not storage. |
| XLSX app/creator properties | `<Application>SheetSlicer</Application>` `src/lib/xlsx-writer.ts:237`; `<dc:creator>SheetSlicer</dc:creator><dc:title>Exported with SheetSlicer</dc:title>` `:241` | Excel document Properties of every `.xlsx` export | Cosmetic metadata in user files; old files unaffected. Class 1. |
| ODS generator | `<meta:generator>SheetSlicer</meta:generator>` `src/lib/formats/ods-writer.ts:224` | `.ods` `meta.xml` of every ODS export | As above. Class 1. |
| Fallback sheet/workbook names | `'SheetSlicer data'` — `src/lib/xlsx-writer.ts:33,448`, `src/lib/excel.ts:143`, `src/lib/formats/csv-adapter.ts:81`, `json-adapter.ts:119`, `ods-adapter.ts:79`, `xml-adapter.ts:417`, `xlsx-adapter.ts:139`, `ods-writer.ts:243,247`, `src/components/ImportWizard.svelte:161,881` | Actual worksheet/workbook name when a file has no name — baked into exported files | Renaming changes exported sheet names for unnamed inputs (and round-trip expectations). Class 1, but **file-visible**, not just UI copy. |
| Download filename fallbacks | `'sheetslicer-export'` `src/components/ExportWizard.svelte:316`, `src/components/Editor.svelte:1230`; `'sheetslicer-recipes.json'` `src/components/RecipesPanel.svelte:289` | Filenames on the user's disk | Cosmetic. Class 1. |

**Recommended compatibility posture (for Phase C, not decided here):** keep
all §3.1–3.2 literals unchanged (zero user-data risk), or implement
read-old-then-write-new migration per key + a DB copy/migration step for
IndexedDB (`sheetslicer` → new name at version 2 with
`onupgradeneeded` copying stores). A naive string replace across §3.2 is the
single most destructive move available in this rebrand.

---

## 4. Package metadata and "sheet"-named identifiers

### 4.1 `package.json`

| Field | Value (exact) | Site | Class |
|---|---|---|---|
| `name` | `"sheetslicer"` | `package.json:2` | 2 — internal technical identifier; `"private": true` (`:4`) so it is never published. Safe to rename; `pnpm-lock.yaml` contains 0 hits so `--frozen-lockfile` installs are unaffected (verify with `pnpm install` in Phase C). |
| `version` | `"0.5.0-rc.1"` | `package.json:3` | Brand-neutral. Note it lags tag `v0.5.0` (HEAD is post-`v0.5.0` CI commits on `main`). |
| `description` | `"SheetSlicer — turn raw CSV into polished Excel spreadsheets, entirely in your browser."` | `package.json:5` | 1 — shown wherever package metadata is displayed (e.g. GitHub sidebar). |
| scripts/deps | `dev`/`build`/`check`/`test`/`test:e2e`… (`:8-18`); deps `@tanstack/svelte-virtual`, `fast-xml-parser`, `fflate`, `lucide-svelte`, `papaparse` (`:19-25`) | — | No brand string. Renaming `name` does not touch scripts. |

### 4.2 "Sheet" in identifiers — mostly generic domain vocabulary, NOT brand

"Sheet/worksheet" is the spreadsheet domain term (Excel worksheets), used
pervasively as ordinary vocabulary. **Rebranding the product to DataFlow
does not imply renaming these**, and mechanically renaming them would be a
large, risky refactor of the workbook model for zero user benefit. Inventory:

- **One component file:** `src/components/SheetTabs.svelte` (worksheet tab
  strip; `SheetTabInfo` interface `:6-9`). Its `data-testid`s are
  `sheet-tab` (`:84`), `sheet-rename-input` (`:72`), `sheet-delete` (`:108`),
  `sheet-add` (`:122`), `sheet-add-blank|csv|xlsx` (`:131-137`),
  `sheet-combine-csv` (`:140`) — internal test hooks, brand-neutral; e2e
  depends on `sheet-tab` (`tests/app.spec.ts:31,217`).
- **Core model types** (`src/lib/types.ts`): `Worksheet` (`:128`),
  `SheetViewState` (`:167`), `SheetSourceMetadata` (`:28`), `Workbook.sheets: Worksheet[]` (`:155`),
  `Workbook.activeSheetId` (`:156`).
- **Workbook API** (`src/lib/workbook.ts`): `sanitizeSheetName` (`:22`),
  `uniqueSheetName` (`:36`), `createWorksheet` (`:53`), `addWorksheet` (`:150`),
  `removeWorksheet` (`:158`), `renameWorksheet` (`:169`), `moveWorksheet` (`:179`),
  `replaceSheetDataset` (`:190`), `worksheetsFromDatasets` (`:215`),
  `appendDatasetsToWorkbook` (`:233`), `activeSheet` (`:142`), `sheetById` (`:146`),
  `setWorksheetFrozenColumnIds` (`:94`), `createSheetViewState` (`:272`),
  `EXCEL_SHEET_NAME_MAX = 31` (`:14`, the Excel sheet-name length limit —
  format-mandated, never rename by analogy).
- **IO types:** `XlsxSheetInfo`/`ParsedSheet`/`parseXlsxSheet`/`listXlsxSheets`
  (`src/lib/xlsx-import.ts:20,25,215,429`), `OdsSheetRaw`/`listOdsSheets`
  (`src/lib/formats/ods-import.ts:277,316`), `OdsSheetInput`
  (`ods-writer.ts:23`), `ProbeSheet`/`ImportSheetResult`/`ExportSheetInput`
  (`src/lib/formats/types.ts:116,133,201`), `XmlSheetInput`
  (`xml-writer.ts:30`), `XlsxSheetExport` (`xlsx-writer.ts:52`),
  `ExportTemplateSheet`/`ResolvedTemplateSheet`/`templateSheetsToExport`
  (`src/lib/export-templates.ts:33,155,250`), `exportSizeForSheets`
  (`src/lib/excel.ts:30`), `sanitizeForSpreadsheet` (`src/lib/data-engine.ts:377`),
  `StoredSheet` + `sanitizeSheetSource` (`src/lib/storage.ts:17,89`).
- **User-visible generic labels** (visible, but *not* brand): e.g. EN
  `'tabs.addSheet': 'Sheet'` (`src/lib/locales/en.ts:125`),
  `'tabs.worksheetLabel': 'Worksheets'` (`:130`), `'home.sheets': '{count} sheet(s)'`
  (`:54`), plus ~120 `sheet`-containing lines in `en.ts` (85 are
  `Sheet`-token lines by the §4 grep; NL/DE/FR translate the vocabulary).
  These translate the *concept*; only the 15-key brand subset in §7 changes.

**Verdict:** §4.2 identifiers/labels are internal/generic (class 2 in spirit,
deliberately **excluded** from the §2 brand counts). The only "sheet"-named
things a rebrand must touch are the brand literals in §2/§3.4 (e.g. the
`'SheetSlicer data'` fallback *value*, not the `sheetName` option name at
`src/lib/xlsx-writer.ts:33`).

---

## 5. Git state and CI/CD

### 5.1 Git

| Item | Value (evidence) |
|---|---|
| Branch (current) | `feat/dataflow-rebrand-foundation` @ `bbcb20b` — same commit as `main` and `origin/main`. Working tree clean except this audit's deliverable (+ sibling Agent E doc). |
| HEAD | `bbcb20b47235ff7a7beed38c432265a8c59a9f64` — "ci(0.5.0): disable build attestations for GHCR publish" |
| Remote | `origin https://github.com/Cyxno/sheetslicer.git` (fetch/push) — GitHub repo slug `Cyxno/sheetslicer` is an infrastructure identifier (class 5 in spirit) that lives in `.git/config`, not in tracked files; renaming the GitHub repo is an out-of-band step (redirects usually follow, but GHCR/urls must be checked). |
| Tags | `v0.3.1` = lightweight → `20742eb…` (2026-12-13); `v0.4.0` = annotated tag object `d4f6fbb…` → commit `7ef29c1…`, message "SheetSlicer 0.4.0 — Data Intelligence Release"; `v0.5.0` = annotated `835d0d6…` → commit `aedd9e8…`, message "SheetSlicer 0.5.0 — Universal Formats Release". **Tags and their messages are historical records — do not rename/retarget.** |
| Local branches | 28 local branches: 24 `feature/0.2…0.5.0-*` phase branches + `release/0.4.0-rc`, `release/0.5.0-rc`, `main`, and current `feat/dataflow-rebrand-foundation`. None contains a brand string. (Full list: `git branch -a -v` at audit time.) |
| Tracked files | 153 |

### 5.2 Workflows (`.github/workflows/`)

| File | `name:` | Trigger | Permissions | GHCR / publish steps | Brand hits |
|---|---|---|---|---|---|
| `ci.yml` | `CI` (`:1`) | `push` to `main` + `pull_request` (`:3-6`) | *(none declared — defaults)* | None. Jobs: `build-and-test` (node 24, `pnpm check`, `pnpm test`, Playwright e2e, `pnpm build`) and `docker` (`docker build -t sheetslicer:ci .` `:44`; `docker run -d --name sheetslicer-ci … sheetslicer:ci` `:47`; smoke `curl … \| grep -q "SheetSlicer"` `:53`) | 3 lines, class 5 |
| `publish-ghcr.yml` | `Publish GHCR image` (`:6`) | `workflow_dispatch` only, inputs `tag` (default `v0.5.0`), `image_tag` (default `0.5.0`), `image_name` (default `ghcr.io/cyxno/sheetslicer-web`, `:19-22`) | `contents: read`, `packages: write` (`:24-26`) — built-in `GITHUB_TOKEN` only, no secrets | Checkout exact tag (`:35-38`), verify `git describe --tags --exact-match` (`:40-44`), `docker login ghcr.io` (`:47`), `docker build --provenance=false --sbom=false -t "$IMAGE_NAME:<tag>" .` + `docker push` + `docker inspect` (`:49-57`; attestations disabled per `:52-54` observation) | 2 lines (comment `:4`, default image `:22`), class 5. **`ghcr.io/cyxno/sheetslicer-web` is the production image coordinate** — changing it publishes a *new* GHCR package; existing installs/pulls keep referencing the old one until redeployed. Treat as a Phase C deployment decision, not a text rename. |
| `rc-docker-validation.yml` | `RC Docker Validation` (`:8`) | `push` to `release/0.4.0-rc` only (`:10-12`) | `contents: read` (`:14-15`) | None (no GHCR, no secrets — `:7`). Pedigree check vs `EXPECTED_RC_SHA c4d66c87…` (`:18`), image `sheetslicer:0.4.0-rc.1` (`:19`), container `sheetslicer-rc-validation` (`:20`), title-grep smoke (`:90`), artifact `sheetslicer-0.4.0-rc.1.tar.gz` (`:195`) / `sheetslicer-0.4.0-rc.1-image` (`:200`) | 5 lines, class 5 (live file; its *content* is a frozen RC record — edit only with intent to break pedigree assumptions) |
| `rc-0.5.0-docker-validation.yml` | `RC Docker Validation` (`:8`) | `push` to `release/0.5.0-rc` only (`:10-12`) | `contents: read` (`:14-15`) | None. Same pattern: `EXPECTED_RC_SHA 835d0d6b…` (= `v0.5.0` commit, `:18`), image `sheetslicer:0.5.0-rc.1` (`:19`), container (`:20`), title-greps (`:91,93`), artifact `sheetslicer-0.5.0-rc.1.tar.gz` (`:229`) / `…-image` (`:234`) | 6 lines, class 5 |

**Hidden coupling:** three workflows assert the built page contains the
literal `SheetSlicer` (`ci.yml:53`, `rc-docker-validation.yml:90`,
`rc-0.5.0-docker-validation.yml:91,93`). If `index.html:9` title changes and
these greps do not, CI fails on the titlecheck — rename them in the
same change as the title (the RC ones only run on their release branches).

---

## 6. Build / config files referencing the old name

| File | Brand reference (exact) | Class / note |
|---|---|---|
| `package.json:2` | `"name": "sheetslicer"` | 2 (§4.1) |
| `package.json:5` | `"description": "SheetSlicer — …"` | 1 (§4.1) |
| `index.html:6` | `<meta name="description" content="SheetSlicer — turn raw CSV data into polished Excel spreadsheets. Private, fast and entirely in your browser." />` | 1 — browser/SEO/share metadata |
| `index.html:9` | `<title>SheetSlicer — From raw data to polished spreadsheets</title>` | 1 — also the CI smoke-grep target (§5.2) |
| `index.html:13` (+ `src/App.svelte:127`) | `localStorage.getItem('sheetslicer-theme')` / `setItem('sheetslicer-theme', …)` | **4** (§3.2) — must change together or not at all |
| `index.html:8` | Favicon: inline `data:image/svg+xml` (blue rounded square + white grid — no text) | Brand-neutral artwork; rebrand may optionally redraw. No separate icon files exist. |
| `index.html:7` | `<meta name="theme-color" content="#0b1220">` | Brand-neutral. |
| `vite.config.ts` (entire, 13 lines) | No name/title/plugin brand string (`plugins: [svelte(), tailwindcss()]` `:7`) | — |
| `svelte.config.js`, `tsconfig.json`, `vitest.config.ts`, `playwright.config.ts`, `pnpm-workspace.yaml` | No brand string (path alias is `$lib/*`, `tsconfig.json:17`) | — |
| `Dockerfile` (entire) | No brand string, no `LABEL`/`ARG` title — it copies `package.json`/`pnpm-lock.yaml`/`pnpm-workspace.yaml` (`:11`), `pnpm build` (`:16`), serves `dist` via nginx (`:24-25`) | Image *identity* comes from the tag given at build/push time (compose/CI/GHCR), not from the Dockerfile. |
| `docker-compose.yml:1` | `# SheetSlicer — single-container deployment (e.g. on Unraid).` | 5 |
| `docker-compose.yml:6` | `# Change the host port with SHEETSLICER_PORT (default 8080).` | 5 — env-var rename breaks existing installs' `SHEETSLICER_PORT` unless a fallback is kept |
| `docker-compose.yml:9` | `sheetslicer:` (service name) | 5 |
| `docker-compose.yml:11` | `image: sheetslicer:latest` | 5 |
| `docker-compose.yml:12` | `container_name: sheetslicer` | 5 |
| `docker-compose.yml:18` | `"${SHEETSLICER_PORT:-8080}:8080"` | 5 |
| `nginx/default.conf.template` (entire) | No brand string (security headers, gzip, `/healthz`, SPA fallback, immutable `/assets/`) | — |
| PWA manifest / icons | **Absent**: no `public/`, no manifest link in `index.html`, no `apple-touch-icon`, no `og:*` meta | Nothing to rename; adding a manifest under the new brand is optional new work. |
| Docs screenshots | `docs/screenshot.png` **verified visually**: header shows the two-tone `SheetSlicer` wordmark + table icon (`Sheet` dark / `Slicer` blue). The other 18 `docs/phase-*.png` were not individually OCR'd; they are app screenshots in the same chrome and must be presumed to picture the old wordmark. | Visual-only brand (invisible to grep). Phase C must recapture or explicitly accept stale screenshots in historical docs. `README.md:17` embeds `screenshot.png`. |

---

## 7. i18n dictionaries (EN / NL / DE / FR)

**Mechanics.** `src/lib/i18n.ts` is the pure core (`Locale = 'en'|'nl'|'de'|'fr'`
`:15`; `translate()` with English fallback + `{param}` interpolation +
`one/other` plurals `:94-108`); `src/lib/i18n.svelte.ts` is the reactive
wrapper (`t()`, `setLocale()` persisting to `sheetslicer-locale`, §3.2).
`en.ts` (1091 lines, `as const`, source of truth for `TranslationKey`) is
type-enforced onto the others: `nl: TranslationDict` (`nl.ts:4`),
`de` (`de.ts:9`), `fr` (`fr.ts:9`) — currently 974 EN/NL keys and 969 DE/FR
key-lines by grep count, with parity enforced by `src/lib/i18n.test.ts`
("nl, de and fr cover every English key"). Any brand-string edit must be
made in **all four** dictionaries or parity/fallback behaviour changes
(missing key silently falls back to English).

**Brand strings:** 15 dictionary keys per locale × 4 locales = 60 values
(62 lines; EN/NL `xlsx.formulaNote` spans 2 lines for `one`/`other`).
Keys (EN line numbers; NL/DE/FR lines in §2.3):

`app.home` (en:12, also the header button's `aria-label`, `src/App.svelte:555`),
`home.heroSub` (en:31-32), `app.toastOldXls` (en:67-68),
`app.toastTooBig` (en:70-71), `xlsx.formulaNote` (en:157-159, both plural
forms), `adapter.jsonTooLarge` (en:620), `adapter.xmlTooLarge` (en:643),
`adapter.xmlEntitiesRefused` (en:644), `adapter.xmlExternalDtd` (en:645),
`adapter.odsTooLarge` (en:661), `adapter.odsEntities` (en:666),
`adapter.odsTooWide` (en:668), `adapter.odsTooManyRows` (en:669),
`adapter.xlsxTooLarge` (en:680), `cat.changeType.desc` (en:752).

All 62 lines are class 1 (user-visible: hero copy, toasts, adapter error
messages, aria-label). Note the possessive forms that a naive replace must
handle per-language: EN `SheetSlicer’s safety limit` (curly apostrophe),
DE `SheetSlicers Sicherheitslimit/Limit` (genitive, no apostrophe,
`de.ts:768,791,809,816,817,828`), NL/FR `van SheetSlicer` / `de SheetSlicer`
(`nl.ts:599,647,648,659`; `fr.ts:768,816,817,828`). DE/FR also keep the
brand untranslated inside otherwise localised sentences — product name, not
translatable vocabulary. The header wordmark itself (`src/App.svelte:560`)
is **hardcoded HTML, not an i18n key** — it does not localise and is missed
by both grep and dictionary parity checks.

---

## 8. Rebranding dependency / risk list (what breaks if each class is renamed naively)

| Class | Naive rename breaks | Required handling |
|---|---|---|
| **1 — User-visible** (95 lines) | Browser title/meta (`index.html:6,9`) + CI title-greps (`ci.yml:53` etc.) fail until workflows updated in the same commit. Fallback `'SheetSlicer data'` names (§3.4) change *exported* sheet names for unnamed files. Download-name fallbacks change user filenames. Locale possessives (§7) break grammar if replaced mechanically (`SheetSlicers`, `SheetSlicer’s`). Split wordmark `App.svelte:560` survives a `sed s/SheetSlicer/DataFlow/` — header keeps old brand. Docs screenshots keep picturing it. | Replace with grammar-aware per-locale edits (all 4 dicts, keep parity); update the 3 workflow greps together with the title; handle `App.svelte:560` explicitly (two-tone span may need redesign for one word); recapture screenshots; decide exported-metadata strings (`Application`/`Creator`/`meta:generator`) as a set. |
| **2 — Internal** (6 lines: 3 code comments, 1 test title, 1 CSS comment, `package.json` name) | Almost nothing functionally. `package.json` name: private package, lockfile clean (§4.1). Comments/test titles are cosmetic. | Safe string replace. Do **not** let a tool extend this class to §4.2 domain vocabulary (`Worksheet`, `SheetTabs`, `sheetName`, `EXCEL_SHEET_NAME_MAX`, `data-testid="sheet-tab"`) — that is an unrelated model refactor. |
| **3 — Historical** (36 lines) | Rewriting dated validation/plan docs, `CHANGELOG.md:3`, `LICENSE:3`, and tag messages falsifies the release record (e.g. `docs/0.3.1-RC1-VALIDATION.md:4` image digest, `docs/0.4.0-RC-VALIDATION.md:106` DB description of the shipped 0.4.0). The RC workflows (§5.2) even *verify pedigree* against the old SHAs/names. | Freeze verbatim. Add a new "DataFlow" entry going forward (new `CHANGELOG` section, new docs); leave 0.3–0.5.0 records as history. `LICENSE` copyright line needs a legal decision, not a sed (holder name change ≠ string replace). |
| **4 — Compatibility-sensitive** (29 lines) | **Data loss.** Renaming IndexedDB `sheetslicer` (§3.1) orphans every user's saved workbooks/autosave/recents — the app opens an empty DB and the old data becomes unreachable. Renaming any `-v1` localStorage key (§3.2) silently empties presets/profiles/templates/import-profiles/recipes (fail-soft loaders return `[]`). Renaming `sheetslicer-theme` in only one of `index.html:13`/`App.svelte:127` breaks theme persistence/flash. Renaming `urn:sheetslicer:namespace:` changes exported XML bytes + warning + pinned test (`xml.test.ts:397`). | Either (a) **keep all literals verbatim** under the new brand (recommended default; invisible to users), or (b) per-key read-old→write-new migration + IndexedDB copy migration (`open('sheetslicer',2)` → create new DB → copy `projects` → `version:2` records unchanged), with e2e seeded-DB tests (`tests/app.spec.ts:963,1608`) updated to prove both old-data survival and new writes. Never bare-replace. |
| **5 — Infrastructure** (24 lines) | `ghcr.io/cyxno/sheetslicer-web` default (`publish-ghcr.yml:22`) → new GHCR package; production/Unraid installs pulling the old coordinate keep serving SheetSlicer until redeployed, and permissions/linkage to the repo differ for a fresh package (cf. commit `1928225` "allow publishing under a fresh GHCR package name"). `SHEETSLICER_PORT` (`docker-compose.yml:6,18`, `README.md:101`) → existing installs' env silently ignored (falls back to 8080, possible port clash). Service/container/image names (`docker-compose.yml:9,11,12`, `ci.yml:44,47`) → `docker compose` treats it as a new stack (orphaned old container). | Sequence as a deployment: publish new image coordinate, keep/document `SHEETSLICER_PORT` fallback (e.g. `${DATAFLOW_PORT:-${SHEETSLICER_PORT:-8080}}`) for one release, recreate containers deliberately. GitHub repo rename (`Cyxno/sheetslicer`) is separate out-of-band infra — check GHCR linkage/redirects after. |

**Cross-cutting traps:** (i) grep-complete ≠ brand-complete — split wordmark
(`App.svelte:560`), possessive forms, and PNG screenshots evade literal
search; (ii) `dist/` on a deployment keeps serving the old brand until
rebuilt (§2.4); (iii) tests mirror compat literals (§3) — updating tests to
the new strings without a migration *hides* the data-loss rather than
preventing it; (iv) the two RC workflows and historical docs are coupled to
old SHAs/image names by design (§5.2, class 3).

---

## 9. Summary table

| # | Area | Brand surface | Classes | Rename posture |
|---|---|---|---|---|
| 1 | Header wordmark + title/meta | `src/App.svelte:560` (split!), `index.html:6,9` | 1 | **Must change** (incl. fragment search) |
| 2 | UI copy (4 locales × 15 keys) | `src/lib/locales/{en,nl,de,fr}.ts` (§7) | 1 | Must change, grammar-aware, all 4 dicts |
| 3 | Exported-file strings | fallbacks/metadata/filenames (§3.4) | 1 (+URN = 4) | Change deliberately as a set |
| 4 | Public docs | `README.md` (6×1 + 2×5), `CONTRIBUTING.md`, issue templates | 1 (+5) | Must change (README docker lines = infra) |
| 5 | Comments / package name | `package.json:2`, 5 comment/test lines | 2 | Safe to change; ignore §4.2 vocabulary |
| 6 | Release history | `docs/*.md` dated files, `CHANGELOG.md`, `LICENSE`, tags `v0.3.1/v0.4.0/v0.5.0` | 3 | **Freeze verbatim** |
| 7 | Browser persistence | DB `sheetslicer`/`projects` v1 + 7 `sheetslicer-*` localStorage keys (§3) | 4 | **Keep or migrate — never bare-rename** |
| 8 | Deployment infra | GHCR `sheetslicer-web`, compose service/image/container, `SHEETSLICER_PORT`, CI/RC workflows | 5 | Sequence as deployment (§8) |
| 9 | Built output | `dist/` (96 built occurrences) | — | Rebuilt by `pnpm build`; never hand-edit |

*End of Agent A inventory. Companion deliverables in `docs/rebrand/` by
other agents cover documentation, UX, and implementation planning; this
file is the repository-evidence baseline (HEAD `bbcb20b`, 190 classified
lines: 95×class 1, 6×class 2, 36×class 3, 29×class 4, 24×class 5).*
