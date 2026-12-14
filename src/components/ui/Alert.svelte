<script lang="ts">
  import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-svelte';
  import type { Snippet } from 'svelte';

  export type AlertKind = 'danger' | 'warning' | 'info' | 'success';

  interface Props {
    kind?: AlertKind;
    class?: string;
    children?: Snippet;
  }

  let { kind = 'info', class: className = '', children }: Props = $props();

  const icons = { danger: AlertCircle, warning: AlertTriangle, info: Info, success: CheckCircle2 };

  const kindClasses: Record<AlertKind, string> = {
    danger: 'border-danger/40 bg-dangersoft text-danger',
    warning: 'border-warning/40 bg-warningsoft text-fg',
    info: 'border-line bg-surface2 text-fg',
    success: 'border-success/40 bg-successsoft text-fg',
  };

  const iconClasses: Record<AlertKind, string> = {
    danger: 'text-danger',
    warning: 'text-warning',
    info: 'text-accent',
    success: 'text-success',
  };

  const Icon = $derived(icons[kind]);
</script>

<div
  role={kind === 'danger' ? 'alert' : 'status'}
  class="flex items-start gap-2 rounded-panel border px-3 py-2.5 text-sm {kindClasses[kind]} {className}"
>
  <Icon size={16} class="mt-0.5 shrink-0 {iconClasses[kind]}" />
  <div class="min-w-0">{@render children?.()}</div>
</div>
