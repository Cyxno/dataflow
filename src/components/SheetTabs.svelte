<script lang="ts">
  import { tick } from 'svelte';
  import { ChevronDown, FileSpreadsheet, FileText, Files, Link2, Plus, SquarePen, Table2, X } from 'lucide-svelte';
  import { t } from '../lib/i18n.svelte';
  import Menu from './ui/Menu.svelte';
  import MenuItem from './ui/MenuItem.svelte';

  interface SheetTabInfo {
    id: string;
    name: string;
  }

  interface Props {
    sheets: SheetTabInfo[];
    activeId: string;
    onSelect: (id: string) => void;
    onRename: (id: string, name: string) => void;
    onDelete: (id: string) => void;
    onMove: (id: string, toIndex: number) => void;
    onAddBlank: () => void;
    onAddFromCsv: () => void;
    onAddFromExcel: () => void;
    onCombineCsv: () => void;
    onAddFromApi: () => void;
    /** Fase 2: gerenderd in de compacte App-header (editor-view) i.p.v. als eigen rij. */
    embedded?: boolean;
  }
  let { sheets, activeId, onSelect, onRename, onDelete, onMove, onAddBlank, onAddFromCsv, onAddFromExcel, onCombineCsv, onAddFromApi, embedded = false }: Props = $props();

  let renamingId = $state<string | null>(null);
  let renameValue = $state('');
  let dragId = $state<string | null>(null);
  let addOpen = $state(false);

  function focusAndSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  function commitRename(id: string) {
    const name = renameValue.trim();
    renamingId = null;
    if (name) onRename(id, name);
  }

  // Tabs-patroon (Fase 4): roving tabindex + pijltjes/Home/End wisselen van sheet en
  // verplaatsen de focus mee. Invoervelden (rename) behouden hun eigen toetsen.
  async function onTablistKeydown(e: KeyboardEvent) {
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return;
    // Alleen reageren als de focus op een tab zelf staat (niet op rename/delete/+).
    if (!(e.target instanceof HTMLElement) || !e.target.closest('[data-testid="sheet-tab"]')) return;
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const idx = sheets.findIndex((s) => s.id === activeId);
    if (idx < 0) return;
    e.preventDefault();
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? sheets.length - 1
          : (idx + (e.key === 'ArrowRight' ? 1 : -1) + sheets.length) % sheets.length;
    const target = sheets[next]!;
    if (target.id !== activeId) onSelect(target.id);
    await tick();
    document.querySelector<HTMLButtonElement>(`[data-testid="sheet-tab"][data-sheet-id="${CSS.escape(target.id)}"]`)?.focus();
  }

</script>

<!-- svelte-ignore a11y_interactive_supports_focus -- roving tabindex zit op de tabs zelf (APG-patroon), niet op de lijst -->
<div class="{embedded ? 'flex min-w-0 flex-1 items-end gap-1 overflow-x-auto px-1' : 'flex shrink-0 items-end gap-1 overflow-x-auto border-b border-line bg-surface px-2 pt-1.5'}" role="tablist" aria-label={t('tabs.worksheetLabel')} onkeydown={onTablistKeydown}>
  {#each sheets as sheet, i (sheet.id)}
    {@const active = sheet.id === activeId}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="group relative flex shrink-0 items-center gap-1 rounded-t-lg border border-b-0 px-3 py-1.5 text-sm {active
        ? 'border-line bg-surface2 font-semibold text-fg shadow-tabactive'
        : 'border-transparent text-muted hover:bg-surface2 hover:text-fg'}"
      draggable={renamingId !== sheet.id}
      ondragstart={() => (dragId = sheet.id)}
      ondragend={() => (dragId = null)}
      ondragover={(e) => e.preventDefault()}
      ondrop={(e) => {
        e.preventDefault();
        if (dragId && dragId !== sheet.id) onMove(dragId, i);
        dragId = null;
      }}
      title={t('tabs.title')}
    >
      {#if renamingId === sheet.id}
        <input
          class="w-36 rounded border border-accent bg-surface px-1.5 py-0.5 text-sm font-medium text-fg outline-none"
          use:focusAndSelect
          bind:value={renameValue}
          onblur={() => commitRename(sheet.id)}
          onkeydown={(e) => {
            if (e.key === 'Enter') commitRename(sheet.id);
            if (e.key === 'Escape') renamingId = null;
          }}
          aria-label={t('tabs.sheetNameLabel')}
          data-testid="sheet-rename-input"
        />
      {:else}
        <button
          role="tab"
          aria-selected={active}
          aria-controls="editor-sheet-panel"
          tabindex={active ? 0 : -1}
          class="flex max-w-44 items-center gap-1.5 truncate"
          onclick={() => onSelect(sheet.id)}
          ondblclick={() => {
            renamingId = sheet.id;
            renameValue = sheet.name;
          }}
          data-testid="sheet-tab"
          data-sheet-id={sheet.id}
        >
          <Table2 size={13} class="shrink-0 {active ? 'text-accent' : 'text-faint'}" />
          <span class="truncate">{sheet.name}</span>
        </button>
        <span class="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button
            class="rounded p-0.5 text-faint hover:bg-surface3 hover:text-fg"
            onclick={() => {
              renamingId = sheet.id;
              renameValue = sheet.name;
            }}
            aria-label={t('tabs.renameAria', { name: sheet.name })}
            title={t('tabs.rename')}
          >
            <SquarePen size={12} />
          </button>
          {#if sheets.length > 1}
            <button
              class="rounded p-0.5 text-faint hover:bg-dangersoft hover:text-danger"
              onclick={() => onDelete(sheet.id)}
              aria-label={t('tabs.deleteAria', { name: sheet.name })}
              title={t('tabs.deleteWorksheet')}
              data-testid="sheet-delete"
            >
              <X size={13} />
            </button>
          {/if}
        </span>
      {/if}
    </div>
  {/each}

  <div class="relative shrink-0 pb-1">
    <button
      class="inline-flex items-center gap-1 rounded-control px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-surface2 hover:text-fg"
      onclick={() => (addOpen = !addOpen)}
      data-testid="sheet-add"
      aria-haspopup="menu"
      aria-expanded={addOpen}
    >
      <Plus size={15} /> {t('tabs.addSheet')} <ChevronDown size={13} />
    </button>
    <Menu open={addOpen} onClose={() => (addOpen = false)}>
      <MenuItem onclick={() => { addOpen = false; onAddBlank(); }} data-testid="sheet-add-blank">
        <span class="inline-flex items-center gap-2"><SquarePen size={15} class="text-faint" /> {t('tabs.addBlank')}</span>
      </MenuItem>
      <MenuItem onclick={() => { addOpen = false; onAddFromCsv(); }} data-testid="sheet-add-csv">
        <span class="inline-flex items-center gap-2"><FileText size={15} class="text-faint" /> {t('tabs.addCsv')}</span>
      </MenuItem>
      <MenuItem onclick={() => { addOpen = false; onAddFromExcel(); }} data-testid="sheet-add-xlsx">
        <span class="inline-flex items-center gap-2"><FileSpreadsheet size={15} class="text-faint" /> {t('tabs.addExcel')}</span>
      </MenuItem>
      <MenuItem onclick={() => { addOpen = false; onAddFromApi(); }} data-testid="sheet-add-api">
        <span class="inline-flex items-center gap-2"><Link2 size={16} class="text-faint" /> {t('api.title')}</span>
      </MenuItem>
      <MenuItem onclick={() => { addOpen = false; onCombineCsv(); }} data-testid="sheet-combine-csv">
        <span class="inline-flex items-center gap-2"><Files size={15} class="text-faint" /> {t('tabs.combineCsv')}</span>
      </MenuItem>
    </Menu>
  </div>
  {#if !embedded}
    <span class="ml-auto hidden shrink-0 pb-1.5 text-[11px] text-faint lg:inline">{t('tabs.hint')}</span>
  {/if}
</div>

