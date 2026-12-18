import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { linuxPlatform } from '../../src/main/steam/platform/linux.js'
import type { SteamPlatform } from '../../src/main/steam/platform/types.js'
import { SteamService, WATCH_DEBOUNCE_MS } from '../../src/main/steam/service.js'
import type { SteamBoard } from '../../src/shared/steam/types.js'
import { acf, at, jpegOf, libraryFolders, MemoryFs, steamRoot } from './steam-helpers.js'

/**
 * The STEAM pane's main side (docs/steam.md §5.4, §6.3): read only while subscribed, the board
 * sent when what a tile shows changes, each send numbered, only the library that changed read
 * again, and pictures held only until the next board says "look again".
 */
function harness(roots: string[] = [at('steam')]) {
  const fs = new MemoryFs()
  let root = ''
  const boards: SteamBoard[] = []
  const watches = new Map<string, { change: () => void; error: () => void; closed: boolean }>()
  let now = 0
  const timers: { at: number; fn: () => void }[] = []
  const platform: SteamPlatform = {
    ...linuxPlatform,
    candidates: async (deps) => [
      ...(deps.manualRoot === null
        ? []
        : [{ root: deps.manualRoot, variant: 'manual' as const, from: 'settings' }]),
      ...roots.map((r) => ({ root: r, variant: 'native' as const, from: 'test' })),
    ],
    variantOf: () => 'native',
    artDirs: () => [],
  }
  const service = new SteamService({
    platform,
    fs,
    home: at('home'),
    user: 'ada',
    env: {},
    root: () => root,
    publish: (board) => boards.push(board),
    watch: (dir, change, error) => {
      const entry = { change, error, closed: false }
      watches.set(dir, entry)
      return { close: () => (entry.closed = true) }
    },
    setTimer: (fn, ms) => {
      const timer = { at: now + ms, fn }
      timers.push(timer)
      return timer
    },
    clearTimer: (timer) => {
      const i = timers.indexOf(timer as (typeof timers)[number])
      if (i >= 0) timers.splice(i, 1)
    },
    about: { version: '0.0.0', platform: 'test', install: 'test' },
    protocolApp: () => 'Steam',
    programs: { env: {}, stat: async () => Promise.reject(new Error('none')) },
  })
  const advance = (ms: number) => {
    const until = now + ms
    for (;;) {
      timers.sort((a, b) => a.at - b.at)
      const next = timers[0]
      if (next === undefined || next.at > until) break
      timers.shift()
      now = next.at
      next.fn()
    }
    now = until
  }
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
  }
  const open = () => [...watches.entries()].filter(([, w]) => !w.closed).map(([dir]) => dir)
  return { fs, service, boards, watches, open, advance, settle, setRoot: (r: string) => (root = r) }
}

const names = (board: SteamBoard | undefined) => board?.games.map((g) => g.name) ?? []
const steamapps = (root: string) => path.join(root, 'steamapps')

describe('SteamService', () => {
  it('reads nothing until subscribed, then sends the list and watches each library’s steamapps', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')], [at('lib')])
    steamRoot(h.fs, at('lib'), [acf(11, 'Orbit Drift')])
    await h.settle()
    expect(h.fs.reads).toEqual([])
    expect(h.service.boardForNewPage()).toMatchObject({ rev: 1, state: 'scanning' })
    h.service.setSubscribed(true)
    await h.settle()
    expect(h.boards).toHaveLength(1)
    expect(h.boards[0]).toMatchObject({ rev: 2, state: 'ok', libraries: 2, hidden: 0 })
    expect(names(h.boards[0]).sort()).toEqual(['Hollow Lantern', 'Orbit Drift'])
    expect(h.open()).toEqual([steamapps(at('lib')), steamapps(at('steam'))].sort())
    expect(h.service.watched()).toEqual(h.open())
  })

  it('says missing when no Steam is anywhere, and stops watching when the last page goes', async () => {
    const h = harness([at('nothing')])
    h.service.setSubscribed(true)
    await h.settle()
    expect(h.boards[0]).toMatchObject({ state: 'missing', games: [] })
    const g = harness()
    steamRoot(g.fs, at('steam'), [acf(10, 'Quiet Harbor')])
    g.service.setSubscribed(true)
    await g.settle()
    g.service.setSubscribed(false)
    expect(g.open()).toEqual([])
    expect(g.service.watched()).toEqual([])
  })

  it('shows a game whose install ends while watched, reading only that library, once per period', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')], [at('lib')])
    steamRoot(h.fs, at('lib'), [acf(11, 'Orbit Drift')])
    h.service.setSubscribed(true)
    await h.settle()
    // A download starts: the manifest is there, but not a game yet (§5.2) - only the footer's
    // count of what is hidden changes.
    h.fs.file(
      at('lib', 'steamapps', 'appmanifest_12.acf'),
      acf(12, 'Paper Kites', { flags: 1026, depots: false }),
    )
    h.watches.get(steamapps(at('lib')))?.change()
    h.advance(WATCH_DEBOUNCE_MS)
    await h.settle()
    expect(h.boards).toHaveLength(2)
    expect(names(h.boards[1])).not.toContain('Paper Kites')
    expect(h.boards[1]?.hidden).toBe(1)
    // Its progress rewritten: nothing a tile shows changed, so no board.
    h.fs.file(
      at('lib', 'steamapps', 'appmanifest_12.acf'),
      `${acf(12, 'Paper Kites', { flags: 1026, depots: false })} `,
    )
    h.watches.get(steamapps(at('lib')))?.change()
    h.advance(WATCH_DEBOUNCE_MS)
    await h.settle()
    expect(h.boards).toHaveLength(2)
    // Done: the tile comes, and the other library was not read again.
    h.fs.reads.length = 0
    h.fs.file(at('lib', 'steamapps', 'appmanifest_12.acf'), acf(12, 'Paper Kites'))
    h.watches.get(steamapps(at('lib')))?.change()
    h.advance(WATCH_DEBOUNCE_MS - 1)
    await h.settle()
    expect(h.boards).toHaveLength(2)
    h.advance(1)
    await h.settle()
    expect(h.boards).toHaveLength(3)
    expect(names(h.boards[2])).toContain('Paper Kites')
    expect(h.fs.reads.every((file) => !file.startsWith(at('steam')))).toBe(true)
  })

  it('takes a library added to libraryfolders.vdf, and watches it', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')])
    steamRoot(h.fs, at('lib'), [acf(11, 'Orbit Drift')])
    h.service.setSubscribed(true)
    await h.settle()
    h.fs.file(
      at('steam', 'steamapps', 'libraryfolders.vdf'),
      libraryFolders(at('steam'), at('lib')),
    )
    h.watches.get(steamapps(at('steam')))?.change()
    h.advance(WATCH_DEBOUNCE_MS)
    await h.settle()
    expect(names(h.boards.at(-1))).toContain('Orbit Drift')
    expect(h.open()).toContain(steamapps(at('lib')))
  })

  it('lets a library that vanished go missing, unwatched, and tries no reopening', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')], [at('drive')])
    steamRoot(h.fs, at('drive'), [acf(11, 'Orbit Drift')])
    h.service.setSubscribed(true)
    await h.settle()
    h.fs.remove(at('drive'))
    h.watches.get(steamapps(at('drive')))?.error()
    await h.settle()
    expect(names(h.boards.at(-1))).toEqual(['Hollow Lantern'])
    expect(h.service.watched()).toEqual([steamapps(at('steam'))])
    h.advance(10_000)
    await h.settle()
    expect(h.open()).toEqual([steamapps(at('steam'))])
  })

  it('numbers every board, the one sent again to a new page too, and forgets "no picture" with it', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')])
    h.service.setSubscribed(true)
    await h.settle()
    expect(await h.service.art(10, 'icon')).toBeNull()
    h.fs.file(at('steam', 'appcache', 'librarycache', '10_icon.jpg'), jpegOf(32, 32))
    // Held until the next board...
    expect(await h.service.art(10, 'icon')).toBeNull()
    const again = h.service.boardForNewPage()
    expect(again.rev).toBe((h.boards.at(-1)?.rev ?? 0) + 1)
    // ...which says to look again.
    expect(await h.service.art(10, 'icon')).toMatch(/^data:image\/jpeg/)
  })

  it('reads again from the candidates when the root setting changes, and drops a scan begun before', async () => {
    const h = harness([])
    steamRoot(h.fs, at('old'), [acf(10, 'Old Game')])
    steamRoot(h.fs, at('new'), [acf(11, 'New Game')])
    h.setRoot(at('old'))
    h.service.setSubscribed(true)
    h.setRoot(at('new'))
    h.service.settingsChanged()
    await h.settle()
    expect(names(h.boards.at(-1))).toEqual(['New Game'])
    expect(h.boards.every((b) => !names(b).includes('Old Game'))).toBe(true)
    // Another setting changed: nothing is read.
    h.fs.reads.length = 0
    h.service.settingsChanged()
    await h.settle()
    expect(h.fs.reads).toEqual([])
  })

  it('looks once more for an id not in the catalog before refusing it', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')])
    h.service.setSubscribed(true)
    await h.settle()
    h.fs.file(at('steam', 'steamapps', 'appmanifest_11.acf'), acf(11, 'Just Installed'))
    expect(await h.service.planFor(11)).toEqual(linuxPlatform.launch(11, 'native'))
    expect(await h.service.planFor(99)).toBeNull()
  })

  it('makes the diagnostics with the home as ~, and no game name in them', async () => {
    const h = harness([at('home', 'Steam')])
    steamRoot(h.fs, at('home', 'Steam'), [acf(10, 'Secret Name')])
    h.service.setSubscribed(true)
    await h.settle()
    const d = await h.service.diagnostics()
    const text = JSON.stringify(d)
    expect(text).not.toContain('Secret Name')
    expect(text).not.toContain(JSON.stringify(at('home')).slice(1, -1))
    expect(d.candidates[0]).toMatchObject({ root: path.join('~', 'Steam'), result: 'ok' })
    expect(d.libraries[0]).toMatchObject({ games: 1, state: 'ok' })
    expect(d.shown).toBe(1)
    expect(d.runs).toEqual([{ program: 'steam', path: null, via: null }])
  })
})
