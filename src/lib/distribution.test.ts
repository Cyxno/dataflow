import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Distribution/pipeline regression guards (DataFlow A5).
 *
 * These tests pin the hardening applied to the release pipeline:
 * single-source OCI version metadata, the webmanifest MIME mapping,
 * env-only workflow inputs, fail-closed SHA validation, the GHCR
 * overwrite guard, and non-persisted checkout credentials. They are
 * deliberately textual: the workflows cannot be executed locally, so
 * the invariants that keep them safe are asserted on the source.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('distribution configuration guards', () => {
  it('keeps the Dockerfile OCI version label in sync with package.json (single source)', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string };
    const m = read('Dockerfile').match(/org\.opencontainers\.image\.version="([^"]+)"/);
    expect(m?.[1]).toBe(pkg.version);
  });

  it('serves the webmanifest with the correct MIME type without dropping stock types', () => {
    const nginx = read('nginx/default.conf.template');
    // Pinned via default_type on an exact location: a types{} block at
    // server level would replace all stock MIME types.
    expect(nginx).toContain('location = /manifest.webmanifest');
    expect(nginx).toContain('default_type application/manifest+json;');
    expect(nginx).not.toContain('include /etc/nginx/mime.types;');
  });

  it('has a valid PWA manifest whose icons exist on disk', () => {
    const man = JSON.parse(read('public/manifest.webmanifest')) as {
      name: string;
      icons: { src: string }[];
    };
    expect(man.name).toContain('DataFlow');
    expect(man.icons.length).toBeGreaterThan(0);
    for (const icon of man.icons) {
      expect(existsSync(join(root, 'public', icon.src)), icon.src).toBe(true);
    }
  });

  it('passes publish-workflow inputs via env/with only — never interpolated into shell', () => {
    const wf = read('.github/workflows/publish-ghcr.yml');
    const lines = wf.split('\n');
    lines.forEach((line, i) => {
      const isInput = line.includes('${{ inputs.');
      const isSecret = line.includes('${{ secrets.');
      if (!isInput && !isSecret) return;
      const context = lines.slice(Math.max(0, i - 4), i + 1).join('\n');
      const inEnvMapping = /^\s*[A-Z_]+:\s*\$\{\{/.test(line) || context.includes('env:');
      const allowed =
        /^\s*(ref:|IMAGE_NAME:|IMAGE_TAG:|RELEASE_TAG:|SOURCE_REF:|SOURCE_SHA:|OVERWRITE_TAG:)/.test(line) ||
        inEnvMapping ||
        context.includes('with:');
      expect(allowed, `line ${i + 1} interpolates outside env/with: ${line.trim()}`).toBe(true);
    });
  });

  it('validates the pinned SHA strictly and fails closed', () => {
    const wf = read('.github/workflows/publish-ghcr.yml');
    expect(wf).toContain("grep -Eq '^[0-9a-f]{40}$'");
    expect(wf).toContain('source_sha is required when source_ref is set');
    expect(wf).toContain('overwrite_tag requires a pinned source_sha');
    // Validation runs before checkout: it must be the first step.
    expect(wf.indexOf('Validate dispatch inputs')).toBeLessThan(wf.indexOf('Check out the requested source'));
  });

  it('guards against overwriting an existing GHCR tag', () => {
    const wf = read('.github/workflows/publish-ghcr.yml');
    expect(wf).toContain('Refuse to overwrite an existing image tag');
    expect(wf).toContain('docker manifest inspect');
    expect(wf).toContain('overwrite_tag');
    // Fail-closed: only a recognisable 404 proceeds; other inspect
    // errors refuse. The refusal must actually exit non-zero.
    expect(wf).toContain('INSPECT_CODE');
    expect(wf).toContain('manifest unknown');
    expect(wf).toContain('refusing to publish (fail-closed)');
    expect(wf).toContain('Refusing to overwrite');
    expect(wf).toContain('exit 1');
    // The guard must run before the build/push step.
    expect(wf.indexOf('Refuse to overwrite')).toBeLessThan(wf.indexOf('Build and push image'));
  });

  it('validates the release tag against the checked-out HEAD (L1)', () => {
    const wf = read('.github/workflows/publish-ghcr.yml');
    expect(wf).toContain('git describe --tags --exact-match HEAD');
    expect(wf).toContain('DESCRIBE');
    expect(wf).toContain('expected exactly $RELEASE_TAG');
  });

  it('does not persist checkout credentials in any workflow', () => {
    const dir = join(root, '.github/workflows');
    const files = readdirSync(dir).filter((f) => f.endsWith('.yml'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const wf = read(join('.github/workflows', f));
      const checkouts = wf.match(/uses: actions\/checkout@v4/g) ?? [];
      const persisted = wf.match(/persist-credentials: false/g) ?? [];
      expect(persisted.length, f).toBe(checkouts.length);
    }
  });

  it('pins the CSP connect-src policy to the ADR-0002 default (template + Dockerfile)', () => {
    const nginx = read('nginx/default.conf.template');
    const copies = nginx.match(/connect-src 'self' \$\{CONNECT_SRC_EXTRA\}/g) ?? [];
    expect(copies).toHaveLength(3);
    expect(read('Dockerfile')).toContain(
      'ENV CONNECT_SRC_EXTRA="https: http://localhost:* http://127.0.0.1:*"',
    );
    // Chromium rejects IPv6-literal + wildcard-port host-sources (invalid-source
    // console warning on every load) — the default must not reintroduce one.
    expect(read('Dockerfile')).not.toContain('[::1]:*');
    // No widening elsewhere: script/object defaults stay strict.
    expect(nginx).toContain("script-src 'self' 'unsafe-inline'");
    expect(nginx).not.toContain("script-src 'self' https:");
    expect(nginx).not.toContain('connect-src *');
  });

  it('keeps least-privilege permissions on the publish workflow', () => {
    const wf = read('.github/workflows/publish-ghcr.yml');
    expect(wf).toContain('contents: read');
    expect(wf).toContain('packages: write');
    expect(wf).not.toContain('contents: write');
    expect(wf).not.toContain('id-token: write');
  });
});
