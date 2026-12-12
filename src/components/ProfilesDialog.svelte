<script lang="ts">
  import { Copy, Play, SlidersHorizontal, Trash2, X } from 'lucide-svelte';
  import { t } from '../lib/i18n.svelte';
  import { describeTransform } from '../lib/transform';
  import type { CleaningProfile } from '../lib/profiles';

  interface Props {
    open: boolean;
    profiles: CleaningProfile[];
    onClose: () => void;
    onApply: (profile: CleaningProfile) => void;
    onDelete: (id: string) => void;
    onRename: (id: string, name: string) => void;
    onDuplicate: (id: string) => void;
    onOpenBuilder: () => void;
  }
  let { open, profiles, onClose, onApply, onDelete, onRename, onDuplicate, onOpenBuilder }: Props = $props();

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
    <div class="flex max-h-[92vh] w-full max-w-lg flex-col rounded-xl border border-line bg-surface shadow-card animate-pop-in" role="dialog" aria-modal="true" aria-label={t('profiles.title')}>
      <div class="flex shrink-0 items-center justify-between px-5 pt-4 pb-1">
        <h2 class="text-base font-semibold text-fg">{t('profiles.title')}</h2>
        <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('common.close')}>
          <X size={17} />
        </button>
      </div>

      <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-3 text-sm">
        <p class="text-muted">
          {t('profiles.intro')}
        </p>

        {#if profiles.length > 0}
          <div class="space-y-1.5">
            {#each profiles as p (p.id)}
              <div class="rounded-lg border border-line bg-surface2 px-3 py-2.5">
                <div class="flex items-center gap-2">
                  {#if editingId === p.id}
                    <input
                      class="min-w-0 flex-1 rounded-md border border-accent bg-surface px-2 py-1 text-sm font-medium text-fg outline-none"
                      use:focusAndSelect
                      bind:value={editName}
                      onblur={() => commitRename(p.id)}
                      onkeydown={(e) => {
                        if (e.key === 'Enter') commitRename(p.id);
                        if (e.key === 'Escape') editingId = null;
                      }}
                      aria-label={t('profiles.renameAria')}
                    />
                  {:else}
                    <button
                      class="min-w-0 flex-1 truncate text-left font-medium text-fg hover:text-accent"
                      onclick={() => { editingId = p.id; editName = p.name; }}
                      title={t('panel.renameClick')}
                    >
                      {p.name}
                    </button>
                  {/if}
                  <button
                    class="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-medium text-accentfg hover:opacity-90"
                    onclick={() => onApply(p)}
                  >
                    <Play size={12} /> {t('profiles.applyBtn')}
                  </button>
                  <button class="shrink-0 rounded-md p-1.5 text-faint hover:bg-surface3 hover:text-fg" onclick={() => onDuplicate(p.id)} aria-label={t('panel.duplicateAria', { name: p.name })} title={t('profiles.duplicateTitle')}>
                    <Copy size={14} />
                  </button>
                  <button class="shrink-0 rounded-md p-1.5 text-faint hover:bg-dangersoft hover:text-danger" onclick={() => onDelete(p.id)} aria-label={t('panel.deleteAria', { name: p.name })} title={t('profiles.deleteTitle')}>
                    <Trash2 size={14} />
                  </button>
                </div>
                <p class="mt-1 text-xs leading-relaxed text-muted">
                  {p.steps.map((s) => describeTransform(s)).join(' → ')}
                </p>
              </div>
            {/each}
          </div>
        {:else}
          <p class="rounded-lg border border-dashed border-line px-4 py-6 text-center text-muted">
            {t('profiles.empty')}
          </p>
        {/if}
      </div>

      <div class="flex shrink-0 items-center justify-between border-t border-line px-5 py-4">
        <span class="text-xs text-muted">{t('profiles.localNote')}</span>
        <button
          class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg hover:opacity-90"
          onclick={onOpenBuilder}
          data-testid="profiles-open-builder"
        >
          <SlidersHorizontal size={15} /> {t('profiles.openBuilder')}
        </button>
      </div>
    </div>
  </div>
{/if}
