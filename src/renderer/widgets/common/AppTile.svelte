<script lang="ts">
import type { Snippet } from 'svelte'
import type { Attachment } from 'svelte/attachments'
import type { HTMLButtonAttributes } from 'svelte/elements'
import AppIcon from './AppIcon.svelte'

/**
 * One tile of a grid of things to start: the launcher's apps, the STEAM pane's games
 * (docs/steam.md §7.2). A button with its picture (AppIcon), its name on up to two lines, and an
 * optional badge in its corner. Put it in an `AppGrid`, and give it the grid's lazy pictures
 * through `{@attach}` on the tile (`art.tile(id)`) via `attach`.
 *
 * It blinks its own way while what it started starts (lib/tile-blink.svelte.ts), so it takes no
 * part in the press blink every other button has (the press is turned off on it). `title`, `data-*`, the
 * click and the pointer's comings and goings are the caller's, passed through as they are.
 */
interface Props extends Omit<HTMLButtonAttributes, 'children'> {
  name: string
  icon: string | null
  shape?: 'mask' | 'flat'
  /** The picture's frame: `square` (an icon), `portrait` (a 2:3 cover) or `wide` (a logo). */
  aspect?: 'square' | 'portrait' | 'wide'
  /**
   * The name under the picture; left out when the picture is the title itself (a STEAM logo). The
   * button is named by it either way.
   */
  nameShown?: boolean
  /** Marked as the one Enter starts. */
  first?: boolean
  blinking?: boolean
  pinned?: boolean
  iconTestid?: string | undefined
  badge?: Snippet | undefined
  attach?: Attachment<HTMLElement>
}

const {
  name,
  icon,
  shape = 'mask',
  aspect = 'square',
  nameShown = true,
  first = false,
  blinking = false,
  pinned = false,
  iconTestid,
  badge,
  attach,
  ...rest
}: Props = $props()

const tiled: Attachment<HTMLElement> = (element) => attach?.(element)
</script>

<button
  data-press="off"
  type="button"
  {...rest}
  class="tile"
  aria-label={nameShown ? undefined : name}
  class:first
  class:blinking
  class:nameless={!nameShown}
  data-app-tile
  data-aspect={aspect}
  data-pinned={pinned ? '' : undefined}
  {@attach tiled}
>
  {#if badge}<span class="badge">{@render badge()}</span>{/if}
  <span class="icon">
    <AppIcon src={icon} {name} {shape} testid={iconTestid} />
  </span>
  {#if nameShown}<span class="name">{name}</span>{/if}
</button>

<style>
.tile {
  position: relative;
  /* The badge's z-index stays inside its tile, under anything later laid over the grid. */
  isolation: isolate;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  width: 100%;
  height: 100%;
  padding: var(--space-1);
  border: 1px solid transparent;
  background: transparent;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}

.tile:hover,
.tile:focus-visible,
.tile.first {
  border-color: var(--panel-border);
  background: var(--accent-faint);
  outline: none;
}

/* The filesystem pane's click feedback: a quick blink of the accent, held
   for the length of the launch so the eye can follow it. */
.tile:active,
.tile.blinking {
  animation: tile-blink 100ms linear infinite;
}

@keyframes tile-blink {
  50% {
    background: var(--accent);
    color: var(--text-inverse);
  }
}

.icon {
  display: grid;
  /* One cell the box's own size: an auto row would grow to the picture's height, and a picture
     not of the box's shape (a logo nearly square in a wide box) spilled out of the tile. */
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  place-items: center;
  width: 2rem;
  height: 2rem;
  flex: none;
}

.tile[data-aspect="portrait"] .icon {
  width: 4.8rem;
  height: 7.2rem;
}

.tile[data-aspect="wide"] .icon {
  width: 4.4rem;
  height: 2rem;
}

/* A logo with no name under it (it is the title) takes the name's room too. */
.tile.nameless[data-aspect="wide"] .icon {
  height: 3.6rem;
}

.badge {
  position: absolute;
  /* Over the icon: its picture (a mask, isolated) is drawn in a layer of its own after the
     badge, and in a narrow tile, or under a name of two lines, the two meet. */
  z-index: 1;
  top: 0.15rem;
  right: 0.2rem;
  font-family: var(--font-ui);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide);
  text-transform: uppercase;
  color: var(--warn);
}

.name {
  max-width: 100%;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  text-align: center;
  font-family: var(--font-ui);
  font-size: var(--step--1);
  line-height: 1.15;
  word-break: break-word;
}
</style>
