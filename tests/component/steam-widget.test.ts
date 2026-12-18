import type { SteamBoard } from '@shared/steam/types'
import { render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubIntersectionObserver } from './support/dom.ts'
import { paneProps } from './support/pane-props.ts'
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

const board = (state: SteamBoard['state']): SteamBoard => ({
  rev: 1,
  state,
  games: [],
  libraries: 0,
  hidden: 0,
})

/** The shortcut, as layout/summon.ts calls it, and its answer a microtask late. */
async function summon(): Promise<void> {
  ui.summon('p', true)
  await settle()
  await Promise.resolve()
  await settle()
}

describe('SteamWidget called up', () => {
  it('places the keyboard again on every press while scanning, then on LOOK AGAIN once none is found', async () => {
    render(SteamWidget, { props: paneProps({ paneId: 'p' }) })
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

  it('says a failed LOOK AGAIN and offers it again, never leaving the promise to the page', async () => {
    const steam = (window.elecdex as unknown as { steam: { lookAgain: ReturnType<typeof vi.fn> } })
      .steam
    steam.lookAgain.mockRejectedValueOnce(new Error('main went away'))
    render(SteamWidget, { props: paneProps({ paneId: 'p' }) })
    await settle()
    receive(board('missing'))
    await settle()
    const again = screen.getByTestId('steam-look-again') as HTMLButtonElement
    again.click()
    await settle()
    expect(screen.getByTestId('steam-diagnostics').textContent).toContain('looking again failed')
    expect(again.disabled).toBe(false)
    again.click()
    await settle()
    expect(steam.lookAgain).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('steam-diagnostics').textContent).not.toContain(
      'looking again failed',
    )
  })
})
