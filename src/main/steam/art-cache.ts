import type { SteamArt, SteamLook } from '@shared/steam/types'
import { type ArtPlace, findArt, readArt } from './art.js'
import { type SteamFs, statOrNull } from './fs.js'

/**
 * The pictures main holds while some page shows the pane (docs/steam.md §6.3): by look and appid,
 * each with its file's time and size, so a picture Steam rewrote is read again; "no picture" only
 * until the next board, Steam fetching pictures after a game is installed. At most MAX_ART_CACHE,
 * the oldest going first. Nothing is kept on disk.
 */

/** Pictures held at most. */
export const MAX_ART_CACHE = 1000

/** A picture held: none, or what the page gets with the file's time and size when it was read. */
export type HeldArt = null | { art: SteamArt; file: string; mtimeMs: number; size: number }

/**
 * A game's picture for a look as read, with its file's time and size; null for none. `language`
 * is the game's, for pictures Steam keeps by language.
 */
export async function readHeldArt(
  fs: SteamFs,
  place: ArtPlace,
  appid: number,
  look: SteamLook,
  language: string | null,
): Promise<HeldArt> {
  // Each picture found is read as it is found, and the first that can be shown is taken.
  const read: { data: string | null } = { data: null }
  const found = await findArt(fs, place, appid, look, language, async (candidate) => {
    read.data = await readArt(fs, candidate, look, place.ignoreCase)
    return read.data !== null
  })
  const data = read.data
  if (found === null || data === null) return null
  const stat = await statOrNull(fs, found.file)
  return stat === null
    ? null
    : {
        art: { src: data, logo: found.kind === 'logo' },
        file: found.file,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
      }
}

export class ArtCache {
  readonly #fs: SteamFs
  readonly #held = new Map<string, HeldArt>()
  /** Moves on with every forgetting: an answer read across one is from before it, and not kept. */
  #generation = 0

  constructor(fs: SteamFs) {
    this.#fs = fs
  }

  /**
   * The picture for `key`: the one held while its file is as it was read, else `read`'s, held
   * when `keep` still says so and nothing was forgotten meanwhile.
   */
  async get(
    key: string,
    read: () => Promise<HeldArt>,
    keep: () => boolean,
  ): Promise<SteamArt | null> {
    const generation = this.#generation
    const held = await this.#stillHeld(key)
    if (held !== undefined) return held?.art ?? null
    const answer = await read()
    if (keep() && generation === this.#generation) this.#hold(key, answer)
    return answer?.art ?? null
  }

  /** Lets every "no picture" go: a new board says to look again. */
  forgetMissing(): void {
    this.#generation += 1
    for (const [key, art] of this.#held) if (art === null) this.#held.delete(key)
  }

  /** Lets everything go: no page shows the pane, or the root changed. */
  clear(): void {
    this.#generation += 1
    this.#held.clear()
  }

  /** The picture held for a key while its file is as it was read; undefined to look again. */
  async #stillHeld(key: string): Promise<HeldArt | undefined> {
    const held = this.#held.get(key)
    if (held === undefined || held === null) return held
    const stat = await statOrNull(this.#fs, held.file)
    if (stat !== null && stat.mtimeMs === held.mtimeMs && stat.size === held.size) return held
    this.#held.delete(key)
    return undefined
  }

  #hold(key: string, art: HeldArt): void {
    this.#held.set(key, art)
    for (const old of this.#held.keys()) {
      if (this.#held.size <= MAX_ART_CACHE) break
      this.#held.delete(old)
    }
  }
}
