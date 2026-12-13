# A8 — Production Migration Report: SheetSlicer 0.5.0 → DataFlow 0.5.2

Executed 2026-12-13 ~21:11–21:17Z on Unraid server `homeserver`
(Intel NUC13ANBi5, Unraid 7.4.1, Docker 29.8.2) via SSH host `Homelab`.
Production origin unchanged: `http://192.168.1.2:8080`.

## Before (inventoried, read-only)

- Container `sheetslicer` (id `341a5b75…`), image
  `ghcr.io/cyxno/sheetslicer:0.5.0` (manifest digest
  `sha256:8bc51f2a…c39`, image id `118c381f…`), healthy, restart policy
  `unless-stopped`, network `sheetslicer_default` (172.21.0.2),
  ports `0.0.0.0:8080->8080` (+IPv6), env `PORT=8080`, **no mounts/volumes**,
  log config json-file 20m×3.
- Managed by Compose Manager project `SheetSlicer`
  (`/boot/config/plugins/compose.manager/projects/SheetSlicer/docker-compose.yml`,
  service/container `sheetslicer`, `${SHEETSLICER_PORT:-8080}:8080`,
  labels incl. `com.centurylinklabs.watchtower.enable=false`).
- Watchtower present (daily 04:00, `--cleanup`) but this container opts
  out via label — preserved through the switch.
- Server resources: 16 threads, 62 GiB RAM (49 GiB available), disk ample.
  Port **8081 was occupied by phpMyAdmin** → test container used **18081**.
- Server version confirmed: no server-side project database; the app is
  fully client-side (browser IndexedDB/localStorage only).

## Backup (Fase 2, before any change)

- `docker-compose.yml.bak-pre-dataflow-0.5.2` next to the compose file
  (md5 identical to original, verified).
- `backups/20261213-221114/` in the project dir (mode 700, files 600):
  compose copy, full container inspect, old image inspect, `docker ps`,
  listening ports.
- Old image `ghcr.io/cyxno/sheetslicer:0.5.0` present locally
  (digest-pinned rollback anchor `sha256:8bc51f2a…`).

## New image (Fase 3)

Pulled by digest: `ghcr.io/cyxno/dataflow@sha256:8acc5375792cc2d06e5c52e8ab7d14d4308d996a0b4ed693d1c251851134d777`
— RepoDigests match exactly; linux/amd64; labels title `DataFlow`,
description `Privacy-first client-side data workspace`, version `0.5.2`,
revision `86ea7e70…`, licenses `MIT`, source
`https://github.com/Cyxno/sheetslicer` (historical, correct pre-rename).

## Parallel test container (Fase 4, port 18081)

Container `dataflow-verify-052` on the same server, same image/digest:

- `/healthz` 200 `ok`; homepage 200 with DataFlow title; deep route 200
- `manifest.webmanifest` → `application/manifest+json` ✓
- favicon `image/svg+xml`; JS `application/javascript`, CSS `text/css`,
  both `Cache-Control: public, immutable, max-age=31536000`
- Logs clean, RestartCount 0. Container removed after tests; image kept.

Browser-level testing in this phase relied on the identical digest's
A6 CI browser smoke (home/editor/Import/Export wizards, 0 errors),
because no browser host was reachable from here (local Chromium lacks
system libraries; GamePC SSH host offline).

## Switch (Fase 6, 2026-12-13T21:12:00Z → verified 21:12:04Z)

Only the compose `image:` line changed (to the digest-pinned 0.5.2
reference) plus the two header comment lines. Container name, ports,
network, env (`PORT=8080`, `${SHEETSLICER_PORT:-8080}`), restart policy
and labels (incl. Watchtower opt-out) unchanged — verified with
`docker compose config` before, and `docker compose up -d` recreated
only this service. **Downtime ≈ 4 seconds.** Same origin
`http://192.168.1.2:8080` retained.

## Post-deployment validation (Fase 7)

- Container: running, **healthy**, RestartCount 0, image id
  `27398060…` (config) with RepoDigests = required `8acc5375…`,
  network/port mapping identical to before, labels preserved.
- HTTP (server-localhost + external-to-server curl): healthz 200 `ok`,
  homepage DataFlow title, SPA fallback 200, manifest
  `application/manifest+json`, favicon `image/svg+xml`, JS/CSS correct
  MIME + immutable cache. Log error scan: 0 lines.
- **Browser storage compatibility — technical confirmation:**
  source of the deployed build still uses IndexedDB `sheetslicer`
  (store `projects`, v1) and all seven legacy `sheetslicer-*`
  localStorage keys (verified in the release tree); the origin did not
  change, so existing browser data remains addressed exactly as before.
  No migration/reset exists in the code path.
- **Not verifiable from here (explicit):** the real user browser profile
  (where the actual projects live) was not accessible — no browser host
  available (local Chromium broken, GamePC offline). Existing projects
  were therefore **not** opened by the executor. Required manual check
  by the user (≤5 min): open `http://192.168.1.2:8080`, confirm
  "Recently opened" shows the existing workbooks, open one, make a
  small edit, reload, confirm it persisted; optionally import a small
  CSV via the wizard as a smoke test. Until that check is done the
  verdict stays PARTIAL by definition.
- Functionally, the identical digest passed the full CI e2e suite
  (79 tests incl. import/export/multi-sheet/transform/autosave) in A6.
- **Stability:** 6 samples over ~5 minutes (21:12–21:17Z): always
  healthy/running, RestartCount 0, CPU 0.00%, memory ~13 MiB,
  healthz 200 throughout, 0 error log lines.

## Rollback (prepared, not needed)

```bash
P=/boot/config/plugins/compose.manager/projects/SheetSlicer
cp -a $P/docker-compose.yml.bak-pre-dataflow-0.5.2 $P/docker-compose.yml
cd $P && docker compose up -d sheetslicer
curl -fs http://127.0.0.1:8080/healthz
```

Expected duration < 2 minutes. Old image remains local and pullable by
digest (`sheetslicer@sha256:8bc51f2a…`); browser data is unaffected by
the switch in either direction (same origin, frozen identifiers).

## Deviations / notes

- Test-container port 18081 instead of 8081 (8081 held by phpMyAdmin).
- Browser-context verification substituted by identical-digest CI
  evidence; real-profile check outstanding (above).
- One transient CI flake during A6 post-merge validation (freeze-test
  timeout on an identical, otherwise-green tree; rerun green) —
  unrelated to production.
- Production traffic was already flowing through the host before the
  switch and continued after; no DNS/proxy/other-container changes made.

## Verdict

**PARTIAL — DataFlow 0.5.2 runs in production and is technically
validated; the single outstanding item is the user's manual browser
check of existing projects on the unchanged origin.** After that check,
status becomes GO without further changes.
