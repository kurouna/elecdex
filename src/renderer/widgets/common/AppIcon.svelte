<script lang="ts">
/**
 * A tile's picture drawn in the theme's accent, as the launcher's icons are (decisions.md, the
 * launcher's icon colour; docs/steam.md §7): the picture's grayscale shading multiplied over the
 * accent, so each stays recognisable while the grid reads as one HUD. The original colours come
 * back on hover and focus, and always in a theme with iconTint off (`data-icons="color"`); over a
 * near-black accent the shading is screened instead (`"ink"`). Without a picture, a monogram.
 *
 * `shape`:
 * - `mask` (the launcher's): the picture's own alpha cuts the accent, for pictures with
 *   transparency;
 * - `flat`: no mask, for an opaque JPEG, which as a mask would be a full rectangle of accent.
 *
 * The tile's states (hover, focus, the blink) belong to an ancestor outside this component, so
 * the rules name it through `:global([data-app-tile]…)`: scoped, Svelte would drop them as unused.
 */
interface Props {
  src: string | null
  name: string
  shape?: 'mask' | 'flat'
  testid?: string | undefined
}

const { src, name, shape = 'mask', testid }: Props = $props()

const initial = $derived(
  name
    .replace(/[^\p{L}\p{N}]/gu, '')
    .slice(0, 2)
    .toUpperCase(),
)
</script>

{#if src}
  <span class="glyph" class:flat={shape === 'flat'} style:--icon={`url("${src}")`} data-testid={testid} data-shape={shape}>
    <img src={src} alt="" />
  </span>
{:else}
  <span class="monogram">{initial}</span>
{/if}

<style>
/* Tinted: the picture's silhouette cut from the accent, shaded by the picture itself. */
.glyph {
  display: block;
  width: 100%;
  height: 100%;
  background: var(--accent);
  mask: var(--icon) center / contain no-repeat;
  isolation: isolate;
}

.glyph.flat {
  mask: none;
}

.glyph img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  /* Lifted so dark outlines become a dim accent rather than vanishing into black. */
  filter: grayscale(1) brightness(1.45) contrast(1.15);
  mix-blend-mode: multiply;
}

.glyph.flat img {
  object-fit: cover;
}

/* Over a near-black accent a multiplied icon is a black shape: screened, it keeps its
   shading in greys, black taking the ink (`iconLook`, shared/theme.ts). Before the
   hover rules, which have the same weight and must win. */
:global(:root[data-icons="ink"]) .glyph img {
  filter: grayscale(1);
  mix-blend-mode: screen;
}

:global([data-app-tile]:hover) .glyph,
:global([data-app-tile]:focus-visible) .glyph {
  background: transparent;
}

:global([data-app-tile]:hover) .glyph img,
:global([data-app-tile]:focus-visible) .glyph img {
  filter: none;
  mix-blend-mode: normal;
}

/* The tinted icon would vanish into the accent; it blinks to the inverse colour with the tile. */
:global([data-app-tile]:active) .glyph,
:global([data-app-tile].blinking) .glyph {
  animation: glyph-blink 100ms linear infinite;
}

@keyframes glyph-blink {
  50% {
    background: var(--text-inverse);
  }
}

/* A theme for everyday work shows icons in their own colours, as the Start Menu does. */
:global(:root[data-icons="color"]) .glyph {
  background: transparent;
  mask: none;
  animation: none;
}

:global(:root[data-icons="color"]) .glyph img {
  filter: none;
  mix-blend-mode: normal;
}

.monogram {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border: 1px solid var(--panel-border);
  font-family: var(--font-display);
  font-size: var(--step--1);
  color: var(--text-muted);
}

:global([data-app-tile][data-pinned]) .monogram {
  border-color: var(--accent);
  color: var(--accent-strong);
}
</style>
