<script lang="ts">
  import { X } from 'lucide-svelte';
  import { t } from '../lib/i18n.svelte';
  import type { Snippet } from 'svelte';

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

  let dialogEl = $state<HTMLElement | null>(null);
  let prevFocus: HTMLElement | null = null;

  // Focus trap + restoration (Fase 8 a11y): keep Tab inside the dialog
  // while open and return focus to the opener on close.
  $effect(() => {
    if (!open) return;
    prevFocus = document.activeElement as HTMLElement | null;
    const focusables = dialogEl?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    focusables?.[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !dialogEl) return;
      const items = [
        ...dialogEl.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ];
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      prevFocus?.focus?.();
    };
  });
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    role="presentation"
    onclick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
    onkeydown={(e) => e.key === 'Escape' && onCancel()}
  >
    <div
      bind:this={dialogEl}
      class="w-full max-w-md rounded-xl border border-line bg-surface shadow-card animate-pop-in"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div class="flex items-center justify-between px-5 pt-4 pb-1">
        <h2 class="text-base font-semibold text-fg">{title}</h2>
        <button class="rounded-md p-2 text-muted hover:bg-surface2 hover:text-fg" onclick={onCancel} aria-label={t('common.close')}>
          <X size={17} />
        </button>
      </div>
      <div class="px-5 py-2 text-sm leading-relaxed text-muted">
        {@render children?.()}
      </div>
      <div class="flex justify-end gap-2 px-5 py-4">
        <button
          class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-surface2"
          onclick={onCancel}
        >
          {cancelLabel ?? t('common.cancel')}
        </button>
        <button
          class="rounded-lg px-4 py-2 text-sm font-medium text-white {danger ? 'bg-danger' : 'bg-accent'} hover:opacity-90"
          onclick={onConfirm}
        >
          {confirmLabel ?? t('dialog.confirm')}
        </button>
      </div>
    </div>
  </div>
{/if}
