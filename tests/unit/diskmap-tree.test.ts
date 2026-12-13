import { type DirNode, isAtPath, MAX_AT_DEPTH } from '@shared/diskmap/model'
import { countNodes, findAt, largestFiles, spliceAt, trimTree, viewOf } from '@shared/diskmap/tree'
import { describe, expect, it } from 'vitest'
import { dir, file } from './support/diskmap.js'

const sample = (): DirNode =>
  dir('C:', [
    dir('Users', [
      dir('demo', [file('big.iso', 6000), dir('cache', [file('a.bin', 900)], { disk: 100 })]),
    ]),
    dir('Windows', [file('x.sys', 2000)], { disk: 500, files: 40 }),
    file('swap.sys', 300),
  ])

describe('isAtPath', () => {
  it('takes names from the root', () => {
    expect(isAtPath([])).toBe(true)
    expect(isAtPath(['Users', 'demo', 'My Files'])).toBe(true)
  })

  it.each([
    ['not an array', 'Users'],
    ['a number', [1]],
    ['an empty name', ['']],
    ['dot', ['.']],
    ['dot dot', ['Users', '..']],
    ['a slash', ['a/b']],
    ['a backslash', ['a\\b']],
    ['a NUL', ['a\0']],
    ['too long', ['x'.repeat(256)]],
    ['too deep', Array.from({ length: MAX_AT_DEPTH + 1 }, () => 'a')],
  ])('refuses %s', (_why, value) => {
    expect(isAtPath(value)).toBe(false)
  })
})

describe('findAt', () => {
  it('walks names, and says null for what is not there', () => {
    const root = sample()
    expect(findAt(root, [])).toBe(root)
    expect(findAt(root, ['Users', 'demo', 'big.iso'])?.disk).toBe(6000)
    expect(findAt(root, ['Users', 'nobody'])).toBeNull()
    expect(findAt(root, ['swap.sys', 'inside'])).toBeNull()
  })
})

describe('spliceAt', () => {
  it('replaces a folder and puts its ancestors right: totals, counts, types, newest', () => {
    const root = sample()
    const before = root.disk
    const fresh = dir('demo', [dir('cache', [], { disk: 50, mtime: 9 })])
    fresh.types = { video: [50, 50] }
    expect(spliceAt(root, ['Users', 'demo'], fresh)).toBe(true)
    const users = findAt(root, ['Users']) as DirNode
    expect(users.disk).toBe(50)
    expect(root.disk).toBe(before - 7000 + 50)
    expect(root.mtime).toBe(9)
    expect(root.types.video).toEqual([50, 50])
    // The old folder's files and types are gone from every ancestor.
    expect(root.types.other?.[0]).toBe(before - 7000)
    expect(root.files).toBe(sample().files - 3 + 1)
    expect(findAt(root, ['Users', 'demo', 'big.iso'])).toBeNull()
    expect((findAt(root, ['Users', 'demo']) as DirNode).name).toBe('demo')
  })

  it('refuses a path that is not a folder in the tree', () => {
    const root = sample()
    expect(spliceAt(root, ['Users', 'nobody'], dir('nobody', []))).toBe(false)
    expect(spliceAt(root, ['swap.sys'], dir('swap.sys', []))).toBe(false)
    expect(spliceAt(root, [], dir('C:', []))).toBe(false)
  })
})

describe('trimTree', () => {
  it('keeps the largest nodes, parents first, and adds what it drops to the parent rest', () => {
    const root = sample()
    const trimmed = trimTree(root, 4)
    expect(countNodes(trimmed)).toBe(4)
    // Totals never change: what is dropped is still counted in its parent.
    expect(trimmed.disk).toBe(root.disk)
    expect(trimmed.files).toBe(root.files)
    const users = findAt(trimmed, ['Users']) as DirNode
    expect(users.disk).toBe(7000)
    // big.iso (6000) and Windows (2500) are kept; the cache folder went into demo's rest.
    expect(findAt(trimmed, ['Users', 'demo', 'big.iso'])).not.toBeNull()
    expect(findAt(trimmed, ['Users', 'demo', 'cache'])).toBeNull()
    const demo = findAt(trimmed, ['Users', 'demo']) as DirNode
    expect(demo.rest?.disk).toBe(1000)
    expect(demo.rest?.dirs).toBe(1)
    expect(demo.rest?.cut).toBe(1)
    // The original is untouched.
    expect(findAt(root, ['Users', 'demo', 'cache'])).not.toBeNull()
  })

  it('never keeps a child without its parent', () => {
    const deep = dir('r', [dir('a', [dir('b', [file('huge', 1e9)])]), file('mid', 1e6)])
    const trimmed = trimTree(deep, 2)
    expect(findAt(trimmed, ['a', 'b'])).not.toBeNull()
    expect(findAt(trimmed, ['a', 'b', 'huge'])).toBeNull()
    expect(findAt(trimmed, ['mid'])).toBeNull()
    expect(trimmed.rest?.disk).toBe(1e6)
  })
})

describe('viewOf', () => {
  it('sends the folder down to the depth asked, and marks where it stopped', () => {
    const view = viewOf(sample(), [], 1)
    expect(view?.kids?.map((k) => k.name)).toEqual(['Users', 'Windows', 'swap.sys'])
    const users = view?.kids?.[0]
    expect(users?.kids).toBeUndefined()
    expect(users?.more).toBe(true)
  })

  it('answers null for a path not in the tree', () => {
    expect(viewOf(sample(), ['nowhere'], 2)).toBeNull()
  })

  it('lumps what is under 0.2% of the folder into one small group per parent', () => {
    const kids = [file('big', 100_000), ...Array.from({ length: 5 }, (_, i) => file(`s${i}`, 10))]
    const view = viewOf(dir('r', [dir('a', kids)]), [], 3)
    const a = view?.kids?.[0]
    expect(a?.kids?.map((k) => k.k)).toEqual(['f', 's'])
    const small = a?.kids?.[1]
    expect(small?.count).toBe(5)
    expect(small?.disk).toBe(50)
  })

  it('shows the rest of a folder as one node', () => {
    const view = viewOf(sample(), ['Windows'], 1)
    const rest = view?.kids?.find((k) => k.k === 'r')
    expect(rest?.disk).toBe(500)
    expect(rest?.files).toBe(40)
  })

  it('asks what grew for every folder and file it sends', () => {
    const asked: string[] = []
    viewOf(sample(), [], 2, (at) => {
      asked.push(at.join('/'))
      return 1
    })
    expect(asked).toContain('Users/demo')
    expect(asked).toContain('swap.sys')
  })
})

describe('largestFiles', () => {
  it('lists the file nodes under a folder, largest first, by disk or by apparent', () => {
    const root = dir('r', [file('a', 10, 1, 900), file('b', 500), dir('d', [file('c', 300)])])
    const rows = largestFiles(root, 2)
    expect(rows.map((r) => r.at.join('/')).sort()).toEqual(['a', 'b', 'd/c'])
    expect(largestFiles(findAt(root, ['d']) as DirNode, 5).map((r) => r.at)).toEqual([['c']])
  })
})
