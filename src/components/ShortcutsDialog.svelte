<script lang="ts">
  import { Keyboard, X } from 'lucide-svelte';
  import { t } from '../lib/i18n.svelte';
  import type { TranslationKey } from '../lib/locales/en.js';

  interface Props {
    open: boolean;
    onClose: () => void;
  }
  let { open, onClose }: Props = $props();

  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform ?? '');
  const mod = isMac ? '⌘' : 'Ctrl';

  const rows: { keys: string; labelKey: TranslationKey }[] = [
    { keys: `${mod} + Z`, labelKey: 'shortcuts.undo' },
    { keys: `${mod} + Shift + Z`, labelKey: 'shortcuts.redo' },
    { keys: `${mod} + Y`, labelKey: 'shortcuts.redo' },
    { keys: `${mod} + F`, labelKey: 'shortcuts.find' },
    { keys: `${mod} + S`, labelKey: 'shortcuts.export' },
    { keys: 'Esc', labelKey: 'shortcuts.close' },
    { keys: '?', labelKey: 'shortcuts.help' },
  ];
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    role="presentation"
    onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}
  >
    <div class="w-full max-w-md rounded-xl border border-line bg-surface shadow-card animate-pop-in" role="dialog" aria-modal="true" aria-label={t('shortcuts.title')} data-testid="shortcuts-dialog">
      <div class="flex items-center justify-between px-5 pt-4 pb-1">
        <h2 class="flex items-center gap-2 text-base font-semibold text-fg">
          <Keyboard size={17} class="text-accent" /> {t('shortcuts.title')}
        </h2>
        <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('common.close')}>
          <X size={17} />
        </button>
      </div>
      <div class="px-5 py-3">
        <table class="w-full text-sm">
          <tbody>
            {#each rows as row (row.keys + row.labelKey)}
              <tr class="border-b border-line last:border-b-0">
                <td class="py-2 pr-3 whitespace-nowrap">
                  <kbd class="rounded-md border border-line bg-surface2 px-2 py-0.5 font-mono text-xs font-semibold text-fg shadow-pop">{row.keys}</kbd>
                </td>
                <td class="py-2 text-muted">{t(row.labelKey)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        <p class="mt-3 text-xs text-muted">{t('shortcuts.note')}</p>
      </div>
      <div class="flex justify-end px-5 py-4">
        <button class="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg hover:opacity-90" onclick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </div>
  </div>
{/if}
