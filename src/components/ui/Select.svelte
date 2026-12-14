<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLSelectAttributes } from 'svelte/elements';

  interface Props extends Omit<HTMLSelectAttributes, 'class' | 'children'> {
    class?: string;
    children?: Snippet;
  }

  let { value = $bindable(''), class: className = '', children, ...rest }: Props = $props();
</script>

<select
  bind:value
  class="w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg transition-colors hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50 {className}"
  {...rest}
>
  {@render children?.()}
</select>
