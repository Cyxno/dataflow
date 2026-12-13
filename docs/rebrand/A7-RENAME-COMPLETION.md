# A7 — Repository Rename Completion Report

Executed 2026-12-13. Pre-rename state: `A7-PRE-RENAME-SNAPSHOT.md`.

## Rename

- **Old name:** `Cyxno/sheetslicer` → **New name:** `Cyxno/dataflow`
- **Executed:** 2026-12-13T20:49:56Z via GitHub API
  (`PATCH repos/Cyxno/sheetslicer {"name":"dataflow"}`), repository id
  unchanged (`1494251494`).
- **New URL:** https://github.com/Cyxno/dataflow (public, default branch `main`)

## Redirect verification (immediately after rename)

- Web: `https://github.com/Cyxno/sheetslicer` → **301** → `/Cyxno/dataflow` ✓
- Release: `…/sheetslicer/releases/tag/v0.5.2` → **301** →
  `…/dataflow/releases/tag/v0.5.2` ✓
- API: old path resolves to the renamed repository object ✓
- Git: `git ls-remote https://github.com/Cyxno/sheetslicer.git HEAD`
  resolves (redirect) ✓; local origin updated to
  `https://github.com/Cyxno/dataflow.git` (same HTTPS + gh-credential
  auth method), `git fetch origin` clean ✓

## Preserved state

- Branches: 20/20 ✓ (incl. `main`, both `feat/dataflow-*`, `release/*`)
- Tags: `v0.3.1`, `v0.4.0`, `v0.5.0`, `v0.5.2` — same objects/targets ✓
- Releases: 4/4 (v0.5.2 Latest) ✓ · PRs: 4 merged preserved ✓ · Issues: 0 ✓
- Wiki: enabled, still empty (`.wiki.git` nonexistent — no pages ever
  created; unchanged by rename) ✓
- `main` at rename: `7987143cddfa7eefcf6bcaf5fcf9b6cff0595553`
  (rename moves no commits; this PR's merge adds docs commits only)

## GHCR package association

Packages are **not** renamed by a repository rename; linkage follows the
repository. Verified post-rename:

- `ghcr.io/cyxno/dataflow`: public, tags `0.5.1` + `0.5.2`, digests
  unchanged (`5717b43f…`, `8acc5375…`), anonymous pull ✓. Public package
  page renders the linked repository as **`Cyxno/dataflow`** ✓.
- `ghcr.io/cyxno/sheetslicer`: public, `0.5.0` digest `8bc51f2a…`
  unchanged ✓ (legacy rollback artifact, retained).
- `ghcr.io/cyxno/sheetslicer-web`: untouched (auth-gated) ✓.
- The published 0.5.2 image's OCI `source` label still reads
  `…/Cyxno/sheetslicer` — historically correct for its build commit and
  covered by redirect. The Dockerfile label is updated to
  `…/Cyxno/dataflow` in this PR for future builds. No image was rebuilt
  or republished for the rename.

## Actions under the new name

- PR #5 CI (run `49162162404`): attempt 1 failed in `setup-node`
  (runner infrastructure stall, docker job passed); **attempt 2 green**
  (build-and-test + docker incl. MIME header asserts) on head
  `acac03a8…` ✓ — workflows execute under `Cyxno/dataflow`.
- Publish-workflow dispatch check (run `49162518304`): invalid SHA
  rejected at the validation step under the new repo path, checkout
  skipped — dispatch + hardened workflow functional, nothing published ✓.
- Workflow permissions/config unchanged by the rename (no
  rename-sensitive settings existed beyond the image defaults, already
  canonicalized in A5).

## Repository metadata (updated post-rename)

- Description → "DataFlow — Your data. Your workflow. Privacy-first
  client-side data workspace." (was SheetSlicer-era text)
- Topics added: `dataflow`, `privacy`, `csv`, `spreadsheet`, `xlsx`, `json`

## Rollback (prepared, not needed)

```bash
gh api -X PATCH repos/Cyxno/dataflow -f name=sheetslicer   # while old name unclaimed
git remote set-url origin https://github.com/Cyxno/sheetslicer.git
git fetch origin
```

Registry content, tags and releases are unaffected by a rename in either
direction. Residual risk: if the old name is re-registered by someone
else, redirects break — the old name must never be recreated by us, and
was verified unclaimed-but-redirecting immediately after the rename.

## Remaining

- This documentation PR's merge (docs + Dockerfile label only).
- A8: Unraid production switch — separate approval required. Production
  still runs SheetSlicer 0.5.0; nothing about production changed in A7.
