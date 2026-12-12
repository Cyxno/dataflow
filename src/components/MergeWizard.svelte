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
    buildJoin,
    suggestMapping,
    type AppendResult,
    type DuplicateMode,
    type JoinResult,
  } from '../lib/merge';
  import { delimiterName } from '../lib/csv';
  import { formatCount } from '../lib/format';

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
  // Join state
  let joinLeftId = $state<string | null>(null);
  let joinRightId = $state<string | null>(null);
  let joinLeftKey = $state(0);
  let joinRightKey = $state(0);
  let joinMode = $state<'left' | 'inner'>('left');
  let joinCaseSensitive = $state(false);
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
  const joinResult: JoinResult | null = $derived.by(() => {
    if (wizardMode !== 'join' || !joinLeft || !joinRight) return null;
    return buildJoin({
      left: { id: joinLeft.id, name: joinLeft.name, labels: joinLeft.labels, rows: joinLeft.rows },
      right: { id: joinRight.id, name: joinRight.name, labels: joinRight.labels, rows: joinRight.rows },
      leftKeyIndex: Math.min(joinLeftKey, Math.max(0, joinLeft.labels.length - 1)),
      rightKeyIndex: Math.min(joinRightKey, Math.max(0, joinRight.labels.length - 1)),
      mode: joinMode,
      caseSensitive: joinCaseSensitive,
    });
  });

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
      };
      onCommit({ name: resultName.trim() || 'Joined data', result: asAppend, appendToWorkbook: destination === 'append' && canAppendToWorkbook });
      return;
    }
    if (!plan) return;
    onCommit({ name: resultName.trim() || 'Combined data', result: plan, appendToWorkbook: destination === 'append' && canAppendToWorkbook });
  }

  const confidenceLabel: Record<string, string> = {
    exact: 'exact match',
    case: 'case-insensitive',
    normalized: 'similar formatting',
    synonym: 'synonym',
    similar: 'similar name — please check',
  };
</script>

<div class="mx-auto w-full max-w-4xl px-4 pb-16 sm:px-6">
  <div class="pt-8 animate-fade-up">
    <button class="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg" onclick={onCancel}>
      <ArrowLeft size={16} /> Back
    </button>
    <h1 class="mt-3 text-2xl font-bold tracking-tight text-fg">Combine CSV files</h1>
    <div class="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Combine mode">
      <button
        class="rounded-lg border px-4 py-2 text-sm font-medium {wizardMode === 'append' ? 'border-accent bg-accentsoft text-fg' : 'border-line bg-surface text-muted hover:text-fg'}"
        onclick={() => (wizardMode = 'append')}
        role="radio"
        aria-checked={wizardMode === 'append'}
        data-testid="merge-mode-append"
      >
        Stack rows together (append)
      </button>
      <button
        class="rounded-lg border px-4 py-2 text-sm font-medium {wizardMode === 'join' ? 'border-accent bg-accentsoft text-fg' : 'border-line bg-surface text-muted hover:text-fg'}"
        onclick={() => (wizardMode = 'join')}
        role="radio"
        aria-checked={wizardMode === 'join'}
        data-testid="merge-mode-join"
      >
        Match rows by a key (join)
      </button>
    </div>
    <ol class="mt-4 flex flex-wrap gap-2 text-sm" aria-label="Steps">
      {#each [
        [1, 'Files'],
        [2, 'Match columns'],
        [3, 'Options & preview'],
      ] as const as [n, label] (n)}
        <li>
          <button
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
      Reading {parsingLabel}…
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
              aria-label={`Include ${s.name}`}
              data-testid="merge-include"
            />
            <FileSpreadsheet size={17} class="shrink-0 text-accent" />
            <div class="min-w-36 flex-1">
              <p class="truncate text-sm font-medium text-fg">{s.name}.csv</p>
              <p class="text-xs text-muted">{formatCount(s.rows.length)} rows · {s.labels.length} columns</p>
            </div>
            <label class="text-xs text-muted">
              Separator
              <select
                value={s.delimiter}
                onchange={(e) => onReparse(s.id, { delimiter: (e.currentTarget as HTMLSelectElement).value, hasHeader: s.hasHeader })}
                class="ml-1 rounded-md border border-line bg-surface px-1.5 py-1 text-xs text-fg"
                aria-label={`Separator for ${s.name}`}
              >
                <option value=",">{delimiterName(',')}</option>
                <option value=";">{delimiterName(';')}</option>
                <option value="\t">{delimiterName('\t')}</option>
                <option value="|">{delimiterName('|')}</option>
              </select>
            </label>
            <label class="flex cursor-pointer items-center gap-1.5 text-xs text-fg">
              <input
                type="checkbox"
                checked={s.hasHeader}
                onchange={(e) => onReparse(s.id, { delimiter: s.delimiter, hasHeader: (e.currentTarget as HTMLInputElement).checked })}
                class="h-4 w-4 accent-accent"
              />
              Header row
            </label>
            <button class="rounded-md p-1.5 text-faint hover:bg-dangersoft hover:text-danger" onclick={() => onRemove(s.id)} aria-label={`Remove ${s.name}`}>
              <Trash2 size={15} />
            </button>
          </div>
        {/each}
        {#if sources.length === 0}
          <p class="px-4 py-8 text-center text-sm text-muted">No files yet — add CSV files below.</p>
        {/if}
      </div>
      <div class="border-t border-line px-4 py-3">
        <button
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface2"
          onclick={() => moreInput?.click()}
        >
          <Plus size={15} /> Add CSV files
        </button>
        <input
          bind:this={moreInput}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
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
      <span class="text-sm text-muted">{included.length} file{included.length === 1 ? '' : 's'} selected</span>
      <button
        class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:opacity-40"
        disabled={included.length < 2}
        onclick={() => (step = 2)}
        data-testid="merge-to-mapping"
      >
        Match columns <ArrowRight size={16} />
      </button>
    </div>
    {#if included.length < 2}
      <p class="mt-2 text-right text-xs text-faint">Choose at least two files to combine.</p>
    {/if}
  {/if}

  {#if step === 2}
    {#if wizardMode === 'join'}
      <div class="mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop">
        <h3 class="text-sm font-semibold text-fg">Match rows between two files</h3>
        <p class="mt-1 text-xs text-muted">
          Rows from the first file are kept. Where the key matches in the second file, its other columns are added.
          Rows are never multiplied — if the second file has the same key twice, the first match is used and you'll be told.
        </p>
        <div class="mt-3 grid gap-3 sm:grid-cols-2">
          <label class="text-sm">
            <span class="mb-1 block font-medium text-fg">First file (kept rows)</span>
            <select
              value={joinLeft?.id ?? ''}
              onchange={(e) => (joinLeftId = (e.currentTarget as HTMLSelectElement).value)}
              class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
              aria-label="Left file"
              data-testid="join-left-file"
            >
              {#each included as s (s.id)}
                <option value={s.id}>{s.name}.csv</option>
              {/each}
            </select>
          </label>
          <label class="text-sm">
            <span class="mb-1 block font-medium text-fg">Second file (adds columns)</span>
            <select
              value={joinRight?.id ?? ''}
              onchange={(e) => (joinRightId = (e.currentTarget as HTMLSelectElement).value)}
              class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
              aria-label="Right file"
              data-testid="join-right-file"
            >
              {#each included.filter((s) => s.id !== joinLeft?.id) as s (s.id)}
                <option value={s.id}>{s.name}.csv</option>
              {/each}
            </select>
          </label>
          <label class="text-sm">
            <span class="mb-1 block font-medium text-fg">Key column in first file</span>
            <select
              value={String(joinLeftKey)}
              onchange={(e) => (joinLeftKey = Number((e.currentTarget as HTMLSelectElement).value))}
              class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
              aria-label="Left key column"
              data-testid="join-left-key"
            >
              {#each joinLeft?.labels ?? [] as label, i (i)}
                <option value={String(i)}>{label}</option>
              {/each}
            </select>
          </label>
          <label class="text-sm">
            <span class="mb-1 block font-medium text-fg">Key column in second file</span>
            <select
              value={String(joinRightKey)}
              onchange={(e) => (joinRightKey = Number((e.currentTarget as HTMLSelectElement).value))}
              class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
              aria-label="Right key column"
              data-testid="join-right-key"
            >
              {#each joinRight?.labels ?? [] as label, i (i)}
                <option value={String(i)}>{label}</option>
              {/each}
            </select>
          </label>
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-4 text-sm">
          <label class="flex cursor-pointer items-center gap-2 text-fg">
            <input type="radio" bind:group={joinMode} value="left" class="accent-accent" />
            Keep all rows from the first file
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-fg">
            <input type="radio" bind:group={joinMode} value="inner" class="accent-accent" />
            Only rows that match
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-fg">
            <input type="checkbox" bind:checked={joinCaseSensitive} class="h-4 w-4 accent-accent" />
            Match case
          </label>
        </div>
        {#if joinResult}
          <div class="mt-3 rounded-lg bg-surface2 p-3 text-xs" data-testid="join-stats">
            <p class="font-medium text-fg">
              {formatCount(joinResult.matched)} of {formatCount(joinLeft?.rows.length ?? 0)} rows matched
              ({formatCount(joinResult.leftUnmatched)} unmatched
              {#if joinMode === 'inner'}— they will be left out{:else}— they stay with empty added columns{/if}).
            </p>
            {#if joinResult.duplicateRightKeys.length > 0}
              <p class="mt-1 flex items-center gap-1.5 text-warning">
                <AlertTriangle size={12} />
                {joinResult.duplicateRightKeys.length} key{joinResult.duplicateRightKeys.length === 1 ? '' : 's'} occur
                more than once in {joinRight?.name}.csv — the first match is used:
                {joinResult.duplicateRightKeys.slice(0, 3).map((d) => `“${d.key}” ×${d.count}`).join(', ')}
              </p>
            {/if}
          </div>
        {/if}
      </div>
    {:else if base}
      <div class="mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop">
      <label class="text-sm">
        <span class="mb-1 block font-medium text-fg">Columns come from</span>
        <select
          value={base.id}
          onchange={(e) => setBase((e.currentTarget as HTMLSelectElement).value)}
          class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
          aria-label="Base file for columns"
        >
          {#each included as s (s.id)}
            <option value={s.id}>{s.name}.csv</option>
          {/each}
        </select>
      </label>
      <p class="mt-2 text-xs text-muted">
        Suggestions are filled in for you — please check anything marked “similar” before continuing. Nothing is merged silently.
      </p>
    </div>

    {#each included.filter((s) => s.id !== base.id) as s (s.id)}
      {@const suggestions = suggestMapping(s.labels, outputColumns)}
      <div class="mt-4 rounded-xl border border-line bg-surface shadow-pop">
        <h3 class="border-b border-line px-4 py-2.5 text-sm font-semibold text-fg">
          {s.name}.csv <span class="font-normal text-muted">→ matched to {base.name}.csv</span>
        </h3>
        <div class="divide-y divide-line">
          {#each s.labels as label, ci (ci)}
            {@const sug = suggestions[ci]}
            <div class="flex flex-wrap items-center gap-2 px-4 py-2.5">
              <span class="min-w-40 flex-1 truncate text-sm font-medium text-fg" title={label}>{label}</span>
              {#if sug}
                <span class="rounded-full bg-accentsoft px-2 py-0.5 text-[11px] font-medium text-fg">
                  {confidenceLabel[sug.confidence] ?? sug.confidence}
                </span>
              {/if}
              <select
                value={String(mappings[s.id]?.[ci] ?? -1)}
                onchange={(e) => setMapping(s.id, ci, (e.currentTarget as HTMLSelectElement).value)}
                class="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-fg"
                aria-label={`Map ${label} from ${s.name}`}
                data-testid="merge-mapping"
              >
                <option value="-1">— Ignore —</option>
                {#each outputColumns as outLabel, oi (oi)}
                  <option value={String(oi)}>{outLabel}</option>
                {/each}
                <option value="new">＋ New column “{label}”</option>
              </select>
            </div>
          {/each}
        </div>
      </div>
    {/each}

    <div class="mt-4 rounded-xl border border-line bg-surface2 p-4">
      <h3 class="text-sm font-semibold text-fg">Resulting columns</h3>
      <div class="mt-2 flex flex-wrap gap-1.5">
        {#each outputColumns as label, i (i)}
          <span class="rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-fg shadow-pop">{i + 1}. {label}</span>
        {/each}
      </div>
      <p class="mt-2 text-xs text-muted">Columns missing in a file will be empty for its rows.</p>
    </div>

    {/if}

    <div class="mt-6 flex items-center justify-between">
      <button class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2" onclick={() => (step = 1)}>Back</button>
      <button class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90" onclick={() => (step = 3)} data-testid="merge-to-options">
        Options & preview <ArrowRight size={16} />
      </button>
    </div>
  {/if}

  {#if step === 3 && (plan || joinResult)}
    <div class="mt-6 grid gap-4 lg:grid-cols-2">
      <div class="space-y-4">
        {#if wizardMode === 'append' && plan}
        <div class="rounded-xl border border-line bg-surface p-4 shadow-pop">
          <h3 class="text-sm font-semibold text-fg">Duplicate rows</h3>
          <div class="mt-2 space-y-1.5 text-sm">
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={duplicateMode} value="keep" class="accent-accent" />
              Keep all rows
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={duplicateMode} value="exact" class="accent-accent" />
              Remove fully identical rows
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={duplicateMode} value="keys" class="accent-accent" />
              Remove duplicates by key columns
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
              {formatCount(plan.inputRows)} rows will be kept.
            {:else if duplicateMode === 'keys' && keyIndexes.size === 0}
              Choose at least one key column.
            {:else}
              {formatCount(plan.duplicatesRemoved)} duplicate row{plan.duplicatesRemoved === 1 ? '' : 's'} will be removed ({formatCount(plan.outputRows)} of {formatCount(plan.inputRows)} rows kept).
            {/if}
          </p>
        </div>

        <div class="rounded-xl border border-line bg-surface p-4 shadow-pop">
          <label class="flex cursor-pointer items-center gap-2 text-sm text-fg">
            <input type="checkbox" bind:checked={includeSource} class="h-4 w-4 accent-accent" />
            Add “_Source file” column showing where each row came from
          </label>
        </div>

        {#if plan && plan.typeWarnings.length > 0}
          <div class="rounded-xl border border-warning/40 bg-warningsoft p-4 text-sm text-warning" data-testid="merge-type-warnings">
            <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={15} /> Column types differ between files</p>
            <ul class="mt-1.5 list-inside list-disc space-y-0.5 text-xs">
              {#each plan.typeWarnings as w (w.outputIndex)}
                <li>“{w.column}”: {w.types.map((t) => `${t.source} looks like ${t.type}`).join(' · ')} — values will be kept exactly as they are.</li>
              {/each}
            </ul>
          </div>
        {/if}
        {:else if joinResult && joinLeft && joinRight}
        <div class="rounded-xl border border-line bg-surface p-4 shadow-pop" data-testid="join-summary">
          <h3 class="text-sm font-semibold text-fg">Join summary</h3>
          <p class="mt-1.5 text-sm text-muted">
            {formatCount(joinResult.matched)} of {formatCount(joinLeft.rows.length)} rows from {joinLeft.name}.csv matched
            {joinRight.name}.csv ({formatCount(joinResult.leftUnmatched)} unmatched
            {#if joinMode === 'inner'}— left out{:else}— kept with empty added columns{/if}).
            {formatCount(joinResult.rightUnmatchedKeys)} key{joinResult.rightUnmatchedKeys === 1 ? '' : 's'} in {joinRight.name}.csv matched nothing.
          </p>
          {#if joinResult.duplicateRightKeys.length > 0}
            <p class="mt-2 flex items-center gap-1.5 text-xs text-warning">
              <AlertTriangle size={13} />
              {joinResult.duplicateRightKeys.length} duplicate key{joinResult.duplicateRightKeys.length === 1 ? '' : 's'} in {joinRight.name}.csv — first match used, rows are never multiplied.
            </p>
          {/if}
        </div>
        {/if}

        <div class="rounded-xl border border-line bg-surface p-4 shadow-pop">
          <h3 class="text-sm font-semibold text-fg">Result</h3>
          <label class="mt-2 block text-sm">
            <span class="mb-1 block text-xs font-medium text-muted">Worksheet name</span>
            <input bind:value={resultName} class="w-full rounded-lg border border-line bg-surface px-3 py-2 text-fg" data-testid="merge-result-name" />
          </label>
          {#if canAppendToWorkbook}
            <div class="mt-3 space-y-1.5 text-sm">
              <label class="flex cursor-pointer items-center gap-2 text-fg">
                <input type="radio" bind:group={destination} value="append" class="accent-accent" />
                Add as new worksheet in the current workbook
              </label>
              <label class="flex cursor-pointer items-center gap-2 text-fg">
                <input type="radio" bind:group={destination} value="new" class="accent-accent" />
                Create a new standalone workbook
              </label>
            </div>
          {/if}
          <p class="mt-3 text-xs text-muted">
            {#if wizardMode === 'join' && joinResult}
              {formatCount(joinResult.rows.length)} rows · {joinResult.labels.length} columns (joined)
            {:else if plan}
              {formatCount(plan.outputRows)} rows · {plan.labels.length} columns from {included.length} files
              ({plan.perSourceRows.map((n) => formatCount(n)).join(' + ')} rows{plan.duplicatesRemoved > 0 ? `, ${formatCount(plan.duplicatesRemoved)} duplicates removed` : ''}).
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
          <p class="px-4 py-2.5 text-xs text-faint">Showing first 8 of {formatCount(previewRows.length)} rows</p>
        {/if}
      </div>
    </div>

    <div class="mt-6 flex items-center justify-between">
      <button class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2" onclick={() => (step = 2)}>Back</button>
      <button
        class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:opacity-40"
        disabled={previewRows.length === 0 || (wizardMode === 'append' && plan !== null && (plan.outputRows === 0 || (duplicateMode === 'keys' && keyIndexes.size === 0)))}
        onclick={commit}
        data-testid="merge-commit"
      >
        <Check size={16} /> Create combined sheet
      </button>
    </div>
  {/if}

  <button class="mt-6 inline-flex items-center gap-1 text-sm text-muted hover:text-fg" onclick={onCancel}>
    <X size={14} /> Cancel and discard these files
  </button>
</div>
