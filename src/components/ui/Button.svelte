<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerGhost';
  export type ButtonSize = 'sm' | 'md';

  interface Props extends Omit<HTMLButtonAttributes, 'class' | 'children'> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    class?: string;
    children?: Snippet;
  }

  let {
    variant = 'secondary',
    size = 'md',
    class: className = '',
    children,
    type = 'button',
    ...rest
  }: Props = $props();

  const variantClasses: Record<ButtonVariant, string> = {
    primary: 'bg-accent font-semibold text-accentfg hover:bg-accenthover active:bg-accentactive',
    secondary: 'border border-line bg-surface text-fg hover:bg-surface2',
    ghost: 'text-muted hover:bg-surface2 hover:text-fg',
    danger: 'bg-danger font-semibold text-dangerfg hover:opacity-90',
    dangerGhost: 'border border-danger/50 text-danger hover:bg-dangersoft',
  };

  const sizeClasses: Record<ButtonSize, string> = {
    sm: 'px-3 py-1.5 text-sm',
    md: 'px-4 py-2 text-sm',
  };
</script>

<button
  {type}
  class="inline-flex items-center justify-center gap-1.5 rounded-control font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 {variantClasses[variant]} {sizeClasses[size]} {className}"
  {...rest}
>
  {@render children?.()}
</button>
