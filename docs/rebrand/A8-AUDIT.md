# A8 Fase 11 — independent deployment audit: SheetSlicer 0.5.0 → DataFlow 0.5.2

Auditor did not execute the switch (lead, 2026-12-13T21:12Z). Evidence via
read-only SSH to `Homelab` (192.168.1.2): `docker ps/inspect/logs`,
compose `diff`/`cat`, backup listings, localhost `curl`. No changes,
restarts, or pulls made. Report audited: `docs/rebrand/A8-PRODUCTION-MIGRATION.md`
(main @ `40cc2da…`).

## Verdict: PARTIAL — concur with executor

The deployment itself is fully verified GO-grade (right digest, healthy,
config preserved, HTTP contract correct, rollback armed, nothing else
touched). The single outstanding item is empirical: the real browser
profile was not (and from here cannot be) opened to confirm existing
projects render. That is exactly the executor's stated PARTIAL condition,
and it converts to GO on the user's ≤5-minute check. No Critical/High/
Medium findings.

---

## Findings by severity

### Critical / High / Medium

_None._

### Low / Informational

- **I1 — Downtime "≈4s" is consistent but not independently reconstructible.**
  New container `StartedAt=2026-12-13T21:12:01.12Z`; the old container's
  stop instant isn't preserved in inspectable state (backup holds the
  pre-switch inspect, not stop timestamps). Log shows executor stability
  samples from 21:13:23Z at 1-minute cadence, all 200. Nothing contradicts
  ~4s; treat as executor-reported, plausibly bounded by start+healthcheck.
- **I2 — DataFlow image has no local tag** (`docker images
  ghcr.io/cyxno/dataflow` empty): it was pulled by digest, so it exists
  by image id (`27398060…`, created 2026-12-13T20:37:27Z = publish time)
  with correct RepoDigests. Expected for digest pulls; rollback docs
  reference it by digest, which is the stable handle. No action.
- **I3 — Historical `source` label in the running image** reads
  `Cyxno/sheetslicer` (correct for the 0.5.2 build commit, pre-rename;
  redirect-covered). New builds from current main carry `Cyxno/dataflow`.

---

## Evidence (primary, re-observed ~35 min post-switch)

### 1. Production container `sheetslicer`

- `docker ps`: `sheetslicer ghcr.io/cyxno/dataflow Up 6 minutes (healthy)`.
- Inspect: `Config.Image = ghcr.io/cyxno/dataflow@sha256:8acc5375792cc2d06e5c52e8ab7d14d4308d996a0b4ed693d1c251851134d777`;
  image-id inspect `RepoDigests` matches **exactly** (== published 0.5.2
  digest from A6 audit), `amd64/linux`.
- `Status=running`, `Health=healthy`, **`RestartCount=0`**,
  `StartedAt=2026-12-13T21:12:01.121916260Z` (matches reported 21:12Z switch).
- `RestartPolicy=unless-stopped`; ports `{"8080/tcp":[{"HostPort":"8080"}]}`
  (8080→8080); network `sheetslicer_default` IP `172.21.0.2` (same as
  pre-switch record — network retained); `Mounts=[]` (no volumes, as before);
  `Env` includes `PORT=8080`.
- Labels preserved incl. **`com.centurylinklabs.watchtower.enable=false`**,
  plus OCI image labels (title DataFlow, version **0.5.2**, revision
  `86ea7e70…`, licenses MIT, source historical) carried into the container.
- Logs: 0 error/warn lines in last 100; access log shows the executor's
  1-minute stability samples (21:13:23Z → 21:17:27Z, all `200`).

### 2. Compose file vs backup

Live `/boot/config/plugins/compose.manager/projects/SheetSlicer/docker-compose.yml`
diffed against `.bak-pre-dataflow-0.5.2`: **exactly** two header comment
lines changed and the `image:` line →
`ghcr.io/cyxno/dataflow@sha256:8acc5375…d777` (digest-pinned). Service
name `sheetslicer`, `container_name`, `restart: unless-stopped`,
`PORT=8080`, `${SHEETSLICER_PORT:-8080}:8080`, and both labels (incl.
Watchtower opt-out) byte-identical. Matches the report's claim precisely.

### 3. Backups & rollback anchor

- `docker-compose.yml.bak-pre-dataflow-0.5.2` present (626 B, alongside a
  previous `.bak-pre-0.5.0`); project dir mode 700, files 600.
- `backups/20261213-221114/` (dir 700, files 600): `container-inspect.json`,
  `image-inspect.json`, compose copy, `docker-ps.txt`,
  `listening-ports.txt` — sane contents/sizes.
- Old image still local: `ghcr.io/cyxno/sheetslicer:0.5.0`,
  RepoDigests `…@sha256:8bc51f2a…c39`, id `118c381f…` (matches report).
  Rollback path is armed and one `compose up -d` away.

### 4. HTTP from server localhost (all rechecked, all pass)

- `GET /healthz` → `ok`, HTTP 200.
- Title: `<title>DataFlow — Your data. Your workflow.</title>`.
- `HEAD /manifest.webmanifest` → `application/manifest+json` (+ nosniff).
- `HEAD /favicon.svg` → `image/svg+xml`.
- JS asset → `application/javascript`, CSS → `text/css`, both
  `Cache-Control: public, immutable, max-age=31536000` (+ nosniff).
- Deep SPA route → 200 (fallback intact).
- **Deployed-bundle identifier probe (extra):** the served JS bundle
  (`/assets/index-B4p0D35R.js`) contains the `"sheetslicer"` DB-name
  literal and all seven legacy keys (`sheetslicer-theme`,
  `sheetslicer-locale`, `sheetslicer-import-profiles-v1`,
  `sheetslicer-filter-presets-v1`, `sheetslicer-cleaning-profiles-v1`,
  `sheetslicer-recipes-v1`, `sheetslicer-export-templates-v1` — grep
  output truncates the `-v1` digit tail for three), and `index.html`
  carries `sheetslicer-theme`. The frozen-identifier contract is present
  in the bytes actually served in production.

### 5. Blast radius

- `docker ps -q | wc -l` = **42 running** (report said ~42 before).
  `sheetslicer` is the only container with minutes-level uptime; every
  other sampled container (tornscope stacks, immich, homeassistant,
  watchtower, phpMyAdmin, etc.) shows ~7h uptime — nothing else was
  restarted or harmed.
- Test container `dataflow-verify-052`: **absent** from `docker ps -a`
  (count 0). Cleanup claim true.

### 6. Report accuracy

Migration report claims tested against observations: switch time
(21:12:01Z start vs "21:12:00Z → verified 21:12:04Z") ✓; digest pins ✓;
image id `27398060…` ✓; network/IP/ports/env/labels preserved ✓;
compose diff scope (image + 2 comment lines) ✓; backup contents/modes ✓;
old image digest/id ✓; HTTP/MIME/cache assertions ✓; 0 log errors ✓;
stability samples visible in access log at the stated cadence ✓;
42-container fleet ✓; test container removed ✓; deviation notes
(18081 because 8081 = phpMyAdmin — phpmyadmin container confirmed
running; browser verification substituted by identical-digest CI) ✓.
Downtime ≈4s: see I1 (consistent, not independently reconstructible).

### 7. Browser-storage honesty — PARTIAL is the right call

Technical half, now triple-supported: (i) source identifiers frozen
(audited in A4/A5, test-guarded); (ii) origin unchanged (same host/port,
same container/network, no proxy/DNS change); (iii) **this audit grepped
the production-served bundle** and found every frozen identifier present.
Empirical half: **not verifiable from the server side, here or by the
executor** — the app is fully client-side (`Mounts=[]`, no server-side
database); user workbooks live in the browser profile's IndexedDB on the
user's machine, which was offline/unreachable, and this audit host has
no working browser either. No SSH-accessible artifact can substitute for
opening the real profile. The executor's PARTIAL verdict and the
≤5-minute manual check (open origin → "Recently opened" → open/edit/
reload a workbook) are the correct disposition; any stronger claim
would be dishonest. Auditor concurs: **PARTIAL until that check, then GO**
with no further changes required.

---

## Conclusion

SheetSlicer 0.5.0 → DataFlow 0.5.2 is live in production on the unchanged
origin, digest-pinned, healthy, config-identical except the image line,
with rollback armed and no collateral impact. Remaining risk is purely
the unobserved browser profile, correctly scoped by the executor.
**Verdict for the deployment as-is: PARTIAL** (deployment GO; end-to-end
user-data confirmation pending the manual check).
