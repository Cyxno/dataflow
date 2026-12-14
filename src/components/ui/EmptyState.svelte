<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    title: string;
    text?: string;
    icon?: Snippet;
    class?: string;
    /** Primaire actie onder de tekst (bijv. een Button). */
    children?: Snippet;
  }

  let { title, text, icon, class: className = '', children }: Props = $props();
</script>

<div
  class="flex flex-col items-center justify-center gap-1.5 rounded-panel border border-dashed border-line-strong bg-surface px-4 py-8 text-center {className}"
>
  {#if icon}
    <div class="mb-1 text-faint">{@render icon()}</div>
  {/if}
  <p class="text-sm font-medium text-fg">{title}</p>
  {#if text}
    <p class="max-w-sm text-sm leading-relaxed text-muted">{text}</p>
  {/if}
  {#if children}
    <div class="mt-2">{@render children()}</div>
  {/if}
</div>
