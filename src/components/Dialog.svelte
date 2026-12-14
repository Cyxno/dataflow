<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import Button from './ui/Button.svelte';
  import ModalShell from './ui/ModalShell.svelte';

  interface Props {
    open: boolean;
    title: string;
    confirmLabel?: string;
    cancelLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
    children?: Snippet;
  }
  let { open, title, confirmLabel, cancelLabel, danger = false, onConfirm, onCancel, children }: Props = $props();
</script>

<!--
  Bevestigingsdialoog op ModalShell (Fase 1-adoptie, API ongewijzigd).
  Bewuste verbeteringen t.o.v. de oude standalone shell: initiële focus landt op de
  eerste control/Annuleren i.p.v. de X-knop, aria-labelledby i.p.v. duplicerende
  aria-label, max-h + scrollbare body, overlay-token i.p.v. bg-black/45.
-->
<ModalShell {open} {title} size="sm" onClose={onCancel}>
  <div class="text-muted">
    {@render children?.()}
  </div>
  {#snippet footer()}
    <Button variant="secondary" onclick={onCancel}>
      {cancelLabel ?? t('common.cancel')}
    </Button>
    <Button variant={danger ? 'danger' : 'primary'} onclick={onConfirm}>
      {confirmLabel ?? t('dialog.confirm')}
    </Button>
  {/snippet}
</ModalShell>
