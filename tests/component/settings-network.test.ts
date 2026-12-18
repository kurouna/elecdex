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
 * The internet echo's host in the settings (`network.pingHost`, issue #47): stored only when it
 * is an address the echo can go to; anything else is said, not stored, and the echo goes on to
 * the host kept.
 */

let patches: unknown[]

beforeEach(() => {
  stubMatchMedia()
  patches = []
  appearance.settings = {
    ...defaultSettings(),
    sound: { enabled: false, volume: 0 },
    motion: 'reduced',
    network: { pingHost: '1.1.1.1' },
  }
  stubElecdex({
    system: {
      platform: 'win32',
      info: async () => ({ version: '0.0.0', platform: 'linux', host: { home: '/home/ada' } }),
      openExternal: async () => {},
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
  ui.openSettings('general')
})

afterEach(() => {
  ui.settingsOpen = false
  cleanup()
  vi.unstubAllGlobals()
})

async function hostField(): Promise<HTMLInputElement> {
  render(SettingsDialog)
  await settle()
  return screen.getByTestId('settings-ping-host') as HTMLInputElement
}

async function type(input: HTMLInputElement, text: string): Promise<void> {
  input.value = text
  await fireEvent.change(input)
  await settle()
}

const note = () => screen.getByTestId('settings-ping-host-note')

describe('the echo host field', () => {
  it('shows the host the echo goes to', async () => {
    expect((await hostField()).value).toBe('1.1.1.1')
    expect(note().classList.contains('problem')).toBe(false)
  })

  it('stores an address typed, without the spaces around it', async () => {
    const input = await hostField()
    await type(input, ' 223.5.5.5 ')
    expect(patches).toEqual([{ network: { pingHost: '223.5.5.5' } }])
    expect(input.value).toBe('223.5.5.5')
  })

  it.each(['dns.alidns.com', '2400:3200::1', '1.1.1', '224.0.0.1'])(
    'says %j is not one it can echo, stores nothing, and leaves it to be put right',
    async (typed) => {
      const input = await hostField()
      await type(input, typed)
      expect(patches).toEqual([])
      expect(input.value).toBe(typed)
      expect(note().classList.contains('problem')).toBe(true)
      expect(note().textContent).toContain('1.1.1.1')
      // Put right, the note goes back to saying where the echo goes.
      await type(input, '119.29.29.29')
      expect(patches).toEqual([{ network: { pingHost: '119.29.29.29' } }])
      expect(note().classList.contains('problem')).toBe(false)
    },
  )

  it('goes back to 1.1.1.1 when emptied, or with its button', async () => {
    appearance.settings = { ...appearance.settings, network: { pingHost: '223.5.5.5' } }
    const input = await hostField()
    await type(input, '')
    expect(patches).toEqual([{ network: { pingHost: '1.1.1.1' } }])
    patches.length = 0
    const reset = screen.getByTestId('settings-ping-host-default') as HTMLButtonElement
    expect(reset.disabled).toBe(false)
    await fireEvent.click(reset)
    expect(patches).toEqual([{ network: { pingHost: '1.1.1.1' } }])
  })

  it('clears what was typed amiss with its button, though the host kept is the default', async () => {
    const input = await hostField()
    await type(input, 'dns.alidns.com')
    const reset = screen.getByTestId('settings-ping-host-default') as HTMLButtonElement
    expect(reset.disabled).toBe(false)
    await fireEvent.click(reset)
    await settle()
    expect(input.value).toBe('1.1.1.1')
    expect(note().classList.contains('problem')).toBe(false)
    expect(patches).toEqual([])
  })

  it('offers no way back while the host is the default', async () => {
    await hostField()
    const reset = screen.getByTestId('settings-ping-host-default') as HTMLButtonElement
    expect(reset.disabled).toBe(true)
  })
})

/**
 * What the dialog said about something typed or done goes when the dialog does: it stays mounted
 * while closed, so a note kept in its own state outlived the field it was about. Found in review:
 * a host typed amiss, closed and opened again, showed 1.1.1.1 in the field under a red note that
 * it was not usable.
 */
describe('what the dialog said, opened again', () => {
  async function reopen(): Promise<void> {
    ui.closeSettings()
    await settle()
    ui.openSettings('general')
    await settle()
  }

  it('no longer says a host typed amiss is refused', async () => {
    await type(await hostField(), 'dns.alidns.com')
    expect(note().classList.contains('problem')).toBe(true)
    await reopen()
    expect((screen.getByTestId('settings-ping-host') as HTMLInputElement).value).toBe('1.1.1.1')
    expect(note().classList.contains('problem')).toBe(false)
    expect((screen.getByTestId('settings-ping-host-default') as HTMLButtonElement).disabled).toBe(
      true,
    )
  })

  it('no longer says so once settings.json names a host by hand', async () => {
    await type(await hostField(), 'dns.alidns.com')
    appearance.settings = { ...appearance.settings, network: { pingHost: '223.5.5.5' } }
    await settle()
    expect((screen.getByTestId('settings-ping-host') as HTMLInputElement).value).toBe('223.5.5.5')
    expect(note().classList.contains('problem')).toBe(false)
  })

  it('no longer says the web panes were signed out', async () => {
    render(SettingsDialog)
    await settle()
    const clear = screen.getByTestId('settings-web-clear')
    await fireEvent.click(clear)
    await settle()
    await fireEvent.click(screen.getByTestId('settings-web-clear'))
    await settle()
    expect(screen.queryByTestId('settings-web-cleared')).not.toBeNull()
    await reopen()
    expect(screen.queryByTestId('settings-web-cleared')).toBeNull()
  })
})

// A label names the one field it holds: with a button inside it too, the button's word went into
// the field's name ("echo host default"), and a click on the label's words could reach the button.
describe('the rows with a field and buttons', () => {
  it.each([
    ['textbox', 'echo host', 'settings-ping-host'],
    ['textbox', 'start folder', 'settings-start-directory'],
    ['combobox', 'theme', 'settings-theme'],
  ] as const)('name the %s %j alone', async (role, name, testid) => {
    render(SettingsDialog)
    await settle()
    expect(screen.getByRole(role, { name })).toBe(screen.getByTestId(testid))
  })
})
