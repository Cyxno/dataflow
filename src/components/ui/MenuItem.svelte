<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  interface Props extends Omit<HTMLButtonAttributes, 'class' | 'children'> {
    class?: string;
    children?: Snippet;
    /** Rechts uitgelijnde meta-inhoud (bijv. een teller in faint). */
    trailing?: Snippet;
  }

  let { class: className = '', children, trailing, type = 'button', ...rest }: Props = $props();
</script>

<button
  {type}
  role="menuitem"
  class="flex w-full items-center justify-between gap-2 rounded-control px-3 py-2 text-left text-sm text-fg transition-colors hover:bg-surface2 disabled:cursor-not-allowed disabled:opacity-45 {className}"
  {...rest}
>
  <span class="min-w-0 truncate">{@render children?.()}</span>
  {#if trailing}
    <span class="shrink-0 text-xs text-faint">{@render trailing()}</span>
  {/if}
</button>
