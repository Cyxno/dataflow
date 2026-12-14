<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    /** Zichtbaar label; of geef `forId` mee om dit `<label for>` te koppelen aan een input-id. */
    label?: string;
    forId?: string;
    hint?: string;
    error?: string;
    class?: string;
    children?: Snippet;
  }

  let { label, forId, hint, error, class: className = '', children }: Props = $props();
</script>

<div class={className}>
  {#if label}
    <label class="mb-1 block text-sm font-medium text-fg" for={forId}>{label}</label>
  {/if}
  {@render children?.()}
  {#if error}
    <p class="mt-1 text-xs text-danger">{error}</p>
  {:else if hint}
    <p class="mt-1 text-xs text-muted">{hint}</p>
  {/if}
</div>
