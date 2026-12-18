import { untrack } from 'svelte'
import type { Attachment } from 'svelte/attachments'
import { SvelteMap } from 'svelte/reactivity'

/**
 * Pictures for a grid of tiles, asked of main one at a time as each tile comes into view (or
 * half a pane below it), and kept for the whole page: a pane popped up again, or moved (which
 * remounts it), draws its pictures at once instead of monograms that turn into pictures a
 * moment later. The launcher's icons and the STEAM pane's art are one each (docs/steam.md §7.2).
 *
 * A tile takes part through `{@attach art.tile(id)}` on its element, inside an element marked
 * `data-art-root` (the scrolling grid, which the observer measures against). Seen once and asked
 * for, a tile is no longer observed: the answer stays, so it is never asked for again.
 *
 * Nothing is capped. Dropping a picture to stay under a cap would leave its tile, no longer
 * observed, on its monogram for good (§6.3); a cap would first need tiles observed again.
 *
 * `forget` lets answers go so they are asked for again: the launcher's tests start a page
 * afresh with it, and the STEAM pane forgets "no picture" with each new board, Steam having
 * perhaps fetched one since. A request still out when its id is forgotten is not asked twice: a
 * picture it brings is kept, as nothing since can make it wrong, but a "no picture" may be from
 * before the forgetting, so it is not kept and the id's tiles ask again.
 */
export interface LazyArt<T = string> {
  /** The picture for an id (the launcher's: a data URL), or null for none or not yet known. */
  get(id: string): T | null
  /** The attachment for a tile showing `id`. */
  tile(id: string): Attachment<HTMLElement>
  /** Forgets the answers (or requests out) whose id and picture `filter` takes; tiles showing them ask again. */
  forget(filter: (id: string, art: T | null | undefined) => boolean): void
}

/** How far below the grid's edge a tile counts as in view: half a pane, so pictures arrive before the scroll does. */
const AHEAD = '0px 0px 50% 0px'

export function lazyArt<T = string>(fetch: (id: string) => Promise<T | null>): LazyArt<T> {
  const art = new SvelteMap<string, T | null>()
  /** The requests out, each by its own token: one dropped meanwhile no longer matches. */
  const asking = new Map<string, object>()
  /** Requests forgotten while out: their "no picture" is not taken. */
  const doubted = new WeakSet<object>()
  /**
   * Ids whose request failed: kept out of `art`, so a tile drawn again asks again (as the launcher
   * always did), and offered to `forget` as "no picture", so a forgetting asks again too.
   */
  const failed = new Set<string>()
  /** Every tile drawn now, with its id, so a forgotten id's tiles can be observed again. */
  const tiles = new Map<HTMLElement, string>()
  /** One observer per grid, gone with its last tile. */
  const observers = new Map<Element, { observer: IntersectionObserver; count: number }>()

  const request = (id: string): void => {
    if (art.has(id) || asking.has(id)) return
    const token = {}
    failed.delete(id)
    asking.set(id, token)
    fetch(id)
      .then((data) => {
        if (asking.get(id) !== token) return
        asking.delete(id)
        if (data === null && doubted.has(token)) askAgain(id)
        else art.set(id, data)
      })
      .catch(() => {
        if (asking.get(id) !== token) return
        asking.delete(id)
        failed.add(id)
      })
  }

  const observerOf = (root: Element): IntersectionObserver => {
    const held = observers.get(root)
    if (held !== undefined) {
      held.count += 1
      return held.observer
    }
    const observer = new IntersectionObserver(
      (seen) => {
        for (const item of seen) {
          if (!item.isIntersecting) continue
          const id = tiles.get(item.target as HTMLElement)
          if (id !== undefined) request(id)
          observer.unobserve(item.target)
        }
      },
      { root, rootMargin: AHEAD },
    )
    observers.set(root, { observer, count: 1 })
    return observer
  }

  const release = (root: Element): void => {
    const held = observers.get(root)
    if (held === undefined) return
    held.count -= 1
    if (held.count > 0) return
    held.observer.disconnect()
    observers.delete(root)
  }

  return {
    get: (id) => art.get(id) ?? null,
    // Untracked: the attachment runs in an effect, and reading the answers there (as the
    // observer, reporting at once, may) would tear the tile down and attach it again on each.
    tile: (id) => (element) => untrack(() => attach(element, id)),
    forget: (filter) => untrack(() => forget(filter)),
  }

  function attach(element: HTMLElement, id: string): (() => void) | undefined {
    const root = element.closest('[data-art-root]')
    if (root === null) {
      // Not in a grid: no scrolling to wait for.
      request(id)
      return
    }
    const observer = observerOf(root)
    tiles.set(element, id)
    observer.observe(element)
    return () => {
      tiles.delete(element)
      observer.unobserve(element)
      release(root)
    }
  }

  function forget(filter: (id: string, art: T | null | undefined) => boolean): void {
    for (const [id, token] of asking) if (filter(id, undefined)) doubted.add(token)
    const gone = new Set([
      ...[...art].filter(([id, data]) => filter(id, data)).map(([id]) => id),
      ...[...failed].filter((id) => filter(id, null)),
    ])
    if (gone.size === 0) return
    for (const id of gone) {
      art.delete(id)
      failed.delete(id)
    }
    for (const id of gone) askAgain(id)
  }

  /** Observed again, a tile of `id` in view is reported at once and asks anew. */
  function askAgain(id: string): void {
    for (const [element, shown] of tiles) if (shown === id) observeAgain(element)
  }

  function observeAgain(element: HTMLElement): void {
    const root = element.closest('[data-art-root]')
    if (root !== null) observers.get(root)?.observer.observe(element)
  }
}
