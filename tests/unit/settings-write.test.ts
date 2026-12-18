import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { CH } from '@shared/channels'
import type { Settings } from '@shared/settings'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Main's own change to settings (`SettingsHandle.write`, docs/steam.md §3.4): what the page may not
 * set - the STEAM pane's root - written past `applySettingsPatch`, checked against the schema, and
 * saved, sent and told as a page's change is.
 */
const { handles, ipcMain } = await vi.hoisted(async () =>
  (await import('./support/electron-ipc')).fakeIpcMain(),
)
const sent = vi.hoisted(() => [] as [string, unknown][])

let userData = ''

vi.mock('electron', () => ({
  app: { getPath: () => userData, getVersion: () => '0.0.0' },
  ipcMain,
  shell: { openPath: async () => '', showItemInFolder: () => {} },
}))

vi.mock('../../src/main/app-windows.js', () => ({
  appWindows: () => [
    {
      webContents: {
        isDestroyed: () => false,
        send: (channel: string, payload: unknown) => sent.push([channel, payload]),
      },
    },
  ],
}))

const { registerSettingsIpc } = await import('../../src/main/ipc/settings.js')

let running: { dispose: () => void } | null = null

beforeEach(() => {
  handles.clear()
  sent.length = 0
  userData = mkdtempSync(path.join(tmpdir(), 'elecdex-write-'))
})

afterEach(() => {
  running?.dispose()
  running = null
  rmSync(userData, { recursive: true, force: true })
})

describe('SettingsHandle.write', () => {
  it('writes the steam root, saves it, sends it to the windows and tells main', () => {
    const handle = registerSettingsIpc()
    running = handle
    const heard: Settings[] = []
    handle.onChange((settings) => heard.push(settings))
    const result = handle.write((now) => ({ ...now, steam: { ...now.steam, root: '/mnt/steam' } }))
    expect(result?.steam.root).toBe('/mnt/steam')
    expect(handle.current().steam.root).toBe('/mnt/steam')
    expect(JSON.parse(readFileSync(handle.file, 'utf8')).steam.root).toBe('/mnt/steam')
    expect(
      sent.some(
        ([channel, payload]) =>
          channel === CH.settings.changed && (payload as Settings).steam.root === '/mnt/steam',
      ),
    ).toBe(true)
    expect(heard.at(-1)?.steam.root).toBe('/mnt/steam')
  })

  it('refuses what the schema does not take, changing nothing', () => {
    const handle = registerSettingsIpc()
    running = handle
    expect(handle.write((now) => ({ ...now, sound: { enabled: true, volume: 7 } }))).toBeNull()
    expect(handle.current().sound.volume).toBe(0.5)
    expect(sent).toEqual([])
  })

  it('answers null when the disk refuses the file, and holds the settings as they were', () => {
    const handle = registerSettingsIpc()
    running = handle
    // A folder where the store writes its temporary file: the save throws.
    mkdirSync(`${handle.file}.${process.pid}.tmp`, { recursive: true })
    const heard: Settings[] = []
    handle.onChange((settings) => heard.push(settings))
    expect(
      handle.write((now) => ({ ...now, steam: { ...now.steam, root: '/mnt/steam' } })),
    ).toBeNull()
    expect(handle.current().steam.root).toBe('')
    expect(heard).toEqual([])
    expect(sent).toEqual([])
  })

  it('says saved when it was, though a module told of it fails, and tells the others', () => {
    const handle = registerSettingsIpc()
    running = handle
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const heard: string[] = []
    handle.onChange(() => {
      throw new Error('a module’s fault')
    })
    handle.onChange((settings) => heard.push(settings.steam.root))
    const result = handle.write((now) => ({ ...now, steam: { ...now.steam, root: '/mnt/steam' } }))
    expect(result?.steam.root).toBe('/mnt/steam')
    expect(heard).toEqual(['/mnt/steam'])
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })

  it('is the only way to the root: the page’s patch leaves it', () => {
    const handle = registerSettingsIpc()
    running = handle
    handle.write((now) => ({ ...now, steam: { ...now.steam, root: '/mnt/steam' } }))
    const patched = handles.get(CH.settings.patch)?.(
      {},
      { steam: { root: '/elsewhere', look: 'logo' } },
    ) as Settings
    expect(patched.steam).toEqual({ root: '/mnt/steam', look: 'logo' })
  })
})
