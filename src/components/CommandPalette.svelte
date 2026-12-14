<script lang="ts">
  import { tick } from 'svelte';
  import { Search } from 'lucide-svelte';
  import { t } from '../lib/i18n.svelte';

  export interface PaletteAction {
    id: string;
    label: string;
  }

  interface Props {
    actions: PaletteAction[];
    onSelect: (id: string) => void;
    onClose: () => void;
  }
  let { actions, onSelect, onClose }: Props = $props();

  let query = $state('');
  let activeIndex = $state(0);
  let inputEl = $state<HTMLInputElement | null>(null);

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (q === '') return actions;
    return actions.filter((a) => a.label.toLowerCase().includes(q));
  });

  $effect(() => {
    void tick().then(() => inputEl?.focus());
  });
  $effect(() => {
    void query;
    activeIndex = 0;
  });

  // Houd de actieve optie zichtbaar bij toetsenbordnavigatie (Fase 3).
  $effect(() => {
    const id = filtered[activeIndex]?.id;
    if (id) document.getElementById(`cmd-palette-${id}`)?.scrollIntoView({ block: 'nearest' });
  });

  function move(delta: number): void {
    if (filtered.length === 0) return;
    activeIndex = (activeIndex + delta + filtered.length) % filtered.length;
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const action = filtered[activeIndex];
      if (action) onSelect(action.id);
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="fixed inset-0 z-50 flex items-start justify-center bg-overlay p-4 pt-[10vh]" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
  <div
    class="animate-pop-in w-full max-w-lg rounded-modal border border-line bg-surface shadow-overlay"
    role="dialog"
    tabindex="-1"
    aria-modal="true"
    aria-label={t('palette.placeholder')}
    data-testid="command-palette"
  >
    <div class="flex items-center gap-2 border-b border-line px-4 py-3">
      <Search size={17} class="shrink-0 text-faint" />
      <input
        bind:this={inputEl}
        type="text"
        class="w-full bg-transparent text-sm text-fg outline-none"
        placeholder={t('palette.placeholder')}
        bind:value={query}
        data-testid="palette-input"
        aria-label={t('palette.placeholder')}
        role="combobox"
        aria-expanded={true}
        aria-controls="cmd-palette-list"
        aria-activedescendant={filtered[activeIndex] ? `cmd-palette-${filtered[activeIndex]!.id}` : undefined}
      />
    </div>
    <ul id="cmd-palette-list" role="listbox" data-testid="palette-list" class="max-h-80 overflow-y-auto p-2">
      {#each filtered as action, i (action.id)}
        <li>
          <button
            type="button"
            tabindex="-1"
            id={`cmd-palette-${action.id}`}
            role="option"
            aria-selected={i === activeIndex}
            class="flex w-full items-center rounded-control px-3 py-2 text-left text-sm {i === activeIndex ? 'bg-accentsoft text-fg' : 'text-muted hover:bg-surface2'}"
            onmouseenter={() => (activeIndex = i)}
            onclick={() => onSelect(action.id)}
            data-testid={`palette-item-${action.id}`}
          >
            {action.label}
          </button>
        </li>
      {:else}
        <li class="px-3 py-4 text-center text-sm text-muted">{t('palette.noResults')}</li>
      {/each}
    </ul>
  </div>
</div>
