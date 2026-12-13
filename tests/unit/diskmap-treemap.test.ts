import { formatBytes, scanEstimate, signedBytes } from '@shared/diskmap/format'
import type { ViewNode } from '@shared/diskmap/model'
import { layoutMap, squarify } from '@shared/diskmap/treemap'
import { typeOf } from '@shared/diskmap/types'
import { describe, expect, it } from 'vitest'

describe('squarify', () => {
  it('gives each item an area in proportion to its value, inside the box', () => {
    const rects = squarify([6, 6, 4, 3, 2, 2, 1], { x: 0, y: 0, w: 600, h: 400 })
    const total = 24
    for (const [i, r] of rects.entries()) {
      const v = [6, 6, 4, 3, 2, 2, 1][r.index] as number
      expect(r.w * r.h).toBeCloseTo((v / total) * 600 * 400, 3)
      expect(r.x).toBeGreaterThanOrEqual(-1e-9)
      expect(r.y + r.h).toBeLessThanOrEqual(400 + 1e-6)
      expect(i).toBeLessThan(7)
    }
    expect(rects).toHaveLength(7)
  })

  it('keeps the cells near square', () => {
    const rects = squarify([5, 5, 5, 5], { x: 0, y: 0, w: 400, h: 400 })
    for (const r of rects) expect(Math.max(r.w / r.h, r.h / r.w)).toBeLessThan(1.01)
  })

  it('leaves out what is zero, and draws nothing in an empty box', () => {
    expect(squarify([0, 3], { x: 0, y: 0, w: 10, h: 10 }).map((r) => r.index)).toEqual([1])
    expect(squarify([1], { x: 0, y: 0, w: 0, h: 10 })).toEqual([])
  })
})

const node = (name: string, disk: number, kids?: ViewNode[]): ViewNode => ({
  k: kids === undefined ? 'f' : 'd',
  name,
  disk,
  app: disk,
  files: 1,
  dirs: 0,
  mtime: 0,
  type: 'other',
  grew: null,
  ...(kids === undefined ? {} : { kids }),
})

describe('layoutMap', () => {
  const opts = { size: 'disk' as const, rem: 16 }

  it('nests a folder only where its cell has room for its header and its inside', () => {
    const root = node('r', 100, [
      node('big', 90, [node('a', 50), node('b', 40)]),
      node('tiny', 10, [node('c', 10)]),
    ])
    const cells = layoutMap(root, { w: 800, h: 400 }, opts)
    expect(cells.map((c) => c.path.join('/'))).toContain('big/a')
    const small = layoutMap(root, { w: 80, h: 40 }, opts)
    expect(small.map((c) => c.path.join('/'))).toEqual(['big', 'tiny'])
  })

  it('lumps the cells too small to see into one +N small cell', () => {
    const kids = [node('big', 1e6), ...Array.from({ length: 30 }, (_, i) => node(`s${i}`, 1))]
    const cells = layoutMap(node('r', 1e6 + 30, kids), { w: 300, h: 200 }, opts)
    const small = cells.find((c) => c.node.k === 's')
    expect(small?.node.count).toBe(30)
    expect(cells.length).toBe(2)
  })

  it('sizes by apparent when asked', () => {
    const kids = [{ ...node('cloud', 1), app: 100 }, node('local', 100)]
    const cells = layoutMap(node('r', 101, kids), { w: 200, h: 100 }, { ...opts, size: 'apparent' })
    const [a, b] = cells
    expect((a?.w ?? 0) * (a?.h ?? 0)).toBeCloseTo((b?.w ?? 0) * (b?.h ?? 0), 0)
  })
})

describe('typeOf', () => {
  it.each([
    ['clip.MP4', 'video'],
    ['img.raw', 'image'],
    ['song.flac', 'audio'],
    ['b.7z', 'archive'],
    ['x.ts', 'code'],
    ['app.exe', 'app'],
    ['r.pdf', 'doc'],
    ['k.sys', 'system'],
    ['d.vhdx', 'disk image'],
    ['noext', 'other'],
    ['.bashrc', 'other'],
  ])('%s is %s', (name, type) => {
    expect(typeOf(name)).toBe(type)
  })
})

describe('format', () => {
  it('writes sizes in decimal units', () => {
    expect(formatBytes(249e9)).toBe('249 GB')
    expect(formatBytes(38.2e9)).toBe('38.2 GB')
    expect(formatBytes(512e6)).toBe('512 MB')
    expect(formatBytes(4e3)).toBe('4 KB')
    expect(formatBytes(12)).toBe('12 B')
    expect(signedBytes(2e9)).toBe('+2.0 GB')
    expect(signedBytes(-2e9)).toBe('−2.0 GB')
  })

  it('estimates a scan by the used space, at 3 GB a second', () => {
    expect(scanEstimate(205e9)).toBe('ABOUT A MINUTE')
    expect(scanEstimate(9e9)).toBe('A FEW SECONDS')
    expect(scanEstimate(900e9)).toBe('ABOUT 5 MINUTES')
  })
})
