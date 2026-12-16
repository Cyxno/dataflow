# DataFlow — Product Roadmap

Status key: ✅ released · 🚧 in progress · 📋 planned (design ready) ·
💭 later (idea scoped, design pending).

Design constants across all roadmap items: no backend, no accounts, no
uploads, no telemetry; everything runs in the browser; EN/NL/DE/FR parity
for every visible string; existing browser data (including legacy
`sheetslicer-*` storage identifiers) keeps working.

## Current

- **0.8.0 — Smart Import Detection** ✅ RELEASED 2026-12-15 (tag `v0.8.0`,
  image `ghcr.io/cyxno/dataflow:0.8.0`, live in production)
  Report-style spreadsheets are read structurally instead of assuming a
  clean table at A1: titles/metadata above the table, headers on any row,
  blank rows/columns, formatting-only cells and merged titles no longer
  become data; multiple tables on one sheet are detected and imported
  separately. The import preview shows the detected range, header row and
  confidence, with manual header-row/table overrides. No new dependencies;
  storage schema unchanged. Guide: [`docs/SMART-IMPORT.md`](../SMART-IMPORT.md);
  audit: [`docs/SMART-IMPORT-AUDIT.md`](../SMART-IMPORT-AUDIT.md).

## Recently released

- **0.7.0 — Complete UI/UX Overhaul ("Werkbladprecisie")** ✅ RELEASED 2026-12-14
  (tag `v0.7.0`, image `ghcr.io/cyxno/dataflow:0.7.0`)
  Token-based design system, rebuilt workspace/dialogs/inspector and
  responsive coverage from 320px to 1920px. Presentation only: no
  functional, storage or security changes. See
  [`docs/0.7.0-DESIGN-SYSTEM.md`](../0.7.0-DESIGN-SYSTEM.md) and
  [`docs/0.7.0-UI-AUDIT.md`](../0.7.0-UI-AUDIT.md).

- **0.6.0 — API Data Sources** ✅ RELEASED 2026-12-13 (tag `v0.6.0`, GHCR `ghcr.io/cyxno/dataflow:0.6.0`)
  Import data directly from HTTPS APIs in the browser: GET requests,
  Bearer/API-key/custom-header auth (secrets in memory only), pagination
  (page/offset/cursor/next-link), JSON flattening via the existing JSON
  engine, saved non-secret data sources, explicit refresh with preview.
  Also shipped the **command palette (Ctrl/Cmd+K)** for quick actions —
  no longer a deferred item. No backend or proxy. Architecture: ADRs
  ratified in Fase B ([`docs/adr/`](../adr/README.md)); design sketch:
  [`0.6.0-API-DATA-SOURCES.md`](0.6.0-API-DATA-SOURCES.md).

- **0.5.2 — Distribution hardening** ✅ RELEASED (2026-12-13)
  Tag `v0.5.2`, GitHub Release published, image
  `ghcr.io/cyxno/dataflow:0.5.2` public. Publish-workflow security
  (env-only inputs, fail-closed SHA validation, GHCR overwrite guard,
  credential hardening), webmanifest MIME fix, single-source OCI
  metadata. Repository rename to `Cyxno/dataflow` and the Unraid
  production switch have since completed — see
  `docs/rebrand/A7-RENAME-PLAN.md` and `docs/rebrand/A8-PRODUCTION-MIGRATION-0.6.0.md`.

- **0.5.1 — DataFlow rebrand** ✅ MERGED + IMAGE PUBLISHED (2026-12-13)
  SheetSlicer became **DataFlow** ("Your data. Your workflow."): new
  name, logo/app-icon system, PWA manifest, refreshed documentation and
  export metadata. Fully data-compatible: all existing workbooks,
  profiles and preferences carry over unchanged. See
  `docs/rebrand/DATAFLOW-REBRAND-COMPLETION.md`.

- **0.5.0 — Universal Formats** ✅ RELEASED (as SheetSlicer, 2026-12-13)
  CSV, TSV, XLSX, JSON, XML and ODS through one Unified Import Wizard and
  one Unified Export Wizard; multi-sheet workbooks, transformations,
  duplicate detection, grouping/aggregation, advanced joins, recipes,
  undo/redo, frozen columns, autosave/IndexedDB persistence, import
  profiles. Superseded in production by 0.6.0 and later.

## Later — product experience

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
done entirely client-side (the command palette shipped in 0.6; share
links and PWA install/offline remain candidates) fit; features that
cannot (sync, collaboration, server-side sharing) do not — by design.
