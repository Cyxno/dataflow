<script lang="ts">
  import { X } from 'lucide-svelte';
  import type { Snippet } from 'svelte';
  import { t } from '../../lib/i18n.svelte';
  import IconButton from './IconButton.svelte';

  interface Props {
    title?: string;
    onClose?: () => void;
    /** Paneelbreedte; Fase 2-inspector gebruikt `w-80`, recipes/transform vandaag `w-96`. */
    widthClass?: string;
    ariaLabel?: string;
    testId?: string;
    class?: string;
    bodyClass?: string;
    headerExtra?: Snippet;
    /** Vervangt de volledige headerrij (bijv. tabstrip van de inspector). */
    header?: Snippet;
    children?: Snippet;
  }

  let {
    title = '',
    onClose,
    widthClass = 'w-80',
    ariaLabel,
    testId,
    class: className = '',
    bodyClass = 'min-h-0 flex-1 overflow-y-auto',
    headerExtra,
    header,
    children,
  }: Props = $props();
</script>

<!--
  Rechterdrawer zonder backdrop/trap (pariteit met bestaande asides; ESC blijft eigendom
  van de parent, bijv. Editor closeTopOverlay). Fase 2 adopteert dit voor de tabbed inspector.
-->
<aside
  class="absolute top-0 right-0 z-40 flex h-full max-w-[92vw] flex-col border-l border-line bg-surface shadow-overlay {widthClass} {className}"
  aria-label={ariaLabel ?? title}
  data-testid={testId}
>
  {#if header}
    {@render header()}
  {:else}
    <div class="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
      <div class="flex min-w-0 items-center gap-2">
        {@render headerExtra?.()}
        <h2 class="truncate text-sm font-semibold text-fg">{title}</h2>
      </div>
      {#if onClose}
        <IconButton label={t('common.close')} onclick={onClose}>
          <X size={16} />
        </IconButton>
      {/if}
    </div>
  {/if}
  <div class={bodyClass}>
    {@render children?.()}
  </div>
</aside>
