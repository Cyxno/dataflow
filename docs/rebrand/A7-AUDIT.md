# A7 Fase J — independent post-rename audit: `Cyxno/dataflow`

Auditor did not execute the rename (lead, 2026-12-13T20:49:56Z via API PATCH).
Evidence gathered independently via `gh --repo Cyxno/dataflow`, anonymous
GHCR registry API, `curl`, and `git ls-remote`/fetch. No dispatches/publishes.

## Verdict: GO — migration complete

No Critical or High findings; no Mediums. The rename preserved repository
identity and all refs, redirects work at web/release/git layers, GHCR
packages are bit-identical and correctly linked, workflows run under the
new name, and the completion report's claims match primary sources.
One Low (local-only) and informational notes below.

---

## Findings by severity

### Critical / High / Medium

_None._

### Low

- **L1 — Local `main` has no upstream configured.** `git config
  branch.main.remote/.merge` are unset (`git status -sb` shows bare
  `## main`), although local `main` == `origin/main` == `dfc1d711…` and
  fetch works; both `feat/dataflow-*` branches carry proper tracking.
  Local-clone cosmetic only — remote state is correct. Fix:
  `git branch --set-upstream-to=origin/main main` whenever convenient.

### Informational

- **Branch count is 21, not 20.** The 21st is `docs/a7-rename-completion`,
  PR #5's own branch, created after the pre-rename snapshot (20) and not
  deleted post-merge. The completion report's "20/20 at rename time" was
  accurate when written; all 20 snapshot branches persist unchanged
  (incl. both `feat/dataflow-*` at their reviewed heads `936af68`/`254efb5`).
  Delete-at-later-date hygiene only.
- **Numeric repo id not literally in the snapshot file.** Current API id
  is `1494251494`; the pre-rename snapshot/plan docs don't contain the
  number (only the post-rename completion report asserts it). Continuity
  is nonetheless proven by preserved objects: identical tag targets,
  all PRs/releases/branches, and full history reachable under the new name.
- **Published-image `source` label** in `dataflow:0.5.2` still reads
  `Cyxno/sheetslicer` — historically correct for its build commit and
  redirect-covered; the Dockerfile label on main now reads
  `Cyxno/dataflow` for future builds. Expected, not stale.
- **GHCR linkage proof level:** the available token lacks `read:packages`,
  so API-level package↔repository linkage could not be read directly.
  HTML evidence suffices (below): the public package page redirect-serves
  under `/Cyxno/dataflow/pkgs/container/dataflow` and renders the linked
  repository as `Cyxno/dataflow`, corroborated by unchanged digests and
  working anonymous pulls.
- **Old-name residual risk** (documented in the completion report):
  redirects hold only while `Cyxno/sheetslicer` stays unclaimed; the name
  must not be recreated. Verified redirecting at audit time.

---

## Evidence (primary sources)

### GitHub repository

- `gh api repos/Cyxno/dataflow`: **id 1494251494**, `full_name=Cyxno/dataflow`,
  public (`private=false`), `default_branch=main`, `has_wiki=true`,
  `open_issues_count=0`.
- Description exactly: "DataFlow — Your data. Your workflow.
  Privacy-first client-side data workspace." Topics:
  `csv,dataflow,json,privacy,spreadsheet,xlsx` — matches the completion
  report's claims (contains DataFlow / dataflow as required).
- **Redirects (curl):** `GET https://github.com/Cyxno/sheetslicer` →
  `301 Location: /Cyxno/dataflow`; release URL
  `…/sheetslicer/releases/tag/v0.5.2` → `301 …/dataflow/releases/tag/v0.5.2`.
- **Git old URL:** `git ls-remote https://github.com/Cyxno/sheetslicer.git HEAD`
  resolves (via redirect) to `dfc1d711…`.
- **Branches:** 21 heads (see Informational) via `git ls-remote --heads`
  on the new URL; `main=dfc1d711…`, `feat/dataflow-rebrand-foundation=936af68…`,
  `feat/dataflow-distribution-hardening=254efb5…`.
- **Tags (same targets as snapshot):** `v0.3.1→20742eb…`,
  `v0.4.0→7ef29c1…` (commit `d4f6fbb…`), `v0.5.0→aedd9e8…` (commit
  `835d0d6…`), `v0.5.2→2351490…` (commit `86ea7e7…`) — all match
  `A7-PRE-RENAME-SNAPSHOT.md` prefixes.
- **Releases:** 4 — v0.5.2 (published, not draft/prerelease), v0.5.0,
  v0.4.0, v0.3.1.
- **PRs preserved & merged:** #2 (rebrand foundation, merged
  2026-12-13T19:39:23Z), #3 (hardening, 20:25:37Z), #4 (releaseprep,
  20:31:55Z), #5 (rename completion trail, 20:59:18Z).
- **Issues:** 0 (`search/issues type:issue total=0`).
- **Wiki:** enabled (`has_wiki=true`) but empty —
  `git ls-remote …/Cyxno/dataflow.wiki.git` → "Repository not found",
  i.e. no wiki pages exist, unchanged by the rename.
- **Workflows:** 4 active — CI, Publish GHCR image, RC Docker Validation ×2.

### Local git

- `origin` = `https://github.com/Cyxno/dataflow.git` (fetch+push).
- Fetch of new remote works; `main` at `dfc1d711…` ("docs(a7): repository
  rename completion trail (#5)"), identical to remote. Upstream-config
  gap is L1 above — refs and fetch are intact.

### GHCR (anonymous registry API)

- `cyxno/dataflow:0.5.2` → 200, digest `sha256:8acc5375…d777`, tags list
  exactly `["0.5.1","0.5.2"]` — unchanged.
- `cyxno/dataflow:0.5.1` → digest `sha256:5717b43f…89b1` — unchanged.
- `cyxno/sheetslicer:0.5.0` → digest `sha256:8bc51f2a…c39` — unchanged
  (legacy rollback artifact retained, as planned).
- `cyxno/sheetslicer-web` → **401, no anonymous token issued** — untouched
  and still auth-gated.
- Anonymous pull path works for the public packages (token + manifest
  readable without credentials), same as pre-rename.
- Package page: `GET /users/Cyxno/packages/container/package/dataflow`
  → 200 at `github.com/Cyxno/dataflow/pkgs/container/dataflow`; page HTML
  renders the linked repository as **Cyxno/dataflow** (26 occurrences,
  `href="/Cyxno/dataflow"` present). Linkage followed the rename.

### Actions under the new name (via `gh run view --repo Cyxno/dataflow`)

- **49162162404** (PR #5 CI): attempt 1 failed at **`Run actions/setup-node@v4`**
  (step conclusion failure; runner infra, docker job passed); **attempt 2
  success** (head `acac03a…`).
- **49162859654** (PR #5 final head `e5c17a1…`): success attempt 1.
- **49163060681** (push, `dfc1d711…` on main): **success** — post-rename
  main CI green.
- **49162518304** (publish dispatch check, head `7987143…`): failure by
  design — `##[error]source_sha must be exactly 40 lowercase hex
  characters (got: ABCDEF…)` at the validation step under the new repo
  path; nothing published.

### Docs spot-checks (at main `dfc1d711…`)

- `Dockerfile:34` source label now `https://github.com/Cyxno/dataflow` ✓.
- No `Cyxno/sheetslicer` references remain in active config
  (`Dockerfile`, `.github/`, `package.json`, `docker-compose.yml` — grep
  clean); README carries no old-name clone URL. Historical docs retain
  old-name mentions intentionally (redirect-covered history).
- `A7-RENAME-COMPLETION.md` claims spot-checked true: execution timestamp
  and method, redirect results, preserved tags/releases/PRs/issues/wiki,
  GHCR digests and HTML linkage, Actions run outcomes (setup-node infra
  fail → attempt-2 green; dispatch-check rejection), updated
  description/topics (exact strings match API), rollback procedure
  recorded, production explicitly unchanged (SheetSlicer 0.5.0, A8 pending).
- Pre-rename snapshot values (main `7987143…` at rename, tag targets,
  GHCR digests, 20 branches) all match current post-rename state modulo
  the PR #5 branch noted above.

---

## Conclusion

The rename is complete and lossless: same repository (id, history, refs,
PRs, releases), old URLs redirect at every layer clients use, packages
bit-identical and re-linked, CI/publish functional under the new name,
docs accurate. Only follow-ups: set local `main` upstream (L1) and
eventually delete the merged PR #5 branch. **GO.**
