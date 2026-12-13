<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { Loader2, RefreshCw, TriangleAlert, X } from 'lucide-svelte';
  import { getLocale, getLocaleTag, t } from '../lib/i18n.svelte';
  import { formatCount } from '../lib/format';
  import { toExecutorConfig, type ApiConnection } from '../lib/api/connections.js';
  import { executeApiImport, type ApiFetchResult } from '../lib/api/execute.js';
  import {
    applyApiProvenance,
    assembleApiPayload,
    parseApiPayload,
  } from '../lib/api/import-payload.js';
  import { apiGridUnchanged } from '../lib/api/provenance.js';
  import { diffGrids, type GridDiff } from '../lib/api/refresh-diff.js';
  import { ApiFetchError, DEFAULT_API_LIMITS } from '../lib/api/types.js';
  import type { ImportResult } from '../lib/formats/types.js';

  interface Props {
    connection: ApiConnection;
    currentLabels: string[];
    currentRows: string[][];
    currentHash?: string | undefined;
    onApply: (mode: 'replace' | 'new', result: ImportResult) => void;
    onClose: () => void;
  }
  let { connection, currentLabels, currentRows, currentHash, onApply, onClose }: Props = $props();

  const isPost = $derived(connection.method === 'POST');
  const editedSinceImport = $derived(
    currentHash !== undefined && !apiGridUnchanged(currentLabels, currentRows, currentHash),
  );

  let panelEl = $state<HTMLDivElement | null>(null);
  let headingEl = $state<HTMLHeadingElement | null>(null);
  $effect(() => {
    void tick().then(() => headingEl?.focus());
  });

  // Session-only secret fields (never persisted, ADR-0004).
  let token = $state('');
  let apiKeyValue = $state('');
  let basicPass = $state('');
  let headerSecretValues = $state<Record<string, string>>({});

  function clearSecrets(): void {
    token = '';
    apiKeyValue = '';
    basicPass = '';
    headerSecretValues = {};
  }

  let fetching = $state(false);
  let progress = $state<{ done: number; total: number; label: string }>({
    done: 0,
    total: DEFAULT_API_LIMITS.maxRecords,
    label: '',
  });
  let errorText = $state<string | null>(null);
  let stamped = $state<ImportResult | null>(null);
  let diff = $state<GridDiff | null>(null);
  let mode = $state<'replace' | 'new'>('replace');
  let abortController: AbortController | null = null;

  onDestroy(() => {
    abortController?.abort();
    clearSecrets();
  });

  function sessionSecrets(): { authSecret?: string; headerSecrets: Record<string, string> } {
    const authSecret =
      connection.auth.kind === 'bearer'
        ? token
        : connection.auth.kind === 'api-key'
          ? apiKeyValue
          : connection.auth.kind === 'basic'
            ? basicPass
            : undefined;
    const out: { authSecret?: string; headerSecrets: Record<string, string> } = {
      headerSecrets: { ...headerSecretValues },
    };
    if (authSecret !== undefined) out.authSecret = authSecret;
    return out;
  }

  function mapError(e: unknown): string {
    if (!(e instanceof ApiFetchError)) return t('api.errGeneric');
    switch (e.kind) {
      case 'network':
        return t('api.errNetwork');
      case 'timeout':
        return t('api.errTimeout');
      case 'cancelled':
        return t('api.errCancelled');
      case 'origin-changed':
        return t('api.errOriginChanged');
      case 'origin-not-confirmed':
        return t('api.errOriginNotConfirmed');
      case 'invalid-json':
        return t('api.errInvalidJson');
      case 'invalid-pagination':
        return t('api.errInvalidPagination');
      case 'response-too-large':
      case 'total-too-large':
        return t('api.errTooLarge');
      case 'too-many-records':
        return t('api.errTooManyRecords', { max: formatCount(DEFAULT_API_LIMITS.maxRecords, getLocaleTag()) });
      case 'too-many-pages':
        return t('api.errTooManyPages');
      case 'pagination-loop':
        return t('api.errLoop');
      case 'rate-limited':
        return t('api.errRateLimited', { status: e.status ?? '' });
      case 'http-status':
        return t('api.errHttp', { status: e.status ?? '' });
      default:
        return t('api.errGeneric');
    }
  }

  async function doFetch(): Promise<void> {
    if (isPost || fetching) return;
    fetching = true;
    errorText = null;
    stamped = null;
    diff = null;
    abortController = new AbortController();
    const controller = abortController;
    try {
      const config = toExecutorConfig(connection, sessionSecrets());
      const result: ApiFetchResult = await executeApiImport(
        config,
        {
          signal: controller.signal,
          onProgress: (p) => {
            progress = { done: p.done, total: p.total, label: p.label ?? '' };
          },
        },
      );
      clearSecrets();
      const assembled = assembleApiPayload(result.pages, connection.recordsPath ?? '');
      const parsed = await parseApiPayload(assembled, {
        ...(connection.rootPath !== undefined ? { rootPath: connection.rootPath } : {}),
        ...(connection.arrayHandling !== undefined ? { arrayHandling: connection.arrayHandling } : {}),
        ...(connection.separator !== undefined ? { separator: connection.separator } : {}),
        locale: getLocale(),
      });
      stamped = applyApiProvenance(parsed, {
        origin: result.origin,
        fetchedAt: result.fetchedAt,
        connectionId: connection.id,
      });
      const first = stamped.sheets[0];
      diff = first ? diffGrids(currentLabels, currentRows, first.labels, first.dataRows) : null;
    } catch (e) {
      if (e instanceof ApiFetchError && e.kind === 'cancelled') clearSecrets();
      errorText = mapError(e);
    } finally {
      fetching = false;
    }
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      if (fetching) abortController?.abort();
      else onClose();
      return;
    }
    if (e.key === 'Tab' && panelEl) {
      // Minimal focus trap within the panel.
      const focusable = panelEl.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !panelEl.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  const secretHeaders = $derived(connection.headers.filter((h) => h.kind === 'secret'));
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/45 p-4" role="presentation">
  <div
    bind:this={panelEl}
    class="animate-pop-in w-full max-w-2xl rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5"
    role="dialog"
    aria-modal="true"
    aria-label={t('refresh.title')}
    data-testid="refresh-dialog"
  >
    <div class="flex items-start justify-between gap-3">
      <h2 bind:this={headingEl} tabindex="-1" class="text-lg font-bold text-fg outline-none">{t('refresh.title')}</h2>
      <button type="button" class="rounded-lg p-1.5 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('api.cancelFetch')}>
        <X size={17} />
      </button>
    </div>
    <p class="mt-1 font-mono text-xs text-faint">{connection.method} {connection.url}</p>

    {#if isPost}
      <div class="mt-4 rounded-lg bg-warningsoft px-4 py-3 text-sm text-warning" role="alert">
        {t('refresh.postRefused')}
      </div>
      <div class="mt-5 flex justify-end">
        <button type="button" class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={onClose}>
          {t('api.back')}
        </button>
      </div>
    {:else}
      {#if editedSinceImport}
        <div class="mt-4 flex gap-2 rounded-lg bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
          <TriangleAlert size={16} class="mt-0.5 shrink-0" />
          <span>{t('refresh.editedWarning')}</span>
        </div>
      {/if}

      {#if !stamped}
        <!-- Re-authentication (session-only secrets) -->
        {#if connection.auth.kind === 'bearer'}
          <label class="mt-4 block">
            <span class="mb-1 block text-sm font-medium text-fg">{t('api.tokenLabel')}</span>
            <input type="password" autocomplete="off" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={token} data-testid="refresh-token" />
          </label>
        {:else if connection.auth.kind === 'api-key'}
          <label class="mt-4 block">
            <span class="mb-1 block text-sm font-medium text-fg">{t('api.apiKeyValueLabel')}</span>
            <input type="password" autocomplete="off" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={apiKeyValue} data-testid="refresh-api-key" />
          </label>
        {:else if connection.auth.kind === 'basic'}
          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            <p class="text-sm text-muted">{connection.auth.username}</p>
            <label class="block">
              <span class="mb-1 block text-sm font-medium text-fg">{t('api.passwordLabel')}</span>
              <input type="password" autocomplete="current-password" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={basicPass} data-testid="refresh-password" />
            </label>
          </div>
        {/if}
        {#each secretHeaders as h (h.name)}
          <label class="mt-3 block">
            <span class="mb-1 block text-sm font-medium text-fg">{h.name}</span>
            <input type="password" autocomplete="off" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={headerSecretValues[h.name]} data-testid={`refresh-header-${h.name}`} />
          </label>
        {/each}
        <p class="mt-3 text-sm text-muted" role="status">{t('api.authMemoryNote')}</p>

        {#if fetching}
          <div class="mt-4 flex items-center gap-3" role="status">
            <Loader2 size={18} class="animate-spin text-accent" />
            <span class="text-sm text-fg">{t('api.fetching')} {progress.label}</span>
            <span class="text-sm text-muted">{formatCount(progress.done, getLocaleTag())}</span>
          </div>
          <button type="button" class="mt-3 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={() => abortController?.abort()} data-testid="refresh-cancel-fetch">
            {t('api.cancelFetch')}
          </button>
        {:else}
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={onClose}>
              {t('api.back')}
            </button>
            <button type="button" class="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg shadow-pop" onclick={() => void doFetch()} data-testid="refresh-fetch">
              <RefreshCw size={15} /> {t('refresh.button')}
            </button>
          </div>
        {/if}
        {#if errorText}
          <div class="mt-4 rounded-lg bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">{errorText}</div>
        {/if}
      {:else}
        <!-- Diff preview -->
        {#if diff}
          <div class="mt-4 rounded-lg border border-line bg-bg px-4 py-3 text-sm text-fg" role="status">
            {#if diff.addedRows === 0 && diff.removedRows === 0 && diff.changedRows === 0 && diff.addedColumns.length === 0 && diff.removedColumns.length === 0}
              <p>{t('refresh.noChanges')}</p>
            {:else}
              <p>
                {t('refresh.addedRows', { count: formatCount(diff.addedRows, getLocaleTag()) })} ·
                {t('refresh.removedRows', { count: formatCount(diff.removedRows, getLocaleTag()) })} ·
                {t('refresh.changedRows', { count: formatCount(diff.changedRows, getLocaleTag()) })} ·
                {t('refresh.unchangedRows', { count: formatCount(diff.unchangedRows, getLocaleTag()) })}
              </p>
              {#if diff.addedColumns.length > 0}
                <p class="mt-1 text-success">{t('refresh.addedCols', { cols: diff.addedColumns.join(', ') })}</p>
              {/if}
              {#if diff.removedColumns.length > 0}
                <p class="mt-1 text-danger">{t('refresh.removedCols', { cols: diff.removedColumns.join(', ') })}</p>
              {/if}
              {#if stamped.sheets.length > 1}
                <p class="mt-1 text-muted">{t('refresh.firstSheetOnly')}</p>
              {/if}
            {/if}
          </div>
        {/if}

        <fieldset class="mt-4">
          <div class="flex flex-col gap-2" role="radiogroup" aria-label={t('refresh.title')}>
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm {mode === 'replace' ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted'}">
              <input type="radio" class="sr-only" bind:group={mode} value="replace" /> {t('refresh.replace')}
            </label>
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm {mode === 'new' ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted'}">
              <input type="radio" class="sr-only" bind:group={mode} value="new" /> {t('refresh.addAsNew')}
            </label>
          </div>
        </fieldset>

        <div class="mt-5 flex justify-between gap-2">
          <button type="button" class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={onClose}>
            {t('api.back')}
          </button>
          <button type="button" class="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg shadow-pop" onclick={() => { if (stamped) onApply(mode, stamped); }} data-testid="refresh-apply">
            <RefreshCw size={15} /> {t('refresh.apply')}
          </button>
        </div>
      {/if}
    {/if}
  </div>
</div>
