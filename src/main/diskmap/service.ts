import { grewLookup, grownFolders } from '@shared/diskmap/growth'
import {
  type ActiveScan,
  CACHE_NODES,
  type DirNode,
  type DiskMapBoard,
  type DiskView,
  type Outcome,
  type OutcomeKind,
  type RootKind,
  type ScanStart,
  type ViewBody,
  type ViewNode,
  type VolumeInfo,
} from '@shared/diskmap/model'
import type { FromWorker, ToWorker } from '@shared/diskmap/protocol'
import { describeAt, findAt, SIDE_ROWS, spliceAt, trimTree } from '@shared/diskmap/tree'

/**
 * DISK MAP in main (docs/diskmap.md §3): one scan at a time across the app, its worker, the
 * cache, and the board every page seen on a root is told. Apart from Electron, so the tests
 * drive it with a made-up worker and clock.
 *
 * A pane holds its root while it is mounted (`hold`), and follows the board while it is seen
 * (`subscribe`). A scan goes on unseen - the user started it, and it ends - and stops when every
 * pane of its root has closed. The worker that scanned a root whole keeps its tree, for views
 * deeper than the cache, while a pane of that root is open.
 */

export interface RootRecord {
  id: string
  path: string
  label: string
  kind: RootKind
  /** The root's names from the top of its volume, for the hints. */
  base: string[]
}

export interface CacheEntry {
  /** When the last whole scan began. */
  scannedAt: number
  ms: number
  tree: DirNode
  volume: VolumeInfo | null
}

export interface CacheStore {
  load(rootId: string): CacheEntry | null
  loadPrevious(rootId: string): CacheEntry | null
  /** A whole scan: the current one becomes the previous. */
  saveWhole(rootId: string, entry: CacheEntry): void
  /** RESCAN HERE: the current one changes; the previous stays. */
  saveCurrent(rootId: string, entry: CacheEntry): void
  forget(rootId: string): void
}

export interface WorkerLink {
  post(message: ToWorker): void
  onMessage(fn: (message: FromWorker) => void): void
  onExit(fn: (code: number) => void): void
  kill(): void
}

export interface ServiceDeps<P> {
  root: (id: string) => RootRecord | null
  cache: CacheStore
  spawn: () => WorkerLink
  volume: (path: string) => Promise<VolumeInfo | null>
  now: () => number
  send: (page: P, board: DiskMapBoard) => void
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
}

/** A pane closed and opened again (a move remounts it) is not a pane closed. */
export const RELEASE_GRACE_MS = 2000
const VIEW_TIMEOUT_MS = 5000

interface Worker {
  link: WorkerLink
  /** The root whose whole tree it holds. */
  holds: string | null
  /** Started for a RESCAN HERE alone: it ends with its answer. */
  temporary: boolean
}

type Waiting = (message: Extract<FromWorker, { t: 'view' | 'has' }> | null) => void

export class DiskMapService<P> {
  readonly #deps: ServiceDeps<P>
  #worker: Worker | null = null
  #active: ActiveScan | null = null
  readonly #outcomes: Record<string, Outcome> = {}
  #revision = 0
  /** Panes mounted, by root and page. */
  readonly #holds = new Map<string, Map<P, number>>()
  /** Roots followed, by page: the pages told the board. */
  readonly #seen = new Map<P, Set<string>>()
  readonly #grace = new Map<string, unknown>()
  readonly #volumes = new Map<string, VolumeInfo>()
  readonly #waiting = new Map<number, Waiting>()
  #nonce = 0

  constructor(deps: ServiceDeps<P>) {
    this.#deps = deps
  }

  board(): DiskMapBoard {
    return {
      active: this.#active === null ? null : { ...this.#active },
      outcomes: { ...this.#outcomes },
      revision: this.#revision,
    }
  }

  scannedAt(rootId: string): number | null {
    return this.#deps.cache.load(rootId)?.scannedAt ?? null
  }

  // ------------------------------------------------------------------ panes

  hold(page: P, rootId: string): void {
    const pages = this.#holds.get(rootId) ?? new Map<P, number>()
    pages.set(page, (pages.get(page) ?? 0) + 1)
    this.#holds.set(rootId, pages)
    const timer = this.#grace.get(rootId)
    if (timer !== undefined) {
      this.#deps.clearTimer(timer)
      this.#grace.delete(rootId)
    }
  }

  release(page: P, rootId: string): void {
    const pages = this.#holds.get(rootId)
    const count = pages?.get(page) ?? 0
    if (pages === undefined || count === 0) return
    if (count > 1) pages.set(page, count - 1)
    else pages.delete(page)
    if (pages.size === 0) this.#holds.delete(rootId)
    this.#letGoLater(rootId)
  }

  subscribe(page: P, rootId: string): void {
    const roots = this.#seen.get(page) ?? new Set<string>()
    roots.add(rootId)
    this.#seen.set(page, roots)
    this.#deps.send(page, this.board())
  }

  unsubscribe(page: P, rootId: string): void {
    const roots = this.#seen.get(page)
    roots?.delete(rootId)
    if (roots?.size === 0) this.#seen.delete(page)
  }

  /** A page reloaded or gone: all it held and followed. */
  dropPage(page: P): void {
    this.#seen.delete(page)
    for (const [rootId, pages] of [...this.#holds]) {
      if (!pages.delete(page)) continue
      if (pages.size === 0) this.#holds.delete(rootId)
      this.#letGoLater(rootId)
    }
  }

  #held(rootId: string): boolean {
    return (this.#holds.get(rootId)?.size ?? 0) > 0
  }

  /** With no pane of the root left: its scan stops, and a worker holding only it ends. */
  #letGoLater(rootId: string): void {
    if (this.#held(rootId) || this.#grace.has(rootId)) return
    const timer = this.#deps.setTimer(() => {
      this.#grace.delete(rootId)
      if (this.#held(rootId)) return
      if (this.#active?.rootId === rootId) {
        this.#finish(rootId, 'stopped', this.#active.at !== null)
        this.#endWorker()
        return
      }
      if (this.#active === null && !this.#keepsWorker()) this.#endWorker()
    }, RELEASE_GRACE_MS)
    this.#grace.set(rootId, timer)
  }

  /** The worker stays only while it holds the tree of a root some pane still has open. */
  #keepsWorker(): boolean {
    const holds = this.#worker?.holds ?? null
    return holds !== null && this.#held(holds)
  }

  // ------------------------------------------------------------------ the scan

  /**
   * A press from a page: RESCAN HERE at the root is the whole root, and any other folder must be
   * one main's tree has, walked here before the worker makes a path of it (§8).
   */
  async start(rootId: string, at: string[] | null): Promise<ScanStart> {
    const where = at === null || at.length === 0 ? null : at
    if (where !== null && !(await this.has(rootId, where, true))) return { problem: 'not-found' }
    return this.scan(rootId, where)
  }

  scan(rootId: string, at: string[] | null): ScanStart {
    const root = this.#deps.root(rootId)
    if (root === null) return { problem: 'not-found' }
    if (this.#active !== null) return { busy: this.#active.rootId }
    const worker = this.#ensureWorker(at !== null)
    const cached = this.#deps.cache.load(rootId)
    const part = at === null ? cached?.tree : cached === null ? undefined : findAt(cached.tree, at)
    this.#active = {
      rootId,
      label: root.label,
      at,
      paused: false,
      files: 0,
      bytes: 0,
      current: '',
      doneTop: 0,
      base: part?.disk ?? null,
      startedAt: this.#deps.now(),
    }
    const active = this.#active
    void this.#deps.volume(root.path).then((volume) => {
      if (volume === null) return
      this.#volumes.set(rootId, volume)
      // A drive never scanned: 100% is what the volume has in use.
      if (this.#active === active && active.base === null && at === null && root.kind === 'drive') {
        active.base = volume.total - volume.free
        this.#broadcast()
      }
    })
    worker.link.post({ t: 'scan', rootId, path: root.path, at })
    this.#broadcast()
    return { ok: true }
  }

  pause(rootId: string): void {
    this.#steer(rootId, 'pause')
  }

  resume(rootId: string): void {
    this.#steer(rootId, 'resume')
  }

  stop(rootId: string): void {
    this.#steer(rootId, 'stop')
  }

  #steer(rootId: string, t: 'pause' | 'resume' | 'stop'): void {
    if (this.#active?.rootId !== rootId || this.#worker === null) return
    this.#worker.link.post({ t })
    if (t !== 'stop') {
      this.#active.paused = t === 'pause'
      this.#broadcast()
    }
  }

  #ensureWorker(forPart: boolean): Worker {
    if (this.#worker !== null) {
      if (!forPart) this.#worker.temporary = false
      return this.#worker
    }
    const link = this.#deps.spawn()
    const worker: Worker = { link, holds: null, temporary: forPart }
    this.#worker = worker
    link.onMessage((message) => {
      if (this.#worker === worker) this.#onMessage(message)
    })
    link.onExit(() => {
      if (this.#worker !== worker) return
      this.#worker = null
      for (const resolve of this.#waiting.values()) resolve(null)
      this.#waiting.clear()
      if (this.#active !== null)
        this.#finish(this.#active.rootId, 'failed', this.#active.at !== null)
    })
    return worker
  }

  #endWorker(): void {
    const worker = this.#worker
    if (worker === null) return
    this.#worker = null
    for (const resolve of this.#waiting.values()) resolve(null)
    this.#waiting.clear()
    worker.link.kill()
  }

  #onMessage(message: FromWorker): void {
    switch (message.t) {
      case 'progress': {
        if (this.#active?.rootId !== message.rootId) return
        Object.assign(this.#active, message.progress)
        this.#broadcast()
        return
      }
      case 'done':
        this.#done(message)
        return
      case 'ended':
        this.#finish(
          message.rootId,
          message.reason === 'stopped' ? 'stopped' : message.reason,
          message.at !== null,
        )
        this.#afterScan(message.rootId)
        return
      case 'view':
      case 'has': {
        const resolve = this.#waiting.get(message.nonce)
        this.#waiting.delete(message.nonce)
        resolve?.(message)
        return
      }
    }
  }

  #done(message: Extract<FromWorker, { t: 'done' }>): void {
    const { rootId, at, tree, ms } = message
    const cache = this.#deps.cache
    const before = cache.load(rootId)
    const volume = this.#volumes.get(rootId) ?? before?.volume ?? null
    let kind: OutcomeKind = 'done'
    if (at === null) {
      const startedAt = this.#active?.rootId === rootId ? this.#active.startedAt : this.#deps.now()
      cache.saveWhole(rootId, { scannedAt: startedAt, ms, tree, volume })
      if (this.#worker !== null) this.#worker.holds = rootId
    } else if (message.whole) {
      cache.saveCurrent(rootId, {
        scannedAt: before?.scannedAt ?? this.#deps.now(),
        ms: before?.ms ?? ms,
        tree,
        volume,
      })
    } else if (before !== null && spliceAt(before.tree, at, tree)) {
      cache.saveCurrent(rootId, { ...before, tree: trimTree(before.tree, CACHE_NODES), volume })
    } else {
      kind = 'not-found'
    }
    this.#finish(rootId, kind, at !== null)
    this.#afterScan(rootId)
    // After RESCAN HERE too: what was cleared shows in FREE and NOT SEEN BY THE SCAN.
    if (kind === 'done') void this.#readVolumeAgain(rootId)
  }

  /** The volume as the scan left it (§3.3): free space and NOT SEEN BY THE SCAN after a cleanup. */
  async #readVolumeAgain(rootId: string): Promise<void> {
    const root = this.#deps.root(rootId)
    if (root === null) return
    const volume = await this.#deps.volume(root.path)
    if (volume === null) return
    this.#volumes.set(rootId, volume)
    this.#revision += 1
    this.#broadcast()
  }

  /**
   * A scan over: the worker goes if it was only for a part, or if the tree it holds is of a root
   * no pane has open any more (and none is about to come back to it).
   */
  #afterScan(rootId: string): void {
    const worker = this.#worker
    if (worker === null) return
    if (worker.temporary) {
      this.#endWorker()
      return
    }
    this.#letGoLater(rootId)
    const holds = worker.holds
    if (!this.#keepsWorker() && (holds === null || !this.#grace.has(holds))) this.#endWorker()
  }

  #finish(rootId: string, kind: OutcomeKind, partial: boolean): void {
    if (this.#active?.rootId === rootId) this.#active = null
    this.#revision += 1
    this.#outcomes[rootId] = { kind, at: this.#deps.now(), revision: this.#revision, partial }
    this.#broadcast()
  }

  #broadcast(): void {
    const board = this.board()
    for (const [page, roots] of this.#seen) if (roots.size > 0) this.#deps.send(page, board)
  }

  // ------------------------------------------------------------------ views

  #ask(
    message: ToWorker & { nonce: number },
  ): Promise<Extract<FromWorker, { t: 'view' | 'has' }> | null> {
    const worker = this.#worker
    if (worker === null) return Promise.resolve(null)
    return new Promise((resolve) => {
      const timer = this.#deps.setTimer(() => {
        this.#waiting.delete(message.nonce)
        resolve(null)
      }, VIEW_TIMEOUT_MS)
      this.#waiting.set(message.nonce, (answer) => {
        this.#deps.clearTimer(timer)
        resolve(answer)
      })
      worker.link.post(message)
    })
  }

  /** The view from the worker, when it holds the root or is scanning it whole. */
  async #workerView(
    root: RootRecord,
    at: string[],
    depth: number,
    now: number,
  ): Promise<{ body: ViewBody; live: boolean } | null> {
    const worker = this.#worker
    const liveScan = this.#active?.rootId === root.id && this.#active.at === null
    if (worker === null || (worker.holds !== root.id && !liveScan)) return null
    this.#nonce += 1
    const answer = await this.#ask({
      t: 'view',
      nonce: this.#nonce,
      rootId: root.id,
      at,
      depth,
      base: root.base,
      now,
    })
    return answer?.t === 'view' && answer.body !== null
      ? { body: answer.body, live: answer.live }
      : null
  }

  /** The folder at `at`; null when the root has never been scanned, 'not-found' when it is not in it. */
  async view(rootId: string, at: string[], depth: number): Promise<DiskView | 'not-found' | null> {
    const root = this.#deps.root(rootId)
    if (root === null) return null
    const now = this.#deps.now()
    const fromWorker = await this.#workerView(root, at, depth, now)
    const current = this.#deps.cache.load(rootId)
    const live = fromWorker?.live ?? false
    const body =
      fromWorker?.body ??
      (current === null ? null : describeAt(current.tree, at, depth, root.base, now))
    if (body === null) return current === null ? null : 'not-found'
    return this.#assemble(rootId, at, body, live, current, now)
  }

  #assemble(
    rootId: string,
    at: string[],
    body: ViewBody,
    live: boolean,
    current: CacheEntry | null,
    now: number,
  ): DiskView {
    const previous = this.#deps.cache.loadPrevious(rootId)
    const atRoot = at.length === 0
    if (!live) fillGrowth(body.node, at, grewLookup(previous?.tree ?? null))
    if (live && atRoot && current !== null) addPending(body.node, current.tree)
    const whole = live && atRoot ? body.node : current?.tree
    const growth =
      live || current === null
        ? []
        : grownFolders(current.tree, previous?.tree ?? null, at, SIDE_ROWS)
    return {
      ...body,
      rootId,
      at,
      rootDisk: whole?.disk ?? 0,
      rootApp: whole?.app ?? 0,
      rootTop: topOf(live && atRoot ? body.node : null, current?.tree ?? null),
      growth,
      ...this.#scanFacts(rootId, current, previous, live, now),
      live,
    }
  }

  /** When the tree was scanned and how, and the volume it is on. */
  #scanFacts(
    rootId: string,
    current: CacheEntry | null,
    previous: CacheEntry | null,
    live: boolean,
    now: number,
  ): Pick<DiskView, 'rootDenied' | 'scannedAt' | 'scanMs' | 'previousAt' | 'volume'> {
    return {
      rootDenied: live ? 0 : (current?.tree.denied ?? 0),
      scannedAt: current?.scannedAt ?? this.#active?.startedAt ?? now,
      scanMs: current?.ms ?? 0,
      previousAt: previous?.scannedAt ?? null,
      volume: this.#volumes.get(rootId) ?? current?.volume ?? null,
    }
  }

  /** Whether the node at `at` (a folder, if asked) is in the root's tree, the cache's or the worker's. */
  async has(rootId: string, at: string[], folder = false): Promise<boolean> {
    const current = this.#deps.cache.load(rootId)
    const node = current === null ? null : findAt(current.tree, at)
    if (node !== null && (!folder || node.k === 'd')) return true
    if (this.#worker?.holds !== rootId) return false
    this.#nonce += 1
    const answer = await this.#ask({ t: 'has', nonce: this.#nonce, rootId, at, folder })
    return answer?.t === 'has' && answer.found
  }

  forget(rootId: string): void {
    if (this.#active?.rootId === rootId) {
      this.#finish(rootId, 'stopped', this.#active.at !== null)
      this.#endWorker()
    } else if (this.#worker?.holds === rootId) {
      this.#endWorker()
    }
    this.#deps.cache.forget(rootId)
    delete this.#outcomes[rootId]
    this.#revision += 1
    this.#broadcast()
  }

  watching(): string[] {
    const seen = new Set<string>()
    for (const roots of this.#seen.values()) for (const id of roots) seen.add(`seen ${id}`)
    if (this.#active !== null) seen.add(`scan ${this.#active.rootId}`)
    return [...seen].sort()
  }

  dispose(): void {
    for (const timer of this.#grace.values()) this.#deps.clearTimer(timer)
    this.#grace.clear()
    this.#active = null
    this.#endWorker()
  }
}

/** What grew, on every folder and file of a view, from the last whole scan. */
function fillGrowth(
  node: ViewNode,
  at: readonly string[],
  grew: (at: readonly string[], disk: number) => number | null,
): void {
  if (node.k === 'd' || node.k === 'f') node.grew = grew(at, node.disk)
  for (const kid of node.kids ?? []) {
    if (kid.k === 'd' || kid.k === 'f') fillGrowth(kid, [...at, kid.name], grew)
  }
}

/** The top folders the scan under way has not reached, at their last size, drawn dotted. */
function addPending(node: ViewNode, last: DirNode): void {
  const done = new Set((node.kids ?? []).map((kid) => kid.name))
  const pending: ViewNode[] = last.kids
    .filter((kid) => !done.has(kid.name))
    .map((kid) => ({
      k: kid.k,
      name: kid.name,
      disk: kid.disk,
      app: kid.app,
      files: kid.k === 'd' ? kid.files : 1,
      dirs: kid.k === 'd' ? kid.dirs : 0,
      mtime: kid.mtime,
      type: kid.k === 'f' ? kid.type : null,
      grew: null,
      pending: true,
    }))
  node.kids = [...(node.kids ?? []), ...pending]
}

/** The root's largest top folders, for the volume strip: the scan's so far, or the cache's. */
function topOf(live: ViewNode | null, tree: DirNode | null): { name: string; disk: number }[] {
  const kids = live !== null ? (live.kids ?? []).filter((k) => !k.pending) : (tree?.kids ?? [])
  return kids
    .map((kid) => ({ name: kid.name, disk: kid.disk }))
    .sort((a, b) => b.disk - a.disk)
    .slice(0, 5)
}
