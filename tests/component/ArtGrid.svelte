<script lang="ts">
import type { LazyArt } from '../../src/renderer/lib/lazy-art.svelte.ts'
import AppGrid from '../../src/renderer/widgets/common/AppGrid.svelte'
import AppTile from '../../src/renderer/widgets/common/AppTile.svelte'

/** A grid of tiles with lazy pictures, as the launcher and the STEAM pane draw one (tests/component/lazy-art.test.ts). */
const { art, ids }: { art: LazyArt<string>; ids: string[] } = $props()
</script>

<AppGrid>
  {#each ids as id (id)}
    <li>
      <AppTile name={id} icon={art.get(id)} attach={art.tile(id)} iconTestid="icon" data-testid="tile" data-id={id} />
    </li>
  {/each}
</AppGrid>
