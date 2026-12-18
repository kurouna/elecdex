import type { SteamArt, SteamLook } from '@shared/steam/types'
import { type LazyArt, lazyArt } from '../../lib/lazy-art.svelte.ts'

/**
 * The STEAM pane's pictures (docs/steam.md §6.3): one page-wide cache per look, so two panes, or
 * or a pane opened again, ask main once for each game, and switching the look keeps what the
 * other looks had. A picture found is kept for the page's life; "no picture" only until the next
 * board, Steam fetching pictures after the game is installed.
 */
const caches = new Map<SteamLook, LazyArt<SteamArt>>()

export function steamArt(look: SteamLook): LazyArt<SteamArt> {
  let cache = caches.get(look)
  if (cache === undefined) {
    cache = lazyArt<SteamArt>((id) => window.elecdex.steam.art(id, look))
    caches.set(look, cache)
  }
  return cache
}

let forgottenAt = -1

/**
 * Lets every "no picture" go when a new board has come: once a board, however many panes
 * receive it (main numbers each board it sends, the one sent again to a newly seen pane too).
 */
export function forgetMissing(rev: number): void {
  if (rev === forgottenAt) return
  forgottenAt = rev
  // A request still out (undefined) is doubted: a picture it brings is kept, a "no picture" asked
  // again, as it may be from before the board (lib/lazy-art.svelte.ts).
  for (const cache of caches.values()) cache.forget((_id, art) => art === null || art === undefined)
}
