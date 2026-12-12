<script lang="ts">
  import { ChevronDown, ChevronUp, Replace, X } from 'lucide-svelte';
  import { findCells, type CellRef } from '../lib/data-engine';
  import type { Column } from '../lib/types';
  import { formatCount } from '../lib/format';
  import { getLocaleTag, t } from '../lib/i18n.svelte';

  interface Props {
    rows: string[][];
    columns: Column[];
    onClose: () => void;
    onNavigate: (ref: CellRef) => void;
    onReplaceOne: (ref: CellRef, find: string, replace: string, caseSensitive: boolean) => void;
    onReplaceAll: (find: string, replace: string, columnIndex: number | undefined, caseSensitive: boolean) => number;
  }
  let { rows, columns, onClose, onNavigate, onReplaceOne, onReplaceAll }: Props = $props();

  let find = $state('');
  let replace = $state('');
  let scope = $state<string>('all'); // 'all' or column id
  let caseSensitive = $state(false);
  let current = $state(0);
  let debouncedFind = $state('');

  $effect(() => {
    const t = setTimeout(() => (debouncedFind = find), 250);
    return () => clearTimeout(t);
  });

  const scopeIndex = $derived(
    scope === 'all' ? undefined : columns.findIndex((c) => c.id === scope),
  );
  const matches = $derived(
    findCells(rows, {
      find: debouncedFind,
      columnIndex: scopeIndex === -1 ? undefined : scopeIndex,
      caseSensitive,
    }),
  );

  // Reset position (and jump to first hit) whenever the match set changes.
  let lastMatchesKey = '';
  $effect(() => {
    const key = `${debouncedFind}|${scope}|${caseSensitive}|${matches.length}|${rows.length}`;
    if (key !== lastMatchesKey) {
      lastMatchesKey = key;
      current = 0;
      if (matches.length > 0 && debouncedFind) onNavigate(matches[0]!);
    }
  });

  function go(delta: number) {
    if (matches.length === 0) return;
    current = (current + delta + matches.length) % matches.length;
    onNavigate(matches[current]!);
  }

  function replaceOne() {
    const m = matches[current];
    if (!m) return;
    onReplaceOne(m, debouncedFind, replace, caseSensitive);
  }

  function replaceAll() {
    onReplaceAll(debouncedFind, replace, scopeIndex === -1 ? undefined : scopeIndex, caseSensitive);
  }
</script>

<div class="border-b border-line bg-surface2 px-3 py-3 sm:px-4 animate-fade-up" data-testid="findreplace-panel">
  <div class="flex flex-wrap items-center gap-2">
    <span class="inline-flex items-center gap-1.5 text-sm font-medium text-fg">
      <Replace size={15} class="text-accent" /> {t('find.title')}
    </span>
    <input
      bind:value={find}
      placeholder={t('find.findPh')}
      class="w-44 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
      aria-label={t('find.findAria')}
      data-testid="find-input"
      onkeydown={(e) => e.key === 'Enter' && go(e.shiftKey ? -1 : 1)}
    />
    <input
      bind:value={replace}
      placeholder={t('find.replacePh')}
      class="w-44 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
      aria-label={t('find.replaceAria')}
      data-testid="replace-input"
    />
    <select bind:value={scope} class="rounded-lg border border-line bg-surface px-2 py-2 text-sm text-fg" aria-label={t('find.scopeAria')}>
      <option value="all">{t('find.allColumns')}</option>
      {#each columns as c (c.id)}
        <option value={c.id}>{c.label}</option>
      {/each}
    </select>
    <label class="flex cursor-pointer items-center gap-1.5 text-sm text-fg">
      <input type="checkbox" bind:checked={caseSensitive} class="h-4 w-4 accent-accent" /> {t('find.matchCase')}
    </label>

    <span class="text-xs text-muted" data-testid="find-count" aria-live="polite">
      {#if debouncedFind === ''}
        {t('find.typeToSearch')}
      {:else if matches.length === 0}
        {t('find.noMatches')}
      {:else}
        {t('find.matchPosition', { current: formatCount(current + 1, getLocaleTag()), total: formatCount(matches.length, getLocaleTag()) })}
      {/if}
    </span>

    <span class="ml-auto flex items-center gap-1.5">
      <button class="rounded-lg border border-line bg-surface p-2 text-fg hover:bg-surface3 disabled:opacity-40" disabled={matches.length === 0} onclick={() => go(-1)} title={t('find.prev')} aria-label={t('find.prev')}>
        <ChevronUp size={15} />
      </button>
      <button class="rounded-lg border border-line bg-surface p-2 text-fg hover:bg-surface3 disabled:opacity-40" disabled={matches.length === 0} onclick={() => go(1)} title={t('find.next')} aria-label={t('find.next')} data-testid="find-next">
        <ChevronDown size={15} />
      </button>
      <button class="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface3 disabled:opacity-40" disabled={matches.length === 0} onclick={replaceOne} data-testid="replace-one">
        {t('find.replaceOne')}
      </button>
      <button class="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accentfg hover:opacity-90 disabled:opacity-40" disabled={matches.length === 0} onclick={replaceAll} data-testid="replace-all">
        {t('find.replaceAll')}
      </button>
      <button class="rounded-lg p-2 text-muted hover:bg-surface3 hover:text-fg" onclick={onClose} aria-label={t('find.closeAria')}>
        <X size={16} />
      </button>
    </span>
  </div>
</div>
