import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  catalogOf,
  type InstallFolders,
  LibraryReader,
  librariesOf,
  readManifest,
} from '../../src/main/steam/library.js'
import { locate } from '../../src/main/steam/locate.js'
import { linuxPlatform } from '../../src/main/steam/platform/linux.js'
import type { SteamPlatform } from '../../src/main/steam/platform/types.js'
import { acf, at, libraryFolders, MemoryFs, steamRoot } from './steam-helpers.js'

/**
 * Where Steam is and what it has installed (docs/steam.md §4, §5), on a disk in memory. Every
 * game is made up.
 */

/** A platform whose candidates are the roots given, each the native Linux Steam. */
function platformOf(roots: string[], ignoreCase = false): SteamPlatform {
  return {
    ...linuxPlatform,
    candidates: async () =>
      roots.map((root) => ({ root, variant: 'native' as const, from: 'test' })),
    variantOf: (real) => (real.includes('flatpak') ? 'flatpak' : 'native'),
    pathsIgnoreCase: ignoreCase,
  }
}
const deps = { home: at('home'), env: {}, manualRoot: null }

describe('locate', () => {
  it('tries every candidate, takes each with a libraryfolders.vdf, and makes linked twins one', async () => {
    const fs = new MemoryFs()
    steamRoot(fs, at('native'))
    fs.link(at('dot-steam'), at('native'))
    steamRoot(fs, at('flatpak', 'Steam'))
    fs.dir(at('empty'))
    const found = await locate(
      platformOf([
        at('dot-steam'),
        at('native'),
        at('absent'),
        at('empty'),
        at('flatpak', 'Steam'),
      ]),
      deps,
      fs,
    )
    expect(found.installs.map((i) => [i.root, i.variant, i.order])).toEqual([
      [at('native'), 'native', 0],
      [at('flatpak', 'Steam'), 'flatpak', 4],
    ])
    expect(found.candidates.map((c) => c.result)).toEqual([
      'ok',
      'duplicate',
      'absent',
      'no libraryfolders.vdf',
      'ok',
    ])
    expect(found.candidates[0]?.real).toBe(at('native'))
    expect(found.candidates[1]?.duplicateOf).toBe(at('dot-steam'))
  })

  it('counts config/libraryfolders.vdf, and an old SteamApps folder', async () => {
    const fs = new MemoryFs()
    fs.file(at('a', 'config', 'libraryfolders.vdf'), libraryFolders(at('a')))
    fs.file(at('b', 'SteamApps', 'libraryfolders.vdf'), libraryFolders(at('b')))
    const found = await locate(platformOf([at('a'), at('b')]), deps, fs)
    expect(found.installs.map((i) => i.vdfs)).toEqual([
      [at('a', 'config', 'libraryfolders.vdf')],
      [at('b', 'SteamApps', 'libraryfolders.vdf')],
    ])
  })

  it('says a refused candidate is unreadable', async () => {
    const fs = new MemoryFs()
    steamRoot(fs, at('locked'))
    fs.denied.add(at('locked'))
    expect((await locate(platformOf([at('locked')]), deps, fs)).candidates[0]?.result).toBe(
      'unreadable',
    )
  })
})

describe('the libraries an install names', () => {
  it('reads both vdf files and takes their union, the root first', async () => {
    const fs = new MemoryFs()
    fs.file(at('r', 'steamapps', 'libraryfolders.vdf'), libraryFolders(at('r'), at('lib1')))
    fs.file(at('r', 'config', 'libraryfolders.vdf'), libraryFolders(at('r'), at('lib2')))
    const [install] = (await locate(platformOf([at('r')]), deps, fs)).installs
    if (!install) throw new Error('no install')
    const named = await librariesOf(fs, install)
    expect(new Set(named.paths)).toEqual(new Set([at('r'), at('lib1'), at('lib2')]))
    expect(named.paths[0]).toBe(at('r'))
  })
})

describe('readManifest', () => {
  const no = async () => false
  const plain: InstallFolders = { isTool: no, isSoundtrack: no }

  it('marks only an update as updating, not a game running, validated or missing files', async () => {
    for (const flags of [68, 131076, 36, 12]) {
      expect(await readManifest(acf(10, 'Rust Bloom', { flags }), 10, plain)).toMatchObject({
        kind: 'game',
        updating: false,
      })
    }
    for (const flags of [516, 1284, 1048580]) {
      expect(await readManifest(acf(10, 'Rust Bloom', { flags }), 10, plain)).toMatchObject({
        updating: true,
      })
    }
  })

  it('shows an installed game, and one with an update waiting as updating', async () => {
    expect(
      await readManifest(acf(10, 'Hollow Lantern', { lastPlayed: 1700000000 }), 10, plain),
    ).toMatchObject({
      kind: 'game',
      name: 'Hollow Lantern',
      updating: false,
      lastPlayed: 1700000000,
    })
    for (const flags of [6, 1026]) {
      expect(await readManifest(acf(10, 'Rust Bloom', { flags }), 10, plain)).toMatchObject({
        kind: 'game',
        updating: true,
      })
    }
    // Installed once, its "fully installed" bit gone in an update: still shown (§5.2).
    expect(await readManifest(acf(10, 'Rust Bloom', { flags: 2 }), 10, plain)).toMatchObject({
      kind: 'game',
      updating: true,
    })
  })

  it('takes the language the game runs in, a plain word only, for its pictures', async () => {
    const read = (text: string) => readManifest(text, 10, plain)
    expect(await read(acf(10, 'Hollow Lantern', { language: 'japanese' }))).toMatchObject({
      language: 'japanese',
    })
    expect(await read(acf(10, 'Hollow Lantern'))).toMatchObject({ language: null })
    expect(await read(acf(10, 'Hollow Lantern', { language: '../x' }))).toMatchObject({
      language: null,
    })
  })

  it('leaves out a first install still downloading: no bit 4 and no depots', async () => {
    expect(
      await readManifest(acf(10, 'Paper Kites', { flags: 1026, depots: false }), 10, plain),
    ).toMatchObject({
      kind: 'hidden',
      reason: 'installing',
    })
  })

  it('leaves out tools: by toolmanifest.vdf, by appid, by name', async () => {
    expect(
      await readManifest(acf(11, 'Some Tool'), 11, {
        ...plain,
        isTool: async (dir) => dir === 'SomeTool',
      }),
    ).toMatchObject({ reason: 'tools' })
    expect(await readManifest(acf(228980, 'Redistributables'), 228980, plain)).toMatchObject({
      reason: 'tools',
    })
    expect(await readManifest(acf(12, 'Proton 9.0'), 12, plain)).toMatchObject({ reason: 'tools' })
    expect(
      await readManifest(acf(13, 'Steam Linux Runtime 3.0 (sniper)'), 13, plain),
    ).toMatchObject({ reason: 'tools' })
    expect(await readManifest(acf(14, 'Protonaut'), 14, plain)).toMatchObject({ kind: 'game' })
  })

  it('asks for no toolmanifest.vdf outside common/', async () => {
    const asked: string[] = []
    const ask = async (dir: string) => {
      asked.push(dir)
      return false
    }
    await readManifest(acf(15, 'Escape', { installdir: '../../x' }), 15, {
      isTool: ask,
      isSoundtrack: ask,
    })
    expect(asked).toEqual([])
  })

  it('leaves out a soundtrack, which Steam installs under music/ rather than common/', async () => {
    // Found on a real Steam: two soundtracks were tiles that started nothing worth starting.
    const inMusic = async (dir: string) => dir === 'OrbitDriftSoundtrack'
    expect(
      await readManifest(acf(16, 'Orbit Drift Soundtrack'), 16, {
        ...plain,
        isSoundtrack: inMusic,
      }),
    ).toMatchObject({ kind: 'hidden', reason: 'soundtracks' })
    expect(
      await readManifest(acf(17, 'Orbit Drift'), 17, { ...plain, isSoundtrack: inMusic }),
    ).toMatchObject({
      kind: 'game',
    })
  })

  it('calls broken a manifest with no name, another appid inside, or that does not parse', async () => {
    expect(await readManifest(acf(10, ''), 10, plain)).toMatchObject({ reason: 'broken' })
    expect(await readManifest(acf(11, 'Orbit Drift'), 10, plain)).toMatchObject({
      reason: 'broken',
    })
    expect(await readManifest('"AppState" { "appid" "10"', 10, plain)).toMatchObject({
      reason: 'broken',
    })
    // appid 0 is no game: the page could never start it (an id is a positive number).
    expect(await readManifest(acf(0, 'Nothing'), 0, plain)).toMatchObject({ reason: 'broken' })
  })
})

describe('LibraryReader', () => {
  it('reads only manifests, leaves out a temporary file, and counts one too big', async () => {
    const fs = new MemoryFs()
    steamRoot(fs, at('r'), [acf(10, 'Quiet Harbor')])
    fs.file(at('r', 'steamapps', 'appmanifest_11.acf.tmp.save'), acf(11, 'Half'))
    fs.file(
      at('r', 'steamapps', 'appmanifest_12.acf'),
      `${acf(12, 'Huge')}${' '.repeat(1024 * 1024)}`,
    )
    const [install] = (await locate(platformOf([at('r')]), deps, fs)).installs
    if (!install) throw new Error('no install')
    const library = await new LibraryReader(fs).read(at('r'), install)
    expect([...library.manifests.values()].map((m) => m.kind === 'game' && m.name)).toEqual([
      'Quiet Harbor',
    ])
    expect(library.tooBig).toBe(1)
    expect(library.steamapps).toBe(at('r', 'steamapps'))
  })

  it('reads again only a manifest whose time or size changed, and forgets one removed', async () => {
    const fs = new MemoryFs()
    steamRoot(fs, at('r'), [acf(10, 'Glacier Line'), acf(11, 'Tinker Reef')])
    const [install] = (await locate(platformOf([at('r')]), deps, fs)).installs
    if (!install) throw new Error('no install')
    const reader = new LibraryReader(fs)
    await reader.read(at('r'), install)
    fs.reads.length = 0
    fs.file(at('r', 'steamapps', 'appmanifest_11.acf'), acf(11, 'Tinker Reef', { lastPlayed: 5 }))
    fs.remove(at('r', 'steamapps', 'appmanifest_10.acf'))
    const again = await reader.read(at('r'), install)
    expect(fs.reads).toEqual([path.normalize(at('r', 'steamapps', 'appmanifest_11.acf'))])
    expect(again.manifests.size).toBe(1)
  })

  it('keeps the last reading of a manifest Steam holds as it is read, and reads it once free', async () => {
    const fs = new MemoryFs()
    steamRoot(fs, at('r'), [acf(10, 'Glacier Line')])
    const [install] = (await locate(platformOf([at('r')]), deps, fs)).installs
    if (!install) throw new Error('no install')
    const reader = new LibraryReader(fs)
    await reader.read(at('r'), install)
    const file = at('r', 'steamapps', 'appmanifest_10.acf')
    fs.file(file, acf(10, 'Glacier Line', { lastPlayed: 5 }))
    fs.busy.add(path.normalize(file))
    const held = await reader.read(at('r'), install)
    expect([...held.manifests.values()]).toMatchObject([{ kind: 'game', lastPlayed: 0 }])
    fs.busy.clear()
    const free = await reader.read(at('r'), install)
    expect([...free.manifests.values()]).toMatchObject([{ kind: 'game', lastPlayed: 5 }])
  })

  it('tells a soundtrack by its folder under steamapps/music, and counts it as hidden', async () => {
    const fs = new MemoryFs()
    steamRoot(fs, at('r'), [acf(10, 'Glacier Line'), acf(11, 'Glacier Line Soundtrack')])
    fs.dir(at('r', 'steamapps', 'common', 'GlacierLine'))
    fs.dir(at('r', 'steamapps', 'music', 'GlacierLineSoundtrack'))
    const [install] = (await locate(platformOf([at('r')]), deps, fs)).installs
    if (!install) throw new Error('no install')
    const library = await new LibraryReader(fs).read(at('r'), install)
    expect(
      [...library.manifests.values()].map((m) => (m.kind === 'game' ? m.name : m.reason)),
    ).toEqual(['Glacier Line', 'soundtracks'])
    const catalog = catalogOf([library], (folder) => folder)
    expect([...catalog.games.values()].map((g) => g.name)).toEqual(['Glacier Line'])
    expect(catalog.hidden.soundtracks).toBe(1)
  })

  it('shows a game whose folder name is also under music/: a soundtrack has no common/ folder', async () => {
    // A game and its soundtrack may share an installdir; hiding the game would be the worse mistake.
    const fs = new MemoryFs()
    steamRoot(fs, at('r'), [acf(10, 'Glacier Line', { installdir: 'Glacier' })])
    fs.dir(at('r', 'steamapps', 'common', 'Glacier'))
    fs.dir(at('r', 'steamapps', 'music', 'Glacier'))
    const [install] = (await locate(platformOf([at('r')]), deps, fs)).installs
    if (!install) throw new Error('no install')
    const library = await new LibraryReader(fs).read(at('r'), install)
    expect([...library.manifests.values()]).toMatchObject([{ kind: 'game', name: 'Glacier Line' }])
  })

  it('says a library that is not there is missing, and a refused one unreadable', async () => {
    const fs = new MemoryFs()
    steamRoot(fs, at('r'))
    fs.dir(at('refused', 'steamapps'))
    fs.denied.add(at('refused'))
    const [install] = (await locate(platformOf([at('r')]), deps, fs)).installs
    if (!install) throw new Error('no install')
    const reader = new LibraryReader(fs)
    expect((await reader.read(at('gone'), install)).state).toBe('missing')
    expect((await reader.read(at('refused'), install)).state).toBe('unreadable')
  })
})

describe('catalogOf', () => {
  it('makes one tile of a game in two Steams: the one played last, the earlier install on a tie', async () => {
    const fs = new MemoryFs()
    steamRoot(fs, at('native'), [
      acf(10, 'Ember Saga', { lastPlayed: 100 }),
      acf(11, 'Velvet Signal'),
    ])
    steamRoot(fs, at('flatpak'), [
      acf(10, 'Ember Saga', { lastPlayed: 200 }),
      acf(11, 'Velvet Signal'),
    ])
    const { installs } = await locate(platformOf([at('native'), at('flatpak')]), deps, fs)
    const [native, flatpak] = installs
    if (native === undefined || flatpak === undefined) throw new Error('both Steams are found')
    const reader = new LibraryReader(fs)
    const libraries = [
      await reader.read(at('native'), native),
      await reader.read(at('flatpak'), flatpak),
    ]
    const catalog = catalogOf(libraries, (p) => p)
    expect(catalog.games.get(10)?.install.variant).toBe('flatpak')
    expect(catalog.games.get(11)?.install.variant).toBe('native')
    expect(catalog.hidden.duplicate).toBe(2)
    expect(catalog.manifests).toBe(4)
    expect(catalog.withLastPlayed).toBe(4)
  })
})
