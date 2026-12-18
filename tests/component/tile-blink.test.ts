import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { tileBlink } = await import('../../src/renderer/lib/tile-blink.svelte.ts')

/**
 * The launch blink of a grid of tiles (lib/tile-blink.svelte.ts): it says whether it was seen
 * through, so a popped-up pane goes only after the blink of what was started last. Cut short by
 * another tile's, it once closed the popup at the second press (found in review).
 */
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('tileBlink', () => {
  it('resolves true once it has run its time', async () => {
    const blinker = tileBlink(600)
    const done = blinker.blink('a')
    expect(blinker.blinking).toBe('a')
    vi.advanceTimersByTime(600)
    expect(await done).toBe(true)
    expect(blinker.blinking).toBeNull()
  })

  it('resolves false when another blink cuts it short, which then runs its own time', async () => {
    const blinker = tileBlink(600)
    const first = blinker.blink('a')
    vi.advanceTimersByTime(300)
    const second = blinker.blink('b')
    expect(await first).toBe(false)
    expect(blinker.blinking).toBe('b')
    vi.advanceTimersByTime(599)
    expect(blinker.blinking).toBe('b')
    vi.advanceTimersByTime(1)
    expect(await second).toBe(true)
  })

  it('resolves false when the pane goes', async () => {
    const blinker = tileBlink(600)
    const done = blinker.blink('a')
    blinker.dispose()
    expect(await done).toBe(false)
    expect(blinker.gone).toBe(true)
  })
})
