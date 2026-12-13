# A7 — Repository Rename Execution Plan (`Cyxno/sheetslicer` → `Cyxno/dataflow`)

Status: **PREPARED — not executed.** Requires its own explicit approval.
State at preparation (2026-12-13, post-A6): `main` contains DataFlow
0.5.2 (`86ea7e70…` + CI/docs commits), `v0.5.2` tagged and released,
`ghcr.io/cyxno/dataflow:0.5.2` public (digest
`sha256:8acc5375…d777`). Production still SheetSlicer 0.5.0 on Unraid.

## What the rename does and does not do

- GitHub redirects old web/clone/API/release URLs permanently to the new
  name. Pushes to the old HTTPS URL also redirect (GitHub warns).
- GHCR packages are **not** renamed: `cyxno/sheetslicer`,
  `cyxno/sheetslicer-web` and `cyxno/dataflow` keep their names,
  visibility and digests. The `dataflow` package's repository linkage
  follows the repository ID automatically.
- The old name `sheetslicer` becomes claimable by others the moment it
  is vacated; if someone registers it, redirects break. **Never create
  a replacement repository under the old name** (and do not delay
  between vacating and verifying redirects).
- Repo facts that lower impact: public repo, no Pages site (404), no
  forks/watchers, no homepage URL, no CI badges in README. Wiki is
  enabled — its pages follow the rename; check content for absolute
  `Cyxno/sheetslicer` links during post-rename verification.

## Preflight (before touching settings)

```bash
gh repo view Cyxno/sheetslicer --json nameWithOwner,visibility,defaultBranchRef,hasWiki
gh api repos/Cyxno/sheetslicer/branches/main --jq .commit.sha        # expect current release head or later docs commits; record it
gh pr list --repo Cyxno/sheetslicer                                  # expect none open (open PRs survive renames, but confirm)
gh release list --repo Cyxno/sheetslicer --limit 5                   # v0.5.2 latest
git ls-remote origin "refs/tags/v0.5.2*"
# Record rollback digests (must be unchanged after):
#   dataflow:0.5.2      sha256:8acc5375…
#   dataflow:0.5.1      sha256:5717b43f…
#   sheetslicer:0.5.0   sha256:8bc51f2a…
```

## Execute (single approval-gated step)

```bash
gh api -X PATCH repos/Cyxno/sheetslicer -f name=dataflow
git remote set-url origin https://github.com/Cyxno/dataflow.git
git fetch origin
```

## Verify (all must pass before declaring done)

```bash
curl -sI https://github.com/Cyxno/sheetslicer | grep -i "^location:"   # → /Cyxno/dataflow
curl -sI https://github.com/Cyxno/sheetslicer/releases/tag/v0.5.2 | grep -i "^location:"
gh api repos/Cyxno/dataflow --jq .full_name                            # Cyxno/dataflow
git ls-remote origin HEAD                                              # new URL authenticates + resolves
# GHCR: anonymous token + tags + digests for dataflow (0.5.1, 0.5.2) identical to preflight
# Package page for dataflow shows linked repository Cyxno/dataflow
# Actions: dispatch a harmless workflow (e.g. re-run CI via a docs commit) or confirm
#          the next natural push runs CI under the new repo path
# Wiki: open the wiki home; fix any absolute old-name links found
```

## Follow-up updates (opportunistic, redirects cover until done)

- `Dockerfile` OCI `source` label → `https://github.com/Cyxno/dataflow`
  (next image build; the 0.5.2 image intentionally keeps the pre-rename
  URL, which redirects).
- Local clones on other machines: `git remote set-url origin …` as above.
- Unraid Compose Manager project is unaffected (it references the image,
  not the repo); the later production switch uses
  `ghcr.io/cyxno/dataflow:<version>` regardless of repo name.

## Rollback

```bash
gh api -X PATCH repos/Cyxno/dataflow -f name=sheetslicer   # only while the old name is unclaimed
git remote set-url origin https://github.com/Cyxno/sheetslicer.git
```

Registry content, tags and releases are unaffected by a rename in either
direction; rollback is a naming operation only.

## Approval required

One explicit approval for the rename execution itself. The Unraid
production switch remains a separate approval after A7.
