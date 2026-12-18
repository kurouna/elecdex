import { render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settle } from './support/settle.ts'

const { lazyArt } = await import('../../src/renderer/lib/lazy-art.svelte.ts')
const { default: ArtGrid } = await import('./ArtGrid.svelte')

/**
 * The lazy pictures of a grid of tiles (lib/lazy-art.svelte.ts, docs/steam.md §6.3): asked once
 * per page as a tile comes into view, and asked again only when forgotten - "no picture" with a
 * STEAM board, Steam having perhaps fetched one since.
 */

const PNG = 'data:image/png;base64,iVBORw0KGgo='

/** Every element observed, in order; an observed element is reported in view at once. */
let observed: string[] = []

beforeEach(() => {
  observed = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly #callback: IntersectionObserverCallback
      constructor(callback: IntersectionObserverCallback) {
        this.#callback = callback
      }
      observe(target: Element): void {
        observed.push((target as HTMLElement).dataset.id ?? '?')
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

const icons = () => screen.queryAllByTestId('icon').length

describe('lazyArt', () => {
  it('asks once per id, and a tile drawn again takes the answer without asking', async () => {
    const fetch = vi.fn(async (id: string) => (id === 'a' ? PNG : null))
    const art = lazyArt(fetch)
    const first = render(ArtGrid, { props: { art, ids: ['a', 'b'] } })
    await settle()
    expect(icons()).toBe(1)
    first.unmount()
    render(ArtGrid, { props: { art, ids: ['a', 'b'] } })
    await settle()
    expect(icons()).toBe(1)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('forgets "no picture": a tile in view asks again and draws what came since', async () => {
    let has = false
    const fetch = vi.fn(async () => (has ? PNG : null))
    const art = lazyArt(fetch)
    render(ArtGrid, { props: { art, ids: ['a'] } })
    await settle()
    expect(icons()).toBe(0)
    has = true
    art.forget((_id, picture) => typeof picture !== 'string')
    await settle()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(icons()).toBe(1)
    // A picture is not forgotten by that.
    art.forget((_id, picture) => typeof picture !== 'string')
    await settle()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('takes a failed request as "no picture", so forgetting it asks again', async () => {
    let fails = true
    const fetch = vi.fn(async () => {
      if (fails) throw new Error('main went away')
      return PNG
    })
    const art = lazyArt(fetch)
    render(ArtGrid, { props: { art, ids: ['a'] } })
    await settle()
    expect(icons()).toBe(0)
    fails = false
    art.forget((_id, picture) => picture === null)
    await settle()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(icons()).toBe(1)
  })

  it('asks again for a failed request when its tile is drawn again', async () => {
    let fails = true
    const fetch = vi.fn(async () => {
      if (fails) throw new Error('main went away')
      return PNG
    })
    const art = lazyArt(fetch)
    const first = render(ArtGrid, { props: { art, ids: ['a'] } })
    await settle()
    first.unmount()
    fails = false
    render(ArtGrid, { props: { art, ids: ['a'] } })
    await settle()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(icons()).toBe(1)
  })

  it('asks again when a request out at the forgetting says "no picture", which may be the old one', async () => {
    const answers: ((data: string | null) => void)[] = []
    const fetch = vi.fn(() => new Promise<string | null>((resolve) => answers.push(resolve)))
    const art = lazyArt(fetch)
    render(ArtGrid, { props: { art, ids: ['a'] } })
    await settle()
    expect(answers).toHaveLength(1)
    art.forget(() => true)
    await settle()
    // Not asked twice while one is out.
    expect(answers).toHaveLength(1)
    answers[0]?.(null)
    await settle()
    expect(answers).toHaveLength(2)
    answers[1]?.(PNG)
    await settle()
    expect(icons()).toBe(1)
    expect(art.get('a')).toBe(PNG)
  })

  it('keeps a picture a request out at the forgetting brings, without asking again', async () => {
    const answers: ((data: string | null) => void)[] = []
    const fetch = vi.fn(() => new Promise<string | null>((resolve) => answers.push(resolve)))
    const art = lazyArt(fetch)
    render(ArtGrid, { props: { art, ids: ['a'] } })
    await settle()
    art.forget(() => true)
    answers[0]?.(PNG)
    await settle()
    expect(answers).toHaveLength(1)
    expect(art.get('a')).toBe(PNG)
  })

  it('lets a tile go with its element: one filtered out is not observed again by a forgetting', async () => {
    const art = lazyArt<string>(async () => null)
    const view = render(ArtGrid, { props: { art, ids: ['a', 'b'] } })
    await settle()
    await view.rerender({ art, ids: ['a'] })
    await settle()
    observed = []
    art.forget(() => true)
    await settle()
    expect(observed).toEqual(['a'])
  })
})
