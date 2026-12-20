import { describe, expect, it, vi } from 'vitest'
import { redact } from '../../src/main/steam/redact.js'
import { mergeRequests, ScanQueue } from '../../src/main/steam/scan-queue.js'
import { isListFile, watchListFiles } from '../../src/main/steam/watch.js'
import { applySettingsPatch, defaultSettings, SettingsSchema } from '../../src/shared/settings.js'
import { diagnosticsText } from '../../src/shared/steam/diagnostics.js'
import { steamAppid } from '../../src/shared/steam/schemas.js'
import { filterGames, sortGames } from '../../src/shared/steam/sort.js'
import type { SteamDiagnostics, SteamGame } from '../../src/shared/steam/types.js'

/** The STEAM pane's small pure parts (docs/steam.md §5.3, §5.4, §8, §4.4, §11.1). */

describe('ScanQueue', () => {
  it('runs one scan at a time, and the requests made meanwhile once after', async () => {
    const runs: string[] = []
    let release: () => void = () => {}
    const queue = new ScanQueue(async (request) => {
      runs.push(request.kind === 'full' ? 'full' : [...request.dirs].sort().join(','))
      if (runs.length === 1) await new Promise<void>((resolve) => (release = resolve))
    })
    const first = queue.request({ kind: 'libraries', dirs: new Set(['a']) })
    void queue.request({ kind: 'libraries', dirs: new Set(['b']) })
    void queue.request({ kind: 'libraries', dirs: new Set(['c']) })
    expect(queue.running).toBe(true)
    release()
    await first
    expect(runs).toEqual(['a', 'b,c'])
    expect(queue.running).toBe(false)
  })

  it('lets a full scan cover any narrower one', () => {
    expect(mergeRequests({ kind: 'libraries', dirs: new Set(['a']) }, { kind: 'full' })).toEqual({
      kind: 'full',
    })
    expect(mergeRequests(null, { kind: 'full' })).toEqual({ kind: 'full' })
  })

  it('hands each scan the generation it began in, so a scan begun before a new root is known stale', async () => {
    const seen: [number, number][] = []
    let release: () => void = () => {}
    const queue = new ScanQueue(async (_request, generation) => {
      await new Promise<void>((resolve) => (release = resolve))
      seen.push([generation, queue.generation])
    })
    const done = queue.request({ kind: 'full' })
    queue.newGeneration()
    release()
    await done
    expect(seen).toEqual([[0, 1]])
  })

  it('goes on after a scan that throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    let calls = 0
    const queue = new ScanQueue(async () => {
      calls += 1
      if (calls === 1) throw new Error('boom')
    })
    await queue.request({ kind: 'full' })
    await queue.request({ kind: 'full' })
    expect(calls).toBe(2)
    error.mockRestore()
  })
})

describe('the watch of a steamapps folder', () => {
  it('lets through a manifest or libraryfolders.vdf, any case, and a change with no name', () => {
    for (const name of ['appmanifest_10.acf', 'AppManifest_10.ACF', 'libraryfolders.vdf', null]) {
      expect(isListFile(name)).toBe(true)
    }
    for (const name of [
      'appmanifest_10.acf.tmp.save',
      'downloading',
      'temp',
      'shadercache',
      'appmanifest_x.acf',
      'config.vdf',
    ]) {
      expect(isListFile(name)).toBe(false)
    }
  })

  it('passes on a rename from a temporary file under its final name, and a removal', () => {
    const onChange = vi.fn()
    let listener: (event: string, name: string | null) => void = () => {}
    watchListFiles(
      '/s',
      onChange,
      () => {},
      (_dir, l) => {
        listener = l
        return { on: () => undefined, close: () => {} }
      },
    )
    listener('rename', 'appmanifest_10.acf.tmp')
    expect(onChange).not.toHaveBeenCalled()
    listener('rename', 'appmanifest_10.acf')
    listener('rename', 'appmanifest_11.acf')
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('closes itself on error and says so, so main never meets an unhandled error', () => {
    const onError = vi.fn()
    const close = vi.fn()
    let failed: () => void = () => {}
    watchListFiles(
      '/s',
      () => {},
      onError,
      () => ({
        on: (_event, l) => {
          failed = l
          return undefined
        },
        close,
      }),
    )
    failed()
    expect(close).toHaveBeenCalled()
    expect(onError).toHaveBeenCalled()
  })
})

describe('redact', () => {
  it('shows the home as ~ and the user’s name as <user>, as whole parts of a path', () => {
    const r = { home: '/home/ada', user: 'ada', ignoreCase: false }
    expect(redact('/home/ada/.local/share/Steam', r)).toBe('~/.local/share/Steam')
    expect(redact('/media/ada/Games', r)).toBe('/media/<user>/Games')
    expect(redact('/home/adam/x', r)).toBe('/home/adam/x')
    expect(redact('/mnt/adaline/x', r)).toBe('/mnt/adaline/x')
    expect(redact('/run/media/ADA/x', r)).toBe('/run/media/ADA/x')
  })

  it('takes the home only at the start of a path, never inside another one', () => {
    // Found in review: a backup holding a copy of the home's path became /Volumes/Backup~/Steam.
    const r = { home: '/Users/alice', user: 'alice', ignoreCase: false }
    expect(redact('/Volumes/Backup/Users/alice/Steam', r)).toBe(
      '/Volumes/Backup/Users/<user>/Steam',
    )
    expect(redact('/Users/alice/Steam', r)).toBe('~/Steam')
    const w = { home: 'C:\\Users\\Ada', user: 'Ada', ignoreCase: true }
    expect(redact('E:\\Backup\\Users\\Ada\\Steam', w)).toBe('E:\\Backup\\Users\\<user>\\Steam')
  })

  it('ignores case where the system does', () => {
    const r = { home: 'C:\\Users\\Ada', user: 'Ada', ignoreCase: true }
    expect(redact('c:\\users\\ada\\Steam', r)).toBe('~\\Steam')
    expect(redact('D:\\Users\\ADA\\Steam', r)).toBe('D:\\Users\\<user>\\Steam')
  })
})

const game = (id: string, name: string, lastPlayed = 0): SteamGame => ({
  id,
  name,
  updating: false,
  lastPlayed,
  sizeOnDisk: 0,
  library: '~',
  variant: 'native',
})

describe('sort and filter', () => {
  const games = [
    game('1', 'beta'),
    game('2', 'Alpha', 50),
    game('3', 'The Gamma', 100),
    game('4', 'alpha'),
  ]
  it('puts the last played first, the never played after them by name', () => {
    expect(sortGames(games, 'recent').map((g) => g.id)).toEqual(['3', '2', '4', '1'])
  })
  it('orders by name, case aside, keeping a leading "The"', () => {
    expect(sortGames(games, 'az').map((g) => g.id)).toEqual(['2', '4', '1', '3'])
  })
  it('filters by part of the name, case and width aside', () => {
    expect(filterGames(games, 'ALP').map((g) => g.id)).toEqual(['2', '4'])
    expect(filterGames([game('5', 'ＡＢＣ Racer')], 'abc').length).toBe(1)
    expect(filterGames(games, '  ').length).toBe(4)
  })
})

describe('the diagnostics as text', () => {
  const d: SteamDiagnostics = {
    version: '0.1.14-beta.1',
    platform: 'linux',
    install: 'deb package',
    runs: [{ program: 'steam', path: '/usr/games/steam', via: 'fixed path' }],
    protocol: 'Steam',
    setting: null,
    candidates: [
      {
        root: '~/.steam/steam',
        from: 'default',
        variant: 'native',
        result: 'ok',
        real: '~/.local/share/Steam',
      },
      {
        root: '~/snap/steam/common/.local/share/Steam',
        from: 'snap',
        variant: 'snap',
        result: 'absent',
        real: null,
      },
    ],
    libraries: [{ path: '/mnt/games/SteamLibrary', variant: 'native', games: 2, state: 'ok' }],
    watching: ['~/.local/share/Steam/steamapps'],
    vdf: { format: 'new', skipped: [], manifests: 3, withLastPlayed: 2 },
    shown: 2,
    hidden: { tools: 1, soundtracks: 2, installing: 0, broken: 0, tooBig: 0, duplicate: 0 },
    art: { flat: 0, folders: 2, hashFolders: 1, found: 2, none: 0 },
    registry: null,
  }
  it('lays out what main sent, line by line', () => {
    const text = diagnosticsText(d)
    expect(text).toContain('elecdex 0.1.14-beta.1 · linux · deb package · steam pane')
    expect(text).toContain('runs      steam → /usr/games/steam (fixed path; not on PATH)')
    expect(text).toContain('steam://  → Steam')
    expect(text).toContain('~/.steam/steam → ~/.local/share/Steam')
    expect(text).toContain('/mnt/games/SteamLibrary')
    expect(text).toContain('2 games')
    expect(text).toContain('hidden: 1 tools, 2 soundtracks,')
    expect(text).not.toContain('steam not found')
  })
  it('says what to do when no Steam was found', () => {
    const text = diagnosticsText({
      ...d,
      candidates: d.candidates.slice(1, 2),
      protocol: null,
    })
    expect(text).toContain('steam://  → (none)')
    expect(text).toContain('steam not found: choose its folder in settings → steam (steam.root)')
  })
  it('says which libraryfolders.vdf files were not read, and why', () => {
    const text = diagnosticsText({ ...d, vdf: { ...d.vdf, format: 'none', skipped: ['too big'] } })
    expect(text).toContain('libraryfolders: none read (not read: too big)')
  })
  it('says the steam:// line is asked when copied, when it was not asked', () => {
    const { protocol: _asked, ...unasked } = d
    expect(diagnosticsText(unasked)).toContain('steam://  → (asked when copied)')
  })
})

describe('the steam settings', () => {
  it('take the look from the page, never the root', () => {
    const now = defaultSettings()
    expect(now.steam).toEqual({ root: '', look: 'icon' })
    expect(applySettingsPatch(now, { steam: { look: 'cover' } })?.steam.look).toBe('cover')
    expect(applySettingsPatch(now, { steam: { root: '/elsewhere' } })?.steam.root).toBe('')
    expect(
      applySettingsPatch(now, { steam: { look: 'cover', root: '/elsewhere' } })?.steam,
    ).toEqual({ root: '', look: 'cover' })
    expect(applySettingsPatch(now, { steam: { look: 'poster' } })?.steam.look).toBe('icon')
    // Another change keeps the root main wrote.
    const chosen = { ...now, steam: { root: '/mnt/steam', look: 'logo' as const } }
    expect(applySettingsPatch(chosen, { theme: 'green' })?.steam).toEqual({
      root: '/mnt/steam',
      look: 'logo',
    })
  })

  it('read a hand-edited file, an unknown look as the icon', () => {
    const read = SettingsSchema.parse({ steam: { root: '~/Steam', look: 'poster' } })
    expect(read.steam).toEqual({ root: '~/Steam', look: 'icon' })
    expect(SettingsSchema.parse({ steam: 5 }).steam).toEqual({ root: '', look: 'icon' })
    expect(SettingsSchema.parse({ steam: { root: 'x'.repeat(5000) } }).steam.root).toBe('')
  })
})

describe('an id from the page', () => {
  it('is digits only', () => {
    expect(steamAppid('440')).toBe(440)
    for (const raw of ['', '0', '44a', '../1', ' 1', 1, null, '12345678901'])
      expect(steamAppid(raw)).toBeNull()
  })
})
