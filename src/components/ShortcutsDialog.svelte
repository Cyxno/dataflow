<script lang="ts">
  import { Keyboard } from 'lucide-svelte';
  import { t } from '../lib/i18n.svelte';
  import type { TranslationKey } from '../lib/locales/en.js';
  import ModalShell from './ui/ModalShell.svelte';
  import Button from './ui/Button.svelte';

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
    { keys: `${mod} + K`, labelKey: 'shortcuts.palette' },
    { keys: 'Esc', labelKey: 'shortcuts.close' },
    { keys: '?', labelKey: 'shortcuts.help' },
  ];
</script>

<ModalShell {open} title={t('shortcuts.title')} {onClose} size="sm" testId="shortcuts-dialog">
  {#snippet headerExtra()}
    <Keyboard size={17} class="shrink-0 text-accent" />
  {/snippet}
  <table class="w-full text-sm">
    <tbody>
      {#each rows as row (row.keys + row.labelKey)}
        <tr class="border-b border-line last:border-b-0">
          <td class="py-2 pr-3 whitespace-nowrap">
            <kbd class="rounded-control border border-line bg-surface2 px-2 py-0.5 font-mono text-xs font-semibold text-fg">{row.keys}</kbd>
          </td>
          <td class="py-2 text-muted">{t(row.labelKey)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
  <p class="mt-3 text-xs text-muted">{t('shortcuts.note')}</p>
  {#snippet footer()}
    <Button variant="primary" onclick={onClose}>
      {t('common.close')}
    </Button>
  {/snippet}
</ModalShell>
