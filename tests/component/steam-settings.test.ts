import { defaultSettings } from '@shared/settings'
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubElecdex } from './support/elecdex.ts'
import { settle } from './support/settle.ts'

const { default: SteamSettings } = await import(
  '../../src/renderer/widgets/steam/SteamSettings.svelte'
)
const { appearance } = await import('../../src/renderer/stores/appearance.svelte.ts')

/**
 * The STEAM part of the settings dialog (docs/steam.md §4.4): the folder is main's to choose and
 * clear, and what main could not do is said here - a save refused included (found in review: a
 * refused save rejected the call, and the section said nothing).
 */

let pickRoot: ReturnType<typeof vi.fn>
let clearRoot: ReturnType<typeof vi.fn>

beforeEach(() => {
  appearance.settings = {
    ...defaultSettings(),
    steam: { root: '/home/ada/games/Steam', look: 'icon' },
  }
  pickRoot = vi.fn(async () => null)
  clearRoot = vi.fn(async () => null)
  stubElecdex({
    system: {
      info: async () => ({ version: '0.0.0', platform: 'linux', host: { home: '/home/ada' } }),
    },
    settings: { patch: async () => appearance.settings },
    steam: { pickRoot, clearRoot },
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const note = () => screen.getByTestId('settings-steam-note').textContent ?? ''

describe('the STEAM settings', () => {
  it('shows the folder with ~, and says what main refused of a choice', async () => {
    render(SteamSettings)
    await settle()
    expect(screen.getByTestId('settings-steam-root').textContent?.trim()).toBe('~/games/Steam')
    pickRoot.mockResolvedValueOnce({ problem: 'no Steam library here' })
    await fireEvent.click(screen.getByTestId('settings-steam-choose'))
    await settle()
    expect(note()).toContain('No Steam library there')
    pickRoot.mockResolvedValueOnce({ problem: 'cannot save it' })
    await fireEvent.click(screen.getByTestId('settings-steam-choose'))
    await settle()
    expect(note()).toContain('could not be saved')
    expect(note()).not.toContain('choose the folder')
  })

  it('says a clearing main could not save, and a call that failed outright', async () => {
    render(SteamSettings)
    await settle()
    clearRoot.mockResolvedValueOnce('cannot save it')
    await fireEvent.click(screen.getByTestId('settings-steam-clear'))
    await settle()
    expect(note()).toContain('could not be saved')
    clearRoot.mockResolvedValueOnce(null)
    await fireEvent.click(screen.getByTestId('settings-steam-clear'))
    await settle()
    expect(note()).toContain('looks here first')
    pickRoot.mockRejectedValueOnce(new Error('gone'))
    await fireEvent.click(screen.getByTestId('settings-steam-choose'))
    await settle()
    expect(note()).toContain('could not be saved')
  })

  it('opens one folder dialog for a double press', async () => {
    let answer: (value: null) => void = () => {}
    pickRoot.mockImplementation(() => new Promise<null>((resolve) => (answer = resolve)))
    render(SteamSettings)
    await settle()
    const choose = screen.getByTestId('settings-steam-choose')
    await fireEvent.click(choose)
    await fireEvent.click(choose)
    expect(pickRoot).toHaveBeenCalledTimes(1)
    answer(null)
    await settle()
  })

  it('shows the folder as it is when main cannot say where home is', async () => {
    stubElecdex({
      system: { info: async () => Promise.reject(new Error('main went away')) },
      settings: { patch: async () => appearance.settings },
      steam: { pickRoot, clearRoot },
    })
    render(SteamSettings)
    await settle()
    expect(screen.getByTestId('settings-steam-root').textContent?.trim()).toBe(
      '/home/ada/games/Steam',
    )
  })

  it('patches only a look it knows', async () => {
    const patch = vi.spyOn(appearance, 'patch')
    render(SteamSettings)
    await settle()
    const select = screen.getByTestId('settings-steam-look') as HTMLSelectElement
    select.add(new Option('poster', 'poster'))
    await fireEvent.change(select, { target: { value: 'poster' } })
    expect(patch).not.toHaveBeenCalled()
    await fireEvent.change(select, { target: { value: 'cover' } })
    expect(patch).toHaveBeenCalledWith({ steam: { look: 'cover' } })
  })
})
