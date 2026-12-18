<script lang="ts">
import type { SteamGame } from '@shared/steam/types'
import { type CardAnchor, type CardSize, cardTime } from '../../lib/hover-card.ts'
import CardRows from '../common/CardRows.svelte'
import HoverCard from '../common/HoverCard.svelte'
import { gameRows } from './steam-view.ts'

/**
 * A game's detail card (docs/steam.md §10.1), while the pointer rests on its tile or the keyboard
 * is on it: what the tile has no room for - its size, when it was last played, the library it is
 * in, which Steam has it, its appid. The name is on the tile, so it is not said again.
 */
interface Props {
  game: SteamGame
  anchor: CardAnchor
  bounds: CardSize
}

const { game, anchor, bounds }: Props = $props()
</script>

<HoverCard {anchor} {bounds} width="16rem" testid="steam-card">
  <CardRows rows={gameRows(game, cardTime)} />
</HoverCard>
