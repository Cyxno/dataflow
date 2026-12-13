# A7 Pre-Rename Snapshot (2026-12-13, before rename execution)

State captured immediately before renaming `Cyxno/sheetslicer` →
`Cyxno/dataflow`. Rollback anchors and verification baselines.

## Repository

- Full name: `Cyxno/sheetslicer` · visibility: public · archived: false
- Default branch: `main` @ `7987143cddfa7eefcf6bcaf5fcf9b6cff0595553`
- Description (pre-rename, SheetSlicer-era): "Lightweight, self-hosted
  CSV-to-Excel data preparation in the browser — multi-sheet workbooks,
  transforms, joins, templates, i18n. No backend, no account, your files
  never leave your device." · Topics: none · Homepage: none
- Pages: disabled (`has_pages=false`, `/pages` 404). Wiki: enabled but
  empty (`.wiki.git` does not exist yet — no pages ever created).
- PRs: 4 merged, 0 open. Issues: 0. Forks/watchers: 0.
- Branches (20): `main`, `feat/dataflow-rebrand-foundation`,
  `feat/dataflow-distribution-hardening`, `release/0.4.0-rc`,
  `release/0.5.0-rc`, `release/0.5.2-prep`, 14× `feature/0.x-*`.
- Branch protection on `main`: none (404).

## Tags and releases

Tags (annotated objects → commits): `v0.3.1` → `20742eb…`,
`v0.4.0` → `7ef29c1…`/`d4f6fbb…`, `v0.5.0` → `aedd9e8…`/`835d0d6…`,
`v0.5.2` → `2351490…`/`86ea7e7…` (release commit
`86ea7e702b4eaa736271f34d7911f6bb4b4ed9ad`).

Releases: v0.5.2 (Latest, 2026-12-13), v0.5.0, v0.4.0, v0.3.1.

## GHCR (rollback anchors — must not change across the rename)

| Package | Visibility | Tags | Digest |
|---|---|---|---|
| `ghcr.io/cyxno/dataflow` | public | 0.5.1, 0.5.2 | 0.5.2: `sha256:8acc5375…d777`; 0.5.1: `sha256:5717b43f…89b1` |
| `ghcr.io/cyxno/sheetslicer` | public | 0.5.0 | `sha256:8bc51f2a…c39` |
| `ghcr.io/cyxno/sheetslicer-web` | auth-gated (401 anon) | unknown (no `read:packages` scope) | unknown |

## Old-name references (classification)

- **Active config (1):** `Dockerfile:34` OCI source label
  `https://github.com/Cyxno/sheetslicer` — redirects after rename;
  update to `Cyxno/dataflow` in the post-rename docs PR for future builds.
- **Workflow comment (1):** `publish-ghcr.yml` header still mentions the
  legacy `sheetslicer-web` default (default input is already
  `ghcr.io/cyxno/dataflow`) — tidy in docs PR.
- **Historical/planning docs (7 files):** `docs/rebrand/*`,
  `docs/roadmap/*` — redirects cover links; content stays as history.
- **Container package names** (`sheetslicer`, `sheetslicer-web`,
  `dataflow`): unaffected by repo rename; legacy packages retained.
- **Compatibility identifiers** (`sheetslicer` IndexedDB, `sheetslicer-*`
  localStorage keys): intentionally unchanged, unrelated to repo name.

## Local Git

- Clone: `/home/node/sheetslicer` (only accessible clone of this repo),
  branch `main` @ `7987143…`, origin
  `https://github.com/Cyxno/sheetslicer.git` (HTTPS + gh credential helper).
- Working tree: clean except untracked local review artifacts
  (`A5-REVIEW.md`, `A6-AUDIT.md`, `PRE-MERGE-REVIEW.md`).

## Rollback procedure (prepared before rename)

```bash
gh api -X PATCH repos/Cyxno/dataflow -f name=sheetslicer   # only while old name unclaimed
git remote set-url origin https://github.com/Cyxno/sheetslicer.git
git fetch origin
```

GHCR packages, tags and releases are not moved by a rename, so no
package-side rollback exists or is needed. Redirects are not guaranteed
forever if the old name is re-registered by someone else — verify the
redirect immediately after renaming and never create a replacement
repository under the old name.
