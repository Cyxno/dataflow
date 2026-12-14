# A8 — Production migration to DataFlow 0.6.0 (executed)

Executed under the autonomous completion mandate (Fase A–H of the 0.6.0
trajectory), after Fase H GO (independent final review, no Critical/High/
Medium open) and a green main CI on `cdc12f1d`.

## Switch

| | |
|---|---|
| Previous | DataFlow 0.5.2 — `ghcr.io/cyxno/dataflow@sha256:8acc5375792cc2d06e5c52e8ab7d14d4308d996a0b4ed693d1c251851134d777` |
| Current | DataFlow 0.6.0 — `ghcr.io/cyxno/dataflow@sha256:a739ec6c7603ce74fe674baacf0656117eec82d84fd2cfbd6ee9518a8c204582` |
| Release commit | `cdc12f1d51b0f41854cc2dd867020197fb9324f0` (tag `v0.6.0`) |
| Switch time | 2026-12-13T23:58:03Z (container recreate; measured downtime seconds) |
| Origin | unchanged: `http://192.168.1.2:8080` |
| Container/service | `sheetslicer` (name preserved), same port/labels/env/restart policy |

## Backups (server-side, Unraid)

- `/boot/config/plugins/compose.manager/projects/SheetSlicer/docker-compose.yml.bak-pre-dataflow-0.6.0`
- `.../SheetSlicer/backups/20261213-235756/` — compose copy, container
  inspect, 0.5.2 image inspect (mode 600, dir 700)
- Pre-0.5.2 backups from the A8 migration remain untouched.

## Pre-switch validation

- Pulled the exact 0.6.0 digest; local RepoDigest matches; labels:
  version `0.6.0`, revision `cdc12f1d…`, source `Cyxno/dataflow`, amd64.
- Parallel test container on port 18081: `/healthz` ok, DataFlow title,
  manifest `application/manifest+json`, favicon `image/svg+xml`,
  runtime CSP `connect-src 'self' https:` + loopback literals, JS asset
  200, SPA fallback 200, no error logs. Test container removed after.

## Post-switch verification

- `http://192.168.1.2:8080/healthz` → `ok`; root 200; title present;
  manifest MIME correct; CSP header present; JS asset 200; API wizard
  and command palette present in the served bundle.
- Container healthy, RestartCount 0 across 5 stability samples
  (30 s apart, 23:58:15Z–00:00:15Z), no error logs since switch.
- All other running containers unchanged (full name list compared
  before/after; only the DataFlow test container existed transiently
  and was removed). Old 0.5.2 image retained locally and in GHCR.

## Storage compatibility (unchanged guarantees)

IndexedDB database stays `sheetslicer` / store `projects`; all seven
`sheetslicer-*` localStorage keys byte-identical; no new keys except the
additive `sheetslicer-api-connections-v1` (provenance/secret-free by
construction). No origin change, no migration of user data.

## Rollback (if ever needed)

1. Restore `docker-compose.yml.bak-pre-dataflow-0.6.0` over the live
   compose file (or re-point the image line to the 0.5.2 digest above).
2. `docker compose -f <compose> up -d sheetslicer` from the project dir.
3. Verify `/healthz` + title on port 8080. No other service is touched;
   browser storage is never cleared as a workaround.

## Honest limitation

The maintainer's personal browser profile was not (and cannot be)
inspected from here. Workbooks/recents compatibility is proven by the
storage-compat test suite, the legacy-browser-data e2e, and byte-identical
storage identifiers — a one-minute manual check in the real browser is
listed in the delivery report.
