# A6 Fase L — independent release audit: DataFlow 0.5.2

Auditor role: independent re-verification of the executed release steps
(not the executor). Evidence gathered directly via `git`, `gh`, and the
anonymous GHCR registry API. No dispatches or publishes performed.
Local branch state was not altered; git objects read at `origin/main`
(`7987143…`).

## Verdict: GO — release as published stands

No Critical, High, or Medium findings. Every load-bearing claim
(merges, tag target, release state, digests, labels, CI/publish/smoke
runs, negative tests, docs) was reproduced from primary sources.
Two Low residuals carried from A5 remain acceptable post-release
follow-ups, plus minor documentation/watch items. Not NO-GO, no PARTIAL
conditions outstanding.

---

## Findings by severity

### Critical / High / Medium

_None._

### Low

- **L1 — Bare `404` alternative in overwrite-guard grep** (carried from A5,
  `publish-ghcr.yml` guard: `grep -qiE 'manifest unknown|not found|404'`).
  Fail-open would need a writer-dispatcher + tag containing `404` +
  transient inspect error + pre-existing tag. Post-release evidence cuts
  both ways done right: guard passed a genuinely new tag (0.5.2 publish,
  "No existing image") and refused an existing one (negative dispatch,
  see below), so the pattern works in practice. **Acceptable post-release**;
  tighten when next touching the workflow (drop bare `404`).
- **L2 — `source_ref` charset / multiline-input validation gaps** (carried
  from A5). Still confined to the write-access dispatcher boundary;
  `HEAD == source_sha` equality and Docker reference parsing fail closed
  downstream. **Acceptable post-release** follow-up.
- **L3 — Freeze e2e flake watch.** Post-merge attempt 1 failed exactly one
  Playwright test on a 60s *timeout* (freeze-pan scroll; sibling freeze
  test passed); rerun attempt 2 fully green on the identical tree. Not a
  release defect (see Flake assessment), but if this test times out again
  on an unchanged tree, treat as a test-stability bug to fix, not rerun-away.
- **L4 — Completion-report tail wording.** `DATAFLOW-REBRAND-COMPLETION.md`
  still ends "NOT DEPLOYED. / PRODUCTION STILL ON SHEETSLICER 0.5.0." after
  the A6 addendum. Factually correct for *production* (Unraid switch still
  pending per A5 plan), but juxtaposed under a "production release" heading
  it can be misread as contradicting the published release. Clarify wording
  in a future docs touch; no factual error.

### Informational

- **Run-id mislabel in the tasking summary (resolved by primary evidence):**
  the brief cited post-merge run `49159494623`; that run is actually PR #3's
  post-merge CI (head `ac40316…`, attempt 1, success). PR #4's post-merge
  CI is run **`49160181489`** (attempt 2 success). The on-main docs describe
  the flake correctly by commit/attempt, so artifacts are right; only the
  summary label was wrong. No impact.
- **"Application identical to 0.5.1" claim holds materially:** PR #3/#4
  changed workflows, nginx MIME location, tests, version metadata and docs —
  no application source. Image sizes corroborate (0.5.1: 21,311,049 B;
  0.5.2 inspect `.Size`: 21,311,306 B). The one runtime-config change (MIME)
  is explicitly called out in the release notes.
- **Release-notes size figure** ("21,295,640 compressed layer bytes" in the
  completion addendum) is a different metric from Docker's uncompressed
  `.Size`; not contradicted by publish-log evidence. Unverified detail only.
- **`gh release` target reports `main`** (branch name); the release's actual
  anchoring was verified independently via the annotated tag object below.

---

## Evidence (primary sources)

### GitHub structure

- PR #3 **MERGED** → squash `ac40316b3fecd2b030381732045f99d9b377ae90`.
- PR #4 **MERGED** → squash `86ea7e702b4eaa736271f34d7911f6bb4b4ed9ad`
  (head `ba76856…`). Tree hashes identical: squash tree ==
  PR4-head tree == `bbaea33d…` (verified `git rev-parse <rev>^{tree}`).
- `main` head `7987143…` ("record 0.5.2 release data and A7 rename plan");
  history shows the temporary A6 smoke step added (`36be24d`) then removed
  (`f28e89b`) — net-zero at tip (`ci.yml`/`smoke.mjs` identical to `86ea7e7`).
- Tag **v0.5.2**: annotated object `2351490bbb0f2931a2523a4c2491bc79b36c1f64`
  → commit `86ea7e70…` (verified via local object after fetch).
- Release **v0.5.2 published** (not draft, not prerelease). Body contains
  the digest-pinned ref `ghcr.io/cyxno/dataflow@sha256:8acc5375…d777`,
  build commit `86ea7e70…`, and rollback digests for 0.5.1 (`5717b43f…`)
  and legacy sheetslicer 0.5.0 (`8bc51f2a…`) — all match the registry
  values verified below character-for-character.

### CI / publish / smoke runs

- **Post-merge CI (PR #4 squash): run 49160181489, attempt 2 = success**
  on `86ea7e7…`. Attempt 1 log (`--log-failed`): sole failure
  `tests/app.spec.ts:1487` freeze-pan, "Test timeout of 60000ms exceeded",
  1 failed / rest green including the sibling freeze test.
- **PR #4 branch CI (run 49159877101)** on `ba76856…` = success — same tree,
  green before merge.
- **Publish run 49160723987 = success** (workflow_dispatch, head `86ea7e7`):
  log shows "Inputs validated: … ref=<tag v0.5.2> … overwrite=false",
  "Verified HEAD is exactly tag v0.5.2", guard "No existing image at
  ghcr.io/cyxno/dataflow:0.5.2; safe to push", push digest
  `sha256:8acc5375…d777`, `arch=amd64`, labels JSON printed in-run.
- **Smoke run 49160850851 = success** (head `36be24d`, temporary step
  since removed): anonymous `docker pull` of `:0.5.2` with
  `pulled_id=sha256:8acc5375…` (matches pushed digest), `arch=amd64`,
  labels incl. `revision=86ea7e70…`/`version=0.5.2`; then `spa-fallback=200 text/html`,
  `Content-Type: application/manifest+json`, `image/svg+xml`,
  JS `application/javascript` + CSS `text/css` with
  `Cache-Control: public, immutable, max-age=31536000` and `nosniff`,
  and `SMOKE_ERRORS total=0 pageerrors=0`. Healthz loop + step `set -e`
  assertions passed (job/step success). The docker job in the same run
  re-asserts manifest/favicon MIME on a locally built image.

### Flake classification (attempt 1)

**Timeout flake, not a product/test assertion failure.** Evidence:
(i) failure mode is a 60s test timeout, zero assertion errors;
(ii) the sibling freeze test (`app.spec.ts:1505`) passed in the same run;
(iii) tree identity — attempt 1, attempt 2 and PR4-head `ba76856` were
proven to share tree hash `bbaea33d…`, and the same tree was green on the
PR branch (49159877101) and on rerun (attempt 2). A code-caused freeze
regression would be expected to fail deterministically across all three.
Classification accepted; watch item L3 stands.

### GHCR (anonymous registry API, independently queried)

| Image | Tags | Digest | Arch | Labels |
|---|---|---|---|---|
| `cyxno/dataflow:0.5.2` | `["0.5.1","0.5.2"]` | `sha256:8acc5375…d777` | linux/amd64 | title DataFlow, description "Privacy-first…", **version 0.5.2**, **revision `86ea7e70…`**, licenses MIT, **source `https://github.com/Cyxno/sheetslicer`** (rename pending — correct) |
| `cyxno/dataflow:0.5.1` | — | `sha256:5717b43f…89b1` (unchanged) | linux/amd64 | version 0.5.1, no revision (A3-era build) |
| `cyxno/sheetslicer:0.5.0` | `["0.5.0"]` | `sha256:8bc51f2a…c39` (unchanged) | linux/amd64 | none (pre-rebrand) |

Tags list contains exactly `0.5.1`, `0.5.2` (no stray `latest`). All three
digests byte-match the release-notes rollback section.

### Negative dispatches on merged code (head `ac40316…`)

- Run **49159778198** (validation): `##[error]source_sha must be exactly
  40 lowercase hex characters (got: ABCDEF…)` at the validate step,
  before checkout. ✓
- Run **49159816949** (overwrite guard): `##[error]Image tag already
  exists: ghcr.io/cyxno/dataflow:0.5.1 (sha256:5717b43f…89b1)…`
  with **Build and push image: skipped**. ✓ Digest logged equals the
  registry's current 0.5.1 digest (above), corroborating "unchanged".

### Docs consistency (at `origin/main` `7987143…`, via `git show`)

- `package.json` version **0.5.2**; `Dockerfile` OCI label **0.5.2** — in sync.
- `CHANGELOG.md` `[0.5.2] — 2026-12-13` present, describes only the
  hardening/MIME/OCI changes, "No product-feature changes" — accurate.
- `A5-MIGRATION-PLAN.md` status: PARTLY EXECUTED with correct digests/run
  ids; rename (`A7-RENAME-PLAN.md`, exists at tip) and Unraid switch
  explicitly pending; production correctly still SheetSlicer 0.5.0.
- Completion report A6 addendum: PR/tag/digest/runs/flake description all
  match primary evidence (see L4 for the tail-wording nit).
- `PRODUCT-ROADMAP.md`: 0.5.2 marked RELEASED with tag/image; rollback
  digests in docs and release notes agree with the registry.
- No stale "not released"-style claims found beyond L4's production-scoped
  wording; nothing claims the rename or Unraid switch already happened.

---

## Residual risk retained after release

1. L1/L2 (A5-carried Lows) — acceptable; fix opportunistically in the next
   workflow touch. Neither is reachable by non-writers.
2. L3 freeze-test timeout — monitor; two greens on the identical tree
   bracket the single timeout.
3. The repo-rename (A7) remains the largest *future* supply-chain event:
   `source` label and docs URLs intentionally still say `Cyxno/sheetslicer`
   until then. Outside this release's scope; audited here only to confirm
   the label is expected, not stale-by-accident.
