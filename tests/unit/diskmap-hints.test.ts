import { HINT_LABELS, hintOf, hintsIn, MARK } from '@shared/diskmap/hints'
import type { DirNode } from '@shared/diskmap/model'
import { describe, expect, it } from 'vitest'
import { dir, file } from './support/diskmap.js'

const DAY = 86_400_000
const NOW = 1_800_000_000_000

const folder = (name: string, marks = 0): DirNode => ({ ...dir(name, [], { disk: 1 }), marks })

describe('hintOf', () => {
  it.each([
    [['Users', 'demo', 'src', 'app', 'node_modules'], 'deps'],
    [['Users', 'demo', 'ml', '.venv'], 'deps'],
    [['Users', 'demo', 'AppData', 'Local', 'npm-cache'], 'package-cache'],
    [['Users', 'demo', 'AppData', 'Local', 'pip', 'cache'], 'package-cache'],
    [['Users', 'demo', '.nuget', 'packages'], 'package-cache'],
    [['Users', 'demo', '.gradle', 'caches'], 'package-cache'],
    [['Users', 'demo', 'AppData', 'Local', 'Temp'], 'temp'],
    [['Windows', 'Temp'], 'temp'],
    [['$Recycle.Bin'], 'recycle'],
    [['Windows', 'SoftwareDistribution', 'Download'], 'windows-update'],
    [['Windows.old'], 'windows-update'],
    [['Users', 'demo', 'AppData', 'Local', 'CrashDumps'], 'crash-dumps'],
    [
      ['Users', 'demo', 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'Cache'],
      'browser-cache',
    ],
    [['home', 'demo', '.cache'], 'cache'],
    [['Users', 'demo', 'Library', 'Caches'], 'cache'],
    [['Users', 'demo', 'Library', 'Developer', 'Xcode', 'DerivedData'], 'cache'],
  ])('%j is %s', (segs, kind) => {
    const name = segs.at(-1) as string
    expect(hintOf(segs, folder(name), null, NOW)).toBe(kind)
    expect(HINT_LABELS[kind as keyof typeof HINT_LABELS]).toBeTruthy()
  })

  it.each([
    [['Users', 'demo', 'Documents', 'node_modules.txt']],
    [['Users', 'demo', 'work', 'Temp']],
    [['Users', 'demo', 'AppData', 'Local', 'Temp', 'deep', 'Temp']],
    [['ProgramData', 'Package Cache']],
    [['Users', 'demo', 'Pictures', 'Cache']],
    [['Users', 'demo', 'rust', 'target']],
  ])('%j is not a hint', (segs) => {
    expect(hintOf(segs, folder(segs.at(-1) as string), null, NOW)).toBeNull()
  })

  it('takes a file named node_modules for nothing', () => {
    expect(hintOf(['a', 'node_modules'], file('node_modules', 5), null, NOW)).toBeNull()
  })

  it('takes target beside Cargo.toml, and Library in a Unity project', () => {
    expect(hintOf(['p', 'target'], folder('target'), folder('p', MARK.cargo), NOW)).toBe('deps')
    expect(hintOf(['p', 'Library'], folder('Library'), folder('p', MARK.unity), NOW)).toBe('deps')
    expect(hintOf(['p', 'Library'], folder('Library'), folder('p'), NOW)).toBeNull()
  })

  it('takes a folder carrying CACHEDIR.TAG for a cache', () => {
    expect(hintOf(['x', 'y'], folder('y', MARK.cachedirTag), null, NOW)).toBe('package-cache')
  })

  it('takes the virtual disks of Docker and WSL', () => {
    const vhdx = file('docker_data.vhdx', 38e9)
    expect(
      hintOf(
        ['Users', 'd', 'AppData', 'Local', 'Docker', 'wsl', 'disk', 'docker_data.vhdx'],
        vhdx,
        null,
        NOW,
      ),
    ).toBe('disk-image')
    expect(hintOf(['x', 'ext4.vhdx'], file('ext4.vhdx', 9e9), null, NOW)).toBe('disk-image')
  })

  it('takes what lay untouched in Downloads for half a year', () => {
    const segs = ['Users', 'demo', 'Downloads', 'ubuntu.iso']
    expect(hintOf(segs, file('ubuntu.iso', 6e9, NOW - 200 * DAY), null, NOW)).toBe('old-download')
    expect(hintOf(segs, file('ubuntu.iso', 6e9, NOW - 10 * DAY), null, NOW)).toBeNull()
  })
})

describe('hintsIn', () => {
  it('lists matches largest first and never one inside another', () => {
    const tree = dir('C:', [
      dir('Users', [
        dir('demo', [
          dir('src', [
            dir('node_modules', [dir('pkg', [dir('node_modules', [file('a', 10)])])], {
              disk: 500,
            }),
          ]),
          dir('AppData', [dir('Local', [dir('Temp', [file('x', 900)])])]),
        ]),
      ]),
    ])
    const rows = hintsIn(tree, [], [], NOW, 5)
    expect(rows.map((r) => [r.at.join('/'), r.kind])).toEqual([
      ['Users/demo/AppData/Local/Temp', 'temp'],
      ['Users/demo/src/node_modules', 'deps'],
    ])
  })

  it('sends the top on disk and the top in apparent size, for APPARENT to sort', () => {
    const caches = Array.from({ length: 3 }, (_, i) =>
      dir(`proj${i}`, [dir('node_modules', [file('a', 100 + i)])]),
    )
    // Online-only: small on disk, large in apparent size.
    const cloud = dir('cloud', [dir('node_modules', [file('b', 1, 1, 10_000)])])
    const rows = hintsIn(dir('C:', [...caches, cloud]), [], [], NOW, 2)
    expect(rows.map((r) => r.at[0])).toEqual(['proj2', 'proj1', 'cloud'])
  })

  it('matches by the place on the volume when the root is a folder', () => {
    const tree = dir('demo', [dir('AppData', [dir('Local', [dir('Temp', [file('x', 9)])])])])
    const rows = hintsIn(tree, ['Users', 'demo'], [], NOW, 5)
    expect(rows.map((r) => r.at.join('/'))).toEqual(['AppData/Local/Temp'])
  })
})
