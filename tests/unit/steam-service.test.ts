import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { MAX_ART_CACHE } from '../../src/main/steam/art-cache.js'
import { MAX_LIBRARIES } from '../../src/main/steam/library.js'
import { linuxPlatform } from '../../src/main/steam/platform/linux.js'
import type { SteamPlatform } from '../../src/main/steam/platform/types.js'
import type { ProgramDeps } from '../../src/main/steam/programs.js'
import { SteamService, WATCH_DEBOUNCE_MS } from '../../src/main/steam/service.js'
import type { SteamBoard } from '../../src/shared/steam/types.js'
import { acf, at, jpegOf, libraryFolders, MemoryFs, steamRoot } from './steam-helpers.js'

/** A PNG's signature and nothing more: all a picture needs to be taken for one. */
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

/**
 * The STEAM pane's main side (docs/steam.md §5.4, §6.3): read only while subscribed, the board
 * sent when what a tile shows changes, each send numbered, only the library that changed read
 * again, and pictures held only until the next board says "look again".
 */
interface HarnessOptions {
  programs?: ProgramDeps
  /** Asked by the candidates, as Windows' registry is; counted in `registryReads`. */
  registry?: boolean
}

function harness(roots: string[] = [at('steam')], options: HarnessOptions = {}) {
  const fs = new MemoryFs()
  let root = ''
  const boards: SteamBoard[] = []
  const watches = new Map<string, { change: () => void; error: () => void; closed: boolean }>()
  let now = 0
  const timers: { at: number; fn: () => void }[] = []
  let registryReads = 0
  let protocolAsks = 0
  const platform: SteamPlatform = {
    ...linuxPlatform,
    candidates: async (deps) => [
      ...((await deps.registry?.('HKCU\\Software\\Valve\\Steam', 'SteamPath')) ? [] : []),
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
    ...(options.registry
      ? {
          registry: async () => {
            registryReads += 1
            return { value: null, undecodable: false }
          },
        }
      : {}),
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
    protocolApp: () => {
      protocolAsks += 1
      return 'Steam'
    },
    programs: options.programs ?? { env: {}, stat: async () => Promise.reject(new Error('none')) },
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
  return {
    fs,
    service,
    boards,
    watches,
    open,
    advance,
    settle,
    setRoot: (r: string) => (root = r),
    registryReads: () => registryReads,
    protocolAsks: () => protocolAsks,
  }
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
    expect((await h.service.art(10, 'icon'))?.src).toMatch(/^data:image\/jpeg/)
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

  it('shows where a program was found with the user’s name replaced too', async () => {
    // Programs are found on Linux's PATH, a POSIX one whatever system runs the test.
    const bin = '/home/ada/.local/bin'
    const h = harness([at('nothing')], {
      programs: {
        env: { PATH: bin },
        stat: async (file) => {
          if (file !== `${bin}/steam`) throw Object.assign(new Error('absent'), { code: 'ENOENT' })
          return { isFile: true, isDirectory: false, size: 1, mtimeMs: 0, mode: 0o755 }
        },
      },
    })
    h.service.setSubscribed(true)
    await h.settle()
    const d = await h.service.diagnostics()
    expect(d.runs).toEqual([
      { program: 'steam', path: '/home/<user>/.local/bin/steam', via: 'PATH' },
    ])
  })

  it('names the duplicate’s twin as shown, and counts each library’s games by its real path', async () => {
    const h = harness([at('home', 'Steam'), at('home', 'dot-steam')])
    steamRoot(h.fs, at('home', 'Steam'), [acf(10, 'Hollow Lantern')], [at('lib')])
    h.fs.link(at('home', 'dot-steam'), at('home', 'Steam'))
    steamRoot(h.fs, at('lib'), [acf(11, 'Orbit Drift'), acf(12, 'Paper Kites')])
    h.service.setSubscribed(true)
    await h.settle()
    const d = await h.service.diagnostics()
    expect(d.candidates[1]?.result).toBe(`duplicate of ${path.join('~', 'Steam')}`)
    expect(d.libraries.map((l) => l.games)).toEqual([1, 2])
  })

  it('keeps no "no picture" answered across a board sent while it looked', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')])
    h.service.setSubscribed(true)
    await h.settle()
    const looking = h.service.art(10, 'icon')
    h.service.boardForNewPage()
    expect(await looking).toBeNull()
    h.fs.file(at('steam', 'appcache', 'librarycache', '10_icon.jpg'), jpegOf(32, 32))
    expect((await h.service.art(10, 'icon'))?.src).toMatch(/^data:image\/jpeg/)
  })

  it('reads a held picture again once its file changed', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')])
    const icon = at('steam', 'appcache', 'librarycache', '10_icon.jpg')
    h.fs.file(icon, jpegOf(32, 32))
    h.service.setSubscribed(true)
    await h.settle()
    const first = await h.service.art(10, 'icon')
    expect(await h.service.art(10, 'icon')).toBe(first)
    h.fs.file(icon, jpegOf(64, 64))
    const second = await h.service.art(10, 'icon')
    expect(second).not.toBe(first)
    expect(second).toEqual({
      src: `data:image/jpeg;base64,${jpegOf(64, 64).toString('base64')}`,
      logo: false,
    })
  })

  it('holds at most MAX_ART_CACHE pictures, the oldest going first', async () => {
    const games = Array.from({ length: MAX_ART_CACHE + 1 }, (_, i) => acf(100 + i, `Game ${i}`))
    const h = harness()
    steamRoot(h.fs, at('steam'), games)
    for (let i = 0; i <= MAX_ART_CACHE; i++)
      h.fs.file(at('steam', 'appcache', 'librarycache', `${100 + i}_icon.jpg`), jpegOf(32, 32))
    h.service.setSubscribed(true)
    await h.settle()
    for (let i = 0; i <= MAX_ART_CACHE; i++) await h.service.art(100 + i, 'icon')
    h.fs.reads.length = 0
    await h.service.art(100 + MAX_ART_CACHE, 'icon')
    expect(h.fs.reads).toEqual([])
    await h.service.art(100, 'icon')
    expect(h.fs.reads.some((file) => file.endsWith('100_icon.jpg'))).toBe(true)
  }, 20_000)

  it('forgets what the old root showed when it changes unsubscribed: a new page sees scanning', async () => {
    const h = harness([])
    steamRoot(h.fs, at('old'), [acf(10, 'Old Game')])
    h.setRoot(at('old'))
    h.service.setSubscribed(true)
    await h.settle()
    h.service.setSubscribed(false)
    h.setRoot(at('new'))
    h.service.settingsChanged()
    expect(h.service.boardForNewPage()).toMatchObject({ state: 'scanning', games: [] })
  })

  it('takes no relative root from settings.json', async () => {
    const h = harness([])
    h.setRoot('relative/Steam')
    h.service.settingsChanged()
    h.service.setSubscribed(true)
    await h.settle()
    const d = await h.service.diagnostics()
    expect(d.candidates).toEqual([
      {
        root: 'relative/Steam',
        from: 'settings',
        variant: 'manual',
        result: 'not absolute',
        real: null,
      },
    ])
    expect(d.setting).toBe('relative/Steam')
  })

  it('asks the registry again only when nothing was found, at most once a showing', async () => {
    const h = harness([at('nothing')], { registry: true })
    h.service.setSubscribed(true)
    await h.settle()
    expect(h.registryReads()).toBe(1)
    h.watches.clear()
    await h.service.diagnostics()
    expect(h.registryReads()).toBe(1)
    h.service.setSubscribed(false)
    h.service.setSubscribed(true)
    await h.settle()
    expect(h.registryReads()).toBe(2)
    const found = harness([at('steam')], { registry: true })
    steamRoot(found.fs, at('steam'), [acf(10, 'Hollow Lantern')])
    found.service.setSubscribed(true)
    await found.settle()
    found.service.setSubscribed(false)
    found.service.setSubscribed(true)
    await found.settle()
    expect(found.registryReads()).toBe(1)
  })

  it('watches each library once by its real path, and never config/', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')], [at('lib'), at('lib-link')])
    h.fs.link(at('lib-link'), at('lib'))
    steamRoot(h.fs, at('lib'), [acf(11, 'Orbit Drift')])
    h.fs.file(at('steam', 'config', 'libraryfolders.vdf'), libraryFolders(at('steam')))
    h.service.setSubscribed(true)
    await h.settle()
    expect(h.service.watched()).toEqual([steamapps(at('lib')), steamapps(at('steam'))].sort())
  })

  it('reads at most MAX_LIBRARIES libraries', async () => {
    const libs = Array.from({ length: MAX_LIBRARIES + 5 }, (_, i) => at(`lib${i}`))
    const h = harness()
    steamRoot(h.fs, at('steam'), [], libs)
    for (const lib of libs) h.fs.dir(path.join(lib, 'steamapps'))
    h.service.setSubscribed(true)
    await h.settle()
    expect((await h.service.diagnostics()).libraries).toHaveLength(MAX_LIBRARIES)
  })

  it('shows a library under the home’s real path with ~ too, when the home is a link', async () => {
    const h = harness([at('home', 'Steam')])
    steamRoot(h.fs, at('real-home', 'Steam'), [acf(10, 'Hollow Lantern')])
    h.fs.link(at('home'), at('real-home'))
    h.service.setSubscribed(true)
    await h.settle()
    expect(h.boards.at(-1)?.games[0]?.library).toBe(path.join('~', 'Steam'))
    const d = await h.service.diagnostics()
    expect(JSON.stringify(d)).not.toContain('real-home')
  })

  it('starts nothing of the old root, and watches none of it, once the root changed', async () => {
    const h = harness([])
    steamRoot(h.fs, at('old'), [acf(10, 'Old Game')])
    steamRoot(h.fs, at('new'), [acf(11, 'New Game')])
    h.setRoot(at('old'))
    h.service.settingsChanged()
    h.service.setSubscribed(true)
    await h.settle()
    expect(h.open()).toEqual([steamapps(at('old'))])
    h.service.setSubscribed(false)
    h.setRoot(at('new'))
    h.service.settingsChanged()
    expect(await h.service.planFor(10)).toBeNull()
    h.service.setSubscribed(true)
    expect(h.service.watched()).not.toContain(steamapps(at('old')))
    expect(h.open()).not.toContain(steamapps(at('old')))
    await h.settle()
    expect(h.open()).toEqual([steamapps(at('new'))])
  })

  it('asks which app takes steam:// on Linux only for ⓘ and COPY, as launches there never do', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')])
    h.service.setSubscribed(true)
    await h.settle()
    expect((await h.service.diagnostics(false)).protocol).toBeUndefined()
    expect(h.protocolAsks()).toBe(0)
    expect((await h.service.diagnostics(true)).protocol).toBe('Steam')
    expect(h.protocolAsks()).toBe(1)
  })

  it('says why a libraryfolders.vdf was not read', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')])
    h.fs.file(at('steam', 'config', 'libraryfolders.vdf'), '"libraryfolders" { "0" ')
    h.service.setSubscribed(true)
    await h.settle()
    expect((await h.service.diagnostics()).vdf).toMatchObject({
      format: 'new',
      skipped: ['broken'],
    })
  })

  it('finds Steam installed while the not-found pane is open when asked to look again', async () => {
    const h = harness([at('steam')], { registry: true })
    h.service.setSubscribed(true)
    await h.settle()
    expect(h.boards.at(-1)?.state).toBe('missing')
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')])
    await h.service.lookAgain()
    expect(h.boards.at(-1)?.state).toBe('ok')
    expect(h.boards.at(-1)?.games.map((g) => g.name)).toEqual(['Hollow Lantern'])
    // Nothing was found, so the registry is asked again with the rest.
    expect(h.registryReads()).toBe(2)
  })

  it('reads a library two roots name only once', async () => {
    const h = harness([at('a'), at('b')])
    steamRoot(h.fs, at('a'), [], [at('lib')])
    steamRoot(h.fs, at('b'), [], [at('lib')])
    steamRoot(h.fs, at('lib'), [acf(10, 'Hollow Lantern')])
    const readdir = vi.spyOn(h.fs, 'readdir')
    const realpath = vi.spyOn(h.fs, 'realpath')
    h.service.setSubscribed(true)
    await h.settle()
    const lib = path.join(at('lib'), 'steamapps')
    expect(readdir.mock.calls.filter(([dir]) => dir === lib)).toHaveLength(1)
    // Its path made real once a root names it, never again inside the reading.
    expect(realpath.mock.calls.filter(([dir]) => dir === at('lib'))).toHaveLength(2)
    expect((await h.service.diagnostics()).libraries).toHaveLength(3)
  })

  it('looks once, with nothing scanning, for an id not in the catalog before starting it', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern')])
    h.service.setSubscribed(true)
    await h.settle()
    // Installed with no change seen yet: the watch has not fired.
    h.fs.file(path.join(at('steam'), 'steamapps', 'appmanifest_11.acf'), acf(11, 'Orbit Drift'))
    const readdir = vi.spyOn(h.fs, 'readdir')
    const steamapps = path.join(at('steam'), 'steamapps')
    expect(await h.service.planFor(11)).toEqual(linuxPlatform.launch(11, 'native'))
    expect(readdir.mock.calls.filter(([dir]) => dir === steamapps)).toHaveLength(1)
    expect(await h.service.planFor(11)).not.toBeNull()
    expect(readdir.mock.calls.filter(([dir]) => dir === steamapps)).toHaveLength(1)
  })

  it('finds a picture in the game’s own language, and says a logo is one', async () => {
    const h = harness()
    steamRoot(h.fs, at('steam'), [acf(10, 'Hollow Lantern', { language: 'japanese' })])
    const lc = at('steam', 'appcache', 'librarycache')
    h.fs.file(path.join(lc, '10', '1'.repeat(40), 'logo_japanese.png'), PNG_BYTES)
    h.fs.file(path.join(lc, '10_icon.jpg'), jpegOf(32, 32))
    h.service.setSubscribed(true)
    await h.settle()
    expect(await h.service.art(10, 'logo')).toMatchObject({ logo: true })
    expect(await h.service.art(10, 'icon')).toMatchObject({ logo: false })
  })
})
