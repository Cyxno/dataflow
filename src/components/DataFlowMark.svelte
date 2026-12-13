<script lang="ts">
  /**
   * DataFlow brand mark: three source nodes on flowing strokes converge
   * into one hub node, then diverge to two output nodes — import and
   * connect many sources, transform in the middle, explore and export
   * ordered data. Drawn on a 48-unit grid with round caps at the same
   * stroke weight family as the app's Lucide glyphs. Colour comes from
   * `currentColor`; the tile is the caller's responsibility.
   */
  interface Props {
    size?: number;
    class?: string;
  }
  let { size = 24, class: className = '' }: Props = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 48 48"
  fill="none"
  class={className}
  aria-hidden="true"
  focusable="false"
>
  <g stroke="currentColor" stroke-width="3.2" stroke-linecap="round">
    <path d="M10.5 10C18.5 10 21 24 26 24" />
    <path d="M10.5 24h15.5" />
    <path d="M10.5 38C18.5 38 21 24 26 24" />
    <path d="M32.6 21.6C35.5 18 37.5 13.5 41 12.5" />
    <path d="M32.6 26.4C35.5 30 37.5 34.5 41 35.5" />
  </g>
  <g fill="currentColor">
    <circle cx="7" cy="10" r="3.4" />
    <circle cx="7" cy="24" r="3.4" />
    <circle cx="7" cy="38" r="3.4" />
    <circle cx="28.5" cy="24" r="4.8" />
    <circle cx="41" cy="12.5" r="3.4" />
    <circle cx="41" cy="35.5" r="3.4" />
  </g>
</svg>
