<script lang="ts">
  import { Copy, FileSpreadsheet, Pencil, Trash2, X } from 'lucide-svelte';
  import type { ExportTemplate } from '../lib/export-templates';
  import { formatCount } from '../lib/format';
  import { getLocaleTag, t } from '../lib/i18n.svelte';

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
    <div class="flex max-h-[92vh] w-full max-w-lg flex-col rounded-xl border border-line bg-surface shadow-card animate-pop-in" role="dialog" aria-modal="true" aria-label={t('templates.title')}>
      <div class="flex shrink-0 items-center justify-between px-5 pt-4 pb-1">
        <h2 class="flex items-center gap-2 text-base font-semibold text-fg">
          <FileSpreadsheet size={17} class="text-accent" /> {t('templates.title')}
        </h2>
        <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('common.close')}>
          <X size={17} />
        </button>
      </div>

      <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-3 text-sm">
        <p class="text-muted">
          {t('templates.intro')}
        </p>
        {#if templates.length === 0}
          <p class="rounded-lg border border-dashed border-line px-4 py-6 text-center text-muted">
            {t('templates.empty')}
          </p>
        {:else}
          {#each templates as tpl (tpl.id)}
            <div class="rounded-lg border border-line bg-surface2 px-3 py-2.5">
              <div class="flex items-center gap-1.5">
                {#if editingId === tpl.id}
                  <input
                    class="min-w-0 flex-1 rounded-md border border-accent bg-surface px-2 py-1 text-sm font-medium text-fg outline-none"
                    use:focusAndSelect
                    bind:value={editName}
                    onblur={() => commitRename(tpl.id)}
                    onkeydown={(e) => {
                      if (e.key === 'Enter') commitRename(tpl.id);
                      if (e.key === 'Escape') editingId = null;
                    }}
                    aria-label={t('templates.renameAria')}
                  />
                {:else}
                  <button class="min-w-0 flex-1 truncate text-left font-medium text-fg hover:text-accent" onclick={() => { editingId = tpl.id; editName = tpl.name; }} title={t('templates.renameClick')}>
                    {tpl.name}
                  </button>
                {/if}
                <button
                  class="shrink-0 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-medium text-accentfg hover:opacity-90"
                  onclick={() => onUse(tpl.id)}
                  data-testid="template-use"
                >
                  {t('templates.use')}
                </button>
                <button class="shrink-0 rounded-md p-1.5 text-faint hover:bg-surface3 hover:text-fg" onclick={() => onDuplicate(tpl.id)} aria-label={t('templates.duplicateAria', { name: tpl.name })} title={t('profiles.duplicateTitle')}>
                  <Copy size={14} />
                </button>
                <button class="shrink-0 rounded-md p-1.5 text-faint hover:bg-dangersoft hover:text-danger" onclick={() => onDelete(tpl.id)} aria-label={t('templates.deleteAria', { name: tpl.name })} title={t('profiles.deleteTitle')}>
                  <Trash2 size={14} />
                </button>
              </div>
              <p class="mt-1 text-xs leading-relaxed text-muted">
                {tpl.sheets.map((s) => `${s.sheetName} (${t('home.columns', { count: s.columns.filter((c) => c.visible).length })})`).join(' · ')}
                · {tpl.rowMode === 'view' ? t('templates.rowModeView') : t('templates.rowModeAll')}
              </p>
            </div>
          {/each}
        {/if}
      </div>

      <div class="flex shrink-0 items-center justify-between border-t border-line px-5 py-3 text-xs text-muted">
        <span>{t('templates.footerCount', { count: templates.length })}</span>
        <button class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:bg-surface2" onclick={onClose}>
          <Pencil size={13} /> {t('profiles.done')}
        </button>
      </div>
    </div>
  </div>
{/if}
