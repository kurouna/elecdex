import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DiskCache } from '../../src/main/diskmap/cache'
import {
  baseOf,
  localDrives,
  pathUnder,
  RootCatalog,
  rootFolder,
} from '../../src/main/diskmap/roots'
import { dir, file } from './support/diskmap.js'

const drive = (p: string) => ({ path: p, label: p.slice(0, 2), total: 100, free: 10 })

describe('localDrives', () => {
  it('leaves out a mapped network drive on Windows: its real path is a share', async () => {
    const real: Record<string, string> = { 'C:\\': 'C:\\', 'Z:\\': '\\\\server\\share\\' }
    const kept = await localDrives([drive('C:\\'), drive('Z:\\')], {
      platform: 'win32',
      realpath: async (p) => real[p] ?? p,
      mounts: async () => [],
    })
    expect(kept.map((d) => d.path)).toEqual(['C:\\'])
  })

  it('lists a subst drive once, as the drive it is a folder of', async () => {
    const real: Record<string, string> = { 'C:\\': 'C:\\', 'S:\\': 'C:\\work\\' }
    const kept = await localDrives([drive('C:\\'), drive('S:\\')], {
      platform: 'win32',
      realpath: async (p) => real[p] ?? p,
      mounts: async () => [],
    })
    expect(kept.map((d) => d.path)).toEqual(['C:\\'])
  })

  it('leaves a drive it cannot resolve out', async () => {
    const kept = await localDrives([drive('C:\\'), drive('X:\\')], {
      platform: 'win32',
      realpath: async (p) => {
        if (p === 'X:\\') throw new Error('EIO')
        return p
      },
      mounts: async () => [],
    })
    expect(kept.map((d) => d.path)).toEqual(['C:\\'])
  })

  it('leaves out a drive whose real path throws at once, keeping the others', async () => {
    const kept = await localDrives([drive('C:\\'), drive('X:\\')], {
      platform: 'win32',
      realpath: (p) => {
        if (p === 'X:\\') throw new Error('EIO')
        return Promise.resolve(p)
      },
      mounts: async () => [],
    })
    expect(kept.map((d) => d.path)).toEqual(['C:\\'])
  })

  it('leaves out network file systems on Linux', async () => {
    const mounts = [
      { mount: '/', fstype: 'ext4' },
      { mount: '/mnt/nas', fstype: 'cifs' },
      { mount: '/mnt/n4', fstype: 'nfs4' },
      { mount: '/mnt/ssh', fstype: 'fuse.sshfs' },
    ]
    const kept = await localDrives(
      ['/', '/mnt/nas', '/mnt/n4', '/mnt/ssh'].map((p) => ({
        path: p,
        label: p,
        total: 1,
        free: 1,
      })),
      { platform: 'linux', realpath: async (p) => p, mounts: async () => mounts },
    )
    expect(kept.map((d) => d.path)).toEqual(['/'])
  })
})

describe('rootFolder', () => {
  it('takes a local folder, as its real path', async () => {
    const local = process.platform === 'win32' ? 'C:\\Users\\demo' : '/home/demo'
    expect(await rootFolder(local, { realpath: async (p) => p })).toBe(local)
  })

  it.each([['relative\\path'], ['\\\\server\\share'], ['C:\\a\0b'], [''], [42]])(
    'refuses %j',
    async (raw) => {
      expect(await rootFolder(raw, { realpath: async (p) => p })).toBeNull()
    },
  )

  it('refuses a folder whose real path throws at once', async () => {
    const throws = (): Promise<string> => {
      throw new Error('EIO')
    }
    expect(await rootFolder('C:\\work', { realpath: throws })).toBeNull()
  })

  it('refuses a folder whose real path is a share', async () => {
    expect(await rootFolder('Z:\\work', { realpath: async () => '\\\\nas\\work' })).toBeNull()
  })
})

describe('pathUnder', () => {
  const root = process.platform === 'win32' ? 'C:\\data' : '/data'
  it('makes the path of names under the root, a name starting with two dots too', () => {
    expect(pathUnder(root, ['..cache', 'x'])).toBe(path.join(root, '..cache', 'x'))
    expect(pathUnder(root, [])).toBe(path.join(root))
  })
  it('refuses names that climb out', () => {
    expect(pathUnder(root, ['..'])).toBeNull()
    expect(pathUnder(root, ['a', '..', '..', 'b'])).toBeNull()
  })
})

describe('baseOf', () => {
  it('gives a root names from the top of its volume', () => {
    expect(baseOf('C:\\')).toEqual([])
    expect(baseOf('C:\\Users\\demo')).toEqual(['Users', 'demo'])
    expect(baseOf('/home/demo/')).toEqual(['home', 'demo'])
  })
})

describe('RootCatalog and DiskCache', () => {
  let folder = ''
  afterEach(() => {
    if (folder !== '') rmSync(folder, { recursive: true, force: true })
  })

  it('gives a root one id that lasts, and never takes a path from the page', () => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'elecdex-diskmap-'))
    const catalog = new RootCatalog(path.join(folder, 'diskmap-roots.json'))
    const a = catalog.add('C:\\', 'drive', 1)
    const again = new RootCatalog(path.join(folder, 'diskmap-roots.json')).add('C:\\', 'drive', 2)
    expect(again.id).toBe(a.id)
    expect(a.id).toMatch(/^[0-9a-f]{16}$/)
    expect(catalog.get('C:\\')).toBeNull()
    expect(catalog.get(a.id)?.path).toBe('C:\\')
  })

  it('keeps current and previous, turns current into previous on a whole scan only, and forgets', () => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'elecdex-diskmap-'))
    const cache = new DiskCache(folder)
    const entry = (n: number) => ({
      scannedAt: n,
      ms: 1,
      tree: dir('C:\\', [file('a', n)]),
      volume: null,
    })
    cache.saveWhole('abcd', entry(1))
    cache.saveWhole('abcd', entry(2))
    cache.saveCurrent('abcd', entry(3))
    const fresh = new DiskCache(folder)
    expect(fresh.load('abcd')?.scannedAt).toBe(3)
    expect(fresh.loadPrevious('abcd')?.scannedAt).toBe(1)
    fresh.forget('abcd')
    expect(new DiskCache(folder).load('abcd')).toBeNull()
    expect(readdirSync(folder)).toEqual([])
  })

  it('reads a broken or foreign cache file as nothing', () => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'elecdex-diskmap-'))
    writeFileSync(
      path.join(folder, 'abcd.current.json'),
      '{"version":1,"tree":{"k":"d","kids":[{"k":"x"}]}}',
    )
    expect(new DiskCache(folder).load('abcd')).toBeNull()
    expect(new DiskCache(folder).load('../etc')).toBeNull()
  })
})
