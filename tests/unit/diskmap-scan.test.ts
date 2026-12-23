import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MARK } from '@shared/diskmap/hints'
import type { DirNode, FileNode } from '@shared/diskmap/model'
import { findAt } from '@shared/diskmap/tree'
import { afterEach, describe, expect, it } from 'vitest'
import {
  type MemDir,
  memDir,
  memFile,
  memLink,
  memoryFs,
} from '../../src/services/diskmap/memory-fs'
import { allocatedBlocks, nodeScanFs } from '../../src/services/diskmap/node-fs'
import { type ScanControl, type ScanProgress, scanFolder } from '../../src/services/diskmap/scan'

const MB = 1e6

function control(): ScanControl & { resume: () => void } {
  let wake: (() => void) | null = null
  const c = {
    stopped: false,
    paused: false,
    resumed: () =>
      new Promise<void>((resolve) => {
        wake = resolve
      }),
    resume: () => {
      c.paused = false
      wake?.()
    },
  }
  return c
}

async function scan(root: MemDir, extra: Partial<Parameters<typeof scanFolder>[0]> = {}) {
  let clock = 0
  const progress: ScanProgress[] = []
  const fs = memoryFs(root, 'R:\\', { onLstat: () => (clock += 1) })
  const result = await scanFolder({
    fs,
    path: 'R:\\',
    name: 'R:',
    now: () => clock,
    control: control(),
    onProgress: (p) => progress.push(p),
    ...extra,
  })
  return { result, progress }
}

const tree = async (root: MemDir) => {
  const { result } = await scan(root)
  if (!result.ok) throw new Error(result.reason)
  return result.tree
}

describe('scanFolder', () => {
  it('sums the size on disk and the apparent size, both', async () => {
    const t = await tree(
      memDir({ a: memFile(1000, { blocks: 8 }), b: memFile(5000, { blocks: 0 }) }),
    )
    expect(t.disk).toBe(8 * 512)
    expect(t.app).toBe(6000)
    expect(t.files).toBe(2)
  })

  it('takes the length on disk where the file system gives no blocks, never NaN', async () => {
    const t = await tree(memDir({ a: memFile(1000, { blocks: undefined }) }))
    expect(t.disk).toBe(1000)
  })

  it('counts a hard link once, by device and file id together', async () => {
    const t = await tree(
      memDir({
        a: memFile(4096, { ino: 7n, nlink: 2 }),
        b: memFile(4096, { ino: 7n, nlink: 2 }),
        // Equal in the low 53 bits, different above: two files.
        c: memFile(4096, { ino: 1n, nlink: 2 }),
        d: memFile(4096, { ino: 1n + (1n << 53n), nlink: 2 }),
      }),
    )
    expect(t.files).toBe(3)
    expect(t.app).toBe(3 * 4096)
  })

  it('follows no link or junction, and stays on the volume', async () => {
    const t = await tree(
      memDir({
        link: memLink(),
        mnt: memDir({ huge: memFile(9e9) }, { dev: 99 }),
        here: memDir({ x: memFile(10) }),
      }),
    )
    expect(t.kids.map((k) => k.name)).toEqual(['here'])
    expect(t.app).toBe(10)
  })

  it('marks a folder it may not read, counts it, and goes on', async () => {
    const t = await tree(
      memDir({ secret: memDir({}, { denied: true }), open: memDir({ f: memFile(5) }) }),
    )
    const secret = findAt(t, ['secret']) as DirNode
    expect(secret.locked).toBe(true)
    expect(t.denied).toBe(1)
    expect(t.app).toBe(5)
  })

  it('keeps what it read of a folder whose listing broke off, marks it, and goes on', async () => {
    const t = await tree(
      memDir({
        pulled: memDir({ a: memFile(5), b: memFile(7), c: memFile(11) }, { breaksAfter: 2 }),
        open: memDir({ f: memFile(13) }),
      }),
    )
    const pulled = findAt(t, ['pulled']) as DirNode
    expect(pulled.app).toBe(12)
    expect(pulled.denied).toBe(1)
    expect(t.denied).toBe(1)
    expect(t.app).toBe(25)
  })

  it('passes over what went while it was read', async () => {
    const t = await tree(memDir({ gone: memFile(5, { vanish: true }), kept: memFile(7) }))
    expect(t.files).toBe(1)
  })

  it('answers denied and not-found for the root itself', async () => {
    expect((await scan(memDir({}, { denied: true }))).result).toEqual({
      ok: false,
      reason: 'denied',
    })
    const missing = await scanFolder({
      fs: memoryFs(memDir({}), 'R:\\'),
      path: 'R:\\nowhere',
      name: 'nowhere',
      now: () => 0,
      control: control(),
      onProgress: () => {},
    })
    expect(missing).toEqual({ ok: false, reason: 'not-found' })
  })

  it('keeps every file of 10 MB as a node, eight more, and the rest as one sum', async () => {
    const files: Record<string, ReturnType<typeof memFile>> = {}
    for (let i = 0; i < 3; i += 1) files[`big${i}.iso`] = memFile(20 * MB)
    for (let i = 0; i < 20; i += 1) files[`mid${i}.bin`] = memFile(2 * MB + i)
    for (let i = 0; i < 100; i += 1) files[`tiny${i}.txt`] = memFile(100)
    const t = await tree(memDir(files))
    const nodes = t.kids.filter((k): k is FileNode => k.k === 'f')
    expect(nodes.filter((n) => n.name.startsWith('big'))).toHaveLength(3)
    expect(nodes.filter((n) => n.name.startsWith('mid'))).toHaveLength(8)
    expect(nodes.some((n) => n.name.startsWith('tiny'))).toBe(false)
    const sum = nodes.reduce((s, n) => s + n.app, 0) + (t.rest?.app ?? 0)
    expect(sum).toBe(t.app)
    expect(t.rest?.files).toBe(112)
    expect(t.types.archive?.[1]).toBe(60 * MB)
  })

  it('makes no node of a file under 1% of its folder or under 64 KB', async () => {
    const t = await tree(memDir({ a: memFile(50_000), b: memFile(9 * MB), c: memFile(9 * MB) }))
    expect(t.kids.map((k) => k.name).sort()).toEqual(['b', 'c'])
  })

  it('marks folders by what lies in them: Cargo.toml, CACHEDIR.TAG, a Unity project', async () => {
    const t = await tree(
      memDir({
        rust: memDir({ 'Cargo.toml': memFile(10), target: memDir({}) }),
        cache: memDir({ 'CACHEDIR.TAG': memFile(10) }),
        game: memDir({ ProjectSettings: memDir({}), Library: memDir({}) }),
      }),
    )
    expect(((findAt(t, ['rust']) as DirNode).marks ?? 0) & MARK.cargo).toBeTruthy()
    expect(((findAt(t, ['cache']) as DirNode).marks ?? 0) & MARK.cachedirTag).toBeTruthy()
    expect(((findAt(t, ['game']) as DirNode).marks ?? 0) & MARK.unity).toBeTruthy()
  })

  it('takes the newest file for a folder age', async () => {
    const t = await tree(
      memDir({ d: memDir({ a: memFile(1, { mtime: 50 }), b: memFile(1, { mtime: 70 }) }) }),
    )
    expect(t.mtime).toBe(70)
  })

  it('stops inside a huge folder within 256 entries, and leaves no result', async () => {
    const files: Record<string, ReturnType<typeof memFile>> = {}
    for (let i = 0; i < 5000; i += 1) files[`f${i}`] = memFile(10)
    const c = control()
    let read = 0
    const fs = memoryFs(memDir({ big: memDir(files) }), 'R:\\', {
      onLstat: () => {
        read += 1
        if (read === 100) c.stopped = true
      },
    })
    const result = await scanFolder({
      fs,
      path: 'R:\\',
      name: 'R:',
      now: () => 0,
      control: c,
      onProgress: () => {},
    })
    expect(result).toEqual({ ok: false, reason: 'stopped' })
    expect(read).toBeLessThanOrEqual(100 + 256)
  })

  it('pauses inside a huge folder, and goes on where it was', async () => {
    const files: Record<string, ReturnType<typeof memFile>> = {}
    for (let i = 0; i < 3000; i += 1) files[`f${i}`] = memFile(10)
    const c = control()
    let read = 0
    let atPause = 0
    const fs = memoryFs(memDir({ big: memDir(files) }), 'R:\\', {
      onLstat: () => {
        read += 1
        if (read === 100) c.paused = true
      },
    })
    const running = scanFolder({
      fs,
      path: 'R:\\',
      name: 'R:',
      now: () => 0,
      control: c,
      onProgress: () => {},
    })
    for (let i = 0; i < 50; i += 1) await new Promise((r) => setImmediate(r))
    atPause = read
    expect(atPause).toBeLessThanOrEqual(100 + 256)
    for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r))
    expect(read).toBe(atPause)
    c.resume()
    const result = await running
    expect(result.ok && result.tree.files).toBe(3000)
  })

  it('tells its progress at most every 250 ms', async () => {
    const files: Record<string, ReturnType<typeof memFile>> = {}
    for (let i = 0; i < 2000; i += 1) files[`f${i}`] = memFile(10)
    // The clock moves one millisecond a file: 2000 ms in all.
    const { progress } = await scan(memDir({ a: memDir(files) }))
    expect(progress.length).toBeLessThanOrEqual(2000 / 250 + 1)
    expect(progress.length).toBeGreaterThanOrEqual(2)
    expect(progress.at(-1)?.files).toBeGreaterThan(0)
  })

  it('tells each top folder as it is done, for the map to fill in', async () => {
    const done: string[] = []
    await scan(memDir({ a: memDir({ x: memFile(1) }), b: memDir({ y: memFile(1) }) }), {
      onTop: (kid) => done.push(kid.name),
    })
    expect(done.sort()).toEqual(['a', 'b'])
  })

  it('marks a partial scan as counting hard links within the folder', async () => {
    const { result } = await scan(memDir({ a: memFile(1) }), { partial: true })
    expect(result.ok && result.tree.links).toBe('within')
  })
})

describe('allocatedBlocks', () => {
  it('drops the allocation Windows makes up for a small file', () => {
    // As read from C:\$WINDOWS.~BT\Sources\Panther: 5.9 EB, 30 PB, and 468 GB, less than a drive.
    expect(allocatedBlocks(206n, 11604454968571809n, 'win32')).toBe(0n)
    expect(allocatedBlocks(64n, 30681223439843328n / 512n, 'win32')).toBe(0n)
    expect(allocatedBlocks(152n, 468158316544n / 512n, 'win32')).toBe(0n)
  })

  it('keeps every allocation that can be true', () => {
    expect(allocatedBlocks(206n, 0n, 'win32')).toBe(0n)
    expect(allocatedBlocks(864n, 8n, 'win32')).toBe(8n)
    // One 2 MB cluster, the largest there is.
    expect(allocatedBlocks(3000n, 4096n, 'win32')).toBe(4096n)
    // Set aside for a download not begun, and a large file.
    expect(allocatedBlocks(0n, 2_000_000n, 'win32')).toBe(2_000_000n)
    expect(allocatedBlocks(1_000_000_000n, 1_953_128n, 'win32')).toBe(1_953_128n)
    expect(allocatedBlocks(206n, 2_000_000n, 'linux')).toBe(2_000_000n)
    expect(allocatedBlocks(206n, undefined, 'win32')).toBeUndefined()
  })
})

describe('scanFolder on the real file system', () => {
  let dir = ''
  afterEach(() => {
    if (dir !== '') rmSync(dir, { recursive: true, force: true })
  })

  it('reads a temp folder: hard links once, links not followed', async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'elecdex-diskmap-'))
    mkdirSync(path.join(dir, 'sub'))
    writeFileSync(path.join(dir, 'sub', 'a.txt'), 'x'.repeat(5000))
    linkSync(path.join(dir, 'sub', 'a.txt'), path.join(dir, 'b.txt'))
    // A junction needs no privilege on Windows; elsewhere it is a symbolic link.
    symlinkSync(path.join(dir, 'sub'), path.join(dir, 'loop'), 'junction')
    const result = await scanFolder({
      fs: nodeScanFs,
      path: dir,
      name: path.basename(dir),
      now: () => Date.now(),
      control: control(),
      onProgress: () => {},
    })
    if (!result.ok) throw new Error(result.reason)
    expect(result.tree.files).toBe(1)
    expect(result.tree.app).toBe(5000)
    expect(result.tree.kids.some((k) => k.name === 'loop')).toBe(false)
    expect(Number.isFinite(result.tree.disk)).toBe(true)
  })
})
