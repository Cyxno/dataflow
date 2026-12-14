# DataFlow — Product Roadmap

Status key: ✅ released · 🚧 in progress · 📋 planned (design ready) ·
💭 later (idea scoped, design pending).

Design constants across all roadmap items: no backend, no accounts, no
uploads, no telemetry; everything runs in the browser; EN/NL/DE/FR parity
for every visible string; existing browser data (including legacy
`sheetslicer-*` storage identifiers) keeps working.

## Current

- **0.5.0 — Universal Formats** ✅ RELEASED (as SheetSlicer)
  CSV, TSV, XLSX, JSON, XML and ODS through one Unified Import Wizard and
  one Unified Export Wizard; multi-sheet workbooks, transformations,
  duplicate detection, grouping/aggregation, advanced joins, recipes,
  undo/redo, frozen columns, autosave/IndexedDB persistence, import
  profiles. Production runs SheetSlicer 0.5.0.

## Next

- **0.5.1 — DataFlow rebrand** ✅ MERGED + IMAGE PUBLISHED (2026-12-13)
  SheetSlicer became **DataFlow** ("Your data. Your workflow."): new
  name, logo/app-icon system, PWA manifest, refreshed documentation and
  export metadata. Fully data-compatible: all existing workbooks,
  profiles and preferences carry over unchanged. See
  `docs/rebrand/DATAFLOW-REBRAND-COMPLETION.md`.

- **0.5.2 — Distribution hardening** ✅ RELEASED (2026-12-13)
  Tag `v0.5.2`, GitHub Release published, image
  `ghcr.io/cyxno/dataflow:0.5.2` public. Publish-workflow security
  (env-only inputs, fail-closed SHA validation, GHCR overwrite guard,
  credential hardening), webmanifest MIME fix, single-source OCI
  metadata. Repository rename and the Unraid production switch remain
  pending separate approvals — see `docs/rebrand/A7-RENAME-PLAN.md`.

- **0.6.0 — API Data Sources** ✅ RELEASED 2026-12-13 (tag `v0.6.0`, GHCR `ghcr.io/cyxno/dataflow:0.6.0`)
  Import data directly from HTTPS APIs in the browser: GET requests,
  Bearer/API-key/custom-header auth (secrets in memory only), pagination
  (page/offset/cursor/next-link), JSON flattening via the existing JSON
  engine, saved non-secret data sources, explicit refresh with preview.
  No backend or proxy. Architecture: ADRs ratified in Fase B
  ([`docs/adr/`](../adr/README.md)); design sketch:
  [`0.6.0-API-DATA-SOURCES.md`](0.6.0-API-DATA-SOURCES.md).

## Later — product experience

### Command Palette (Ctrl+K) 💭

Deferred from 0.4.0. Keyboard-first global action search:

- Fuzzy-searchable actions: import/export, workbook actions (add sheet,
  rename, save state), transformation actions (recipes, profiles),
  navigation (home/editor), settings (theme, language).
- Opens with Ctrl+K (and Cmd+K on macOS), arrow-key + Enter navigation,
  recent-actions memory stored locally.
- Implementation shape: one `<CommandPalette>` dialog over a static
  action registry in `src/lib/`; actions call the same handlers the
  toolbar/menu buttons call — no parallel logic paths. All labels via
  i18n keys.

### Server-free Share Links 💭

Share a workbook as a link — without any server storing the data:

- The workbook payload is compressed (the app already ships `fflate`)
  and encoded into the URL **fragment** (`#s=…`); fragments are never
  sent to a server, so sharing stays upload-free and private by design.
- Open questions to resolve before implementation: strict URL-length
  budget with a graceful "too large" state, versioned payload format
  with integrity check, a clear privacy warning ("anyone with this link
  can read this data"), and an investigation of optional client-side
  encryption with a user passphrase (never embed secrets in links).
- Hard rule: **no API tokens or credentials in share links, ever** —
  strip auth config from shared payloads by construction.

### PWA Install & Offline Polish 💭

The 0.5.1 rebrand adds the web app manifest and icon set; installability
and offline resilience come next:

- Reliable service worker for the app shell (static assets cache-first
  with versioned caches; `index.html` network-first so updates land).
- Update flow: detect a new version, prompt to reload instead of
  stranding users on a stale shell mid-session.
- Offline behavior: IndexedDB data already works offline; make the
  offline state visible and honest (banner + disabled network features),
  and ensure failed asset loads degrade gracefully.
- Install UX: respect browser install prompts; no custom nagging.

## Principles for future items

Anything that needs a server, an account, a database, telemetry, or
silent data movement is out of scope until the product principles
themselves are explicitly revisited. Convenience features that can be
done entirely client-side (palette, share links, PWA) fit; features that
cannot (sync, collaboration, server-side sharing) do not — by design.
