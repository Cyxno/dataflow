<script lang="ts">
  import { X } from 'lucide-svelte';
  import type { Snippet } from 'svelte';
  import { t } from '../../lib/i18n.svelte';
  import IconButton from './IconButton.svelte';

  export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

  interface Props {
    open: boolean;
    title: string;
    onClose: () => void;
    size?: ModalSize;
    /** 'first' = eerste veld/control (nooit de sluitknop); 'panel' = focus op het paneel zelf. */
    initialFocus?: 'first' | 'panel';
    hideClose?: boolean;
    /** Escape apart afhandelen (bijv. lopende export annuleren i.p.v. sluiten). Default: onClose. */
    onEscape?: () => void;
    /** Stop Escape-propagation zodat geneste dialogen (Preview boven Group/Split) alleen de bovenste sluiten. */
    stopEscape?: boolean;
    footerClass?: string;
    testId?: string;
    headerExtra?: Snippet;
    footer?: Snippet;
    children?: Snippet;
  }

  let {
    open,
    title,
    onClose,
    size = 'md',
    initialFocus = 'first',
    hideClose = false,
    onEscape,
    stopEscape = false,
    footerClass = 'flex justify-end gap-2 px-5 py-4',
    testId,
    headerExtra,
    footer,
    children,
  }: Props = $props();

  const uid = $props.id();
  const titleId = `${uid}-title`;

  let dialogEl = $state<HTMLElement | null>(null);
  let prevFocus: HTMLElement | null = null;

  const sizeClasses: Record<ModalSize, string> = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-3xl',
    xl: 'max-w-5xl',
  };

  const focusableSelector =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  // Focus trap + restore (uit Dialog.svelte, Fase 0 bevinding §12: één keer hier, overal gebruiken).
  $effect(() => {
    if (!open) return;
    prevFocus = document.activeElement as HTMLElement | null;
    const focusables = dialogEl?.querySelectorAll<HTMLElement>(focusableSelector);
    if (initialFocus === 'panel') {
      dialogEl?.focus();
    } else {
      const preferred =
        dialogEl?.querySelector<HTMLElement>('[data-autofocus]') ??
        (focusables ? [...focusables].find((el) => !el.hasAttribute('data-close')) : undefined) ??
        focusables?.[0] ??
        dialogEl;
      preferred?.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !dialogEl) return;
      const items = [...dialogEl.querySelectorAll<HTMLElement>(focusableSelector)];
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      // Focus buiten de dialoog (bijv. gefocust element verwijderd bij statewissel):
      // terug naar binnen trekken i.p.v. weglaten naar de achtergrond (review H2/M3).
      if (!dialogEl.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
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
    class="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4"
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
    onkeydown={(e) => {
      if (e.key !== 'Escape') return;
      // Altijd stoppen (review H1): één ESC sluit exact één laag. Zonder stop
      // bereikt de event daarna Editor/App-windowhandlers, die — na het sluiten
      // van déze laag — óók nog de volgende laag zouden sluiten. De stopEscape-prop
      // blijft bestaan voor compatibiliteit maar is niet meer nodig om te zetten.
      e.stopPropagation();
      (onEscape ?? onClose)();
    }}
  >
    <div
      bind:this={dialogEl}
      class="flex max-h-[92vh] w-full flex-col rounded-modal border border-line bg-surface shadow-overlay animate-pop-in outline-none {sizeClasses[size]}"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabindex="-1"
      data-testid={testId}
    >
      <div class="flex items-center justify-between gap-2 px-5 pt-4 pb-1">
        <div class="flex min-w-0 items-center gap-2">
          {@render headerExtra?.()}
          <h2 id={titleId} class="truncate text-base font-semibold text-fg">{title}</h2>
        </div>
        {#if !hideClose}
          <IconButton label={t('common.close')} size="md" data-close onclick={onClose}>
            <X size={17} />
          </IconButton>
        {/if}
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto px-5 py-2 text-sm leading-relaxed">
        {@render children?.()}
      </div>
      {#if footer}
        <div class={footerClass}>
          {@render footer()}
        </div>
      {/if}
    </div>
  </div>
{/if}
