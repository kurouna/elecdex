import type { SteamBoard } from '@shared/steam/types'
import { render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubIntersectionObserver } from './support/dom.ts'
import { settle } from './support/settle.ts'

const { default: SteamWidget } = await import('../../src/renderer/widgets/steam/SteamWidget.svelte')
const { ui } = await import('../../src/renderer/stores/ui.svelte.ts')

/**
 * The STEAM pane's keyboard when called up by its shortcut (docs/steam.md §7.3): on the filter,
 * or on LOOK AGAIN when no Steam was found, placed again by every press - a second one while
 * still scanning too, which a flag once answered with nothing (found in review).
 */
let receive: (board: SteamBoard) => void = () => {}

beforeEach(() => {
  stubIntersectionObserver('none')
  vi.stubGlobal('elecdex', {
    steam: {
      subscribe: (handler: (board: SteamBoard) => void) => {
        receive = handler
        return () => {}
      },
      art: vi.fn(async () => null),
      launch: vi.fn(async () => ({ ok: true })),
      diagnostics: vi.fn(async () => null),
      lookAgain: vi.fn(async () => {}),
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const board = (state: SteamBoard['state']): SteamBoard =>
  ({
    rev: 1,
    state,
    games: [],
    libraries: 0,
    hidden: { tools: 0, installing: 0, broken: 0, tooBig: 0, duplicate: 0 },
  }) as SteamBoard

/** The shortcut, as layout/summon.ts calls it, and its answer a microtask late. */
async function summon(): Promise<void> {
  ui.summon('p', true)
  await settle()
  await Promise.resolve()
  await settle()
}

describe('SteamWidget called up', () => {
  it('places the keyboard again on every press while scanning, then on LOOK AGAIN once none is found', async () => {
    render(SteamWidget, { props: { paneId: 'p' } as never })
    await settle()
    const filter = screen.getByTestId('steam-filter')
    await summon()
    expect(document.activeElement).toBe(filter)
    filter.blur()
    await summon()
    expect(document.activeElement).toBe(filter)

    receive(board('missing'))
    await settle()
    expect(document.activeElement).toBe(screen.getByTestId('steam-look-again'))
  })
})
