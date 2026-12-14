<script lang="ts">
  import type { Snippet } from 'svelte';

  export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

  interface Props {
    tone?: BadgeTone;
    class?: string;
    children?: Snippet;
  }

  let { tone = 'neutral', class: className = '', children }: Props = $props();

  const toneClasses: Record<BadgeTone, string> = {
    neutral: 'bg-surface2 text-fg',
    accent: 'bg-accentsoft text-fg',
    success: 'bg-successsoft text-success',
    warning: 'bg-warningsoft text-warning',
    danger: 'bg-dangersoft text-danger',
  };
</script>

<span
  class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium {toneClasses[tone]} {className}"
>
  {@render children?.()}
</span>
