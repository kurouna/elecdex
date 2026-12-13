import type { DirNode, DiskMapBoard, DiskView } from '@shared/diskmap/model'
import type { FromWorker, ToWorker } from '@shared/diskmap/protocol'
import { findAt } from '@shared/diskmap/tree'
import { describe, expect, it } from 'vitest'
import {
  type CacheEntry,
  type CacheStore,
  DiskMapService,
  type RootRecord,
  type WorkerLink,
} from '../../src/main/diskmap/service'
import { dir, file } from './support/diskmap.js'

const GB = 1e9

class FakeWorker implements WorkerLink {
  readonly got: ToWorker[] = []
  killed = false
  #message: (m: FromWorker) => void = () => {}
  #exit: (code: number) => void = () => {}
  post(m: ToWorker): void {
    this.got.push(m)
  }
  onMessage(fn: (m: FromWorker) => void): void {
    this.#message = fn
  }
  onExit(fn: (code: number) => void): void {
    this.#exit = fn
  }
  kill(): void {
    this.killed = true
    this.#exit(0)
  }
  say(m: FromWorker): void {
    this.#message(m)
  }
  crash(): void {
    this.#exit(1)
  }
}

class MemoryCache implements CacheStore {
  readonly current = new Map<string, CacheEntry>()
  readonly previous = new Map<string, CacheEntry>()
  load(id: string) {
    return this.current.get(id) ?? null
  }
  loadPrevious(id: string) {
    return this.previous.get(id) ?? null
  }
  saveWhole(id: string, entry: CacheEntry) {
    const was = this.current.get(id)
    if (was) this.previous.set(id, was)
    this.current.set(id, entry)
  }
  saveCurrent(id: string, entry: CacheEntry) {
    this.current.set(id, entry)
  }
  forget(id: string) {
    this.current.delete(id)
    this.previous.delete(id)
  }
}

const ROOTS: Record<string, RootRecord> = {
  c: { id: 'c', path: 'C:\\', label: 'C:', kind: 'drive', base: [] },
  d: { id: 'd', path: 'D:\\', label: 'D:', kind: 'drive', base: [] },
}

function rig() {
  const workers: FakeWorker[] = []
  const cache = new MemoryCache()
  const boards: [string, DiskMapBoard][] = []
  const timers: { fn: () => void; at: number }[] = []
  const volumes: number[] = []
  let clock = 1_000
  const service = new DiskMapService<string>({
    root: (id) => ROOTS[id] ?? null,
    cache,
    spawn: () => {
      const w = new FakeWorker()
      workers.push(w)
      return w
    },
    volume: async () => {
      volumes.push(clock)
      return { total: 300 * GB, free: 50 * GB }
    },
    now: () => clock,
    send: (page, board) => boards.push([page, structuredClone(board)]),
    setTimer: (fn, ms) => {
      const t = { fn, at: clock + ms }
      timers.push(t)
      return t
    },
    clearTimer: (t) => {
      const i = timers.indexOf(t as never)
      if (i >= 0) timers.splice(i, 1)
    },
  })
  const advance = (ms: number) => {
    clock += ms
    for (const t of [...timers]) {
      if (t.at <= clock) {
        timers.splice(timers.indexOf(t), 1)
        t.fn()
      }
    }
  }
  const settle = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve()
  }
  return {
    service,
    workers,
    cache,
    boards,
    volumes,
    advance,
    settle,
    tick: (ms: number) => (clock += ms),
  }
}

const cTree = (lab = 1 * GB): DirNode =>
  dir('C:\\', [
    dir('Users', [dir('demo', [dir('lab', [file('ckpt', lab)]), file('big.iso', 6 * GB)])]),
    dir('Windows', [file('sys', 10 * GB)]),
  ])

/** Answers the worker's view with what `tree` holds, as the real one does. */
async function answerViews(w: FakeWorker, live = false) {
  const { describeAt } = await import('@shared/diskmap/tree')
  for (const m of w.got) {
    if (m.t !== 'view') continue
    w.say({
      t: 'view',
      nonce: m.nonce,
      body: describeAt(cTree(), m.at, m.depth, m.base, m.now),
      live,
    })
  }
}

describe('DiskMapService', () => {
  it('scans only on a press, in one worker, and keeps the whole result as the cache', async () => {
    const { service, workers, cache } = rig()
    expect(workers).toHaveLength(0)
    expect(service.scan('c', null)).toEqual({ ok: true })
    expect(workers[0]?.got[0]).toEqual({ t: 'scan', rootId: 'c', path: 'C:\\', at: null })
    workers[0]?.say({ t: 'done', rootId: 'c', at: null, tree: cTree(), whole: true, ms: 72_000 })
    expect(cache.load('c')?.tree.disk).toBe(17 * GB)
    expect(cache.load('c')?.ms).toBe(72_000)
  })

  it('refuses a second scan anywhere while one runs, naming the root it is busy with', () => {
    const { service, workers } = rig()
    service.scan('c', null)
    expect(service.scan('d', null)).toEqual({ busy: 'c' })
    expect(service.scan('c', ['Users'])).toEqual({ busy: 'c' })
    expect(workers).toHaveLength(1)
  })

  it('refuses a root it does not know', () => {
    const { service } = rig()
    expect(service.scan('nope', null)).toEqual({ problem: 'not-found' })
  })

  it('turns the current scan into the previous one only on a whole scan', async () => {
    const { service, workers, cache } = rig()
    service.scan('c', null)
    workers[0]?.say({ t: 'done', rootId: 'c', at: null, tree: cTree(1 * GB), whole: true, ms: 1 })
    service.scan('c', null)
    workers[0]?.say({ t: 'done', rootId: 'c', at: null, tree: cTree(5 * GB), whole: true, ms: 1 })
    expect(cache.loadPrevious('c')?.tree.disk).toBe(17 * GB)
    service.scan('c', ['Users', 'demo', 'lab'])
    workers[0]?.say({
      t: 'done',
      rootId: 'c',
      at: ['Users', 'demo', 'lab'],
      tree: cTree(9 * GB),
      whole: true,
      ms: 1,
    })
    expect(cache.loadPrevious('c')?.tree.disk).toBe(17 * GB)
    expect(cache.load('c')?.tree.disk).toBe(25 * GB)
  })

  it('puts RESCAN HERE into the cache itself when no worker holds the root, then ends that worker', async () => {
    const { service, workers, cache } = rig()
    cache.saveWhole('c', { scannedAt: 5, ms: 1, tree: cTree(1 * GB), volume: null })
    cache.saveWhole('c', { scannedAt: 6, ms: 1, tree: cTree(1 * GB), volume: null })
    expect(service.scan('c', ['Users', 'demo', 'lab'])).toEqual({ ok: true })
    const w = workers[0] as FakeWorker
    w.say({
      t: 'done',
      rootId: 'c',
      at: ['Users', 'demo', 'lab'],
      tree: dir('lab', [file('ckpt', 4 * GB)]),
      whole: false,
      ms: 1,
    })
    const now = cache.load('c')
    expect(now?.tree.disk).toBe(20 * GB)
    expect((findAt(now?.tree as DirNode, ['Users']) as DirNode).disk).toBe(10 * GB)
    expect(now?.scannedAt).toBe(6)
    expect(cache.loadPrevious('c')?.tree.disk).toBe(17 * GB)
    expect(w.killed).toBe(true)
  })

  it('keeps nothing of a stopped scan, and a partial one leaves the folder as it was', () => {
    const { service, workers, cache } = rig()
    cache.saveWhole('c', { scannedAt: 6, ms: 1, tree: cTree(), volume: null })
    service.scan('c', ['Users'])
    service.stop('c')
    expect(workers[0]?.got.at(-1)).toEqual({ t: 'stop' })
    workers[0]?.say({ t: 'ended', rootId: 'c', at: ['Users'], reason: 'stopped' })
    expect(cache.load('c')?.tree.disk).toBe(17 * GB)
    expect(service.board().active).toBeNull()
    expect(service.board().outcomes.c?.kind).toBe('stopped')
  })

  it('tells the scan to every page seen on the root, and goes quiet for a page put away', () => {
    const { service, workers, boards } = rig()
    service.hold('p1', 'c')
    service.subscribe('p1', 'c')
    service.hold('p2', 'c')
    service.subscribe('p2', 'c')
    service.scan('c', null)
    workers[0]?.say({
      t: 'progress',
      rootId: 'c',
      progress: { files: 10, bytes: 5, current: 'C:\\Users', doneTop: 1 },
    })
    expect(
      boards
        .filter(([, b]) => b.active?.files === 10)
        .map(([p]) => p)
        .sort(),
    ).toEqual(['p1', 'p2'])
    service.unsubscribe('p2', 'c')
    boards.length = 0
    workers[0]?.say({
      t: 'progress',
      rootId: 'c',
      progress: { files: 20, bytes: 9, current: 'C:\\Users', doneTop: 1 },
    })
    expect(boards.map(([p]) => p)).toEqual(['p1'])
    // Put away, the scan goes on (§3.1): nothing was stopped.
    expect(workers[0]?.got.some((m) => m.t === 'stop')).toBe(false)
  })

  it('puts the percentage on the last scan, or the volume used, or nothing for a new folder', async () => {
    const { service, workers, cache, settle } = rig()
    service.scan('c', null)
    await settle()
    expect(service.board().active?.base).toBe(250 * GB)
    service.stop('c')
    workers[0]?.say({ t: 'ended', rootId: 'c', at: null, reason: 'stopped' })
    cache.saveWhole('c', { scannedAt: 6, ms: 1, tree: cTree(), volume: null })
    service.scan('c', null)
    await settle()
    expect(service.board().active?.base).toBe(17 * GB)
  })

  it('stops the scan and ends the worker once every pane of the root has closed, not on a remount', () => {
    const { service, workers, advance } = rig()
    service.hold('p1', 'c')
    service.scan('c', null)
    service.release('p1', 'c')
    service.hold('p1', 'c')
    advance(5_000)
    expect(workers[0]?.killed).toBe(false)
    service.release('p1', 'c')
    advance(5_000)
    expect(workers[0]?.killed).toBe(true)
    expect(service.board().active).toBeNull()
  })

  it('keeps the worker that scanned whole while a pane of its root is open', () => {
    const { service, workers, advance } = rig()
    service.hold('p1', 'c')
    service.scan('c', null)
    workers[0]?.say({ t: 'done', rootId: 'c', at: null, tree: cTree(), whole: true, ms: 1 })
    advance(60_000)
    expect(workers[0]?.killed).toBe(false)
    service.dropPage('p1')
    advance(5_000)
    expect(workers[0]?.killed).toBe(true)
  })

  it('says the scan failed when the worker dies, and keeps the last good tree', () => {
    const { service, workers, cache } = rig()
    cache.saveWhole('c', { scannedAt: 6, ms: 1, tree: cTree(), volume: null })
    service.scan('c', null)
    workers[0]?.crash()
    expect(service.board().outcomes.c?.kind).toBe('failed')
    expect(service.board().active).toBeNull()
    expect(cache.load('c')?.tree.disk).toBe(17 * GB)
    expect(service.scan('c', null)).toEqual({ ok: true })
    expect(workers).toHaveLength(2)
  })

  it('answers a view from the cache with what grew since the last whole scan', async () => {
    const { service, cache } = rig()
    cache.saveWhole('c', { scannedAt: 5, ms: 1, tree: cTree(1 * GB), volume: null })
    cache.saveWhole('c', { scannedAt: 6, ms: 1, tree: cTree(5 * GB), volume: null })
    const view = (await service.view('c', ['Users'], 3)) as DiskView
    expect(view.node.name).toBe('Users')
    expect(view.node.grew).toBe(4 * GB)
    expect(view.growth.map((g) => g.at.join('/'))).toEqual(['Users/demo/lab'])
    expect(view.previousAt).toBe(5)
    expect(view.live).toBe(false)
    expect(await service.view('c', ['nowhere'], 3)).toBe('not-found')
    expect(await service.view('d', [], 3)).toBeNull()
  })

  it('answers a view from the worker that holds the whole tree', async () => {
    const { service, workers, cache, settle } = rig()
    service.hold('p1', 'c')
    service.scan('c', null)
    const w = workers[0] as FakeWorker
    w.say({ t: 'done', rootId: 'c', at: null, tree: cTree(), whole: true, ms: 1 })
    cache.current.delete('c')
    cache.saveCurrent('c', { scannedAt: 6, ms: 1, tree: dir('C:\\', []), volume: null })
    const asked = service.view('c', ['Users'], 2)
    await settle()
    await answerViews(w)
    const view = (await asked) as DiskView
    expect(view.node.kids?.map((k) => k.name)).toEqual(['demo'])
  })

  it('reports what it watches: pages seen on a root, the scan under way', () => {
    const { service } = rig()
    expect(service.watching()).toEqual([])
    service.hold('p1', 'c')
    expect(service.watching()).toEqual([])
    service.subscribe('p1', 'c')
    service.scan('d', null)
    expect(service.watching()).toEqual(['scan d', 'seen c'])
  })

  it('takes RESCAN HERE at the root as the whole root, and only a folder its tree has', async () => {
    const { service, workers, cache } = rig()
    cache.saveWhole('c', { scannedAt: 6, ms: 1, tree: cTree(), volume: null })
    expect(await service.start('c', ['nowhere'])).toEqual({ problem: 'not-found' })
    expect(await service.start('c', ['Windows', 'sys'])).toEqual({ problem: 'not-found' })
    expect(workers).toHaveLength(0)
    expect(await service.start('c', [])).toEqual({ ok: true })
    expect(service.board().active?.at).toBeNull()
    expect(workers[0]?.got.at(-1)).toMatchObject({ t: 'scan', at: null })
    service.stop('c')
    workers[0]?.say({ t: 'ended', rootId: 'c', at: null, reason: 'stopped' })
    expect(await service.start('c', ['Users', 'demo'])).toEqual({ ok: true })
    expect(service.board().active?.at).toEqual(['Users', 'demo'])
  })

  it('tells where it reads from the root, never a path', () => {
    const { service } = rig()
    service.scan('c', null)
    expect(service.board().active?.current).toBe('')
  })

  it('ends a worker left holding nothing once the last pane of the root it scanned closes', () => {
    const { service, workers, advance } = rig()
    service.hold('p1', 'c')
    service.scan('c', null)
    workers[0]?.say({ t: 'ended', rootId: 'c', at: null, reason: 'stopped' })
    service.release('p1', 'c')
    advance(5_000)
    expect(workers[0]?.killed).toBe(true)
  })

  it("ends a worker whose held root has no pane left after another root's scan ends", () => {
    const { service, workers, advance } = rig()
    service.hold('p1', 'c')
    service.scan('c', null)
    workers[0]?.say({ t: 'done', rootId: 'c', at: null, tree: cTree(), whole: true, ms: 1 })
    service.hold('p2', 'd')
    service.scan('d', null)
    service.release('p1', 'c')
    advance(5_000)
    expect(workers[0]?.killed).toBe(false)
    // D's pane stays open: C's tree, which no pane shows, is not kept for it.
    workers[0]?.say({ t: 'ended', rootId: 'd', at: null, reason: 'denied' })
    expect(workers[0]?.killed).toBe(true)
  })

  it('keeps the worker through a scan that ends while its root is in its grace', () => {
    const { service, workers, advance } = rig()
    service.hold('p1', 'c')
    service.scan('c', null)
    workers[0]?.say({ t: 'done', rootId: 'c', at: null, tree: cTree(), whole: true, ms: 1 })
    service.hold('p2', 'd')
    service.scan('d', null)
    service.release('p1', 'c')
    workers[0]?.say({ t: 'ended', rootId: 'd', at: null, reason: 'stopped' })
    expect(workers[0]?.killed).toBe(false)
    service.hold('p1', 'c')
    advance(5_000)
    expect(workers[0]?.killed).toBe(false)
  })

  it('reads the volume again when a whole scan ends, and tells the pages', async () => {
    const { service, workers, settle } = rig()
    service.subscribe('p1', 'c')
    service.scan('c', null)
    await settle()
    const before = service.board().revision
    workers[0]?.say({ t: 'done', rootId: 'c', at: null, tree: cTree(), whole: true, ms: 1 })
    const ended = service.board().revision
    await settle()
    expect(service.board().revision).toBeGreaterThan(ended)
    expect(ended).toBeGreaterThan(before)
  })

  it('reads the volume again after RESCAN HERE too, and not after a scan that kept nothing', async () => {
    const { service, workers, cache, volumes, settle } = rig()
    cache.saveWhole('c', { scannedAt: 6, ms: 1, tree: cTree(), volume: null })
    service.scan('c', ['Users'])
    await settle()
    const started = volumes.length
    workers[0]?.say({
      t: 'done',
      rootId: 'c',
      at: ['Users'],
      tree: dir('Users', []),
      whole: false,
      ms: 1,
    })
    await settle()
    expect(volumes.length).toBe(started + 1)
    service.scan('c', ['Users'])
    await settle()
    const again = volumes.length
    workers[1]?.say({ t: 'ended', rootId: 'c', at: ['Users'], reason: 'stopped' })
    await settle()
    expect(volumes.length).toBe(again)
  })

  it('tells every page a root was forgotten, even one it never scanned this time', () => {
    const { service, cache } = rig()
    cache.saveWhole('c', { scannedAt: 6, ms: 1, tree: cTree(), volume: null })
    const before = service.board().revision
    service.forget('c')
    expect(service.board().revision).toBeGreaterThan(before)
  })

  it('forgets a root: its cache, and a worker that held it', () => {
    const { service, workers, cache } = rig()
    service.scan('c', null)
    workers[0]?.say({ t: 'done', rootId: 'c', at: null, tree: cTree(), whole: true, ms: 1 })
    service.forget('c')
    expect(cache.load('c')).toBeNull()
    expect(workers[0]?.killed).toBe(true)
  })
})
