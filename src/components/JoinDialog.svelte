<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { GitMerge, Plus, X } from 'lucide-svelte';
  import { t } from '../lib/i18n.svelte';
  import {
    buildJoinV2,
    countJoinOutput,
    datasetToMergeSource,
    JOIN_MAX_ROWS,
    type JoinMode,
    type JoinPlanV2,
    type MergeSource,
  } from '../lib/merge';
  import { buildDataset } from '../lib/import-build';
  import type { Dataset } from '../lib/types';
  import { formatCount } from '../lib/format';
  import { getLocaleTag } from '../lib/i18n.svelte';

  interface SheetInput {
    id: string;
    name: string;
    dataset: Dataset;
  }

  interface Props {
    sheets: SheetInput[];
    initialLeftId: string;
    onCommit: (name: string, dataset: Dataset) => void;
    onClose: () => void;
  }
  let { sheets, initialLeftId, onCommit, onClose }: Props = $props();

  let panelEl = $state<HTMLDivElement | null>(null);
  let headingEl = $state<HTMLHeadingElement | null>(null);
  $effect(() => {
    void tick().then(() => headingEl?.focus());
  });

  // Mounted fresh per open with static props; untrack() marks the
  // intentional initial-value captures (house pattern, cf. Editor).
  const tooFewSheets = untrack(() => sheets.length < 2);
  let leftId = $state(
    untrack(() => (initialLeftId && sheets.some((s) => s.id === initialLeftId) ? initialLeftId : (sheets[0]?.id ?? ''))),
  );
  let rightId = $state(untrack(() => sheets.find((s) => s.id !== leftId)?.id ?? sheets[0]?.id ?? ''));
  let mode = $state<JoinMode>('left');
  let pairs = $state<{ leftIndex: number; rightIndex: number }[]>([{ leftIndex: 0, rightIndex: 0 }]);
  let matchAll = $state(false);
  let caseSensitive = $state(false);
  let outputName = $state('');

  const leftSheet = $derived(sheets.find((s) => s.id === leftId));
  const rightSheet = $derived(sheets.find((s) => s.id === rightId));
  const leftSource: MergeSource | undefined = $derived(leftSheet ? datasetToMergeSource(leftSheet.dataset) : undefined);
  const rightSource: MergeSource | undefined = $derived(rightSheet ? datasetToMergeSource(rightSheet.dataset) : undefined);

  function resetPairs(): void {
    pairs = [{ leftIndex: 0, rightIndex: 0 }];
  }

  const plan = $derived.by((): JoinPlanV2 | null => {
    if (!leftSource || !rightSource || pairs.length === 0) return null;
    if (pairs.some((p) => p.leftIndex >= leftSource.labels.length || p.rightIndex >= rightSource.labels.length)) {
      return null;
    }
    return {
      left: leftSource,
      right: rightSource,
      keyPairs: pairs,
      mode,
      matchMode: matchAll ? 'all' : 'first',
      caseSensitive,
      allowManyToMany: matchAll,
    };
  });

  const preCount = $derived.by(() => {
    if (!plan) return { count: null as number | null, error: null as string | null };
    try {
      const c = countJoinOutput(plan);
      return { count: c.outputRows, error: c.exceedsLimit ? `limit:${c.outputRows}` : null };
    } catch (e) {
      return { count: null, error: e instanceof Error ? e.message : 'Join failed.' };
    }
  });

  let preCountError = $state<string | null>(null);

  function apply(): void {
    if (!plan) return;
    try {
      const result = buildJoinV2(plan);
      const name = outputName.trim() || `${leftSheet?.name ?? 'Left'} + ${rightSheet?.name ?? 'Right'}`;
      const ds = buildDataset(result.labels, result.rows, name);
      onCommit(name, ds);
    } catch (e) {
      preCountError = e instanceof Error ? e.message : 'Join failed.';
    }
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      onClose();
      return;
    }
    if (e.key === 'Tab' && panelEl) {
      const focusable = panelEl.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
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
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/45 p-4" role="presentation">
  <div
    bind:this={panelEl}
    class="animate-pop-in w-full max-w-2xl rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5"
    role="dialog"
    aria-modal="true"
    aria-label={t('join.title')}
    data-testid="join-dialog"
  >
    <div class="flex items-start justify-between gap-3">
      <h2 bind:this={headingEl} tabindex="-1" class="text-lg font-bold text-fg outline-none">{t('join.title')}</h2>
      <button type="button" class="rounded-lg p-1.5 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('api.cancelFetch')}>
        <X size={17} />
      </button>
    </div>

    {#if tooFewSheets}
      <p class="mt-4 text-sm text-muted" role="status">{t('join.noSecondSheet')}</p>
      <div class="mt-5 flex justify-end">
        <button type="button" class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={onClose}>
          {t('api.back')}
        </button>
      </div>
    {:else}
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-fg">{t('join.leftSheet')}</span>
          <select
            class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
            bind:value={leftId}
            onchange={resetPairs}
            data-testid="join-left"
          >
            {#each sheets as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
          </select>
        </label>
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-fg">{t('join.rightSheet')}</span>
          <select
            class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
            bind:value={rightId}
            onchange={resetPairs}
            data-testid="join-right"
          >
            {#each sheets as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
          </select>
        </label>
      </div>

      <fieldset class="mt-4">
        <legend class="mb-2 text-sm font-semibold text-fg">{t('join.mode')}</legend>
        <div class="flex flex-wrap gap-2" role="radiogroup" aria-label={t('join.mode')}>
          {#each [['inner', 'join.modeInner'], ['left', 'join.modeLeft'], ['right', 'join.modeRight'], ['full', 'join.modeFull']] as [value, key] (value)}
            <label class="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm {mode === value ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted'}">
              <input type="radio" class="sr-only" bind:group={mode} {value} /> {t(key as 'join.modeInner')}
            </label>
          {/each}
        </div>
      </fieldset>

      <fieldset class="mt-4">
        <legend class="mb-2 text-sm font-semibold text-fg">{t('join.keyPairs')}</legend>
        {#each pairs as pair, i (i)}
          <div class="mb-2 flex items-center gap-2">
            <select class="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg" bind:value={pair.leftIndex} data-testid={`join-key-left-${i}`} aria-label={t('join.leftSheet')}>
              {#each leftSource?.labels ?? [] as label, li (li)}<option value={li}>{label}</option>{/each}
            </select>
            <span class="text-faint" aria-hidden="true">=</span>
            <select class="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg" bind:value={pair.rightIndex} data-testid={`join-key-right-${i}`} aria-label={t('join.rightSheet')}>
              {#each rightSource?.labels ?? [] as label, ri (ri)}<option value={ri}>{label}</option>{/each}
            </select>
            <button type="button" class="rounded-lg px-2 text-muted hover:text-fg" onclick={() => (pairs = pairs.filter((_, j) => j !== i))} aria-label={t('api.removeRow')}>
              <X size={15} />
            </button>
          </div>
        {/each}
        <button type="button" class="inline-flex items-center gap-1 text-sm font-medium text-accent" onclick={() => (pairs = [...pairs, { leftIndex: 0, rightIndex: 0 }])} data-testid="join-add-key">
          <Plus size={14} /> {t('join.addKey')}
        </button>
        <label class="mt-3 flex items-center gap-2 text-sm text-fg">
          <input type="checkbox" bind:checked={matchAll} data-testid="join-match-all" /> {t('join.matchAll')}
        </label>
        <label class="mt-1 flex items-center gap-2 text-sm text-fg">
          <input type="checkbox" bind:checked={caseSensitive} /> {t('join.caseSensitive')}
        </label>
      </fieldset>

      <label class="mt-4 block">
        <span class="mb-1 block text-sm font-medium text-fg">{t('join.outputName')}</span>
        <input type="text" class="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={outputName} data-testid="join-output-name" placeholder={`${leftSheet?.name ?? ''} + ${rightSheet?.name ?? ''}`} />
      </label>

      {#if preCount.error}
        <p class="mt-3 text-sm text-danger" role="alert">{preCount.error.startsWith('limit:') ? t('join.resultPreview', { count: formatCount(Number(preCount.error.slice(6)), getLocaleTag()) }) + ` — ${t('join.tooLarge', { max: formatCount(JOIN_MAX_ROWS, getLocaleTag()) })}` : preCount.error}</p>
      {:else if preCount.count !== null}
        <p class="mt-3 text-sm text-muted" role="status">{t('join.resultPreview', { count: formatCount(preCount.count, getLocaleTag()) })}</p>
      {/if}
      {#if preCountError}
        <p class="mt-2 text-sm text-danger" role="alert">{preCountError}</p>
      {/if}

      <div class="mt-6 flex justify-end gap-2">
        <button type="button" class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2" onclick={onClose}>
          {t('api.back')}
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg shadow-pop disabled:opacity-50"
          disabled={!plan || preCount.error !== null}
          onclick={apply}
          data-testid="join-apply"
        >
          <GitMerge size={15} /> {t('join.apply')}
        </button>
      </div>
    {/if}
  </div>
</div>
