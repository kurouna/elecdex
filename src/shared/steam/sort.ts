import type { SteamGame } from './types.js'

/**
 * The STEAM pane's order and filter (docs/steam.md §5.3). RECENT: last played first, the ones
 * never played after them by name. A–Z: by name, case aside, a leading "The " kept as Steam does.
 */
export type SteamSort = 'recent' | 'az'

const byName = (a: SteamGame, b: SteamGame) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)

export function sortGames(games: readonly SteamGame[], sort: SteamSort): SteamGame[] {
  const order =
    sort === 'az'
      ? byName
      : (a: SteamGame, b: SteamGame) => b.lastPlayed - a.lastPlayed || byName(a, b)
  return [...games].sort(order)
}

/** A name as compared by the filter: full-width folded to half-width, case aside. */
const folded = (text: string) => text.normalize('NFKC').toLowerCase()

export function filterGames(games: readonly SteamGame[], query: string): SteamGame[] {
  const q = folded(query.trim())
  if (q === '') return [...games]
  return games.filter((game) => folded(game.name).includes(q))
}

export const readSort = (value: unknown): SteamSort => (value === 'az' ? 'az' : 'recent')
