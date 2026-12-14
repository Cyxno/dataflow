<script lang="ts">
  import { Check, Copy, FileSpreadsheet, Trash2 } from 'lucide-svelte';
  import ModalShell from './ui/ModalShell.svelte';
  import Button from './ui/Button.svelte';
  import EmptyState from './ui/EmptyState.svelte';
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

<ModalShell
  {open}
  title={t('templates.title')}
  {onClose}
  footerClass="flex items-center justify-between border-t border-line px-5 py-3"
>
  {#snippet headerExtra()}
    <FileSpreadsheet size={17} class="shrink-0 text-accent" />
  {/snippet}
  <div class="space-y-3 py-1 text-sm">
    <p class="text-muted">
      {t('templates.intro')}
    </p>
    {#if templates.length === 0}
      <EmptyState title={t('templates.empty')} />
    {:else}
          {#each templates as tpl (tpl.id)}
            <div class="rounded-control border border-line bg-surface2 px-3 py-2.5">
              <div class="flex items-center gap-1.5">
                {#if editingId === tpl.id}
                  <input
                    class="min-w-0 flex-1 rounded-control border border-accent bg-surface px-2 py-1 text-sm font-medium text-fg outline-none"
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
                  class="shrink-0 rounded-control bg-accent px-2.5 py-1.5 text-xs font-medium text-accentfg hover:opacity-90"
                  onclick={() => onUse(tpl.id)}
                  data-testid="template-use"
                >
                  {t('templates.use')}
                </button>
                <button class="shrink-0 rounded-control p-1.5 text-faint hover:bg-surface3 hover:text-fg" onclick={() => onDuplicate(tpl.id)} aria-label={t('templates.duplicateAria', { name: tpl.name })} title={t('profiles.duplicateTitle')}>
                  <Copy size={14} />
                </button>
                <button class="shrink-0 rounded-control p-1.5 text-faint hover:bg-dangersoft hover:text-danger" onclick={() => onDelete(tpl.id)} aria-label={t('templates.deleteAria', { name: tpl.name })} title={t('profiles.deleteTitle')}>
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
  {#snippet footer()}
    <span class="text-xs text-muted">{t('templates.footerCount', { count: templates.length })}</span>
    <Button variant="secondary" size="sm" onclick={onClose}>
      <Check size={13} /> {t('profiles.done')}
    </Button>
  {/snippet}
</ModalShell>
