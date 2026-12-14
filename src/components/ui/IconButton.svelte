<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  export type IconButtonVariant = 'ghost' | 'bordered' | 'dangerGhost';
  export type IconButtonSize = 'sm' | 'md';

  interface Props extends Omit<HTMLButtonAttributes, 'class' | 'children' | 'aria-label'> {
    /** Toegankelijke naam — verplicht, zodat icoonknoppen nooit naamloos zijn. */
    label: string;
    variant?: IconButtonVariant;
    size?: IconButtonSize;
    class?: string;
    children?: Snippet;
  }

  let {
    label,
    variant = 'ghost',
    size = 'md',
    class: className = '',
    children,
    type = 'button',
    title,
    ...rest
  }: Props = $props();

  const variantClasses: Record<IconButtonVariant, string> = {
    ghost: 'text-muted hover:bg-surface2 hover:text-fg',
    bordered: 'border border-line bg-surface text-muted hover:bg-surface2 hover:text-fg',
    dangerGhost: 'text-faint hover:bg-dangersoft hover:text-danger',
  };

  const sizeClasses: Record<IconButtonSize, string> = {
    sm: 'p-1',
    md: 'p-1.5',
  };
</script>

<button
  {type}
  aria-label={label}
  title={title ?? label}
  class="inline-flex items-center justify-center rounded-control transition-colors disabled:cursor-not-allowed disabled:opacity-40 {variantClasses[variant]} {sizeClasses[size]} {className}"
  {...rest}
>
  {@render children?.()}
</button>
