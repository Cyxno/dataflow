<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    open: boolean;
    onClose: () => void;
    align?: 'left' | 'right';
    class?: string;
    children?: Snippet;
  }

  let { open, onClose, align = 'left', class: className = '', children }: Props = $props();
</script>

<!--
  Menu-patroon van Clean-up/SheetTabs: relatieve parent, vaste backdrop voor klik-buiten,
  paneel absoluut eronder. ESC wordt lokaal afgehandeld; bestaande globale ESC-ketens
  (Editor closeTopOverlay, App) blijven ongewijzigd werken (geen stopPropagation).
-->
{#if open}
  <div
    class="fixed inset-0 z-30"
    role="presentation"
    onclick={onClose}
    onkeydown={(e) => e.key === 'Escape' && onClose()}
  ></div>
  <div
    class="absolute top-full z-40 mt-1 w-56 rounded-modal border border-line bg-surface p-1.5 shadow-overlay animate-pop-in {align ===
    'right'
      ? 'right-0'
      : 'left-0'} {className}"
    role="menu"
  >
    {@render children?.()}
  </div>
{/if}
