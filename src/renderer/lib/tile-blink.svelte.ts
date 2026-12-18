/**
 * How long a started tile blinks: the launcher's, and the STEAM pane's. The launcher re-orders
 * its list by use only after it ends: re-ordering at once slid another app under the blink, so
 * the effect looked as if it belonged to the wrong tile.
 */
export const TILE_BLINK_MS = 600

export interface TileBlink {
  /** The id blinking now, or null. */
  readonly blinking: string | null
  /** Unmounted: a blink ended by that is not a launch seen through, and says nothing is done. */
  readonly gone: boolean
  /** Blinks `id` (ending any blink before), resolving when it ends. */
  blink(id: string): Promise<void>
  /** The pane goes: the blink in progress ends, and its waiters run at once. */
  dispose(): void
}

/**
 * The launch blink of a grid of tiles (docs/steam.md §7.2). Not the press blink every button has
 * (lib/blink.ts): a tile marks `data-press="off"` and blinks this one, held for the launch.
 */
export function tileBlink(ms = TILE_BLINK_MS): TileBlink {
  let blinking = $state<string | null>(null)
  let gone = false
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Ends the blink in progress; waiters for it run at once. */
  let endBlink: (() => void) | null = null

  return {
    get blinking() {
      return blinking
    },
    get gone() {
      return gone
    },
    blink(id) {
      endBlink?.()
      blinking = id
      return new Promise<void>((resolve) => {
        const end = (): void => {
          clearTimeout(timer)
          if (endBlink === end) endBlink = null
          blinking = null
          resolve()
        }
        endBlink = end
        timer = setTimeout(end, ms)
      })
    },
    dispose() {
      gone = true
      endBlink?.()
    },
  }
}
