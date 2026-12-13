import { grewLookup, grownFolders, growthThreshold } from '@shared/diskmap/growth'
import type { DirNode } from '@shared/diskmap/model'
import { findAt, spliceAt, trimTree } from '@shared/diskmap/tree'
import { describe, expect, it } from 'vitest'
import { dir, file } from './support/diskmap.js'

const GB = 1e9
const MB = 1e6

describe('growthThreshold', () => {
  it('follows the scanned root: 300 MB on a drive, 30 MB on 3 GB, never under 1 MB', () => {
    expect(growthThreshold(240 * GB)).toBe(300 * MB)
    expect(growthThreshold(3 * GB)).toBe(30 * MB)
    expect(growthThreshold(20 * MB)).toBe(1 * MB)
  })
})

const lastScan = (): DirNode =>
  dir('r', [
    dir('Users', [dir('demo', [dir('lab', [file('ckpt', 1 * GB)]), file('old', 2 * GB)])]),
    dir('Windows', [file('sys', 10 * GB)]),
  ])

const thisScan = (): DirNode =>
  dir('r', [
    dir('Users', [
      dir('demo', [
        dir('lab', [file('ckpt', 5 * GB)]),
        file('old', 2 * GB),
        dir('new', [file('n', 1 * GB)]),
      ]),
    ]),
    dir('Windows', [file('sys', 10.1 * GB)]),
  ])

describe('grewLookup', () => {
  it('answers the difference for a path in both scans', () => {
    const grew = grewLookup(lastScan())
    expect(grew(['Users', 'demo', 'lab'], 5 * GB)).toBe(4 * GB)
  })

  it('counts a folder the last scan had no room for as unknown, one it saw whole as new', () => {
    const grew = grewLookup(lastScan())
    expect(grew(['Users', 'demo', 'new'], 1 * GB)).toBe(1 * GB)
    const cut = trimTree(lastScan(), 3)
    const unsure = grewLookup(cut)
    expect(unsure(['Users', 'demo', 'lab'], 5 * GB)).toBeNull()
  })

  it('knows nothing without a last scan', () => {
    expect(grewLookup(null)(['Users'], 1)).toBeNull()
  })
})

describe('grownFolders', () => {
  it('lists the deepest folders that grew past the threshold, not their ancestors', () => {
    const rows = grownFolders(thisScan(), lastScan(), [], 5)
    expect(rows.map((r) => r.at.join('/'))).toEqual(['Users/demo/lab', 'Users/demo/new'])
    expect(rows[0]?.grew).toBe(4 * GB)
  })

  it('stays inside the folder opened', () => {
    expect(grownFolders(thisScan(), lastScan(), ['Windows'], 5)).toEqual([])
  })

  it('stays quick on a folder of 20,000 folders, as WinSxS is', () => {
    const wide = (grow: number) =>
      dir('r', [
        dir(
          'WinSxS',
          Array.from({ length: 20_000 }, (_, i) => dir(`c${i}`, [file('f', 2 * MB + grow)])),
        ),
      ])
    const before = wide(0)
    const now = wide(0)
    const started = performance.now()
    grownFolders(now, before, [], 8)
    // A search along the kids for each of them took seconds; a map of them takes milliseconds.
    expect(performance.now() - started).toBeLessThan(500)
  })

  it('keeps the last full scan as the base after a partial rescan', () => {
    const now = thisScan()
    spliceAt(now, ['Users', 'demo', 'lab'], dir('lab', [file('ckpt', 6 * GB)]))
    const rows = grownFolders(now, lastScan(), [], 5)
    expect(rows[0]).toEqual({ at: ['Users', 'demo', 'lab'], grew: 5 * GB })
    expect((findAt(lastScan(), ['Users', 'demo', 'lab']) as DirNode).disk).toBe(1 * GB)
  })
})
