# DataFlow Rebrand — Completion Report

Date: 2026-12-13 · Branch: `feat/dataflow-rebrand-foundation` ·
Base: `main` @ `bbcb20b` ("ci(0.5.0): disable build attestations for GHCR publish", tag `v0.5.0`)
Authors: lead integrator + parallel agents A (repo audit), B (brand), D (infrastructure),
E (documentation), F (quality). Reports: `REBRAND-INVENTORY.md`, `DATAFLOW-BRAND-GUIDE.md`,
`DISTRIBUTION-MIGRATION-PLAN.md`, `DOCUMENTATION-AUDIT.md`, `QUALITY-BASELINE.md`,
`QUALITY-REVIEW.md`, `IMPLEMENTATION-PLAN.md` (this directory).

## What changed

**Brand (Agent B + lead integration).** New original DataFlow mark: three source
nodes on flowing strokes converge into a solid hub, then diverge to two output
nodes (import/connect → transform → explore/export). Flat `#2563eb` tile using
existing Precision Calm tokens; no new hues, no gradients. Assets in
`docs/rebrand/assets/` (`dataflow-mark.svg`, `dataflow-mark-color.svg`,
`dataflow-app-icon.svg`, `dataflow-favicon.svg`, light/dark lockups) and deployed
copies in `public/` (favicon + PNG icons 192/512/maskable-512/apple-touch-180
rendered from the SVGs). Header and Home hero now use `src/components/DataFlowMark.svelte`;
wordmark is `Data` + accent `Flow` (updated together with its `app.home` aria-label).

**Application copy.** `index.html`: title "DataFlow — Your data. Your workflow.",
new meta/OG descriptions, favicon/manifest/apple-touch links. Tagline key
`app.tagline`/`home.heroSub` rewritten to the DataFlow positioning
("privacy-first data workspace… entirely in your browser") in EN/NL/DE/FR.
All 15 branded i18n keys × 4 locales rewritten with placeholders preserved and
exact 969-key parity maintained (verified by script and by the typed dictionaries).

**Exports.** New exports carry DataFlow identity: XLSX Application/creator/title,
ODS `meta:generator`, default sheet name `DataFlow data` (all adapters + writers),
download defaults `dataflow-export…` / `dataflow-recipes.json`, and generated XML
namespace URNs `urn:dataflow:namespace:<prefix>`. Importers unchanged and
URI-agnostic (proven by a new legacy-URN import test).

**Package/docs/infra.** `package.json` → name `dataflow`, version `0.5.1`
(branch only; see versioning below), new description. README/CONTRIBUTING/
issue templates/CHANGELOG `[Unreleased]` rebranded; new `SECURITY.md`.
Dockerfile gained OCI labels (source URL still the current repo — true until
rename). Repo `docker-compose.yml` rebranded (`dataflow` service/image/container,
`DATAFLOW_PORT` with legacy `SHEETSLICER_PORT` fallback). `ci.yml` smoke-grep
flips to `DataFlow`. New `public/manifest.webmanifest` (valid JSON; relative
`start_url`/`scope`; no service worker — that stays roadmap).

**Roadmap (Phase D).** `docs/roadmap/0.6.0-API-DATA-SOURCES.md` (request engine,
auth/secrets policy, pagination, CORS/CSP analysis, persistence, refresh
semantics, phased plan, open decisions) and `docs/roadmap/PRODUCT-ROADMAP.md`
(0.5.0 ✅ → 0.5.1 rebrand 🚧 → 0.6.0 planned → command palette / share links /
PWA polish).

## What did NOT change (by design)

- **All persistence identifiers** (see Compatibility below) — byte-identical.
- Historical record: `docs/0.*.md`, historical CHANGELOG blocks,
  `docs/phase-*.png`, LICENSE copyright, `rc-*-docker-validation.yml` workflows.
- `publish-ghcr.yml` behaviour and default image name (rename-time, gated).
- nginx configuration (carries no branding; no service worker existed to strand).
- No new dependencies, no backend, no architecture rewrites, no new features
  (only the additive PWA manifest/icons and brand-mark component).

## Compatibility findings (brief §4)

Frozen identifiers — renaming any of these silently orphans existing user data
because every loader fails soft to empty:

- IndexedDB `sheetslicer` v1, store `projects` (`src/lib/storage.ts`) — now
  exported as `DB_NAME`/`STORE` with a FROZEN comment and a unit guard.
- localStorage: `sheetslicer-theme` (×2 sites), `sheetslicer-locale`,
  `sheetslicer-filter-presets-v1`, `sheetslicer-cleaning-profiles-v1`,
  `sheetslicer-export-templates-v1`, `sheetslicer-import-profiles-v1`,
  `sheetslicer-recipes-v1` — each annotated FROZEN in code.

New regression coverage: `src/lib/storage-compat.test.ts` (constant literals +
literal-seeded import-profile loader, 0.4.0-shaped record) and
`tests/rebrand-compat.spec.ts` (seeds raw legacy literals → DataFlow branding +
NL locale + dark theme applied → workbook opens → cell edit autosaves →
reload persists → legacy keys intact → no shadow database → XLSX export fires).
Existing suites already seed several keys with literals
(`productivity.test.ts`, `recipes.test.ts`, `export-templates.test.ts`).
The e2e spec could not be *executed* in this environment (see Limitations);
it is written, reviewed, and ready for CI/local runs.

## Architecture decisions

Recorded in `IMPLEMENTATION-PLAN.md` (D1–D8). Headlines: D1 freeze legacy
identifiers (no migration); D2 adopted mark geometry refined at integration
after raster inspection (v1 rendered plug-like/illegible at 16 px); D3 export
branding changes apply to new exports only; D5 additive manifest without a
service worker; D6 versioning — tag `v0.5.0` already exists on the pre-rebrand
commit, so the rebrand release should be **0.5.1** (DataFlow's first release),
with **0.6.0** reserved for API Data Sources. No tag was created.

## Test results (exact commands, this machine)

| Command | Baseline (bbcb20b) | After rebrand |
|---|---|---|
| `pnpm test` | 31 files / 528 passed | **32 files / 531 passed** (+2 storage-compat, +1 legacy-URN XML) |
| `pnpm typecheck` | exit 0 | **exit 0** |
| `pnpm check` | 0 errors, 12 warnings | **0 errors, 12 warnings** (identical pre-existing set) |
| `pnpm build` | ok | **ok** (title/manifest/icons present in `dist/`) |
| `pnpm test:e2e` | — | **could not run** (environment, below) |

Independent quality review (Agent F, `QUALITY-REVIEW.md`): **approve-with-fixes**,
no criticals. Fixes applied: M-1 Playwright strict-mode locator (`.first()`),
m-1 NL heroSub grammar, m-2 maskable icon nodes rendered black (first-occurrence
replace bug in the render script — regenerated, visually verified white),
m-4 missed `app.css` comment. m-3 (compat coverage split across suites) accepted
as-is. F re-verified: i18n parity 969×4, placeholder integrity, zero SheetSlicer
strings in locale values, PNG dimension claims vs IHDR.

Brand SVG evidence: all assets strict-parse (resvg) and were raster-inspected
at 16/32/256 px during integration; maskable PNG visually verified after fix.

## Known limitations

1. **E2E not executed locally.** Playwright's Chromium cannot launch in this
   environment: `libglib-2.0.so.0` is missing (pre-existing; the same limitation
   Agent B hit). One spec was attempted to capture this evidence; build +
   preview server worked, browser launch failed. Per brief §11, system
   packages were **not** installed. `ci.yml` (which installs `--with-deps`)
   covers e2e in CI — run it on the PR (gate A2). For the same reason,
   viewport visual checks (1440/1024/768/390/320) and the README screenshot
   re-shoot were **not** done: `docs/screenshot.png` still shows the SheetSlicer
   editor and should be re-shot from a desktop/CI browser (same path).
2. **Docker unavailable locally** (not installed, per brief). Dockerfile/compose
   changes are text-reviewed only; `ci.yml`'s docker job (build + `/healthz` +
   DataFlow grep) is the isolated validation path.
3. **GHCR package-name discrepancy (gate A1).** The brief states production
   pulls `ghcr.io/cyxno/sheetslicer:0.5.0`, but the repo's only GHCR reference
   is the hardcoded default `ghcr.io/cyxno/sheetslicer-web`
   (`publish-ghcr.yml:22`); `ghcr.io/cyxno/sheetslicer` occurs nowhere in-repo,
   and `gh` CLI is unavailable here to query GitHub read-only. Verify on
   GHCR/Unraid which package serves production before any rename/publish.
4. **Version-state discrepancy (for the record).** The brief describes
   production as 0.5.0; the repo at base has `package.json` `0.5.0-rc.1` and a
   CHANGELOG entry "[0.5.0-rc.1] — UNRELEASED" alongside tag `v0.5.0`. This
   sprint set the branch version to `0.5.1` per D6; the release-time decision
   remains yours.
5. Compose nested env fallback `${DATAFLOW_PORT:-${SHEETSLICER_PORT:-8080}}`
   is standard Compose interpolation but was not machine-verified (no Docker).

## External migration steps still awaiting approval

From `DISTRIBUTION-MIGRATION-PLAN.md` §5 — none executed:

- **A1** Verify live GHCR/Unraid package (`sheetslicer` vs `sheetslicer-web`).
- **A2** Push this branch / open PR (requires explicit approval; not pushed).
- **A3** First publish to `ghcr.io/cyxno/dataflow` (new package; set
  visibility/linkage; dual-publish soak; keep legacy `:0.5.0` for rollback).
- **A4** Release decision: tag DataFlow 0.5.1 (recommended) and publish.
- **A5** Unraid switch: `image:` line first, container/project rename later
  (production compose lives outside this repo; untouched).
- **A6** GitHub repo rename `Cyxno/sheetslicer` → `Cyxno/dataflow`
  (redirects cover web/clone/release URLs; GHCR packages do not follow;
  never reuse the old name afterwards).
- **A7** Update workflow defaults (GHCR image name) after A3.
- **A8** Optional tidy-ups (OCI source label at rename time, `server_tokens
  off`, ci.yml `permissions:`, expired RC workflows, legacy package deletion —
  **not recommended**).
- **A9** Any origin/domain change (would hide existing IndexedDB data per
  origin — avoid).

## Changed files

43 modified tracked files + new files: `public/` (favicon.svg, manifest,
4 icon PNGs), `src/components/DataFlowMark.svelte`, `src/lib/storage-compat.test.ts`,
`tests/rebrand-compat.spec.ts`, `SECURITY.md`, `docs/rebrand/` (8 reports +
6 SVG assets), `docs/roadmap/` (2 docs). Full list: `git show --stat` per commit
below. `docs/screenshot.png` intentionally unchanged (limitation 1).

## Git

Branch `feat/dataflow-rebrand-foundation` on verified base `bbcb20b` (main,
tag `v0.5.0`). No push, no tags, no history rewrite. Commits:

- `d791037` docs(rebrand): discovery audits, brand guide/assets, migration + implementation plans
- `51df31f` docs(roadmap): 0.6.0 API Data Sources architecture + product roadmap
- `20f6118` feat(brand): DataFlow logo system, PWA manifest/icons, header + hero wordmark
- `1d23887` feat(i18n): DataFlow copy + tagline in EN/NL/DE/FR (parity preserved)
- `406762e` feat(exports): DataFlow creator metadata, sheet-name fallbacks, download names, XML namespace URN
- `00ed715` docs(storage): freeze legacy sheetslicer identifiers + compatibility guards
- `643c80b` chore(meta): package/README/CI/Docker rebrand + e2e compatibility spec
- (this report, committed immediately after)

## Production status

Untouched. Nothing was deployed, restarted, published, renamed, or pushed.
No containers, images, packages, tags, releases, DNS or proxy settings were
modified. No credentials appear in any report.

## A2 addendum — push, PR, CI validation (2026-12-13)

Executed per `DISTRIBUTION-MIGRATION-PLAN.md` gate A2 (push + PR + CI only;
no merge, no GHCR publication, no rename, no production change):

- Branch `feat/dataflow-rebrand-foundation` pushed to `Cyxno/sheetslicer`;
  **PR #2** https://github.com/Cyxno/sheetslicer/pull/2 (base `main`).
- **CI green in GitHub Actions** on the PR heads: `build-and-test` (typecheck,
  **unit 32 files passed**, **e2e 79 passed in 41.0s** — including the new
  IndexedDB compatibility spec — production build) and `docker` (image build +
  `/healthz` + DataFlow smoke-grep) all successful. The local Chromium
  limitation from the sprint is thereby resolved via the CI browser
  environment; final-head run verified again after the screenshot commits.
- **Screenshots:** captured in CI (desktop 1440 light + dark, editor with
  sample data light + dark, mobile 390 + 320), visually verified, and
  `docs/screenshot.png` re-shot from the verified editor capture
  (1440×900, light). The temporary capture step was removed from `ci.yml`
  afterwards; the PR's net diff contains no screenshot workflow.
- **GHCR discrepancy resolved (read-only, anonymous registry API):**
  `ghcr.io/cyxno/sheetslicer` **exists and is public** with tag `0.5.0`
  (manifest digest `sha256:8bc51f2a…c39`, amd64/linux, built 2026-12-13T17:26Z,
  no OCI labels — pre-rebrand build). `ghcr.io/cyxno/dataflow` does not exist
  (404/DENIED). `ghcr.io/cyxno/sheetslicer-web` (the publish workflow's
  current default) refuses anonymous access (401) — it exists behind auth
  or is reserved; its tags/visibility could not be read because the
  available token lacks the `read:packages` scope. Production (Unraid)
  could not be inspected from here (no SSH host configured): confirm with
  `docker inspect sheetslicer --format '{{.Config.Image}}'` on the homelab.
  Nothing was created, published, or modified in GHCR.
- `main` unchanged (PR open, not merged); production still on SheetSlicer 0.5.0.

## A3 addendum — GHCR publication (2026-12-13)

Executed per gate A3 (publish only; no merge, no tag, no release, no rename,
no production change):

- New **public** package **`ghcr.io/cyxno/dataflow:0.5.1`** published from the
  PR branch via the existing publish workflow, extended with an optional
  SHA-pinned source mode (tag mode remains the default; this avoided creating
  a git tag, which belongs to A4). The workflow verified HEAD equals the
  pinned SHA before building. Because fulfilling the OCI-label requirements
  needed two Dockerfile label lines (`version`, exact `description`), the
  published head is `8941110…` (one labels/workflow commit on top of the
  A2-validated `86df4e0…`, full CI green on the new head first). Product code
  is otherwise identical to the A2-validated tree.
- Image: manifest digest `sha256:5717b43f…89b1` (matches the workflow's
  `docker inspect` output), amd64/linux, 21,311,049 bytes, single-platform
  docker v2 manifest (attestations disabled per existing registry constraint),
  tags: `["0.5.1"]` only (no `latest`). OCI labels verified from the pushed
  config blob: title `DataFlow`, description `Privacy-first client-side data
  workspace`, version `0.5.1`, licenses `MIT`, source
  `https://github.com/Cyxno/sheetslicer` (plus an inherited nginx maintainer
  label). Anonymous pull verified via the public registry API (token + tags +
  manifest + config blob readable without credentials).
- **Smoke-tests against the published image** (in CI, anonymous pull →
  container): `/healthz` 200; SPA fallback 200 `text/html`; main JS asset 200
  with `Content-Type: application/javascript` and
  `Cache-Control: public, immutable, max-age=31536000`; manifest/favicon 200;
  browser checks (home, editor with sample data, ImportWizard with a real
  file, ExportWizard) all rendered correctly with **0 console errors, 0 page
  errors, 0 failed requests**; container logs show only same-origin requests.
- Minor finding for A4: `manifest.webmanifest` is served as
  `application/octet-stream` (stock nginx mime types lack `.webmanifest`);
  add a `types { application/manifest+json webmanifest; }` mapping in the
  nginx template before release. Not changed in A3 (scope).
- Old packages intact: `ghcr.io/cyxno/sheetslicer:0.5.0` digest unchanged
  (`sha256:8bc51f2a…c39`), `ghcr.io/cyxno/sheetslicer-web` untouched (still
  auth-gated). `main` unchanged at `bbcb20b`; production still SheetSlicer 0.5.0.

---

## A6 addendum — 0.5.2 production release (2026-12-13)

Executed after separate approvals (A4 merge, A5 hardening, A6 release):

- PR #3 (distribution hardening) squash-merged → `ac40316…`; PR #4
  (releaseprep: version 0.5.2 + changelog) squash-merged → `86ea7e70…`.
  Post-merge CI green on both (attempt 1 on `86ea7e70…` hit a freeze-test
  timeout flake at 78/79 e2e; identical tree, attempt 2 fully green —
  documented, no code change).
- Tag **`v0.5.2`** (annotated, object `2351490b…`) → commit `86ea7e70…`.
- Published **`ghcr.io/cyxno/dataflow:0.5.2`** via the hardened workflow
  in tag mode (run `49160723987`): digest
  `sha256:8acc5375792cc2d06e5c52e8ab7d14d4308d996a0b4ed693d1c251851134d777`,
  linux/amd64, 21,295,640 compressed layer bytes. OCI labels verified
  incl. `revision=86ea7e70…`. Anonymous pull + container/browser smoke
  green (run `49160850851`): healthz 200, SPA fallback, JS/CSS MIME +
  immutable cache, manifest now `application/manifest+json`, zero
  console/page/request errors.
- **GitHub Release published:**
  https://github.com/Cyxno/sheetslicer/releases/tag/v0.5.2
- Negative security tests re-run against merged workflow code: invalid
  SHA and existing-tag publication refused before build/push.
- Rollback references unchanged: `dataflow:0.5.1` @ `5717b43f…`,
  `sheetslicer:0.5.0` @ `8bc51f2a…`. Repository rename and the Unraid
  switch remain pending separate approval (see `A7-RENAME-PLAN.md`).

---

- **IMPLEMENTATION COMPLETE.**
- **READY FOR REVIEW.**
- **NOT DEPLOYED.**
- **PRODUCTION STILL ON SHEETSLICER 0.5.0.**
