<script lang="ts">
  import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    Check,
    FileSpreadsheet,
    Plus,
    Trash2,
    X,
  } from 'lucide-svelte';
  import {
    buildAppend,
    buildJoinV2,
    countJoinOutput,
    suggestMapping,
    JOIN_MAX_ROWS,
    JOIN_WARNING_ROWS,
    type AppendResult,
    type DuplicateMode,
    type JoinMode,
    type JoinMatchMode,
    type JoinPlanV2,
    type JoinPreCount,
    type JoinResult,
  } from '../lib/merge';
    import { formatCount } from '../lib/format';
  import { getLocaleTag, t } from '../lib/i18n.svelte';

  export interface MergeWizardSource {
    id: string;
    name: string;
    delimiter: string;
    hasHeader: boolean;
    labels: string[];
    rows: string[][];
    included: boolean;
  }

  export interface MergeCommitPayload {
    name: string;
    result: AppendResult;
    appendToWorkbook: boolean;
  }

  interface Props {
    sources: MergeWizardSource[];
    canAppendToWorkbook: boolean;
    parsingLabel: string | null;
    onReparse: (id: string, opts: { delimiter: string; hasHeader: boolean }) => void;
    onToggleIncluded: (id: string, included: boolean) => void;
    onRemove: (id: string) => void;
    onAddFiles: (files: File[]) => void;
    onCommit: (payload: MergeCommitPayload) => void;
    onCancel: () => void;
  }
  let {
    sources,
    canAppendToWorkbook,
    parsingLabel,
    onReparse,
    onToggleIncluded,
    onRemove,
    onAddFiles,
    onCommit,
    onCancel,
  }: Props = $props();

  let step = $state<1 | 2 | 3>(1);
  let wizardMode = $state<'append' | 'join'>('append');
  // Join state (0.4.0 Fase 4: multiple key pairs, four modes, first/all matching)
  let joinLeftId = $state<string | null>(null);
  let joinRightId = $state<string | null>(null);
  interface JoinPairDraft { uid: number; left: number; right: number }
  let joinPairs = $state<JoinPairDraft[]>([{ uid: 1, left: 0, right: 0 }]);
  let nextPairUid = 2;
  let joinMode = $state<JoinMode>('left');
  let joinMatchMode = $state<JoinMatchMode>('first');
  let joinAllowMany = $state(false);
  let joinCaseSensitive = $state(false);
  let joinRightPrefix = $state('');
  let joinRightChoices = $state<Record<string, boolean>>({});

  function addJoinPair(leftLabels: number, rightLabels: number) {
    const usedLeft = new Set(joinPairs.map((p) => p.left));
    const usedRight = new Set(joinPairs.map((p) => p.right));
    const left = Array.from({ length: leftLabels }, (_, i) => i).find((i) => !usedLeft.has(i)) ?? 0;
    const right = Array.from({ length: rightLabels }, (_, i) => i).find((i) => !usedRight.has(i)) ?? 0;
    joinPairs = [...joinPairs, { uid: nextPairUid++, left, right }];
  }
  let baseId = $state<string | null>(null);
  let outputColumns = $state<string[]>([]);
  let mappings = $state<Record<string, number[]>>({});
  let initialized = $state(false);
  let moreInput = $state<HTMLInputElement | null>(null);

  let duplicateMode = $state<'keep' | 'exact' | 'keys'>('keep');
  let keyIndexes = $state<Set<number>>(new Set());
  let includeSource = $state(false);
  let resultName = $state('');
  let destination = $state<'append' | 'new'>(canAppendToWorkbook ? 'append' : 'new');

  const included = $derived(sources.filter((s) => s.included));
  const base = $derived(
    included.find((s) => s.id === baseId) ?? included[0] ?? null,
  );

  function initForBase() {
    if (!base) return;
    outputColumns = [...base.labels];
    const next: Record<string, number[]> = {};
    for (const s of included) {
      if (s.id === base.id) {
        next[s.id] = s.labels.map((_, i) => i);
      } else {
        const suggestions = suggestMapping(s.labels, outputColumns);
        next[s.id] = suggestions.map((sug) => sug?.targetIndex ?? -1);
      }
    }
    mappings = next;
    initialized = true;
    if (!resultName) resultName = `${base.name} combined`;
  }

  $effect(() => {
    if (step === 2 && !initialized && base) initForBase();
  });

  function setBase(id: string) {
    baseId = id;
    initialized = false;
  }

  function setMapping(sourceId: string, srcIdx: number, choice: string) {
    const map = [...(mappings[sourceId] ?? [])];
    if (choice === 'ignore') {
      map[srcIdx] = -1;
    } else if (choice === 'new') {
      const src = sources.find((s) => s.id === sourceId)!;
      outputColumns = [...outputColumns, src.labels[srcIdx] ?? 'Column'];
      map[srcIdx] = outputColumns.length - 1;
    } else {
      map[srcIdx] = Number(choice);
    }
    mappings = { ...mappings, [sourceId]: map };
  }

  const plan = $derived.by(() => {
    if (!base || included.length === 0) return null;
    const duplicates: DuplicateMode =
      duplicateMode === 'keep'
        ? { mode: 'keep' }
        : duplicateMode === 'exact'
          ? { mode: 'exact' }
          : { mode: 'keys', keyOutputIndexes: [...keyIndexes] };
    return buildAppend({
      outputColumns,
      sources: included.map((s) => ({
        source: { id: s.id, name: s.name, labels: s.labels, rows: s.rows },
        mapping: mappings[s.id] ?? s.labels.map((_, i) => i),
      })),
      includeSourceColumn: includeSource,
      duplicates,
    });
  });

  function toggleKey(idx: number, on: boolean) {
    const next = new Set(keyIndexes);
    if (on) next.add(idx);
    else next.delete(idx);
    keyIndexes = next;
  }

  const joinLeft = $derived(included.find((s) => s.id === joinLeftId) ?? included[0] ?? null);
  const joinRight = $derived(
    included.find((s) => s.id === joinRightId && s.id !== joinLeft?.id) ??
      included.find((s) => s.id !== joinLeft?.id) ??
      null,
  );
  const joinPlan: JoinPlanV2 | null = $derived.by(() => {
    if (wizardMode !== 'join' || !joinLeft || !joinRight) return null;
    const clamp = (v: number, len: number) => Math.min(Math.max(0, v), Math.max(0, len - 1));
    const keyPairs = joinPairs.map((p) => ({
      leftIndex: clamp(p.left, joinLeft.labels.length),
      rightIndex: clamp(p.right, joinRight.labels.length),
    }));
    const rightKeySet = new Set(keyPairs.map((p) => p.rightIndex));
    const rightColumnIndexes = joinRight.labels
      .map((_, i) => i)
      .filter((i) => {
        const choice = joinRightChoices[`${joinRight.id}:${i}`];
        return choice ?? (rightKeySet.has(i) ? joinMode === 'right' || joinMode === 'full' : true);
      });
    return {
      left: { id: joinLeft.id, name: joinLeft.name, labels: joinLeft.labels, rows: joinLeft.rows },
      right: { id: joinRight.id, name: joinRight.name, labels: joinRight.labels, rows: joinRight.rows },
      keyPairs,
      mode: joinMode,
      matchMode: joinMatchMode,
      caseSensitive: joinCaseSensitive,
      rightColumnIndexes,
      ...(joinRightPrefix.trim() !== '' ? { rightLabelPrefix: joinRightPrefix } : {}),
      allowManyToMany: joinAllowMany,
    };
  });

  /** Pre-count gate: computed before building; drives warnings, the opt-in demand and the hard refusal. */
  const joinPreCount: JoinPreCount | null = $derived.by(() => {
    if (!joinPlan) return null;
    try {
      return countJoinOutput(joinPlan);
    } catch {
      return null;
    }
  });

  const joinResult: JoinResult | null = $derived.by(() => {
    if (!joinPlan) return null;
    try {
      return buildJoinV2(joinPlan);
    } catch {
      return null; // exceeds limit or many-to-many without opt-in — stats box explains via joinPreCount
    }
  });

  // Fase 6 deviation (documented): the wizard's step-3 preview table IS the
  // confirmation surface for both append and join, so the generic
  // PreviewDialog modal is not forced here (it would break the step flow).
  // Join safety still comes from countJoinOutput pre-count stats above.
  const previewLabels = $derived(wizardMode === 'join' ? (joinResult?.labels ?? []) : (plan?.labels ?? []));
  const previewRows = $derived(wizardMode === 'join' ? (joinResult?.rows ?? []) : (plan?.rows ?? []));

  function commit() {
    if (wizardMode === 'join') {
      if (!joinResult || !joinLeft || !joinRight) return;
      const asAppend: AppendResult = {
        labels: joinResult.labels,
        rows: joinResult.rows,
        inputRows: joinLeft.rows.length,
        outputRows: joinResult.rows.length,
        duplicatesRemoved: 0,
        perSourceRows: [joinLeft.rows.length, joinRight.rows.length],
        typeWarnings: [],
        joinStats: joinResult.preCount,
      };
      onCommit({ name: resultName.trim() || t('merge.defaultNameJoined'), result: asAppend, appendToWorkbook: destination === 'append' && canAppendToWorkbook });
      return;
    }
    if (!plan) return;
    onCommit({ name: resultName.trim() || t('merge.defaultNameCombined'), result: plan, appendToWorkbook: destination === 'append' && canAppendToWorkbook });
  }

  const confidenceKey: Record<string, import('../lib/locales/en').TranslationKey> = {
    exact: 'merge.confExact',
    case: 'merge.confCase',
    normalized: 'merge.confNormalized',
    synonym: 'merge.confSynonym',
    similar: 'merge.confSimilar',
  };
</script>

<div class="mx-auto w-full max-w-4xl px-4 pb-16 sm:px-6">
  <div class="pt-8 animate-fade-up">
    <button class="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg" onclick={onCancel}>
      <ArrowLeft size={16} /> {t('common.back')}
    </button>
    <h1 class="mt-3 text-2xl font-bold tracking-tight text-fg">{t('home.combineFiles')}</h1>
    <div class="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label={t('merge.modeLabel')}>
      <button
        class="rounded-lg border px-4 py-2 text-sm font-medium {wizardMode === 'append' ? 'border-accent bg-accentsoft text-fg' : 'border-line bg-surface text-muted hover:text-fg'}"
        onclick={() => (wizardMode = 'append')}
        role="radio"
        aria-checked={wizardMode === 'append'}
        data-testid="merge-mode-append"
      >
        {t('merge.modeAppend')}
      </button>
      <button
        class="rounded-lg border px-4 py-2 text-sm font-medium {wizardMode === 'join' ? 'border-accent bg-accentsoft text-fg' : 'border-line bg-surface text-muted hover:text-fg'}"
        onclick={() => (wizardMode = 'join')}
        role="radio"
        aria-checked={wizardMode === 'join'}
        data-testid="merge-mode-join"
      >
        {t('merge.modeJoin')}
      </button>
    </div>
    <ol class="mt-4 flex flex-wrap gap-2 text-sm" aria-label={t('merge.stepsLabel')}>
      {#each [
        [1, t('merge.stepFiles')],
        [2, t('merge.stepMapping')],
        [3, t('merge.stepOptions')],
      ] as const as [n, label] (n)}
        <li>
          <button
            aria-current={step === n ? 'step' : undefined}
            class="rounded-full px-3 py-1.5 font-medium {step === n
              ? 'bg-accent text-accentfg'
              : step > n
                ? 'bg-accentsoft text-fg'
                : 'border border-line bg-surface text-muted'}"
            onclick={() => {
              if (Number(n) < step) step = n as 1 | 2 | 3;
            }}
          >
            {n}. {label}
          </button>
        </li>
      {/each}
    </ol>
  </div>

  {#if parsingLabel}
    <p class="mt-4 flex items-center gap-2 text-sm text-muted" data-testid="merge-parsing">
      {t('merge.reading', { name: parsingLabel })}
    </p>
  {/if}

  {#if step === 1}
    <div class="mt-6 rounded-xl border border-line bg-surface shadow-pop">
      <div class="divide-y divide-line">
        {#each sources as s (s.id)}
          <div class="flex flex-wrap items-center gap-3 px-4 py-3 {s.included ? '' : 'opacity-55'}">
            <input
              type="checkbox"
              checked={s.included}
              onchange={(e) => onToggleIncluded(s.id, (e.currentTarget as HTMLInputElement).checked)}
              class="h-4 w-4 accent-accent"
              aria-label={t('merge.includeAria', { name: s.name })}
              data-testid="merge-include"
            />
            <FileSpreadsheet size={17} class="shrink-0 text-accent" />
            <div class="min-w-36 flex-1">
              <p class="truncate text-sm font-medium text-fg">{s.name}.csv</p>
              <p class="text-xs text-muted">{t('home.rows', { count: formatCount(s.rows.length, getLocaleTag()) })} · {t('home.columns', { count: formatCount(s.labels.length, getLocaleTag()) })}</p>
            </div>
            <label class="text-xs text-muted">
              {t('merge.separator')}
              <select
                value={s.delimiter}
                onchange={(e) => onReparse(s.id, { delimiter: (e.currentTarget as HTMLSelectElement).value, hasHeader: s.hasHeader })}
                class="ml-1 rounded-md border border-line bg-surface px-1.5 py-1 text-xs text-fg"
                aria-label={t('merge.separatorAria', { name: s.name })}
              >
                <option value=",">{t('delim.comma')}</option>
                <option value=";">{t('delim.semicolon')}</option>
                <option value="\t">{t('delim.tab')}</option>
                <option value="|">{t('delim.pipe')}</option>
              </select>
            </label>
            <label class="flex cursor-pointer items-center gap-1.5 text-xs text-fg">
              <input
                type="checkbox"
                checked={s.hasHeader}
                onchange={(e) => onReparse(s.id, { delimiter: s.delimiter, hasHeader: (e.currentTarget as HTMLInputElement).checked })}
                class="h-4 w-4 accent-accent"
              />
              {t('merge.headerRow')}
            </label>
            <button class="rounded-md p-1.5 text-faint hover:bg-dangersoft hover:text-danger" onclick={() => onRemove(s.id)} aria-label={t('merge.removeAria', { name: s.name })}>
              <Trash2 size={15} />
            </button>
          </div>
        {/each}
        {#if sources.length === 0}
          <p class="px-4 py-8 text-center text-sm text-muted">{t('merge.noFiles')}</p>
        {/if}
      </div>
      <div class="border-t border-line px-4 py-3">
        <button
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface2"
          onclick={() => moreInput?.click()}
        >
          <Plus size={15} /> {t('merge.addFiles')}
        </button>
        <input
          bind:this={moreInput}
          type="file"
          accept=".csv,.txt,.tsv,.tab,text/csv,text/tab-separated-values,text/plain"
          multiple
          class="hidden"
          onchange={(e) => {
            const files = Array.from((e.currentTarget as HTMLInputElement).files ?? []);
            if (files.length) onAddFiles(files);
            (e.currentTarget as HTMLInputElement).value = '';
          }}
        />
      </div>
    </div>
    <div class="mt-6 flex items-center justify-between">
      <span class="text-sm text-muted">{t('merge.selectedCount', { count: included.length })}</span>
      <button
        class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:opacity-40"
        disabled={included.length < 2}
        onclick={() => (step = 2)}
        data-testid="merge-to-mapping"
      >
        {t('merge.stepMapping')} <ArrowRight size={16} />
      </button>
    </div>
    {#if included.length < 2}
      <p class="mt-2 text-right text-xs text-faint">{t('merge.needTwo')}</p>
    {/if}
  {/if}

  {#if step === 2}
    {#if wizardMode === 'join'}
      <div class="mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop">
        <h3 class="text-sm font-semibold text-fg">{t('merge.joinTitle')}</h3>
        <p class="mt-1 text-xs text-muted">
          {t('merge.joinIntro')}
        </p>
        <div class="mt-3 grid gap-3 sm:grid-cols-2">
          <label class="text-sm">
            <span class="mb-1 block font-medium text-fg">{t('merge.joinLeftFile')}</span>
            <select
              value={joinLeft?.id ?? ''}
              onchange={(e) => (joinLeftId = (e.currentTarget as HTMLSelectElement).value)}
              class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
              aria-label={t('merge.joinLeftAria')}
              data-testid="join-left-file"
            >
              {#each included as s (s.id)}
                <option value={s.id}>{s.name}.csv</option>
              {/each}
            </select>
          </label>
          <label class="text-sm">
            <span class="mb-1 block font-medium text-fg">{t('merge.joinRightFile')}</span>
            <select
              value={joinRight?.id ?? ''}
              onchange={(e) => (joinRightId = (e.currentTarget as HTMLSelectElement).value)}
              class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
              aria-label={t('merge.joinRightAria')}
              data-testid="join-right-file"
            >
              {#each included.filter((s) => s.id !== joinLeft?.id) as s (s.id)}
                <option value={s.id}>{s.name}.csv</option>
              {/each}
            </select>
          </label>
        </div>
        <div class="mt-3">
          <span class="mb-1 block text-sm font-medium text-fg">{t('merge.joinKeyPairs')}</span>
          <div class="space-y-1.5">
            {#each joinPairs as pair (pair.uid)}
              <div class="flex items-center gap-2">
                <select
                  value={String(pair.left)}
                  onchange={(e) => { const v = Number((e.currentTarget as HTMLSelectElement).value); joinPairs = joinPairs.map((p) => (p.uid === pair.uid ? { ...p, left: v } : p)); }}
                  class="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
                  aria-label={t('merge.joinLeftKeyAria')}
                  data-testid={pair.uid === joinPairs[0]?.uid ? 'join-left-key' : `join-left-key-${pair.uid}`}
                >
                  {#each joinLeft?.labels ?? [] as label, i (i)}
                    <option value={String(i)}>{label}</option>
                  {/each}
                </select>
                <span class="text-faint" aria-hidden="true">→</span>
                <select
                  value={String(pair.right)}
                  onchange={(e) => { const v = Number((e.currentTarget as HTMLSelectElement).value); joinPairs = joinPairs.map((p) => (p.uid === pair.uid ? { ...p, right: v } : p)); }}
                  class="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
                  aria-label={t('merge.joinRightKeyAria')}
                  data-testid={pair.uid === joinPairs[0]?.uid ? 'join-right-key' : `join-right-key-${pair.uid}`}
                >
                  {#each joinRight?.labels ?? [] as label, i (i)}
                    <option value={String(i)}>{label}</option>
                  {/each}
                </select>
                <button
                  type="button"
                  class="rounded-md border border-line p-1.5 text-muted hover:bg-surface2 hover:text-danger disabled:opacity-40"
                  disabled={joinPairs.length === 1}
                  onclick={() => { joinPairs = joinPairs.filter((p) => p.uid !== pair.uid); }}
                  aria-label={t('merge.joinRemovePair')}
                  data-testid="join-remove-pair-{pair.uid}"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            {/each}
          </div>
          <button
            type="button"
            class="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:bg-surface2 disabled:opacity-40"
            disabled={joinPairs.length >= Math.min(joinLeft?.labels.length ?? 0, joinRight?.labels.length ?? 0)}
            onclick={() => addJoinPair(joinLeft?.labels.length ?? 0, joinRight?.labels.length ?? 0)}
            data-testid="join-add-pair"
          >
            <Plus size={14} /> {t('merge.joinAddPair')}
          </button>
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-4 text-sm">
          <label class="flex cursor-pointer items-center gap-2 text-fg">
            <input type="radio" bind:group={joinMode} value="left" class="accent-accent" />
            {t('merge.joinKeepAll')}
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-fg">
            <input type="radio" bind:group={joinMode} value="inner" class="accent-accent" />
            {t('merge.joinOnlyMatching')}
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-fg">
            <input type="radio" bind:group={joinMode} value="right" class="accent-accent" />
            {t('merge.joinModeRight')}
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-fg">
            <input type="radio" bind:group={joinMode} value="full" class="accent-accent" />
            {t('merge.joinModeFull')}
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-fg">
            <input type="checkbox" bind:checked={joinCaseSensitive} class="h-4 w-4 accent-accent" />
            {t('merge.joinMatchCase')}
          </label>
        </div>
        <div class="mt-2 text-sm">
          <span class="font-medium text-fg">{t('merge.joinMatchMode')}</span>
          <div class="mt-1 flex flex-wrap items-center gap-4">
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={joinMatchMode} value="first" class="accent-accent" data-testid="join-match-first" />
              {t('merge.joinMatchFirst')}
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={joinMatchMode} value="all" class="accent-accent" data-testid="join-match-all" />
              {t('merge.joinMatchAll')}
            </label>
          </div>
          {#if joinMatchMode === 'all'}
            <label class="mt-1.5 flex cursor-pointer items-center gap-2 font-medium text-warning">
              <input type="checkbox" bind:checked={joinAllowMany} class="h-4 w-4 accent-accent" data-testid="join-allow-many" />
              {t('merge.joinOptIn')}
            </label>
          {/if}
        </div>
        <div class="mt-3">
          <span class="mb-1 block text-sm font-medium text-fg">{t('merge.joinRightColumns')}</span>
          <div class="flex flex-wrap gap-x-4 gap-y-1.5">
            {#each joinRight?.labels ?? [] as label, i (i)}
              {@const isKey = joinPairs.some((p) => p.right === i)}
              {@const choice = joinRight ? joinRightChoices[`${joinRight.id}:${i}`] : undefined}
              {@const checked = choice ?? (isKey ? joinMode === 'right' || joinMode === 'full' : true)}
              <label class="inline-flex items-center gap-1.5 text-sm text-fg">
                <input
                  type="checkbox"
                  checked={checked}
                  onchange={(e) => { if (joinRight) joinRightChoices = { ...joinRightChoices, [`${joinRight.id}:${i}`]: (e.currentTarget as HTMLInputElement).checked }; }}
                  data-testid="join-right-col-{i}"
                />
                {label}
              </label>
            {/each}
          </div>
          <label class="mt-2 block max-w-xs text-sm">
            <span class="mb-1 block font-medium text-fg">{t('merge.joinRightPrefix')}</span>
            <input bind:value={joinRightPrefix} class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="join-right-prefix" />
          </label>
        </div>
        {#if joinPreCount}
          <div class="mt-3 rounded-lg bg-surface2 p-3 text-xs" data-testid="join-stats">
            {#if joinResult && (joinMode === 'inner' || joinMode === 'left')}
              <p class="font-medium text-fg">
                {t(joinMode === 'inner' ? 'merge.joinStatsInner' : 'merge.joinStatsLeft', {
                  matched: formatCount(joinResult.matched, getLocaleTag()),
                  total: formatCount(joinLeft?.rows.length ?? 0, getLocaleTag()),
                  unmatched: formatCount(joinResult.leftUnmatched, getLocaleTag()),
                })}
              </p>
            {/if}
            <p class="mt-1 text-fg" data-testid="join-expected">
              {t('merge.joinExpectedRows', { count: formatCount(joinPreCount.outputRows, getLocaleTag()) })}
              {#if joinMode === 'right' || joinMode === 'full'}
                · {t('merge.joinStatsLeft', {
                  matched: formatCount(joinPreCount.matchedLeftRows, getLocaleTag()),
                  total: formatCount(joinLeft?.rows.length ?? 0, getLocaleTag()),
                  unmatched: formatCount(joinPreCount.leftOnlyRows, getLocaleTag()),
                })}
              {/if}
              {#if joinPreCount.rightOnlyRows > 0}
                · {t('merge.joinRightOnly', { count: formatCount(joinPreCount.rightOnlyRows, getLocaleTag()) })}
              {/if}
              {#if joinMatchMode === 'all'}
                · {t('merge.joinMatchedPairs', { count: formatCount(joinPreCount.matchedPairs, getLocaleTag()) })}
              {/if}
            </p>
            {#if joinResult && joinMatchMode === 'first' && joinResult.duplicateRightKeys.length > 0}
              <p class="mt-1 flex items-center gap-1.5 text-warning">
                <AlertTriangle size={12} />
                {t('merge.joinDupWarning', {
                  count: joinResult.duplicateRightKeys.length,
                  file: `${joinRight?.name ?? ''}.csv`,
                  keys: joinResult.duplicateRightKeys
                    .slice(0, 3)
                    .map((d) => `“${d.key}” ×${d.count}`)
                    .join(', '),
                })}
              </p>
            {/if}
            {#if joinPreCount.exceedsLimit}
              <p class="mt-1 flex items-center gap-1.5 font-medium text-danger" data-testid="join-limit-exceeded">
                <AlertTriangle size={12} />
                {t('merge.joinLimitExceeded', { limit: formatCount(JOIN_MAX_ROWS, getLocaleTag()) })}
              </p>
            {:else if joinPreCount.exceedsWarning}
              <p class="mt-1 flex items-center gap-1.5 text-warning" data-testid="join-limit-warning">
                <AlertTriangle size={12} />
                {t('merge.joinLimitWarning', { limit: formatCount(JOIN_WARNING_ROWS, getLocaleTag()) })}
              </p>
            {/if}
            {#if joinPreCount.requiresOptIn && !joinAllowMany}
              <p class="mt-1 flex items-center gap-1.5 font-medium text-warning" data-testid="join-optin-required">
                <AlertTriangle size={12} />
                {t('merge.joinOptInRequired')}
              </p>
            {/if}
          </div>
        {/if}
      </div>
    {:else if base}
      <div class="mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop">
      <label class="text-sm">
        <span class="mb-1 block font-medium text-fg">{t('merge.columnsFrom')}</span>
        <select
          value={base.id}
          onchange={(e) => setBase((e.currentTarget as HTMLSelectElement).value)}
          class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
          aria-label={t('merge.baseAria')}
        >
          {#each included as s (s.id)}
            <option value={s.id}>{s.name}.csv</option>
          {/each}
        </select>
      </label>
      <p class="mt-2 text-xs text-muted">
        {t('merge.suggestNote')}
      </p>
    </div>

    {#each included.filter((s) => s.id !== base.id) as s (s.id)}
      {@const suggestions = suggestMapping(s.labels, outputColumns)}
      <div class="mt-4 rounded-xl border border-line bg-surface shadow-pop">
        <h3 class="border-b border-line px-4 py-2.5 text-sm font-semibold text-fg">
          {s.name}.csv <span class="font-normal text-muted">{t('merge.matchedTo', { name: base.name })}</span>
        </h3>
        <div class="divide-y divide-line">
          {#each s.labels as label, ci (ci)}
            {@const sug = suggestions[ci]}
            <div class="flex flex-wrap items-center gap-2 px-4 py-2.5">
              <span class="min-w-40 flex-1 truncate text-sm font-medium text-fg" title={label}>{label}</span>
              {#if sug}
                <span class="rounded-full bg-accentsoft px-2 py-0.5 text-[11px] font-medium text-fg">
                  {sug ? t(confidenceKey[sug.confidence] ?? 'merge.confSimilar') : ''}
                </span>
              {/if}
              <select
                value={String(mappings[s.id]?.[ci] ?? -1)}
                onchange={(e) => setMapping(s.id, ci, (e.currentTarget as HTMLSelectElement).value)}
                class="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-fg"
                aria-label={t('merge.mapAria', { label, name: s.name })}
                data-testid="merge-mapping"
              >
                <option value="-1">{t('merge.ignore')}</option>
                {#each outputColumns as outLabel, oi (oi)}
                  <option value={String(oi)}>{outLabel}</option>
                {/each}
                <option value="new">{t('merge.newColumn', { label })}</option>
              </select>
            </div>
          {/each}
        </div>
      </div>
    {/each}

    <div class="mt-4 rounded-xl border border-line bg-surface2 p-4">
      <h3 class="text-sm font-semibold text-fg">{t('merge.resultingColumns')}</h3>
      <div class="mt-2 flex flex-wrap gap-1.5">
        {#each outputColumns as label, i (i)}
          <span class="rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-fg shadow-pop">{i + 1}. {label}</span>
        {/each}
      </div>
      <p class="mt-2 text-xs text-muted">{t('merge.missingEmpty')}</p>
    </div>

    {/if}

    <div class="mt-6 flex items-center justify-between">
      <button class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2" onclick={() => (step = 1)}>{t('common.back')}</button>
      <button class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90" onclick={() => (step = 3)} data-testid="merge-to-options">
        {t('merge.stepOptions')} <ArrowRight size={16} />
      </button>
    </div>
  {/if}

  {#if step === 3 && (plan || joinResult)}
    <div class="mt-6 grid gap-4 lg:grid-cols-2">
      <div class="space-y-4">
        {#if wizardMode === 'append' && plan}
        <div class="rounded-xl border border-line bg-surface p-4 shadow-pop">
          <h3 class="text-sm font-semibold text-fg">{t('merge.dupTitle')}</h3>
          <div class="mt-2 space-y-1.5 text-sm">
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={duplicateMode} value="keep" class="accent-accent" />
              {t('merge.dupKeep')}
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={duplicateMode} value="exact" class="accent-accent" />
              {t('merge.dupExact')}
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={duplicateMode} value="keys" class="accent-accent" />
              {t('merge.dupKeys')}
            </label>
          </div>
          {#if duplicateMode === 'keys'}
            <div class="mt-2 flex flex-wrap gap-1.5">
              {#each previewLabels as label, i (i)}
                <label class="flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-fg">
                  <input
                    type="checkbox"
                    checked={keyIndexes.has(i)}
                    onchange={(e) => toggleKey(i, (e.currentTarget as HTMLInputElement).checked)}
                    class="h-3.5 w-3.5 accent-accent"
                  />
                  {label}
                </label>
              {/each}
            </div>
          {/if}
          <p class="mt-2 text-xs text-muted" data-testid="merge-dup-count">
            {#if duplicateMode === 'keep'}
              {t('merge.dupKept', { count: plan.inputRows })}
            {:else if duplicateMode === 'keys' && keyIndexes.size === 0}
              {t('merge.dupChooseKey')}
            {:else}
              {t('merge.dupRemovedLine', { removed: plan.duplicatesRemoved, kept: formatCount(plan.outputRows, getLocaleTag()), total: formatCount(plan.inputRows, getLocaleTag()) })}
            {/if}
          </p>
        </div>

        <div class="rounded-xl border border-line bg-surface p-4 shadow-pop">
          <label class="flex cursor-pointer items-center gap-2 text-sm text-fg">
            <input type="checkbox" bind:checked={includeSource} class="h-4 w-4 accent-accent" />
            {t('merge.sourceColumn')}
          </label>
        </div>

        {#if plan && plan.typeWarnings.length > 0}
          <div class="rounded-xl border border-warning/40 bg-warningsoft p-4 text-sm text-warning" data-testid="merge-type-warnings">
            <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={15} /> {t('merge.typeWarningsTitle')}</p>
            <ul class="mt-1.5 list-inside list-disc space-y-0.5 text-xs">
              {#each plan.typeWarnings as w (w.outputIndex)}
                <li>{t('merge.typeWarningLine', { column: w.column, types: w.types.map((x) => `${x.source} looks like ${x.type}`).join(' · ') })}</li>
              {/each}
            </ul>
          </div>
        {/if}
        {:else if joinResult && joinLeft && joinRight}
        <div class="rounded-xl border border-line bg-surface p-4 shadow-pop" data-testid="join-summary">
          <h3 class="text-sm font-semibold text-fg">{t('merge.joinSummaryTitle')}</h3>
          <p class="mt-1.5 text-sm text-muted">
            {#if joinMode === 'inner'}
              {t('merge.joinSummaryInner', {
                matched: formatCount(joinResult.matched, getLocaleTag()),
                total: formatCount(joinLeft.rows.length, getLocaleTag()),
                left: joinLeft.name,
                right: joinRight.name,
                unmatched: formatCount(joinResult.leftUnmatched, getLocaleTag()),
                rightUnmatched: formatCount(joinResult.rightUnmatchedKeys, getLocaleTag()),
              })}
            {:else if joinMode === 'right'}
              {t('merge.joinSummaryRight', {
                matched: formatCount(joinResult.matched, getLocaleTag()),
                total: formatCount(joinLeft.rows.length, getLocaleTag()),
                left: joinLeft.name,
                right: joinRight.name,
                rightOnly: formatCount(joinResult.rightOnlyRows, getLocaleTag()),
              })}
            {:else if joinMode === 'full'}
              {t('merge.joinSummaryFull', {
                matched: formatCount(joinResult.matched, getLocaleTag()),
                total: formatCount(joinLeft.rows.length, getLocaleTag()),
                left: joinLeft.name,
                right: joinRight.name,
                unmatched: formatCount(joinResult.leftUnmatched, getLocaleTag()),
                rightOnly: formatCount(joinResult.rightOnlyRows, getLocaleTag()),
              })}
            {:else}
              {t('merge.joinSummaryLeft', {
                matched: formatCount(joinResult.matched, getLocaleTag()),
                total: formatCount(joinLeft.rows.length, getLocaleTag()),
                left: joinLeft.name,
                right: joinRight.name,
                unmatched: formatCount(joinResult.leftUnmatched, getLocaleTag()),
                rightUnmatched: formatCount(joinResult.rightUnmatchedKeys, getLocaleTag()),
              })}
            {/if}
          </p>
          {#if joinResult.duplicateRightKeys.length > 0}
            <p class="mt-2 flex items-center gap-1.5 text-xs text-warning">
              <AlertTriangle size={13} />
              {t('merge.joinDupNote', { count: joinResult.duplicateRightKeys.length, file: `${joinRight.name}.csv` })}
            </p>
          {/if}
        </div>
        {/if}

        <div class="rounded-xl border border-line bg-surface p-4 shadow-pop">
          <h3 class="text-sm font-semibold text-fg">{t('merge.resultTitle')}</h3>
          <label class="mt-2 block text-sm">
            <span class="mb-1 block text-xs font-medium text-muted">{t('merge.worksheetName')}</span>
            <input bind:value={resultName} class="w-full rounded-lg border border-line bg-surface px-3 py-2 text-fg" data-testid="merge-result-name" />
          </label>
          {#if canAppendToWorkbook}
            <div class="mt-3 space-y-1.5 text-sm">
              <label class="flex cursor-pointer items-center gap-2 text-fg">
                <input type="radio" bind:group={destination} value="append" class="accent-accent" />
                {t('merge.destAppend')}
              </label>
              <label class="flex cursor-pointer items-center gap-2 text-fg">
                <input type="radio" bind:group={destination} value="new" class="accent-accent" />
                {t('merge.destNew')}
              </label>
            </div>
          {/if}
          <p class="mt-3 text-xs text-muted">
            {#if wizardMode === 'join' && joinResult}
              {t('merge.resultSummaryJoin', { rows: formatCount(joinResult.rows.length, getLocaleTag()), cols: joinResult.labels.length })}
            {:else if plan}
              {t('merge.resultSummaryAppend', {
                rows: formatCount(plan.outputRows, getLocaleTag()),
                cols: plan.labels.length,
                files: included.length,
                perFile: plan.perSourceRows.map((n) => formatCount(n, getLocaleTag())).join(' + '),
                extra: plan.duplicatesRemoved > 0 ? t('merge.duplicatesSuffix', { count: plan.duplicatesRemoved }) : '',
              })}
            {/if}
          </p>
        </div>
      </div>

      <div class="overflow-auto rounded-xl border border-line bg-surface shadow-pop">
        <table class="min-w-full border-collapse text-sm">
          <thead>
            <tr class="bg-surface2">
              <th class="border-b border-line px-3 py-2 text-right text-xs font-medium text-faint">#</th>
              {#each previewLabels as label, i (i)}
                <th class="border-b border-line px-3 py-2 text-left font-semibold whitespace-nowrap text-fg">{label}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each previewRows.slice(0, 8) as row, ri (ri)}
              <tr class={ri % 2 === 1 ? 'bg-surface2/60' : ''}>
                <td class="border-b border-line px-3 py-2 text-right text-xs text-faint">{ri + 1}</td>
                {#each row as cell, ci (ci)}
                  <td class="max-w-44 truncate border-b border-line px-3 py-2 whitespace-nowrap text-fg" title={cell}>
                    {#if cell === ''}<span class="text-faint">—</span>{:else}{cell}{/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
        {#if previewRows.length > 8}
          <p class="px-4 py-2.5 text-xs text-faint">{t('merge.showingFirst', { shown: 8, total: formatCount(previewRows.length, getLocaleTag()) })}</p>
        {/if}
      </div>
    </div>

    <div class="mt-6 flex items-center justify-between">
      <button class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2" onclick={() => (step = 2)}>{t('common.back')}</button>
      <button
        class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:opacity-40"
        disabled={previewRows.length === 0 || (wizardMode === 'join' && !joinResult) || (wizardMode === 'append' && plan !== null && (plan.outputRows === 0 || (duplicateMode === 'keys' && keyIndexes.size === 0)))}
        onclick={commit}
        data-testid="merge-commit"
      >
        <Check size={16} /> {t('merge.createSheet')}
      </button>
    </div>
  {/if}

  <button class="mt-6 inline-flex items-center gap-1 text-sm text-muted hover:text-fg" onclick={onCancel}>
    <X size={14} /> {t('merge.cancelDiscard')}
  </button>
</div>
