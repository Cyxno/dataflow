<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { ArrowLeft, ArrowRight, Link2, Loader2, Plus, TriangleAlert, X } from 'lucide-svelte';
  import { getLocale, getLocaleTag, t } from '../lib/i18n.svelte';
  import { formatCount } from '../lib/format';
  import { executeApiImport, type ApiFetchResult } from '../lib/api/execute.js';
  import {
    apiRootCandidates,
    applyApiProvenance,
    assembleApiPayload,
    parseApiPayload,
    type AssembledApiPayload,
  } from '../lib/api/import-payload.js';
  import { validateApiUrl } from '../lib/api/planner.js';
  import {
    addApiConnection,
    createApiConnection,
    loadApiConnections,
    removeApiConnection,
    toExecutorConfig,
    touchApiConnection,
    upsertApiConnection,
    validateApiConnection,
    type ApiConnection,
    type ApiConnectionInput,
  } from '../lib/api/connections.js';
  import {
    ApiFetchError,
    DEFAULT_API_LIMITS,
    type ApiImportConfig,
    type PaginationSpec,
  } from '../lib/api/types.js';
  import type { ImportResult, ImportSheetResult } from '../lib/formats/types.js';

  interface Props {
    /** True when opened from the editor (sheets can join the workbook). */
    append: boolean;
    onDone: (payload: { workbookName: string; sheets: ImportSheetResult[] }) => void;
    onCancel: () => void;
  }
  let { append, onDone, onCancel }: Props = $props();

  type Step = 1 | 2 | 3;
  let step = $state<Step>(1);
  let headingEl = $state<HTMLHeadingElement | null>(null);

  // --- Step 1: connection form -------------------------------------------
  let url = $state('https://api.example.com/items');
  let queryRows = $state<{ k: string; v: string }[]>([{ k: '', v: '' }]);
  let headerRows = $state<{ name: string; value: string; secret: boolean }[]>([
    { name: '', value: '', secret: false },
  ]);
  // --- Saved connections (Fase F) -----------------------------------------
  let connections = $state<ApiConnection[]>([]);
  let connSearch = $state('');
  let loadedId = $state<string | null>(null);
  let saveName = $state('');
  let saveErrors = $state<string[]>([]);
  let saveOk = $state(false);
  let testingId = $state<string | null>(null);
  let testResults = $state<Record<string, string>>({});

  const filteredConnections = $derived.by(() => {
    const q = connSearch.trim().toLowerCase();
    if (q === '') return connections;
    return connections.filter(
      (c) => c.name.toLowerCase().includes(q) || c.url.toLowerCase().includes(q),
    );
  });

  function refreshConnections(): void {
    connections = loadApiConnections();
  }
  refreshConnections();

  function applyPaginationToForm(spec: ApiConnection['pagination']): void {
    pagKind = spec?.kind ?? 'none';
    if (spec?.kind === 'page') {
      pageParam = spec.pageParam;
      sizeParam = spec.sizeParam ?? '';
      pageSizeText = spec.pageSize !== undefined ? String(spec.pageSize) : '';
      startPageText = spec.startPage !== undefined ? String(spec.startPage) : '';
    } else if (spec?.kind === 'offset') {
      offsetParam = spec.offsetParam;
      limitParam = spec.limitParam;
      pageSizeText = String(spec.pageSize);
    } else if (spec?.kind === 'cursor') {
      cursorParam = spec.cursorParam;
      cursorPath = spec.cursorPath;
    } else if (spec?.kind === 'next-link') {
      bodyNextPath = spec.bodyNextPath ?? '';
    }
  }

  let loadedParsePrefs = $state<{ rootPath?: string; arrayHandling?: ApiConnection['arrayHandling'] } | null>(null);

  function loadIntoForm(conn: ApiConnection): void {
    clearAuthSecrets();
    loadedParsePrefs = {
      ...(conn.rootPath !== undefined ? { rootPath: conn.rootPath } : {}),
      ...(conn.arrayHandling !== undefined ? { arrayHandling: conn.arrayHandling } : {}),
    };
    // Seed the form state too, so load→save without fetching preserves options.
    if (conn.arrayHandling !== undefined) arrayHandling = conn.arrayHandling;
    url = conn.url;
    method = conn.method;
    queryRows = Object.entries(conn.query).map(([k, v]) => ({ k, v }));
    if (queryRows.length === 0) queryRows = [{ k: '', v: '' }];
    headerRows = conn.headers.map((h) => ({
      name: h.name,
      value: h.kind === 'literal' ? (h.value ?? '') : '',
      secret: h.kind === 'secret',
    }));
    if (headerRows.length === 0) headerRows = [{ name: '', value: '', secret: false }];
    authKind = conn.auth.kind;
    if (conn.auth.kind === 'api-key') apiKeyHeader = conn.auth.header;
    if (conn.auth.kind === 'basic') basicUser = conn.auth.username;
    recordsPath = conn.recordsPath ?? '';
    applyPaginationToForm(conn.pagination);
    loadedId = conn.id;
    saveName = conn.name;
    saveErrors = [];
    saveOk = false;
    fetched = null;
    assembled = null;
    preview = null;
    fetchError = null;
    step = 1;
  }

  function sessionSecretsFromForm(): { authSecret?: string; headerSecrets: Record<string, string> } {
    const headerSecrets: Record<string, string> = {};
    for (const r of headerRows) {
      if (r.secret && r.name.trim() !== '') headerSecrets[r.name.trim()] = r.value;
    }
    const authSecret =
      authKind === 'bearer'
        ? authToken
        : authKind === 'api-key'
          ? apiKeyValue
          : authKind === 'basic'
            ? basicPass
            : undefined;
    const out: { authSecret?: string; headerSecrets: Record<string, string> } = { headerSecrets };
    if (authSecret !== undefined) out.authSecret = authSecret;
    return out;
  }

  async function testConnection(conn: ApiConnection): Promise<void> {
    if (testingId !== null) return;
    // POST connections are never auto-executed (Fase E invariant):
    // testing one would send a real empty-body POST without the
    // wizard's explicit confirmation flow. Refuse like refresh does.
    if (conn.method === 'POST') {
      testResults = { ...testResults, [conn.id]: t('refresh.postRefused') };
      return;
    }
    testingId = conn.id;
    const config = toExecutorConfig(conn, sessionSecretsFromForm());
    config.limits = { ...config.limits, maxPages: 1 };
    try {
      const result = await executeApiImport(config);
      connections = touchApiConnection(connections, conn.id, true);
      testResults = {
        ...testResults,
        [conn.id]: t('api.testOk', { count: formatCount(result.totalRecords, getLocaleTag()) }),
      };
    } catch (e) {
      connections = touchApiConnection(connections, conn.id, false);
      testResults = { ...testResults, [conn.id]: errorText(e) };
    } finally {
      testingId = null;
    }
  }

  function duplicateConnection(conn: ApiConnection): void {
    const copy = createApiConnection({
      name: conn.name + t('api.copySuffix'),
      url: conn.url,
      method: conn.method,
      query: { ...conn.query },
      headers: conn.headers.map((h) => ({ ...h })),
      auth: { ...conn.auth },
      ...(conn.pagination ? { pagination: conn.pagination } : {}),
      ...(conn.recordsPath ? { recordsPath: conn.recordsPath } : {}),
      ...(conn.limits ? { limits: { ...conn.limits } } : {}),
      ...(conn.expectedOrigin ? { expectedOrigin: conn.expectedOrigin } : {}),
      ...(conn.rootPath !== undefined ? { rootPath: conn.rootPath } : {}),
      ...(conn.arrayHandling !== undefined ? { arrayHandling: conn.arrayHandling } : {}),
      ...(conn.separator !== undefined ? { separator: conn.separator } : {}),
    });
    connections = addApiConnection(connections, copy);
  }

  function deleteConnection(conn: ApiConnection): void {
    connections = removeApiConnection(connections, conn.id);
    if (loadedId === conn.id) loadedId = null;
    const next = { ...testResults };
    delete next[conn.id];
    testResults = next;
  }

  function saveConnection(): void {
    saveErrors = [];
    saveOk = false;
    const fallbackName = (() => {
      try {
        return new URL(origin).host;
      } catch {
        return t('api.defaultName');
      }
    })();
    const input: ApiConnectionInput = {
      name: saveName.trim() || fallbackName,
      url: url.trim(),
      method,
      query: Object.fromEntries(queryRows.filter((r) => r.k.trim() !== '').map((r) => [r.k.trim(), r.v])),
      headers: headerRows
        .filter((r) => r.name.trim() !== '')
        .map((r) => ({
          name: r.name.trim(),
          kind: (r.secret ? 'secret' : 'literal') as 'literal' | 'secret',
          ...(r.secret ? {} : { value: r.value }),
        })),
      auth:
        authKind === 'bearer'
          ? { kind: 'bearer' }
          : authKind === 'api-key'
            ? { kind: 'api-key', header: apiKeyHeader.trim() || 'X-API-Key' }
            : authKind === 'basic'
              ? { kind: 'basic', username: basicUser }
              : { kind: 'none' },
      pagination: buildPagination(),
      ...(recordsPath.trim() ? { recordsPath: recordsPath.trim() } : {}),
      ...(origin ? { expectedOrigin: origin } : {}),
      ...(selectedRoot !== AUTO_ROOT
        ? { rootPath: selectedRoot }
        : loadedParsePrefs?.rootPath !== undefined
          ? { rootPath: loadedParsePrefs.rootPath }
          : {}),
      arrayHandling,
      // Preserve a previously stored separator (no UI for it in the wizard).
      ...(() => {
        const existing = loadedId ? connections.find((c) => c.id === loadedId) : undefined;
        return existing?.separator !== undefined ? { separator: existing.separator } : {};
      })(),
    };
    const validated = validateApiConnection(input);
    if (!validated.ok) {
      saveErrors = validated.errors;
      return;
    }
    if (loadedId) {
      const existing = connections.find((c) => c.id === loadedId);
      const updated: ApiConnection = {
        ...validated.value,
        id: loadedId,
        version: 1,
        createdAt: existing?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
        ...(existing?.lastFetchAt !== undefined ? { lastFetchAt: existing.lastFetchAt } : {}),
        ...(existing?.lastFetchOk !== undefined ? { lastFetchOk: existing.lastFetchOk } : {}),
      };
      connections = upsertApiConnection(connections, updated);
    } else {
      const created = createApiConnection(validated.value);
      connections = addApiConnection(connections, created);
      loadedId = created.id;
    }
    saveOk = true;
  }

  function fetchStatusText(conn: ApiConnection): string {
    if (conn.lastFetchAt === undefined) return t('api.neverFetched');
    const when = new Date(conn.lastFetchAt).toLocaleString(getLocaleTag());
    return conn.lastFetchOk ? t('api.lastFetchOk', { when }) : t('api.lastFetchFail', { when });
  }

  let method = $state<'GET' | 'POST'>('GET');
  let bodyText = $state('');
  let postConfirmed = $state(false);
  let authKind = $state<'none' | 'bearer' | 'api-key' | 'basic' | 'custom'>('none');
  let authToken = $state('');
  let apiKeyHeader = $state('X-API-Key');
  let apiKeyValue = $state('');
  let basicUser = $state('');
  let basicPass = $state('');

  /** Release all credential material from component memory (ADR-0004). */
  function clearAuthSecrets(): void {
    authToken = '';
    apiKeyValue = '';
    basicPass = '';
    headerRows = headerRows.map((r) => (r.secret ? { ...r, value: '' } : r));
  }

  const bodyParse = $derived.by(() => {
    if (method === 'GET' || bodyText.trim() === '') return { ok: true as const, value: undefined };
    try {
      return { ok: true as const, value: JSON.parse(bodyText) as unknown };
    } catch {
      return { ok: false as const, value: undefined };
    }
  });

  // Editing the body invalidates a previous POST confirmation.
  $effect(() => {
    void bodyText;
    postConfirmed = false;
  });
  let pagKind = $state<'none' | 'page' | 'offset' | 'cursor' | 'next-link'>('none');
  let pageParam = $state('page');
  let sizeParam = $state('');
  let pageSizeText = $state('');
  let startPageText = $state('');
  let offsetParam = $state('offset');
  let limitParam = $state('limit');
  let cursorParam = $state('after');
  let cursorPath = $state('meta.next');
  let bodyNextPath = $state('');
  let recordsPath = $state('');
  let originConfirmed = $state(false);

  const validated = $derived.by(() => {
    try {
      return { ok: true as const, value: validateApiUrl(url) };
    } catch (e) {
      return { ok: false as const, kind: e instanceof ApiFetchError ? e.kind : 'invalid-url' };
    }
  });
  const origin = $derived(validated.ok ? validated.value.origin : '');
  let lastOrigin = $state('');
  $effect(() => {
    if (origin !== lastOrigin) {
      lastOrigin = origin;
      originConfirmed = false;
      confirmedOrigin = '';
      postConfirmed = false;
      clearAuthSecrets();
    }
  });

  function urlErrorText(kind: string): string {
    if (kind === 'insecure-url') return t('api.urlErrorInsecure');
    if (kind === 'userinfo-not-allowed') return t('api.urlErrorUserinfo');
    return t('api.urlErrorInvalid');
  }

  function optInt(text: string): number | undefined {
    const n = Number.parseInt(text.trim(), 10);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }

  function buildPagination(): PaginationSpec {
    switch (pagKind) {
      case 'page': {
        const spec: Extract<PaginationSpec, { kind: 'page' }> = {
          kind: 'page',
          pageParam: pageParam.trim() || 'page',
        };
        if (sizeParam.trim()) spec.sizeParam = sizeParam.trim();
        const ps = optInt(pageSizeText);
        if (ps !== undefined) spec.pageSize = ps;
        const sp = optInt(startPageText);
        if (sp !== undefined) spec.startPage = sp;
        return spec;
      }
      case 'offset':
        return {
          kind: 'offset',
          offsetParam: offsetParam.trim() || 'offset',
          limitParam: limitParam.trim() || 'limit',
          pageSize: optInt(pageSizeText) ?? 100,
        };
      case 'cursor':
        return {
          kind: 'cursor',
          cursorParam: cursorParam.trim() || 'after',
          cursorPath: cursorPath.trim() || 'meta.next',
        };
      case 'next-link':
        return {
          kind: 'next-link',
          ...(bodyNextPath.trim() ? { bodyNextPath: bodyNextPath.trim() } : {}),
        };
      default:
        return { kind: 'none' };
    }
  }

  function buildConfig(): ApiImportConfig {
    const query: Record<string, string> = {};
    for (const row of queryRows) {
      if (row.k.trim() !== '') query[row.k.trim()] = row.v;
    }
    const rowHeaders = headerRows
      .filter((r) => r.name.trim() !== '')
      .map((r) => ({ name: r.name.trim(), value: r.value, secret: r.secret }));
    const auth: ApiImportConfig['auth'] =
      authKind === 'bearer'
        ? { kind: 'bearer', token: authToken }
        : authKind === 'api-key'
          ? { kind: 'api-key', header: apiKeyHeader.trim() || 'X-API-Key', value: apiKeyValue }
          : authKind === 'basic'
            ? { kind: 'basic', username: basicUser, password: basicPass }
            : authKind === 'custom'
              ? { kind: 'custom', headers: rowHeaders }
              : { kind: 'none' };
    return {
      url: url.trim(),
      method,
      query,
      headers: authKind === 'custom' ? [] : rowHeaders,
      auth,
      ...(method === 'POST' && bodyParse.ok && bodyParse.value !== undefined
        ? { bodyJson: bodyParse.value }
        : {}),
      pagination: buildPagination(),
      ...(recordsPath.trim() ? { recordsPath: recordsPath.trim() } : {}),
      expectedOrigin: origin,
    };
  }

  // --- Step 2: fetch & preview -------------------------------------------
  let fetching = $state(false);
  let progress = $state<{ done: number; total: number; label: string }>({ done: 0, total: 0, label: '' });
  let fetchError = $state<string | null>(null);
  let fetched = $state<ApiFetchResult | null>(null);
  let assembled = $state<AssembledApiPayload | null>(null);
  let abortController: AbortController | null = null;

  const AUTO_ROOT = '__auto__';
  let selectedRoot = $state(AUTO_ROOT);
  let rootCandidates = $state<string[]>([]);
  let arrayHandling = $state<'json-string' | 'expand-safe' | 'separate-sheet'>('json-string');
  let preview = $state<ImportResult | null>(null);
  let previewLoading = $state(false);
  let previewError = $state<string | null>(null);
  let previewGen = 0;
  let previewController: AbortController | null = null;

  function errorText(e: unknown): string {
    if (!(e instanceof ApiFetchError)) return t('api.errGeneric');
    switch (e.kind) {
      case 'network':
        return t('api.errNetwork');
      case 'timeout':
        return t('api.errTimeout');
      case 'http-status':
        return t('api.errHttp', { status: e.status ?? '' });
      case 'rate-limited':
        return method === 'POST'
          ? t('api.errRateLimitedPost', { status: e.status ?? '' })
          : t('api.errRateLimited', { status: e.status ?? '' });
      case 'response-too-large':
      case 'total-too-large':
        return t('api.errTooLarge');
      case 'too-many-records':
        return t('api.errTooManyRecords', { max: formatCount(DEFAULT_API_LIMITS.maxRecords, getLocaleTag()) });
      case 'too-many-pages':
        return t('api.errTooManyPages');
      case 'pagination-loop':
        return t('api.errLoop');
      case 'origin-changed':
        return t('api.errOriginChanged');
      case 'origin-not-confirmed':
        return t('api.errOriginNotConfirmed');
      case 'invalid-json':
        return t('api.errInvalidJson');
      case 'invalid-pagination':
        return t('api.errInvalidPagination');
      case 'cancelled':
        return t('api.errCancelled');
      case 'insecure-url':
        return t('api.urlErrorInsecure');
      case 'userinfo-not-allowed':
        return t('api.urlErrorUserinfo');
      case 'invalid-url':
        return t('api.urlErrorInvalid');
      default:
        return t('api.errGeneric');
    }
  }

  async function runPreview(): Promise<void> {
    if (!assembled) return;
    const gen = ++previewGen;
    // Supersede any running parse: abort it instead of letting
    // concurrent full-payload parses pile up (review M1, Fase D).
    previewController?.abort();
    previewController = new AbortController();
    const controller = previewController;
    previewLoading = true;
    previewError = null;
    try {
      const hooks = { signal: controller.signal };
      const result = await parseApiPayload(
        assembled,
        {
          ...(selectedRoot === AUTO_ROOT ? {} : { rootPath: selectedRoot }),
          arrayHandling,
          locale: getLocale(),
        },
        hooks,
      );
      if (gen !== previewGen) return;
      preview = result;
    } catch (e) {
      if (gen !== previewGen) return;
      preview = null;
      previewError = e instanceof Error && !(e instanceof ApiFetchError) ? e.message : t('api.errParse');
    } finally {
      if (gen === previewGen) previewLoading = false;
    }
  }

  $effect(() => {
    void selectedRoot;
    void arrayHandling;
    if (assembled && step === 2) void runPreview();
  });

  let confirmedOrigin = $state('');

  async function doFetch(): Promise<void> {
    if (!validated.ok || !originConfirmed || origin !== confirmedOrigin || fetching) return;
    if (method === 'POST' && (!postConfirmed || !bodyParse.ok)) return;
    step = 2;
    fetching = true;
    fetchError = null;
    preview = null;
    previewError = null;
    assembled = null;
    fetched = null;
    progress = { done: 0, total: DEFAULT_API_LIMITS.maxRecords, label: '' };
    abortController = new AbortController();
    try {
      const result = await executeApiImport(
        buildConfig(),
        {
          signal: abortController.signal,
          onProgress: (p) => {
            progress = { done: p.done, total: p.total, label: p.label ?? '' };
          },
        },
      );
      fetched = result;
      // Secrets are no longer needed once the fetch completed.
      clearAuthSecrets();
      if (loadedId) connections = touchApiConnection(connections, loadedId, true);
      assembled = assembleApiPayload(result.pages, recordsPath.trim());
      rootCandidates = assembled.multiPage ? [] : apiRootCandidates(result.pages[0]!.body);
      selectedRoot = AUTO_ROOT;
      // Restore stored import options from the loaded connection (Fase F M2).
      if (loadedParsePrefs?.rootPath !== undefined && rootCandidates.includes(loadedParsePrefs.rootPath)) {
        selectedRoot = loadedParsePrefs.rootPath;
      }
      if (loadedParsePrefs?.arrayHandling !== undefined) {
        arrayHandling = loadedParsePrefs.arrayHandling;
      }
      fetching = false;
      void runPreview();
    } catch (e) {
      fetching = false;
      fetchError = errorText(e);
      if (loadedId) connections = touchApiConnection(connections, loadedId, false);
    }
  }

  function cancelFetch(): void {
    abortController?.abort();
    clearAuthSecrets();
  }

  onDestroy(() => {
    abortController?.abort();
    previewController?.abort();
    clearAuthSecrets();
  });

  // --- Step 3: destination ------------------------------------------------
  let destMode = $state<'new' | 'append'>('new');
  // Opened from the editor ⇒ default to appending (initial value only;
  // the wizard is remounted per session via {#key} in App).
  // svelte-ignore state_referenced_locally
  if (append) destMode = 'append';
  let workbookName = $state('');

  const effectiveWorkbookName = $derived(
    workbookName.trim() || preview?.sheets[0]?.name || t('api.defaultName'),
  );

  function confirmImport(): void {
    if (!preview || !fetched) return;
    const stamped = applyApiProvenance(preview, {
      origin: fetched.origin,
      fetchedAt: fetched.fetchedAt,
      ...(loadedId ? { connectionId: loadedId } : {}),
    });
    onDone({ workbookName: effectiveWorkbookName, sheets: stamped.sheets });
  }

  // --- Navigation / focus --------------------------------------------------
  $effect(() => {
    void step;
    void tick().then(() => headingEl?.focus());
  });

  function handleKeydown(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    if (fetching) {
      cancelFetch();
    } else {
      onCancel();
    }
  }

  const stepDefs = [
    { n: 1 as Step, labelKey: 'api.stepConnection' },
    { n: 2 as Step, labelKey: 'api.stepPreview' },
    { n: 3 as Step, labelKey: 'api.stepDestination' },
  ];
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
  <button
    type="button"
    class="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg"
    onclick={onCancel}
    disabled={fetching}
  >
    <ArrowLeft size={15} /> {t('api.back')}
  </button>

  <h1 bind:this={headingEl} tabindex="-1" class="mt-3 text-3xl font-bold tracking-tight text-fg outline-none">
    {t('api.title')}
  </h1>
  <p class="mt-2 max-w-2xl text-base leading-relaxed text-muted">{t('api.subtitle')}</p>

  <ol class="mt-6 flex flex-wrap items-center gap-2" aria-label={t('api.stepsLabel')}>
    {#each stepDefs as def, i (def.n)}
      {#if i > 0}<span class="text-faint" aria-hidden="true">→</span>{/if}
      <li>
        <button
          type="button"
          class="rounded-full px-3.5 py-1.5 text-sm font-medium {def.n === step
            ? 'bg-accent text-accentfg'
            : def.n < step
              ? 'bg-accentsoft text-accent'
              : 'bg-surface2 text-muted'}"
          aria-current={def.n === step ? 'step' : undefined}
          disabled={def.n > step || fetching}
          onclick={() => {
            if (def.n < step) step = def.n;
          }}
        >
          {t(def.labelKey as 'api.stepConnection')}
        </button>
      </li>
    {/each}
  </ol>

  {#if step === 1}
    <section class="animate-fade-up mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop sm:p-5" data-testid="api-step-connection">
      <fieldset class="rounded-lg border border-line p-3">
        <legend class="px-1 text-sm font-semibold text-fg">{t('api.savedTitle')}</legend>
        <input
          type="text"
          class="w-full rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg"
          placeholder={t('api.searchPh')}
          bind:value={connSearch}
          data-testid="api-conn-search"
          aria-label={t('api.searchPh')}
        />
        {#if connections.length === 0}
          <p class="mt-2 text-sm text-muted">{t('api.noSaved')}</p>
        {:else if filteredConnections.length === 0}
          <p class="mt-2 text-sm text-muted">{t('api.searchPh')}</p>
        {:else}
          <ul class="mt-2 divide-y divide-line">
            {#each filteredConnections as conn, i (conn.id)}
              <li class="py-2">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-fg">{conn.name}</span>
                  <span class="font-mono text-xs text-faint">{conn.url}</span>
                  <span class="text-xs {conn.lastFetchOk ? 'text-success' : 'text-muted'}">{fetchStatusText(conn)}</span>
                  <span class="ml-auto inline-flex gap-1">
                    <button type="button" class="rounded-md border border-line px-2 py-1 text-xs font-medium text-fg hover:bg-surface2" onclick={() => loadIntoForm(conn)} data-testid={`api-conn-load-${i}`}>{t('api.load')}</button>
                    <button type="button" class="rounded-md border border-line px-2 py-1 text-xs font-medium text-fg hover:bg-surface2 disabled:opacity-50" disabled={testingId !== null} onclick={() => void testConnection(conn)} data-testid={`api-conn-test-${i}`}>{t('api.testButton')}</button>
                    <button type="button" class="rounded-md border border-line px-2 py-1 text-xs font-medium text-fg hover:bg-surface2" onclick={() => duplicateConnection(conn)} data-testid={`api-conn-dup-${i}`}>{t('api.duplicate')}</button>
                    <button type="button" class="rounded-md border border-line px-2 py-1 text-xs font-medium text-danger hover:bg-surface2" onclick={() => deleteConnection(conn)} data-testid={`api-conn-del-${i}`}>{t('api.deleteButton')}</button>
                  </span>
                </div>
                {#if testResults[conn.id]}
                  <p class="mt-1 text-sm text-muted" role="status">{testResults[conn.id]}</p>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
        {#if loadedId}
          <p class="mt-2 text-sm text-muted" role="status">{t('api.loadedHint')}</p>
        {/if}
      </fieldset>

      <label class="mt-4 block">
        <span class="mb-1 block font-medium text-fg">{t('api.methodLabel')}</span>
        <select class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg sm:w-56" bind:value={method} data-testid="api-method">
          <option value="GET">{t('api.methodGet')}</option>
          <option value="POST">{t('api.methodPost')}</option>
        </select>
      </label>
      <label class="mt-4 block">
        <span class="mb-1 block font-medium text-fg">{t('api.urlLabel')}</span>
        <input
          type="text"
          inputmode="url"
          autocomplete="off"
          spellcheck="false"
          class="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
          bind:value={url}
          data-testid="api-url"
        />
      </label>
      {#if url.trim() !== '' && !validated.ok}
        <p class="mt-2 text-sm text-danger" role="alert">{urlErrorText(validated.kind)}</p>
      {/if}
      {#if validated.ok && validated.value.isLoopback}
        <p class="mt-3 rounded-lg bg-warningsoft px-3 py-2 text-sm text-warning" role="status">
          {t('api.loopbackWarning')}
        </p>
      {/if}

      <fieldset class="mt-5 rounded-lg border border-line p-3">
        <legend class="px-1 text-sm font-semibold text-fg">{t('api.originTitle')}</legend>
        <p class="text-sm leading-relaxed text-muted">
          {t('api.originBody', { origin: origin || '—' })}
        </p>
        <label class="mt-3 flex items-start gap-2 text-sm text-fg">
          <input
            type="checkbox"
            class="mt-0.5"
            bind:checked={originConfirmed}
            onchange={(e) => {
              confirmedOrigin = e.currentTarget.checked ? origin : '';
            }}
            disabled={!validated.ok}
            data-testid="api-origin-confirm"
          />
          <span>{t('api.originConfirm')}</span>
        </label>
        <p class="mt-3 text-sm text-muted" role="status">{t('api.privacyNote')}</p>
      </fieldset>

      <fieldset class="mt-5 rounded-lg border border-line p-3">
        <legend class="px-1 text-sm font-semibold text-fg">{t('api.authLabel')}</legend>
        <select class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg sm:w-72" bind:value={authKind} data-testid="api-auth-kind">
          <option value="none">{t('api.authNone')}</option>
          <option value="bearer">{t('api.authBearer')}</option>
          <option value="api-key">{t('api.authApiKey')}</option>
          <option value="basic">{t('api.authBasic')}</option>
          <option value="custom">{t('api.authCustom')}</option>
        </select>
        {#if authKind === 'bearer'}
          <label class="mt-3 block">
            <span class="mb-1 block text-sm font-medium text-fg">{t('api.tokenLabel')}</span>
            <input type="password" autocomplete="off" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={authToken} data-testid="api-auth-token" />
          </label>
        {:else if authKind === 'api-key'}
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <label class="block">
              <span class="mb-1 block text-sm font-medium text-fg">{t('api.apiKeyHeaderLabel')}</span>
              <input type="text" autocomplete="off" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={apiKeyHeader} data-testid="api-auth-key-header" />
            </label>
            <label class="block">
              <span class="mb-1 block text-sm font-medium text-fg">{t('api.apiKeyValueLabel')}</span>
              <input type="password" autocomplete="off" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={apiKeyValue} data-testid="api-auth-key-value" />
            </label>
          </div>
        {:else if authKind === 'basic'}
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <label class="block">
              <span class="mb-1 block text-sm font-medium text-fg">{t('api.usernameLabel')}</span>
              <input type="text" autocomplete="username" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={basicUser} data-testid="api-auth-username" />
            </label>
            <label class="block">
              <span class="mb-1 block text-sm font-medium text-fg">{t('api.passwordLabel')}</span>
              <input type="password" autocomplete="current-password" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={basicPass} data-testid="api-auth-password" />
            </label>
          </div>
        {/if}
        <p class="mt-3 text-sm text-muted" role="status">{t('api.authMemoryNote')}</p>
      </fieldset>

      <fieldset class="mt-5">
        <legend class="mb-2 text-sm font-semibold text-fg">{t('api.queryLabel')}</legend>
        {#each queryRows as row, i (i)}
          <div class="mb-2 flex gap-2">
            <input type="text" class="w-36 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg" placeholder={t('api.queryKeyPh')} bind:value={row.k} aria-label={t('api.queryKeyPh')} />
            <input type="text" class="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg" placeholder={t('api.queryValuePh')} bind:value={row.v} aria-label={t('api.queryValuePh')} />
            <button type="button" class="rounded-lg px-2 text-muted hover:text-fg" onclick={() => (queryRows = queryRows.filter((_, j) => j !== i))} aria-label={t('api.removeRow')}>
              <X size={15} />
            </button>
          </div>
        {/each}
        <button type="button" class="inline-flex items-center gap-1 text-sm font-medium text-accent" onclick={() => (queryRows = [...queryRows, { k: '', v: '' }])}>
          <Plus size={14} /> {t('api.addRow')}
        </button>
      </fieldset>

      <fieldset class="mt-5">
        <legend class="mb-1 text-sm font-semibold text-fg">{t('api.headersLabel')}</legend>
        <p class="mb-2 text-sm text-muted">{t('api.headersNote')}</p>
        {#each headerRows as row, i (i)}
          <div class="mb-2 flex gap-2">
            <input type="text" class="w-44 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg" placeholder={t('api.headerNamePh')} bind:value={row.name} aria-label={t('api.headerNamePh')} />
            <input type={row.secret ? 'password' : 'text'} autocomplete="off" class="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg" placeholder={t('api.headerValuePh')} bind:value={row.value} aria-label={t('api.headerValuePh')} />
            <label class="inline-flex shrink-0 items-center gap-1 text-xs text-muted">
              <input type="checkbox" bind:checked={row.secret} /> {t('api.secretToggle')}
            </label>
            <button type="button" class="rounded-lg px-2 text-muted hover:text-fg" onclick={() => (headerRows = headerRows.filter((_, j) => j !== i))} aria-label={t('api.removeRow')}>
              <X size={15} />
            </button>
          </div>
        {/each}
        <button type="button" class="inline-flex items-center gap-1 text-sm font-medium text-accent" onclick={() => (headerRows = [...headerRows, { name: '', value: '', secret: false }])}>
          <Plus size={14} /> {t('api.addRow')}
        </button>
      </fieldset>

      <div class="mt-5 grid gap-4 sm:grid-cols-2">
        <label class="block">
          <span class="mb-1 block font-medium text-fg">{t('api.paginationLabel')}</span>
          <select class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={pagKind} data-testid="api-pagination-kind">
            <option value="none">{t('api.pagNone')}</option>
            <option value="page">{t('api.pagPage')}</option>
            <option value="offset">{t('api.pagOffset')}</option>
            <option value="cursor">{t('api.pagCursor')}</option>
            <option value="next-link">{t('api.pagNextLink')}</option>
          </select>
        </label>
        <label class="block">
          <span class="mb-1 block font-medium text-fg">{t('api.recordsPath')}</span>
          <input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg" placeholder="data" bind:value={recordsPath} data-testid="api-records-path" />
          <span class="mt-1 block text-xs text-faint">{t('api.recordsPathHint')}</span>
        </label>
      </div>

      {#if pagKind === 'page'}
        <div class="mt-4 grid gap-4 sm:grid-cols-4">
          <label class="block"><span class="mb-1 block text-sm font-medium text-fg">{t('api.pageParam')}</span><input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={pageParam} /></label>
          <label class="block"><span class="mb-1 block text-sm font-medium text-fg">{t('api.sizeParam')}</span><input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={sizeParam} /></label>
          <label class="block"><span class="mb-1 block text-sm font-medium text-fg">{t('api.pageSize')}</span><input type="text" inputmode="numeric" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={pageSizeText} data-testid="api-page-size" /></label>
          <label class="block"><span class="mb-1 block text-sm font-medium text-fg">{t('api.startPage')}</span><input type="text" inputmode="numeric" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={startPageText} /></label>
        </div>
      {:else if pagKind === 'offset'}
        <div class="mt-4 grid gap-4 sm:grid-cols-3">
          <label class="block"><span class="mb-1 block text-sm font-medium text-fg">{t('api.offsetParam')}</span><input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={offsetParam} /></label>
          <label class="block"><span class="mb-1 block text-sm font-medium text-fg">{t('api.limitParam')}</span><input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={limitParam} /></label>
          <label class="block"><span class="mb-1 block text-sm font-medium text-fg">{t('api.pageSize')}</span><input type="text" inputmode="numeric" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={pageSizeText} /></label>
        </div>
      {:else if pagKind === 'cursor'}
        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <label class="block"><span class="mb-1 block text-sm font-medium text-fg">{t('api.cursorParam')}</span><input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={cursorParam} /></label>
          <label class="block"><span class="mb-1 block text-sm font-medium text-fg">{t('api.cursorPath')}</span><input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg" bind:value={cursorPath} /></label>
        </div>
      {:else if pagKind === 'next-link'}
        <div class="mt-4">
          <label class="block"><span class="mb-1 block text-sm font-medium text-fg">{t('api.nextPath')}</span><input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg" bind:value={bodyNextPath} placeholder="links.next" /></label>
        </div>
      {/if}

      {#if method === 'POST'}
        <div class="mt-5 rounded-lg bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
          {t('api.postWarning', { origin: origin || '—' })}
        </div>
        <label class="mt-4 block">
          <span class="mb-1 block font-medium text-fg">{t('api.bodyLabel')}</span>
          <textarea
            class="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-fg"
            rows="6"
            spellcheck="false"
            placeholder={t('api.bodyPh')}
            bind:value={bodyText}
            data-testid="api-body"
          ></textarea>
        </label>
        {#if !bodyParse.ok}
          <p class="mt-2 text-sm text-danger" role="alert">{t('api.errInvalidBodyJson')}</p>
        {/if}
        <label class="mt-3 flex items-start gap-2 text-sm text-fg">
          <input type="checkbox" class="mt-0.5" bind:checked={postConfirmed} data-testid="api-post-confirm" />
          <span>{t('api.postConfirm', { origin: origin || '—' })}</span>
        </label>
      {/if}

      <div class="mt-6 flex justify-end gap-2">
        <button type="button" class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={onCancel}>
          {t('api.back')}
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg shadow-pop disabled:opacity-50"
          disabled={!validated.ok || !originConfirmed || origin !== confirmedOrigin || (method === 'POST' && (!postConfirmed || !bodyParse.ok))}
          onclick={() => void doFetch()}
          data-testid="api-fetch"
        >
          <Link2 size={16} /> {t('api.fetchButton')}
        </button>
      </div>
    </section>
  {:else if step === 2}
    <section class="animate-fade-up mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop sm:p-5" data-testid="api-step-preview">
      {#if fetching}
        <div class="flex items-center gap-3" role="status">
          <Loader2 size={20} class="animate-spin text-accent" />
          <span class="text-fg">{t('api.fetching')}</span>
          <span class="text-muted">{progress.label} · {formatCount(progress.done, getLocaleTag())}</span>
        </div>
        <div class="mt-3 h-2 overflow-hidden rounded-full bg-surface2" role="progressbar" aria-valuetext={String(progress.done)} aria-label={t('api.fetching')}>
          <div class="h-full bg-accent transition-all" style="width: {progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0}%"></div>
        </div>
        <button type="button" class="mt-4 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={cancelFetch} data-testid="api-cancel-fetch">
          {t('api.cancelFetch')}
        </button>
      {:else if fetchError}
        <div class="rounded-lg bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">{fetchError}</div>
        <button type="button" class="mt-4 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={() => { fetchError = null; step = 1; }}>
          {t('api.backToConnection')}
        </button>
      {:else if fetched && assembled}
        <p class="text-sm text-fg" role="status">
          {t('api.fetchedRecords', { count: formatCount(fetched.totalRecords, getLocaleTag()) })} · {t('api.pagesFetched', { count: fetched.pages.length })}
        </p>
        <p class="mt-1 font-mono text-xs text-faint">{method} {url}</p>
        {#if fetched.warned}
          <p class="mt-2 rounded-lg bg-warningsoft px-3 py-2 text-sm text-warning" role="status">
            {t('api.warnRecords', { count: formatCount(fetched.totalRecords, getLocaleTag()) })}
          </p>
        {/if}

        {#if !assembled.multiPage && rootCandidates.length > 0}
          <fieldset class="mt-5" disabled={previewLoading}>
            <legend class="mb-2 text-sm font-semibold text-fg">{t('jsonpreview.structure')}</legend>
            <div class="flex flex-wrap gap-2" role="radiogroup" aria-label={t('jsonpreview.structure')}>
              <label class="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm {selectedRoot === AUTO_ROOT ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted'}">
                <input type="radio" class="sr-only" bind:group={selectedRoot} value={AUTO_ROOT} /> {t('jsonpreview.auto')}
              </label>
              {#each rootCandidates as candidate (candidate)}
                <label class="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-sm {selectedRoot === candidate ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted'}">
                  <input type="radio" class="sr-only" bind:group={selectedRoot} value={candidate} />
                  {candidate === '' ? t('jsonpreview.root') : candidate}
                </label>
              {/each}
            </div>
          </fieldset>
        {/if}

        <fieldset class="mt-5" disabled={previewLoading}>
          <legend class="mb-2 text-sm font-semibold text-fg">{t('jsonpreview.arrayHandling')}</legend>
          <div class="flex flex-wrap gap-2" role="radiogroup" aria-label={t('jsonpreview.arrayHandling')}>
            {#each [['json-string', 'jsonpreview.arrayJsonString'], ['expand-safe', 'jsonpreview.arrayExpand'], ['separate-sheet', 'jsonpreview.arraySeparate']] as [value, key] (value)}
              <label class="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm {arrayHandling === value ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted'}">
                <input type="radio" class="sr-only" bind:group={arrayHandling} {value} /> {t(key as 'jsonpreview.arrayJsonString')}
              </label>
            {/each}
          </div>
        </fieldset>

        {#if previewLoading}
          <p class="mt-5 flex items-center gap-2 text-sm text-muted" role="status">
            <Loader2 size={16} class="animate-spin" /> {t('jsonpreview.reading')}
          </p>
        {:else if previewError}
          <div class="mt-5 rounded-lg bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">{previewError}</div>
        {:else if preview}
          <p class="mt-3 text-sm text-muted" role="status">{t('api.envelopeNote')}</p>
          {#each preview.warnings as warning (warning)}
            <p class="mt-3 rounded-lg bg-warningsoft px-3 py-2 text-sm text-warning" role="status">{warning}</p>
          {/each}
          {#each preview.sheets as sheet (sheet.name)}
            <div class="mt-5">
              <h2 class="font-semibold text-fg">{sheet.name}</h2>
              <p class="text-sm text-muted">{t('home.rows', { count: formatCount(sheet.dataRows.length, getLocaleTag()) })} · {t('home.columns', { count: formatCount(sheet.labels.length, getLocaleTag()) })}</p>
              {#if sheet.dataRows.length > 0}
                <div class="mt-2 overflow-x-auto rounded-lg border border-line">
                  <table class="w-full text-left text-sm">
                    <thead><tr class="bg-surface2">{#each sheet.labels as label (label)}<th class="px-3 py-1.5 font-medium text-fg">{label}</th>{/each}</tr></thead>
                    <tbody>
                      {#each sheet.dataRows.slice(0, 8) as row, ri (ri)}
                        <tr class="border-t border-line">{#each row as cell, ci (ci)}<td class="px-3 py-1 text-muted">{cell}</td>{/each}</tr>
                      {/each}
                    </tbody>
                  </table>
                </div>
                {#if sheet.dataRows.length > 8}
                  <p class="mt-1 text-xs text-faint">{t('api.showingFirst', { count: '8', total: formatCount(sheet.dataRows.length, getLocaleTag()) })}</p>
                {/if}
              {/if}
            </div>
          {/each}
        {/if}

        <div class="mt-6 flex justify-between gap-2">
          <button type="button" class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={() => (step = 1)}>
            {t('api.backToConnection')}
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg shadow-pop disabled:opacity-50"
            disabled={!preview || previewLoading || previewError !== null}
            onclick={() => (step = 3)}
            data-testid="api-continue"
          >
            {t('api.next')} <ArrowRight size={16} />
          </button>
        </div>
      {/if}
    </section>
  {:else}
    <section class="animate-fade-up mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop sm:p-5" data-testid="api-step-destination">
      <fieldset>
        <legend class="mb-2 text-sm font-semibold text-fg">{t('api.destinationTitle')}</legend>
        <div class="flex flex-col gap-2" role="radiogroup" aria-label={t('api.destinationTitle')}>
          <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm {destMode === 'new' ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted'}">
            <input type="radio" class="sr-only" bind:group={destMode} value="new" /> {t('api.destNew')}
          </label>
          {#if append}
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm {destMode === 'append' ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted'}">
              <input type="radio" class="sr-only" bind:group={destMode} value="append" /> {t('api.destAppend')}
            </label>
          {/if}
        </div>
      </fieldset>

      {#if destMode === 'new'}
        <label class="mt-5 block">
          <span class="mb-1 block font-medium text-fg">{t('api.workbookName')}</span>
          <input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={workbookName} placeholder={t('api.defaultName')} data-testid="api-workbook-name" />
        </label>
      {/if}

      {#if preview}
        <p class="mt-4 flex items-center gap-2 text-sm text-muted" role="status">
          <TriangleAlert size={15} class="text-faint" />
          {t('api.summarySheets', { count: preview.sheets.length })}
        </p>
      {/if}

      <fieldset class="mt-6 rounded-lg border border-line p-3">
        <legend class="px-1 text-sm font-semibold text-fg">{t('api.saveConnection')}</legend>
        <div class="flex flex-wrap items-end gap-2">
          <label class="block flex-1">
            <span class="mb-1 block text-sm font-medium text-fg">{t('api.connectionName')}</span>
            <input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={saveName} data-testid="api-conn-name" />
          </label>
          <button type="button" class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={saveConnection} data-testid="api-save-connection">
            {t('api.saveConnection')}
          </button>
        </div>
        {#if saveErrors.length > 0}
          <div class="mt-2 rounded-lg bg-dangersoft px-3 py-2 text-sm text-danger" role="alert">
            {#each saveErrors as err (err)}<p>{err}</p>{/each}
          </div>
        {:else if saveOk}
          <p class="mt-2 text-sm text-success" role="status">{t('api.savedOk')}</p>
        {/if}
        <p class="mt-2 text-xs text-faint">{t('api.authMemoryNote')}</p>
      </fieldset>

      <div class="mt-6 flex justify-between gap-2">
        <button type="button" class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={() => (step = 2)}>
          {t('api.back')}
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg shadow-pop disabled:opacity-50"
          disabled={!preview}
          onclick={confirmImport}
          data-testid="api-import-confirm"
        >
          <Link2 size={16} /> {t('api.importButton')}
        </button>
      </div>
    </section>
  {/if}
</div>
