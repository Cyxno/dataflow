<script lang="ts">
  import { Copy, FileSpreadsheet, Pencil, Trash2, X } from 'lucide-svelte';
  import type { ExportTemplate } from '../lib/export-templates';
  import { formatCount } from '../lib/format';

  interface Props {
    open: boolean;
    templates: ExportTemplate[];
    onClose: () => void;
    onUse: (id: string) => void;
    onRename: (id: string, name: string) => void;
    onDuplicate: (id: string) => void;
    onDelete: (id: string) => void;
  }
  let { open, templates, onClose, onUse, onRename, onDuplicate, onDelete }: Props = $props();

  let editingId = $state<string | null>(null);
  let editName = $state('');

  function focusAndSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  function commitRename(id: string) {
    const name = editName.trim();
    editingId = null;
    if (name) onRename(id, name);
  }
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    role="presentation"
    onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}
  >
    <div class="flex max-h-[92vh] w-full max-w-lg flex-col rounded-xl border border-line bg-surface shadow-card animate-pop-in" role="dialog" aria-modal="true" aria-label="Export templates">
      <div class="flex shrink-0 items-center justify-between px-5 pt-4 pb-1">
        <h2 class="flex items-center gap-2 text-base font-semibold text-fg">
          <FileSpreadsheet size={17} class="text-accent" /> Export templates
        </h2>
        <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label="Close">
          <X size={17} />
        </button>
      </div>

      <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-3 text-sm">
        <p class="text-muted">
          Templates remember worksheet and column order, visibility, formats and styling — matched by column name
          when you apply them to other workbooks. Stored only in this browser.
        </p>
        {#if templates.length === 0}
          <p class="rounded-lg border border-dashed border-line px-4 py-6 text-center text-muted">
            No templates yet. In the export dialog, choose your settings and save them as a template.
          </p>
        {:else}
          {#each templates as t (t.id)}
            <div class="rounded-lg border border-line bg-surface2 px-3 py-2.5">
              <div class="flex items-center gap-1.5">
                {#if editingId === t.id}
                  <input
                    class="min-w-0 flex-1 rounded-md border border-accent bg-surface px-2 py-1 text-sm font-medium text-fg outline-none"
                    use:focusAndSelect
                    bind:value={editName}
                    onblur={() => commitRename(t.id)}
                    onkeydown={(e) => {
                      if (e.key === 'Enter') commitRename(t.id);
                      if (e.key === 'Escape') editingId = null;
                    }}
                    aria-label="Template name"
                  />
                {:else}
                  <button class="min-w-0 flex-1 truncate text-left font-medium text-fg hover:text-accent" onclick={() => { editingId = t.id; editName = t.name; }} title="Click to rename">
                    {t.name}
                  </button>
                {/if}
                <button
                  class="shrink-0 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-medium text-accentfg hover:opacity-90"
                  onclick={() => onUse(t.id)}
                  data-testid="template-use"
                >
                  Use in export
                </button>
                <button class="shrink-0 rounded-md p-1.5 text-faint hover:bg-surface3 hover:text-fg" onclick={() => onDuplicate(t.id)} aria-label={`Duplicate template ${t.name}`} title="Duplicate">
                  <Copy size={14} />
                </button>
                <button class="shrink-0 rounded-md p-1.5 text-faint hover:bg-dangersoft hover:text-danger" onclick={() => onDelete(t.id)} aria-label={`Delete template ${t.name}`} title="Delete">
                  <Trash2 size={14} />
                </button>
              </div>
              <p class="mt-1 text-xs leading-relaxed text-muted">
                {t.sheets.map((s) => `${s.sheetName} (${s.columns.filter((c) => c.visible).length} cols)`).join(' · ') || 'No worksheets'}
                · {t.rowMode === 'view' ? 'current view rows' : 'all rows'}
              </p>
            </div>
          {/each}
        {/if}
      </div>

      <div class="flex shrink-0 items-center justify-between border-t border-line px-5 py-3 text-xs text-muted">
        <span>{formatCount(templates.length)} template{templates.length === 1 ? '' : 's'} saved locally</span>
        <button class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:bg-surface2" onclick={onClose}>
          <Pencil size={13} /> Done
        </button>
      </div>
    </div>
  </div>
{/if}
