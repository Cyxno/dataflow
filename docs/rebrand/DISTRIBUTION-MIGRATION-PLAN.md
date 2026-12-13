# Distribution Migration Plan — SheetSlicer → DataFlow (Infrastructure)

> **Status: PLAN ONLY.** This document was produced read-only on branch
> `feat/dataflow-rebrand-foundation` (HEAD `bbcb20b`). No repository was
> renamed, no image was published, nothing was pushed, and no permission
> was changed. Every external step below is **approval-gated** (see §5).
>
> **Tooling note:** `gh` is not installed in this environment
> (`gh: command not found`) and neither is Docker, so `gh repo view
> Cyxno/sheetslicer` could not be run. All evidence below is from local
> files; the live GHCR/GitHub state must still be verified (§0, §5-A1)
> before any rename step.

---

## 0. ⚠️ Discrepancy that must be resolved first

The brief states the current production image is
`ghcr.io/cyxno/sheetslicer:0.5.0`. **The repository disagrees:**

| Source | Value |
|---|---|
| `.github/workflows/publish-ghcr.yml:22` (workflow default) | `ghcr.io/cyxno/sheetslicer-web` |
| `.github/workflows/publish-ghcr.yml:4` (header comment) | `ghcr.io/cyxno/sheetslicer-web:<version>` |
| Commit `1928225` ("allow publishing under a fresh GHCR package name") | changed the env from hardcoded `ghcr.io/cyxno/sheetslicer-web` to a dispatch input whose default *"keeps the legacy package"* |
| Repo-wide grep for the exact package `ghcr.io/cyxno/sheetslicer` (as a full name, not the `-web` prefix) | **no occurrence** in tracked files |

So either (a) production on Unraid pulls a package that was created
outside this workflow, or (b) the intended current package is
`ghcr.io/cyxno/sheetslicer-web`. **Gate A1 (§5): verify on GHCR and on
the Unraid compose file which package actually serves production
before renaming anything.** Every "legacy package" reference below
means *that verified package*, whichever name it turns out to have.

---

## 1. Current-state inventory (exact evidence)

### 1.1 `Dockerfile` (33 lines)

| Aspect | Evidence |
|---|---|
| Build base image | `FROM node:24-alpine AS build` — `Dockerfile:4` |
| Runtime base image | `FROM nginx:1.27-alpine` — `Dockerfile:19` |
| Build args (`ARG`) | **None.** No `ARG` instruction anywhere in the file. |
| OCI labels (`org.opencontainers.image.*` or any `LABEL`) | **None.** No `LABEL` instruction at all — the image carries no title/source/url/version metadata and no link from the built image back to the publishing repository (see §2 Step 2 for why that matters for GHCR linkage). |
| `EXPOSE` | `EXPOSE 8080` — `Dockerfile:28` (hardcoded; metadata only. The real listen port is templated, see next row) |
| Port templating | `ENV PORT=8080` — `Dockerfile:27`; nginx config is rendered from a template at container start (`COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template` — `Dockerfile:24`, default config removed at `Dockerfile:22`) |
| `HEALTHCHECK` | `Dockerfile:30-31`: `wget -qO- "http://127.0.0.1:${PORT}/healthz"` every 30s, 3s timeout, 5s start-period, 3 retries |
| Build steps | `COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./` + `pnpm install --frozen-lockfile` (`Dockerfile:11-12`), then `COPY . .` + `pnpm build` (`Dockerfile:15-16`) |
| Runtime content | Only `dist/` is copied into the final image: `COPY --from=build /app/dist /usr/share/nginx/html` — `Dockerfile:25` |
| Entrypoint | `CMD ["nginx", "-g", "daemon off;"]` — `Dockerfile:33` |
| User | No `USER` instruction (runs as root) — not a rename concern, noted for completeness |
| Image-name assumptions | **None inside the Dockerfile.** The image name is 100% caller-supplied via `-t` (compose `sheetslicer:latest`, CI `sheetslicer:ci`, publish `$IMAGE_NAME`) — see §1.2/§1.4. The Dockerfile itself needs **no** rename change unless OCI labels are added (§4). |

### 1.2 `docker-compose.yml` (repo copy, 18 lines)

| Aspect | Evidence |
|---|---|
| Service name | `sheetslicer:` — `docker-compose.yml:9` |
| `container_name` | `sheetslicer` — `docker-compose.yml:12` |
| `image:` | `sheetslicer:latest` — `docker-compose.yml:11` — a **locally built** tag; the repo compose file does **not** reference GHCR at all (`build: .` at `:10`) |
| Build | `build: .` — `docker-compose.yml:10` |
| Ports | `"${SHEETSLICER_PORT:-8080}:8080"` — `docker-compose.yml:18`; env var documented at `:6` |
| Environment | `PORT: "8080"` (in-container nginx port) — `docker-compose.yml:14-16` |
| Restart | `unless-stopped` — `docker-compose.yml:13` |
| Volumes | **None** — explicitly: *"no database, no backend, no volumes needed"* (`docker-compose.yml:5`) |
| Healthcheck in compose | **None** — compose relies on the image `HEALTHCHECK` (§1.1) |
| Watchtower / updater labels | **None** anywhere in the repo (no watchtower/updater labels on service or container) |
| Header comment | `# SheetSlicer — single-container deployment (e.g. on Unraid).` — `:1` |

> ⚠️ The repo compose file is **not** the production file. Production
> runs a separate Unraid Compose Manager project at
> `/boot/config/plugins/compose.manager/projects/SheetSlicer/docker-compose.yml`
> (`docs/0.3.1-RC1-VALIDATION.md:125-126`), which is outside this repo
> and was not inspected. The Unraid step (§2 Step 3) must be executed there.

### 1.3 `nginx/default.conf.template` (56 lines, templated to `${PORT}`)

| Aspect | Evidence |
|---|---|
| `server_name` | `_` (wildcard catch-all) — `nginx/default.conf.template:3`; `listen ${PORT};` — `:2`. **No hostname branding at all.** |
| `Server:` header | **Not overridden.** No `server_tokens off;` anywhere, so nginx sends its default `Server: nginx/1.27.x` version banner. No product branding to rename; hardening it is a separate optional decision (§5). |
| Branding headers (`X-Powered-By`, `X-App-…`) | **None.** |
| Security headers (server level, repeated per-location because nginx does not inherit `add_header` — `:14-15`) | `X-Content-Type-Options: nosniff` (`:16`), `X-Frame-Options: DENY` (`:17`), `Referrer-Policy: no-referrer` (`:18`), `Permissions-Policy` (`:19`), strict `Content-Security-Policy` with `connect-src 'self'` (`:21`) |
| Health endpoint | `location = /healthz` → `200 "ok\n"`, access log off — `:24-28` (matches Dockerfile healthcheck and CI smoke tests) |
| PWA/static asset caching | Hashed assets cached hard: `Cache-Control "public, immutable, max-age=31536000"` on `location /assets/` — `:31-32`. HTML entry point never cached: `Cache-Control "no-cache"` on `location = /index.html` — `:42-43`. SPA fallback `try_files $uri $uri/ /index.html` — `:53-55`. |
| Compression | gzip on, `text/css application/javascript application/json image/svg+xml font/woff2` — `:8-11` |
| PWA service worker / web manifest | **None exists in the app** (no `serviceWorker` registration, no manifest — greps only hit the ODF `META-INF/manifest.xml` inside exported files). There is therefore no service-worker cache to strand users during a rename; the nginx rules above are the whole caching story, and index.html revalidation means a new image is picked up on next load. |

**Rename impact for nginx: none required.** No file in `nginx/` contains
the string SheetSlicer/sheetslicer.

### 1.4 `.github/workflows/*`

Four workflow files exist. Image-name derivation summary first:

> **Key finding:** the GHCR image path is **never derived from the
> repository name**. No workflow references `GITHUB_REPOSITORY`,
> `GITHUB_REPOSITORY_OWNER`, or `github.repository`. `publish-ghcr.yml`
> uses a **hardcoded default** `ghcr.io/cyxno/sheetslicer-web`
> (`:22`) that the operator may override per dispatch via the
> `image_name` input (`:19-22`, wired to `IMAGE_NAME` at `:29`).
> Renaming the GitHub repo therefore does **not** silently change
> where images are published — good for safety, but it also means the
> default must be edited deliberately (§2 Step 2).

#### `publish-ghcr.yml` — the only publisher (57 lines)

| Aspect | Evidence |
|---|---|
| Trigger | `workflow_dispatch` only (manual) — `:8-9`. **No tag trigger.** Inputs: `tag` (default `v0.5.0`, `:11-14`), `image_tag` (default `0.5.0`, `:15-18`), `image_name` (default `ghcr.io/cyxno/sheetslicer-web`, `:19-22`) |
| Permissions | Top-level `contents: read` + `packages: write` — `:24-26`. No other grants. |
| Checkout | `actions/checkout@v4` at `ref: ${{ inputs.tag }}` (`:35-38`), then verifies the checkout is exactly that tag: `git describe --tags --exact-match HEAD` (`:40-44`) — the published image is guaranteed to be the tagged tree |
| GHCR login | Manual `docker login ghcr.io -u "${{ github.actor }}" --password-stdin` with `secrets.GITHUB_TOKEN` — `:46-47`. No `docker/login-action`, no third-party actions at all (stated at `:4-5`) |
| Build & push | `docker build --provenance=false --sbom=false -t "$IMAGE_NAME:${{ inputs.image_tag }}" .` then `docker push …` — `:55-56`. Single-platform, single tag (no `latest`, no SHA tag, no multi-arch, no build cache) |
| Attestations | **Disabled.** HEAD commit `bbcb20b` *"ci(0.5.0): disable build attestations for GHCR publish"* changed the build line and added the comment at `:52-54`: *"Attestation manifests are rejected by this registry/package setup (observed 2026-12-13); a plain single-platform image is what production runs, so disable provenance/SBOM export."* **This must be kept for the first DataFlow publish too** until the rejection cause is understood — the new package may behave identically. Re-enabling is a separate, later decision (§5). |
| Post-push evidence | `docker inspect … image_id/size/arch` — `:57` |
| Prior commit `1928225` | *"allow publishing under a fresh GHCR package name"* — replaced the hardcoded `IMAGE_NAME: ghcr.io/cyxno/sheetslicer-web` env with the `image_name` dispatch input (default keeps the legacy package). **Consequence: dual-publish and first-publish-to-a-new-package are already possible with zero workflow changes** — dispatch twice with different `image_name` values (§2 Step 2). |

#### `ci.yml` — gated CI (53 lines)

| Aspect | Evidence |
|---|---|
| Trigger | `push` to `main` + `pull_request` — `:3-6`. **Note:** a push to `feat/dataflow-rebrand-foundation` alone triggers nothing (branch is local-only today); validation needs a PR or a dispatchable workflow (§3). |
| Permissions | **None declared** (workflow relies on repo default token permissions) — contrast with the explicit blocks in the other three files. Flagged in §5 as a hardening opportunity, not a rename blocker. |
| Jobs | `build-and-test` (Node 24, `pnpm check`, `pnpm test`, Playwright e2e, `pnpm build` — `:9-37`) and `docker` (`:39-53`) |
| Docker job | `docker build -t sheetslicer:ci .` (`:44`), runs `--name sheetslicer-ci -p 18080:8080` (`:47`), polls `/healthz` (`:48-52`), asserts the served HTML contains `SheetSlicer` (`:53`). **This job is already an isolated build+smoke test that publishes nothing** — it is the template for §3, and its `grep -q "SheetSlicer"` will need updating if/when the app title changes (app-rebrand scope, triggered at rename time only if the title actually changes). |

#### `rc-docker-validation.yml` / `rc-0.5.0-docker-validation.yml` — expired RC validators

Both are temporary, single-release workflows: branch-only triggers
(`release/0.4.0-rc` / `release/0.5.0-rc`), `permissions: contents: read`
only, no GHCR, no secrets (`rc-0.5.0…:7,14-15`). They verify commit
pedigree against a pinned `EXPECTED_RC_SHA`, build
`sheetslicer:0.5.0-rc.1`-style local tags, smoke-test (including a
full Playwright browser pass), save a 7-day image artifact, and always
clean up. Their smoke checks also grep for `SheetSlicer`
(`rc-0.5.0…:91,93`). They will never trigger on the rebrand branch.
**Disposition at rename time (§4): delete as expired cleanup, or leave
frozen as historical evidence — either needs approval; do not reuse
their branch triggers.**

Other `.github/` content: only `ISSUE_TEMPLATE/bug_report.md` and
`feature_request.md` — no URLs or image references (repo-relative
links from `README.md:277` survive a rename untouched).

### 1.5 README, docs, and external URLs

| Aspect | Evidence |
|---|---|
| Badges (shields.io etc.) | **None.** `README.md:1-17` is title + intro + a relative screenshot (`docs/screenshot.png`, `:17`). No badge URLs exist to break. |
| `github.com/Cyxno/sheetslicer` URLs in tracked files | **Zero matches** repo-wide. The only absolute repo URL is the git remote config (`.git/config`, untracked): `origin https://github.com/Cyxno/sheetslicer.git`. GitHub's rename redirects cover web/clone URLs anyway (§2 Step 4). |
| `ghcr.io/...` references in tracked files | Only `publish-ghcr.yml:4,22` (the `sheetslicer-web` default). No README/docs mention GHCR. |
| Clone instructions | **None** in README or CONTRIBUTING (dev setup is `pnpm install`/`pnpm dev` — `README.md:108-111`, `CONTRIBUTING.md:17-20`). A rename-time README should add a clone URL (new name) — §4. |
| Docker instructions | `docker compose up -d` / `docker run -d -p 8080:8080 sheetslicer` — `README.md:97`; host port via `SHEETSLICER_PORT=9090` — `README.md:100-102`. These reference local names, updated at rename time (§4). |
| Relative links | `docs/screenshot.png` (`:17`), `CONTRIBUTING.md` (`:276`), `.github/ISSUE_TEMPLATE/` (`:277`), `LICENSE` (`:281`), `docs/0.5.0-*.md` (`:244,270`). All repo-relative → unaffected by a repo rename. |
| Historical docs | `docs/0.3.1-RC1-VALIDATION.md`, `0.4.0-RC-VALIDATION.md`, `0.5.0-*.md` reference local image names (`sheetslicer:0.3.1`, etc.), the Unraid compose path, and past digests. These are point-in-time records: **do not mass-rewrite history** during the rename (§4). |
| In-app branding that distribution *touches* | `index.html:9` title `SheetSlicer — …` is what CI's smoke grep checks. Distribution rename alone (repo/image/container) does not require changing it; the app rebrand does, and then `ci.yml:53` must follow. Coordinate, don't conflate (§4). |

### 1.6 `.dockerignore` / `.gitignore` relevance

| File | Content | Rename relevance |
|---|---|---|
| `.dockerignore:1-11` | `node_modules`, `dist`, `.git`, `.github`, `test-results`, `playwright-report`, `coverage`, `*.log`, `.DS_Store`, `tests/fixtures/big.csv`, `qa-shot.mjs` | **No name-specific entries; no change needed.** Note: `docs/` is *not* excluded, so this plan ships in the build context (`COPY . .`, `Dockerfile:15`) but never enters the final image (runtime copies only `dist/`, `Dockerfile:25`). Harmless. |
| `.gitignore:1-13` | `node_modules/`, `dist/`, `coverage/`, `test-results/`, `playwright-report/`, fixture/generated files | **No change needed.** `docs/rebrand/` is tracked normally. Nothing name-specific to rename. |

### 1.7 Server-side state — verification (for §2 Step 3)

**Confirmed: there is none.** The container serves static files only.

- *"The app is a static site: no database, no backend, no volumes needed"* — `docker-compose.yml:5`; *"SheetSlicer has **no backend**"* — `README.md:126`; *"No backend, ever… the 'server' only serves static files"* — `README.md:205-206`; `CONTRIBUTING.md:12-13`; `vite.config.ts:5` (*"Static SPA build — no SvelteKit, no backend"*).
- Zero `fetch(`/XHR/WebSocket calls in `src/` (grep); the only network traffic is the static assets themselves, enforced by CSP `connect-src 'self'` (`nginx/default.conf.template:21`).
- All persistence is browser-local, **per origin** (scheme+host+port):
  - IndexedDB database `sheetslicer`, store `projects` — `src/lib/storage.ts:56-57` (opened at `:295`); *"Recently opened workbooks stored only in your browser (IndexedDB)"* — `README.md:88`.
  - localStorage keys `sheetslicer-theme` (`src/App.svelte:127`; read in `index.html:13`), `sheetslicer-locale` (`src/lib/i18n.svelte.ts:21`), `sheetslicer-filter-presets-v1` (`src/lib/presets.ts:18`), `sheetslicer-cleaning-profiles-v1` (`src/lib/profiles.ts:42`), `sheetslicer-export-templates-v1` (`src/lib/export-templates.ts:48`), `sheetslicer-import-profiles-v1` (`src/lib/import-profiles.ts:52`), `sheetslicer-recipes-v1` (`src/lib/recipes.ts:348`).

**Consequences:** (1) Renaming the *container* or *image* has **zero
data impact** — browser storage is keyed to the origin the user
visits, not to the container. (2) Changing the *origin* (host/port/
scheme, e.g. moving from `http://nas:8080` to a new hostname) **would**
start with empty recents — an origin change is a data-visibility
event, a container rename is not. (3) If the app rebrand later renames
`DB_NAME`/localStorage keys, *that* needs an on-read migration in code
(other agents' scope) — it must not be smuggled into the distribution
steps below, and the container rename must not be blamed for it.

---

## 2. Sequenced migration plan (approval-gated)

Order matters: **verify → publish new package (dual-publish window) →
switch Unraid → rename repo → tidy defaults.** The GitHub repo rename
comes *after* the new image exists and is proven, because the repo
rename does not create/rename any GHCR package (§2 Step 4) and gives no
rollback benefit. Each step lists its rollback.

### Step 0 — Pre-flight verification (read-only) 🔒 approval A1

1. On GHCR: confirm which package holds `0.5.0` —
   `ghcr.io/cyxno/sheetslicer` (per brief) or
   `ghcr.io/cyxno/sheetslicer-web` (per repo) — its visibility
   (public/private), linked repository, and tags. Record the digest.
2. On Unraid: record the production compose file (path in §1.2), its
   current `image:` line, `container_name`, and the running image ID;
   back up the compose file (existing practice:
   `/mnt/cache/appdata/sheetslicer-build/backups/`,
   `docs/0.3.1-RC1-VALIDATION.md:130`).
3. Record the current origin (host:port users actually visit) — it
   must not change during this migration (§1.7).

*Rollback: n/a (read-only).*

### Step 1 — Isolated validation of the rebrand branch (§3) 🔒 approval A2 (push/PR)

Run the build+smoke validation workflow on
`feat/dataflow-rebrand-foundation` **before** anything is published.
Nothing is pushed to GHCR. *Rollback: n/a.*

### Step 2 — First DataFlow image publish + dual-publish window 🔒 approval A3, A4

GHCR facts that drive this step (per brief, to be confirmed at A1):
packages are linked to the repository that published them and
**do not auto-rename** with the repo. The first publish to
`ghcr.io/cyxno/dataflow` therefore creates a **new, separate package**
with its own visibility and repo-linkage settings — it does not adopt
the legacy package's history, tags, or pull permissions.

1. **Decide the first DataFlow version (gate A4).** Recommended:
   publish the first *rebranded* release build (new version tag) to
   `ghcr.io/cyxno/dataflow:<new-version>`. Alternative (only if
   explicitly wanted): re-dispatch `v0.5.0` with
   `image_name=ghcr.io/cyxno/dataflow`, `image_tag=0.5.0` to get a
   byte-equivalent image under the new name — possible today via the
   `image_name` input (`publish-ghcr.yml:19-22,29`) with **zero
   workflow changes**, but it duplicates version semantics.
2. Dispatch `Publish GHCR image` with `tag=<release tag>`,
   `image_tag=<version>`, `image_name=ghcr.io/cyxno/dataflow`.
   Keep `--provenance=false --sbom=false` (`:55`) as-is.
3. **Dual-publish window:** for the soak period, dispatch the same
   release twice — once to the legacy package, once to
   `ghcr.io/cyxno/dataflow` — so both names carry the same version.
   (One dispatch = one `docker push`, `:56`; no workflow loop exists.
   Adding a loop is possible but not required — gate A3 covers either.)
4. Immediately after first push: set the new package's **visibility**
   (match the legacy package — gate A3) and **link it to the
   repository** in GHCR package settings; verify an anonymous
   `docker pull ghcr.io/cyxno/dataflow:<version>` works if public.
5. **Keep the legacy package and its `:0.5.0` tag untouched** for the
   whole window (and beyond, until §Step 5's explicit decision).
   Deleting/moving it is *not* part of this step.

*Rollback: stop using the new package; production still pulls legacy.
Delete the half-created new package only with explicit approval (§5).
Legacy `:0.5.0` remains the rollback target throughout.*

### Step 3 — Unraid switch (image first, container name second) 🔒 approval A5

Data impact: **none** (§1.7) — no volumes, no server state; browser
IndexedDB/localStorage are origin-scoped and the origin is unchanged.

1. In the Unraid compose project (§1.2): change **only** the `image:`
   line to `ghcr.io/cyxno/dataflow:<version>`; `docker compose pull`
   + `docker compose up -d`. Keep `container_name`, ports, and
   `PORT` identical.
2. Verify: container healthy (image `HEALTHCHECK`, `/healthz`),
   page loads at the **same origin**, "Recently opened" workbooks
   still listed (proves origin unchanged), one import→export smoke.
3. Soak (dual-publish window, Step 2): legacy package keeps receiving
   publishes so rollback stays a one-line compose change.
4. Only after soak, optionally rename service/`container_name`
   (`sheetslicer` → `dataflow`) and the Compose Manager project
   directory (`…/projects/SheetSlicer/` → `…/projects/DataFlow/`).
   This recreates the container; with no volumes there is no data
   step — but it is a *separate* change so a problem is attributable.
   Mirror the same rename in the repo `docker-compose.yml` (§4) in the
   same PR so repo and production don't drift.

*Rollback at any point: restore the backed-up compose file (legacy
`image:` line + tag, e.g. `…:0.5.0`), `docker compose up -d`, verify
`/healthz` + browser. The old image ID is retained locally per
existing practice (`docs/0.3.1-RC1-VALIDATION.md:125-130`).*

### Step 4 — GitHub repo rename `Cyxno/sheetslicer` → `Cyxno/dataflow` 🔒 approval A6

Do this **after** Steps 2–3 are proven. Settings → Rename repository.

What GitHub does:
- The old web URL redirects to the new name; clone/fetch/push via the
  old URL redirect as well. Release URLs and issue URLs redirect too.
- **The redirect lasts only while the old name stays unclaimed.**
  Creating *any* new repo at `Cyxno/sheetslicer` afterwards breaks the
  redirect permanently-ish — **never reuse the old name** (gate A6).
- Repo rename does **not** rename any GHCR package (§2 Step 2): package
  linkage follows the *publishing* repo identity, so after the rename
  the repo is `Cyxno/dataflow` but the legacy package keeps its old
  name/linkage until/unless its settings are changed by hand. This is
  exactly why Step 2 (new package) precedes Step 4.

What breaks / needs updating (repo-specific, from §1.5):
- **Clone URLs:** none in tracked files (only each clone's untracked
  `.git/config` remote). Every existing clone should run
  `git remote set-url origin https://github.com/Cyxno/dataflow.git`
  after the rename (redirects make this non-urgent, not optional).
- **Badge URLs:** none exist — nothing to break. (If badges are added
  later, use the new name from day one.)
- **Release URLs:** none hardcoded in tracked files; GitHub redirects
  old release links. New releases should be cut from the renamed repo.
- **Workflow environment:** `GITHUB_REPOSITORY` becomes
  `Cyxno/dataflow` automatically — but **no workflow uses it** (§1.4),
  so publish targets do not change silently. The one deliberate edit
  is the `publish-ghcr.yml` default `image_name` (§4), done as its own
  reviewed commit, ideally in the same PR that lands after Step 3.
- **Branch/PR views:** open PRs and branches (e.g. the many unpushed
  local `feature/*` branches) are unaffected by the rename itself;
  the rebrand branch still needs an explicit push + PR (Step 1).

*Rollback: rename the repo back (GitHub allows renaming back while
the name is free). Image/container state is untouched by a repo
rename, so production keeps running throughout.*

### Step 5 — Post-rename tidy (separate approvals) 🔒 A7, A8

1. Update `publish-ghcr.yml` defaults: `image_name` →
   `ghcr.io/cyxno/dataflow` (`:22`), header comment (`:4`), and the
   `tag`/`image_tag` input defaults at the next release (`:14,18`).
   Keep `--provenance=false --sbom=false` until attestation rejection
   is understood.
2. End the dual-publish window (stop dispatching to the legacy
   package). **Keep the legacy package in place** as the rollback
   archive; deleting it (or its `:0.5.0` tag) requires explicit
   approval (A8) and is not recommended.
3. Optionally (separate decisions, §5): add OCI `LABEL`s to the
   Dockerfile (§4), `server_tokens off;` in nginx, explicit
   `permissions:` in `ci.yml`, delete the expired RC workflows.

*Rollback: revert the defaults commit; dual-publish can resume at
any time by dispatching with the legacy `image_name`.*

---

## 3. Isolated CI validation plan (Docker is unavailable locally)

Local Docker cannot be used here (`docker: command not found`), and
`ci.yml` only triggers on `push` to `main`/`pull_request`
(`ci.yml:3-6`) — the rebrand branch is local-only. Two-layer plan:

**Layer 1 (no new files — do this first):** open a PR from
`feat/dataflow-rebrand-foundation` into `main` (or push the branch
and open the PR — **gate A2**). The existing `ci.yml` `docker` job
already builds `sheetslicer:ci`, runs it isolated on port 18080,
polls `/healthz`, and greps the served HTML (`ci.yml:44-53`) —
publishing nothing.

**Layer 2 (proposed new workflow — file to be added in a follow-up PR,
not in this read-only sprint):** `.github/workflows/dataflow-docker-validation.yml`,
modelled on `rc-0.5.0-docker-validation.yml` **minus** the RC pedigree
lock:

- Triggers: `workflow_dispatch` + `push` to
  `feat/dataflow-rebrand-foundation` (branch-scoped, like the RC
  workflows' single-branch triggers).
- `permissions: contents: read` only. **No GHCR login, no secrets, no
  `docker push`** — build `--load` only, tag e.g. `dataflow:validation`.
- Steps: build with metadata captured (`docker buildx build --load
  --metadata-file …`, cf. `rc-0.5.0…:68`); `docker inspect` recorded
  (ID/size/arch — proves/disproves OCI labels if added, §4); start
  isolated container (`-e PORT=80 -p 18080:80`, cf. `rc-0.5.0…:82`);
  assert `/healthz`, `/`, a deep SPA route, a hashed `/assets/` file
  with `cache-control: public, immutable` and JS content-type (cf.
  `rc-0.5.0…:90-97`); Playwright browser smoke (load, CSV import →
  editor, one export download, **zero console errors, zero external
  network requests** — cf. `rc-0.5.0…:212-213`); save evidence +
  image tarball as a 7-day artifact (reuse the `if: always()` pattern,
  `rc-0.5.0…:225-236`); always `docker rm -f` cleanup
  (`rc-0.5.0…:238-242`).
- Acceptance: green run on the rebrand branch tip = the exact tree
  later published by Step 2. Re-run after any rename-time workflow
  edit before dispatching a publish.

---

## 4. Files that change at rename time vs. in this sprint

**This sprint (now): exactly one file — this plan**
(`docs/rebrand/DISTRIBUTION-MIGRATION-PLAN.md`). No config, workflow,
Dockerfile, or README change is made by the infrastructure agent in
this sprint. Optional foundations other agents may add in parallel
(app title, `package.json` name) are out of this plan's scope but are
listed below where distribution files must follow them.

**At rename time (each its own reviewed commit/PR, gates in §5):**

| File | Change | When |
|---|---|---|
| `.github/workflows/publish-ghcr.yml:4,22` | Default `image_name` → `ghcr.io/cyxno/dataflow`; header comment | Step 5 (after dual-publish proves the new package) |
| `.github/workflows/publish-ghcr.yml:14,18` | `tag`/`image_tag` input defaults → next release | At next release cut (not rename per se) |
| `docker-compose.yml:1,6,9,11,12,18` | Comment, service `dataflow`, `container_name: dataflow`, `image: ghcr.io/cyxno/dataflow:<version>` (or keep local-build semantics — **decision A5**), `DATAFLOW_PORT` (keep `SHEETSLICER_PORT` as fallback alias during transition so existing `.env`/Unraid overrides don't silently change ports) | Step 3, same PR as Unraid switch |
| `README.md:97,100-102` (+ add clone URL) | `docker run … dataflow`, `DATAFLOW_PORT=…`, new clone instructions `git clone https://github.com/Cyxno/dataflow.git` (none exist today) | Step 4/5 |
| `.github/workflows/ci.yml:44,47,53` | Local tag/container names; smoke grep target **only if** the app title changes (`index.html:9`) | With app rebrand |
| `Dockerfile` (optional) | Add OCI labels, e.g. `org.opencontainers.image.title=DataFlow`, `.source=https://github.com/Cyxno/dataflow`, plus `.description` and `.licenses=MIT` (values are name-dependent → add at rename time, and verify via `docker inspect` in §3). **Not** done in this sprint. | Step 5 (decision A8) |
| `nginx/default.conf.template` | **No rename change needed** (no branding). Optional separate hardening: `server_tokens off;` | Only if approved (A8) |
| `.github/workflows/rc-*.yml` | Delete expired RC validators, or leave frozen — either way deliberate | Step 5 (A8) |
| `package.json:2,5` | `name`/`description` (`private: true`, so no registry impact) — app-rebrand scope; listed here because CI/Dockerfile consume the file | With app rebrand |
| `.git/config` (untracked, per clone) | `git remote set-url origin https://github.com/Cyxno/dataflow.git` | Step 4, every clone |
| Unraid compose project (outside repo) | `image:` line first (Step 3), then optional project dir + `container_name` rename | Step 3 |
| GitHub repo metadata (outside files) | Repo name, description, homepage, topics | Step 4 |

**Explicitly not changed by a rename:** historical docs
(`docs/0.3.1-*.md`, `0.4.0-*.md`, `0.5.0-*.md` — point-in-time records
incl. past digests and the §1.2 Unraid path), `.dockerignore`,
`.gitignore` (§1.6), browser storage keys/DB name (§1.7 — app-code
migration decision, separate from distribution), and the legacy GHCR
package/tags (kept as rollback archive).

---

## 5. Requires-approval checklist

No item below has been performed. Each needs explicit user approval
before execution; several are irreversible or externally visible.

- [ ] **A1 — Verify live state:** confirm on GHCR/Unraid which package
  actually serves production (`sheetslicer` vs `sheetslicer-web`,
  §0), its visibility, linkage, and `0.5.0` digest; record current
  origin + working Unraid compose backup. *(Read-only, but needs
  access/confirmation.)*
- [ ] **A2 — Push branch / open PR** for `feat/dataflow-rebrand-foundation`
  so `ci.yml` runs (§3 Layer 1). *Push = external mutation.*
- [ ] **A3 — Publish to the new GHCR package** `ghcr.io/cyxno/dataflow`
  (creates a new package; set visibility + repo linkage; optionally
  dual-publish from the legacy package during soak; keep
  `--provenance=false --sbom=false`). *External publish.*
- [ ] **A4 — Version decision:** first DataFlow release gets a new
  version tag, or re-publish `0.5.0` bit-equivalent under the new name.
- [ ] **A5 — Unraid switch:** edit production compose (`image:` first,
  container/project rename second), pull new image, restart.
  Plus decision: repo compose keeps local-build semantics or pulls
  GHCR (`docker-compose.yml:10-11` today builds locally).
- [ ] **A6 — GitHub repo rename** `Cyxno/sheetslicer` → `Cyxno/dataflow`,
  and commitment **never to create a new repo at the old name**
  (would kill the redirect). *Hard to reverse.*
- [ ] **A7 — Change workflow defaults** (`publish-ghcr.yml:22` etc.)
  as a reviewed commit after dual-publish soak.
- [ ] **A8 — Optional/separate:** OCI labels in `Dockerfile`;
  `server_tokens off;` in nginx; explicit `permissions:` in `ci.yml`
  (currently none, `ci.yml:3-6`); delete expired `rc-*.yml` workflows;
  end dual-publish; **delete/archive the legacy GHCR package or its
  `:0.5.0` tag** (not recommended — it is the rollback target).
- [ ] **A9 — Origin changes** (host/port/scheme): none planned; any
  future change resets browser-side recents visibility (§1.7) and
  needs its own approval + user communication.

---

*Evidence base: `Dockerfile`, `docker-compose.yml`,
`nginx/default.conf.template`, `.github/workflows/{ci,publish-ghcr,rc-docker-validation,rc-0.5.0-docker-validation}.yml`,
`README.md`, `CONTRIBUTING.md`, `package.json`, `vite.config.ts`,
`src/lib/storage.ts`, `docs/0.3.1-RC1-VALIDATION.md`, commits
`1928225` and `bbcb20b` — all on `feat/dataflow-rebrand-foundation`
@ `bbcb20b`. `gh` and Docker are unavailable in this environment;
live GitHub/GHCR state is unverified (gate A1).*
