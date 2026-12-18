import type { SteamArt } from '@shared/steam/types'
import { render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LazyArt } from '../../src/renderer/lib/lazy-art.svelte.ts'
import { settle } from './support/settle.ts'

const { forgetMissing, steamArt } = await import('../../src/renderer/widgets/steam/art.ts')
const { default: ArtGrid } = await import('./ArtGrid.svelte')

/**
 * The STEAM pane's pictures in the page (widgets/steam/art.ts, docs/steam.md §6.3): one cache a
 * look for the whole page, and "no picture" let go once a board - not once a pane, two panes
 * receiving the same board.
 */
const PNG = 'data:image/png;base64,iVBORw0KGgo='
let pictures = new Map<string, string>()
const art = vi.fn(async (id: string, _look: string): Promise<SteamArt | null> => {
  const src = pictures.get(id)
  return src === undefined ? null : { src, logo: false }
})
/** The STEAM cache as the grid draws it: each picture by its data URL. */
const urls = (cache: LazyArt<SteamArt>): LazyArt<string> => ({
  get: (id) => cache.get(id)?.src ?? null,
  tile: (id) => cache.tile(id),
  forget: (filter) => cache.forget((id, answer) => filter(id, answer ? answer.src : answer)),
})

beforeEach(() => {
  pictures = new Map()
  art.mockClear()
  vi.stubGlobal('elecdex', { steam: { art } })
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly #callback: IntersectionObserverCallback
      constructor(callback: IntersectionObserverCallback) {
        this.#callback = callback
      }
      observe(target: Element): void {
        this.#callback(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as never,
        )
      }
      unobserve(): void {}
      disconnect(): void {}
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the STEAM pictures', () => {
  it('ask main for the look shown, and keep one cache a look', async () => {
    expect(steamArt('icon')).toBe(steamArt('icon'))
    expect(steamArt('icon')).not.toBe(steamArt('cover'))
    render(ArtGrid, { props: { art: urls(steamArt('cover')), ids: ['10'] } })
    await settle()
    expect(art).toHaveBeenCalledWith('10', 'cover')
  })

  it('let "no picture" go once a board, however many panes receive it', async () => {
    render(ArtGrid, { props: { art: urls(steamArt('logo')), ids: ['20'] } })
    await settle()
    expect(art).toHaveBeenCalledTimes(1)
    pictures.set('20', PNG)
    forgetMissing(7)
    forgetMissing(7)
    await settle()
    expect(art).toHaveBeenCalledTimes(2)
    expect(screen.getAllByTestId('icon')).toHaveLength(1)
    // A picture found is kept through the next board.
    forgetMissing(8)
    await settle()
    expect(art).toHaveBeenCalledTimes(2)
  })

  it('ask again when a request out at a board says "no picture": it may be from before it', async () => {
    const answers: ((data: SteamArt | null) => void)[] = []
    art.mockImplementation(() => new Promise<SteamArt | null>((resolve) => answers.push(resolve)))
    render(ArtGrid, { props: { art: urls(steamArt('icon')), ids: ['30'] } })
    await settle()
    expect(answers).toHaveLength(1)
    forgetMissing(9)
    await settle()
    expect(answers).toHaveLength(1)
    answers[0]?.(null)
    await settle()
    expect(answers).toHaveLength(2)
    answers[1]?.({ src: PNG, logo: false })
    await settle()
    expect(screen.getAllByTestId('icon')).toHaveLength(1)
  })
})
