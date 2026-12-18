import { render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
const art = vi.fn(async (id: string, _look: string) => pictures.get(id) ?? null)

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
    render(ArtGrid, { props: { art: steamArt('cover'), ids: ['10'] } })
    await settle()
    expect(art).toHaveBeenCalledWith('10', 'cover')
  })

  it('let "no picture" go once a board, however many panes receive it', async () => {
    render(ArtGrid, { props: { art: steamArt('logo'), ids: ['20'] } })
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
    const answers: ((data: string | null) => void)[] = []
    art.mockImplementation(() => new Promise<string | null>((resolve) => answers.push(resolve)))
    render(ArtGrid, { props: { art: steamArt('icon'), ids: ['30'] } })
    await settle()
    expect(answers).toHaveLength(1)
    forgetMissing(9)
    await settle()
    expect(answers).toHaveLength(1)
    answers[0]?.(null)
    await settle()
    expect(answers).toHaveLength(2)
    answers[1]?.(PNG)
    await settle()
    expect(screen.getAllByTestId('icon')).toHaveLength(1)
  })
})
