<script lang="ts">
import type { Snippet } from 'svelte'

/**
 * The scrolling grid of `AppTile`s (docs/steam.md §7.2): each child an `<li>` holding one tile.
 * It is the root a lazy picture's observer measures against (`data-art-root`). `portrait` tiles
 * (the STEAM pane's covers) are taller and a little wider.
 */
interface Props {
  aspect?: 'square' | 'portrait' | 'wide'
  testid?: string
  children: Snippet
}

const { aspect = 'square', testid, children }: Props = $props()
</script>

<ul class="grid" data-art-root data-aspect={aspect} data-testid={testid}>
  {@render children()}
</ul>

<style>
.grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(5.2rem, 1fr));
  grid-auto-rows: 4.8rem;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-y: auto;
  align-content: start;
  scrollbar-width: thin;
  scrollbar-color: var(--accent-dim) transparent;
}

.grid[data-aspect="portrait"] {
  grid-template-columns: repeat(auto-fill, minmax(5.6rem, 1fr));
  grid-auto-rows: 10.4rem;
}
</style>
