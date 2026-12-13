# A5 — Repository Rename, Release & Unraid Migration Plan

Status: **PARTLY EXECUTED (A6, 2026-12-13).** Executed: hardening PR #3
merged (`ac40316…`), releaseprep PR #4 merged (`86ea7e70…`), tag `v0.5.2`
created, `ghcr.io/cyxno/dataflow:0.5.2` published (digest
`sha256:8acc5375…d777`, publish run `49160723987`, anonymous-pull +
container/browser smoke green in run `49160850851`), GitHub Release
[published](https://github.com/Cyxno/sheetslicer/releases/tag/v0.5.2).
**Still pending, each needing separate approval:** repository rename
(§2 / A7 plan), Unraid production switch (§3). Production remains
SheetSlicer 0.5.0 on `http://192.168.1.2:8080`.

Baseline facts (verified 2026-12-13, A5 preflight):

| Item | Value |
|---|---|
| `main` | `cade2f7…` (A4 squash merge) + hardening branch pending |
| Public image | `ghcr.io/cyxno/dataflow:0.5.1`, digest `sha256:5717b43f…89b1`, amd64, public |
| Rollback image | `ghcr.io/cyxno/sheetslicer:0.5.0`, digest `sha256:8bc51f2a…c39`, public |
| Legacy package | `ghcr.io/cyxno/sheetslicer-web` (auth-gated; workflow's old default) |
| Repo | `Cyxno/sheetslicer`, public, no Pages, no forks/watchers, wiki enabled, no branch protection |
| Production | container `sheetslicer` on Unraid (external Compose Manager project), no volumes |

## 1. Release proposal — version 0.5.2 (Option B recommended)

**Recommendation: Option B (0.5.2).** `0.5.1` is already a public artifact;
overwriting its tag (Option A) would make its digest mutable history and
blur rollback evidence, for a benefit of one version number. 0.5.2 bundles
the A5 hardening (workflow security, MIME fix, OCI metadata) as a clean,
immutable release.

- **0.5.2 contents:** everything on `main` after the hardening PR merges
  (M1/M2/L1/L5 fixes, nginx MIME mapping, regression tests). No product
  feature changes.
- **Changelog:** `## [0.5.2]` entry — *Fixed:* webmanifest MIME type;
  *Security:* publish-workflow input hardening, GHCR overwrite guard,
  non-persisted checkout credentials; *Changed:* OCI labels (version single
  source, revision).
- **Git tag:** `v0.5.2` on the exact merge commit (created only with release
  approval). **GitHub Release:** notes from the changelog + digest table.
- **Image:** `ghcr.io/cyxno/dataflow:0.5.2` (new tag; `0.5.1` untouched).
- **Rollback:** `dataflow:0.5.1` digest `5717b43f…` and
  `sheetslicer:0.5.0` digest `8bc51f2a…` remain pullable forever (by digest).

### Reproducible publication procedure (per release)

1. Confirm the target SHA is on `main` and its CI run is green
   (record run id + head SHA).
2. Create tag `v<version>` at that SHA (approval-gated step).
3. Dispatch the publish workflow in tag mode:
   `gh workflow run publish-ghcr.yml --repo Cyxno/<repo> -f tag=v0.5.2 -f image_tag=0.5.2`
   (image name defaults to the canonical `ghcr.io/cyxno/dataflow`).
4. The workflow validates inputs, verifies HEAD is exactly the tag,
   refuses to overwrite an existing `0.5.2` tag, builds amd64, pushes,
   and logs image id/size/arch + labels.
5. Record the manifest digest from the registry (anonymous API) and the
   workflow log.
6. Anonymous pull verification (token + tags + manifest + config labels).
7. Container smoke in CI (healthz, SPA fallback, asset/MIME/cache headers
   incl. `application/manifest+json`, branding).
8. Browser smoke (home, editor+sample, Import/Export wizards, console errors).
9. Publish the GitHub Release with digest + rollback digests.
10. Only after the above: approval for the Unraid switch (§3).

Option A (republish 0.5.1) remains possible while 0.5.1 is unpackaged in
production — dispatch with `overwrite_tag=true` + pinned `source_sha` —
but is not recommended (§1 above).

## 2. Repository rename runbook (`Cyxno/sheetslicer` → `Cyxno/dataflow`)

GitHub semantics: web, clone, API and release URLs redirect permanently;
GHCR packages are **not** renamed (their names stay `sheetslicer`,
`sheetslicer-web`, `dataflow`); package→repo linkage follows the repo ID.
The old name must not be re-registered by anyone (squatting would break
redirects) — never create a new repo named `sheetslicer`.

### Preflight
```bash
gh repo view Cyxno/sheetslicer --json nameWithOwner,visibility,defaultBranchRef
gh api repos/Cyxno/sheetslicer/branches/main --jq .commit.sha   # expect cade2f7… or later hardening merge
gh pr list --repo Cyxno/sheetslicer                              # expect none open
curl -sI https://ghcr.io/v2/ | head -1                           # registry sane
# record digests (rollback anchors):
#   dataflow:0.5.1      sha256:5717b43f…
#   sheetslicer:0.5.0   sha256:8bc51f2a…
```

### Execute (approval-gated)
```bash
gh api -X PATCH repos/Cyxno/sheetslicer -f name=dataflow
git remote set-url origin https://github.com/Cyxno/dataflow.git
git fetch origin
```

### Verify
```bash
curl -sI https://github.com/Cyxno/sheetslicer | grep -i "^location:"   # → /Cyxno/dataflow
gh api repos/Cyxno/dataflow --jq .full_name                            # Cyxno/dataflow
git ls-remote origin HEAD                                              # new URL works
# both GHCR packages still pull anonymously; package page shows Cyxno/dataflow
# Actions: next push to main triggers CI under the new repo path
```

### Rollback
```bash
gh api -X PATCH repos/Cyxno/dataflow -f name=sheetslicer   # while the name is unclaimed
git remote set-url origin https://github.com/Cyxno/sheetslicer.git
```
Images and registry content are unaffected by a rename in either direction.

### Known references to update opportunistically (redirects cover them)
- `Dockerfile` OCI `source` label → `https://github.com/Cyxno/dataflow`
  (change in the release-prep commit so the 0.5.2+ image carries it).
- Wiki (enabled): content links redirect; tidy at leisure.
- Any external bookmarks: redirect indefinitely while the old name stays unclaimed.

## 3. Unraid production migration plan (no execution in A5)

**Hard constraint:** browser storage (IndexedDB `sheetslicer`, localStorage
keys) is bound to the production **origin** `http://192.168.1.2:8080`.
Keeping scheme+host+port identical makes the switch transparent: same
workbooks, profiles, theme and language, zero migration. Changing the
origin would orphan (not delete) existing browser data — do not change it
in this migration.

Current state (from repo evidence): Compose Manager project `SheetSlicer`
(`/boot/config/plugins/compose.manager/projects/SheetSlicer/docker-compose.yml`,
external to this repo), container `sheetslicer`, image
`ghcr.io/cyxno/sheetslicer:0.5.0`, host port→8080, no volumes, no env beyond
`PORT=8080` inside the container.

### Steps (each approval-gated at execution time)
1. **Read-only capture:** `docker inspect sheetslicer` (image, digest, env,
   port bindings) and back up the compose file
   (`docker-compose.yml.bak-<date>` next to it). Record rollback digest
   `sheetslicer@sha256:8bc51f2a…`.
2. **Parallel verification container:** run the target image on a spare port
   (e.g. 18080) without touching production:
   `docker run -d --name dataflow-verify -p 18080:8080 ghcr.io/cyxno/dataflow:0.5.2`
   Verify from the LAN: `/healthz`, title/branding, manifest MIME, assets.
   (Its origin differs, so browser storage there is expected to be empty —
   functional check only.)
3. **Production switch:** edit the production compose `image:` line to
   `ghcr.io/cyxno/dataflow:0.5.2` (and symmetrically rename the host-port
   variable `SHEETSLICER_PORT` → `DATAFLOW_PORT`; the repo compose accepts
   both during transition), then `docker compose up -d`. Expected gap:
   seconds (single static container recreate). Verify on `:8080`:
   title "DataFlow", healthz, assets, and in a browser: existing
   workbooks/recents/theme/language intact.
4. **Cleanup (later, cosmetic):** remove the verify container; optionally
   rename container/project `sheetslicer`→`dataflow` in a maintenance
   window (requires recreate; zero data impact — storage is in browsers).
5. **Rollback (any time, < 2 min):** restore the compose backup (or set
   `image: ghcr.io/cyxno/sheetslicer@sha256:8bc51f2a…`), `docker compose up -d`,
   verify SheetSlicer title on `:8080`. Browser data is untouched by the
   switch in both directions (same origin, frozen identifiers).

### What does not change
Volumes (none), network mode, reverse proxy/DNS (none in the path), TLS
(none — LAN HTTP), Watchtower (not configured; if later adopted, watch the
`dataflow` image only).

## 4. Approval matrix

| Step | Approval needed | Executed in A5? |
|---|---|---|
| Hardening PR merge to `main` | separate (Fase-3-style) | No — PR awaits review/approval |
| Tag `v0.5.2` + GitHub Release | separate release approval | No |
| Publish `dataflow:0.5.2` image | with release approval | No |
| Repository rename | separate rename approval | No |
| Unraid switch | separate production approval | No |
| Container/project rename (cosmetic) | with Unraid approval | No |
