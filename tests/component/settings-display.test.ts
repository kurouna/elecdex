import type { DisplayList } from '@shared/display'
import { defaultSettings } from '@shared/settings'
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubMatchMedia } from './support/dom.ts'
import { stubElecdex } from './support/elecdex.ts'
import { settle } from './support/settle.ts'

vi.mock('../../src/renderer/stores/sound.svelte.ts', () => ({ sfx: { play: vi.fn() } }))
const { default: SettingsDialog } = await import('../../src/renderer/SettingsDialog.svelte')
const { appearance } = await import('../../src/renderer/stores/appearance.svelte.ts')
const { ui } = await import('../../src/renderer/stores/ui.svelte.ts')

/**
 * The display elecdex opens on (`window.display`, issue #48), chosen in the window section from
 * the displays main lists, counted from the left. It takes effect at the next launch, and the
 * dialog says so.
 */

const TWO: DisplayList = {
  placeable: true,
  displays: [
    {
      number: 1,
      label: 'Built-in Display',
      width: 2560,
      height: 1600,
      scale: 1.25,
      primary: false,
    },
    { number: 2, label: 'DELL U2720Q', width: 3840, height: 2160, scale: 1.5, primary: true },
  ],
}

let patches: unknown[]
let list: DisplayList
let asked: number

beforeEach(() => {
  stubMatchMedia()
  patches = []
  list = TWO
  asked = 0
  appearance.settings = {
    ...defaultSettings(),
    sound: { enabled: false, volume: 0 },
    motion: 'reduced',
  }
  stubElecdex({
    system: {
      platform: 'win32',
      info: async () => ({ version: '0.0.0', platform: 'linux', host: { home: '/home/ada' } }),
      openExternal: async () => {},
      displays: async () => {
        asked++
        return structuredClone(list)
      },
    },
    settings: {
      patch: async (change: unknown) => {
        patches.push(structuredClone(change))
        return appearance.settings
      },
      startDirectory: async () => null,
      openFile: async () => {},
    },
    web: { clearData: async () => {} },
    background: {
      suspendShortcut: async () => {},
      state: async () => null,
      onChange: () => () => {},
    },
    updates: { status: async () => null, onChange: () => () => {}, check: async () => null },
  })
  ui.openSettings('window')
})

afterEach(() => {
  ui.settingsOpen = false
  cleanup()
  vi.unstubAllGlobals()
})

async function choice(): Promise<HTMLSelectElement> {
  render(SettingsDialog)
  await settle()
  return screen.getByTestId('settings-display') as HTMLSelectElement
}

const options = (select: HTMLSelectElement) => [...select.options].map((o) => o.textContent?.trim())
const note = () => screen.getByTestId('settings-display-note')

describe('the display to open on', () => {
  it('lists the displays from the left, by name and pixels, after the primary display', async () => {
    const select = await choice()
    expect(options(select)).toEqual([
      'primary display',
      '1 · Built-in Display · 2560×1600',
      '2 · DELL U2720Q · 3840×2160 · primary',
    ])
    expect(select.value).toBe('')
  })

  it('is named by its label', async () => {
    await choice()
    expect(screen.getByLabelText('open on')).toBe(screen.getByTestId('settings-display'))
  })

  it('says it takes effect at the next launch', async () => {
    await choice()
    expect(note().textContent).toContain('next time elecdex starts')
  })

  it('stores the display chosen, and the primary display again', async () => {
    const select = await choice()
    select.value = '1'
    await fireEvent.change(select)
    select.value = ''
    await fireEvent.change(select)
    expect(patches).toEqual([{ window: { display: 1 } }, { window: { display: null } }])
  })

  it('shows the display settings.json names', async () => {
    appearance.settings = {
      ...appearance.settings,
      window: { ...appearance.settings.window, display: 2 },
    }
    expect((await choice()).value).toBe('2')
  })

  // The laptop shut and docked: the setting is kept, and the dialog says where it opens meanwhile.
  it('keeps a display that is not connected, and says it opens on the primary one until it is', async () => {
    appearance.settings = {
      ...appearance.settings,
      window: { ...appearance.settings.window, display: 3 },
    }
    const select = await choice()
    expect(select.value).toBe('3')
    expect(options(select)).toContain('3 · not connected')
    expect(note().textContent).toContain('not connected')
    expect(note().classList.contains('problem')).toBe(true)
  })

  it('asks main again each time the dialog opens: a display may have come or gone', async () => {
    await choice()
    expect(asked).toBe(1)
    ui.settingsOpen = false
    await settle()
    list = { ...TWO, displays: TWO.displays.slice(1).map((d) => ({ ...d, number: 1 })) }
    ui.openSettings('window')
    await settle()
    expect(asked).toBe(2)
    expect(options(screen.getByTestId('settings-display') as HTMLSelectElement)).toEqual([
      'primary display',
      '1 · DELL U2720Q · 3840×2160 · primary',
    ])
  })

  it('offers no choice where the desktop places every window itself', async () => {
    list = { placeable: false, displays: TWO.displays }
    render(SettingsDialog)
    await settle()
    expect(screen.queryByTestId('settings-display')).toBeNull()
    expect(note().textContent).toContain('Wayland')
  })
})
