<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';

  interface Props extends Omit<HTMLInputAttributes, 'class'> {
    class?: string;
  }

  let { value = $bindable(''), class: className = '', type = 'text', ...rest }: Props = $props();
</script>

<input
  {type}
  bind:value
  class="w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg transition-colors placeholder:text-faint hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50 {className}"
  {...rest}
/>
