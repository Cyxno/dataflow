<script lang="ts">
  import { untrack } from 'svelte';
  import { GitMerge, Plus, X } from 'lucide-svelte';
  import ModalShell from './ui/ModalShell.svelte';
  import Button from './ui/Button.svelte';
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

  // Focus/trap/ESC: ModalShell (Fase 3). Eerste control krijgt focus bij openen.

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

</script>

<ModalShell open={true} title={t('join.title')} {onClose} size="lg" testId="join-dialog">

    {#if tooFewSheets}
      <p class="text-sm text-muted" role="status">{t('join.noSecondSheet')}</p>
      <div class="mt-5 flex justify-end">
        <Button variant="secondary" onclick={onClose}>{t('api.back')}</Button>
      </div>
    {:else}
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-fg">{t('join.leftSheet')}</span>
          <select
            class="w-full rounded-control border border-line bg-bg px-3 py-2 text-sm text-fg"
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
            class="w-full rounded-control border border-line bg-bg px-3 py-2 text-sm text-fg"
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
            <label class="inline-flex cursor-pointer items-center gap-2 rounded-control border px-3 py-1.5 text-sm {mode === value ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted'}">
              <input type="radio" class="sr-only" bind:group={mode} {value} /> {t(key as 'join.modeInner')}
            </label>
          {/each}
        </div>
      </fieldset>

      <fieldset class="mt-4">
        <legend class="mb-2 text-sm font-semibold text-fg">{t('join.keyPairs')}</legend>
        {#each pairs as pair, i (i)}
          <div class="mb-2 flex items-center gap-2">
            <select class="flex-1 rounded-control border border-line bg-bg px-3 py-1.5 text-sm text-fg" bind:value={pair.leftIndex} data-testid={`join-key-left-${i}`} aria-label={t('join.leftSheet')}>
              {#each leftSource?.labels ?? [] as label, li (li)}<option value={li}>{label}</option>{/each}
            </select>
            <span class="text-faint" aria-hidden="true">=</span>
            <select class="flex-1 rounded-control border border-line bg-bg px-3 py-1.5 text-sm text-fg" bind:value={pair.rightIndex} data-testid={`join-key-right-${i}`} aria-label={t('join.rightSheet')}>
              {#each rightSource?.labels ?? [] as label, ri (ri)}<option value={ri}>{label}</option>{/each}
            </select>
            <button type="button" class="rounded-control px-2 text-muted hover:text-fg" onclick={() => (pairs = pairs.filter((_, j) => j !== i))} aria-label={t('api.removeRow')}>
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
        <input type="text" class="w-full rounded-control border border-line bg-bg px-3 py-2 text-sm text-fg" bind:value={outputName} data-testid="join-output-name" placeholder={`${leftSheet?.name ?? ''} + ${rightSheet?.name ?? ''}`} />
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
        <Button variant="secondary" onclick={onClose}>{t('api.back')}</Button>
        <Button variant="primary" disabled={!plan || preCount.error !== null} onclick={apply} data-testid="join-apply">
          <GitMerge size={15} /> {t('join.apply')}
        </Button>
      </div>
    {/if}
</ModalShell>
