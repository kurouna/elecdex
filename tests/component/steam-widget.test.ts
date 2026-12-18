import { defaultSettings } from '@shared/settings'
import type { SteamArt, SteamBoard, SteamGame } from '@shared/steam/types'
import { render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubIntersectionObserver } from './support/dom.ts'
import { paneProps } from './support/pane-props.ts'
import { settle } from './support/settle.ts'

// The page's sounds need an AudioContext, which jsdom lacks.
vi.mock('../../src/renderer/stores/sound.svelte.ts', () => ({ sfx: { play: vi.fn() } }))

const { default: SteamWidget } = await import('../../src/renderer/widgets/steam/SteamWidget.svelte')
const { ui } = await import('../../src/renderer/stores/ui.svelte.ts')
const { appearance } = await import('../../src/renderer/stores/appearance.svelte.ts')
const { toasts } = await import('../../src/renderer/stores/toasts.svelte.ts')

/**
 * The STEAM pane's keyboard when called up by its shortcut (docs/steam.md §7.3): on the filter,
 * or on LOOK AGAIN when no Steam was found, placed again by every press - a second one while
 * still scanning too, which a flag once answered with nothing (found in review).
 */
let receive: (board: SteamBoard) => void = () => {}
let pictures = new Map<string, SteamArt>()

beforeEach(() => {
  pictures = new Map()
  stubIntersectionObserver('visible')
  vi.stubGlobal('elecdex', {
    steam: {
      subscribe: (handler: (board: SteamBoard) => void) => {
        receive = handler
        return () => {}
      },
      art: vi.fn(async (id: string): Promise<SteamArt | null> => pictures.get(id) ?? null),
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

  it('leaves the name out under a logo, which draws the title, and keeps it under an icon standing in', async () => {
    appearance.settings = { ...defaultSettings(), steam: { root: '', look: 'logo' } }
    const PNG = 'data:image/png;base64,iVBORw0KGgo='
    pictures.set('10', { src: PNG, logo: true })
    pictures.set('20', { src: PNG, logo: false })
    render(SteamWidget, { props: paneProps({ paneId: 'p' }) })
    await settle()
    const game = (id: string, name: string): SteamGame => ({
      id,
      name,
      updating: false,
      lastPlayed: 0,
      sizeOnDisk: 0,
      library: '~',
      variant: 'native',
    })
    receive({ ...board('ok'), games: [game('10', 'Hollow Lantern'), game('20', 'Orbit Drift')] })
    await settle(10)
    const tile = (id: string) => document.querySelector(`[data-testid=steam-game][data-id="${id}"]`)
    expect(tile('10')?.querySelector('.name')).toBeNull()
    expect(tile('10')?.getAttribute('aria-label')).toBe('Hollow Lantern')
    expect(tile('20')?.querySelector('.name')?.textContent).toBe('Orbit Drift')
  })
})

const game = (id: string, name: string): SteamGame => ({
  id,
  name,
  updating: false,
  lastPlayed: 0,
  sizeOnDisk: 0,
  library: '~',
  variant: 'native',
})

type Launch = ReturnType<typeof vi.fn>
const steamMock = () =>
  (window.elecdex as unknown as { steam: { launch: Launch; diagnostics: Launch } }).steam
const tileOf = (id: string) =>
  document.querySelector(`[data-testid=steam-game][data-id="${id}"]`) as HTMLElement

describe('SteamWidget launching (review findings)', () => {
  it('toasts a failure that comes once the pane went behind a tab, where its status line is unseen', async () => {
    toasts.clear()
    let answer: (r: { ok: false; error: string }) => void = () => {}
    steamMock().launch.mockImplementationOnce(() => new Promise((r) => (answer = r)))
    const { rerender } = render(SteamWidget, {
      props: paneProps({ paneId: 'p', visible: true }),
    })
    await settle()
    receive({ ...board('ok'), games: [game('10', 'Hollow Lantern')] })
    await settle(10)
    tileOf('10').click()
    await settle()
    await rerender({ visible: false })
    answer({ ok: false, error: 'flatpak ended with 1' })
    await settle(10)
    expect(toasts.items.map((t) => t.body)).toContain('Hollow Lantern: flatpak ended with 1')
  })

  it("keeps a popup open while a failure answered after the press is said, an earlier game's too", async () => {
    let answer: (r: { ok: false; error: string }) => void = () => {}
    steamMock().launch.mockImplementation((id: string) =>
      id === '10' ? new Promise((r) => (answer = r)) : Promise.resolve({ ok: true }),
    )
    const ondone = vi.fn()
    render(SteamWidget, { props: paneProps({ paneId: 'p', ondone }) })
    await settle()
    receive({ ...board('ok'), games: [game('10', 'Hollow Lantern'), game('20', 'Orbit Drift')] })
    await settle(10)
    tileOf('10').click()
    await settle()
    tileOf('20').click()
    await settle()
    answer({ ok: false, error: 'not in the steam library' })
    await new Promise((r) => setTimeout(r, 750))
    await settle()
    expect(ondone).not.toHaveBeenCalled()
    // Orbit Drift's success, answered first, does not write over it either.
    expect(screen.getByTestId('steam-status').textContent).toBe(
      'Hollow Lantern: not in the steam library',
    )
  })

  it('toasts a failure still on the status line as a later blink closes the popup', async () => {
    toasts.clear()
    steamMock().launch.mockImplementation(async (id: string) =>
      id === '10' ? { ok: false, error: 'not in the steam library' } : { ok: true },
    )
    const ondone = vi.fn()
    render(SteamWidget, { props: paneProps({ paneId: 'p', ondone }) })
    await settle()
    receive({ ...board('ok'), games: [game('10', 'Hollow Lantern'), game('20', 'Orbit Drift')] })
    await settle(10)
    tileOf('10').click()
    await settle()
    tileOf('20').click()
    await new Promise((r) => setTimeout(r, 750))
    await settle()
    expect(ondone).toHaveBeenCalledOnce()
    expect(toasts.items.map((t) => t.body)).toContain('Hollow Lantern: not in the steam library')
  })

  it('says again what it found when a new board still finds no Steam', async () => {
    const diagnostics = steamMock().diagnostics
    render(SteamWidget, { props: paneProps({ paneId: 'p' }) })
    await settle()
    receive(board('missing'))
    await settle(10)
    const asked = diagnostics.mock.calls.length
    receive({ ...board('missing'), rev: 2 })
    await settle(10)
    expect(diagnostics.mock.calls.length).toBe(asked + 1)
  })
})
