import { CACHE_NODES, type DirNode, type FileNode } from '../../shared/diskmap/model.js'
import type { FromWorker, ToWorker } from '../../shared/diskmap/protocol.js'
import { describeAt, findAt, spliceAt, trimTree } from '../../shared/diskmap/tree.js'
import type { ScanFs } from './fs.js'
import { type ScanControl, scanFolder } from './scan.js'

/**
 * The DISK MAP worker's work, apart from its process (docs/diskmap.md §3.4): it scans, holds the
 * whole tree of the last root scanned whole, answers views from it, and takes RESCAN HERE's part
 * into it. One scan at a time; main never asks for two.
 */

export interface WorkerDeps {
  /** The file system for a root's path: Node's, or the made-up one. */
  fsFor: (rootPath: string) => ScanFs
  post: (message: FromWorker) => void
  now: () => number
}

interface Held {
  rootId: string
  path: string
  tree: DirNode
}

/** A control the messages move: PAUSE waits, RESUME and STOP wake it. */
class Control implements ScanControl {
  stopped = false
  paused = false
  #wake: (() => void) | null = null
  resumed(): Promise<void> {
    return new Promise((resolve) => {
      this.#wake = resolve
    })
  }
  resume(): void {
    this.paused = false
    this.#wake?.()
    this.#wake = null
  }
  stop(): void {
    this.stopped = true
    this.#wake?.()
    this.#wake = null
  }
}

export class WorkerCore {
  readonly #deps: WorkerDeps
  #held: Held | null = null
  #control: Control | null = null
  /** The root of a whole scan under way, filled as its top folders are done. */
  #live: { rootId: string; tree: DirNode } | null = null

  constructor(deps: WorkerDeps) {
    this.#deps = deps
  }

  handle(message: ToWorker): void {
    switch (message.t) {
      case 'scan': {
        const { rootId, path, at } = message
        // Anything the scan does not forgive fails this scan alone; the worker goes on answering.
        this.#scan(rootId, path, at).catch(() => {
          if (this.#control !== null) this.#control = null
          this.#live = null
          this.#deps.post({ t: 'ended', rootId, at, reason: 'failed' })
        })
        return
      }
      case 'pause':
        if (this.#control) this.#control.paused = true
        return
      case 'resume':
        this.#control?.resume()
        return
      case 'stop':
        this.#control?.stop()
        return
      case 'view':
        this.#view(message)
        return
      case 'has': {
        const tree = this.#held?.rootId === message.rootId ? this.#held.tree : null
        const node = tree === null ? null : findAt(tree, message.at)
        this.#deps.post({
          t: 'has',
          nonce: message.nonce,
          found: node !== null && (!message.folder || node.k === 'd'),
        })
        return
      }
    }
  }

  #view(message: Extract<ToWorker, { t: 'view' }>): void {
    const { rootId, at, depth, base, now } = message
    const live = this.#live?.rootId === rootId ? this.#live.tree : null
    const held = this.#held?.rootId === rootId ? this.#held.tree : null
    // A folder the scan has not reached yet comes from the last whole tree, never not-found.
    let body = live === null ? null : describeAt(live, at, depth, base, now)
    const fromLive = body !== null
    if (body === null && held !== null) body = describeAt(held, at, depth, base, now)
    this.#deps.post({ t: 'view', nonce: message.nonce, body, live: fromLive })
  }

  /** Every folder on the way down is still a folder of the volume: no link is followed to it. */
  async #plainWay(fs: ScanFs, rootPath: string, at: readonly string[]): Promise<boolean> {
    let path = rootPath
    let dev: bigint | null = null
    for (const name of ['', ...at]) {
      if (name !== '') path = fs.join(path, name)
      const st = await fs.lstat(path).catch(() => null)
      if (st === null || st.isSymbolicLink() || !st.isDirectory()) return false
      if (dev !== null && st.dev !== dev) return false
      dev = st.dev
    }
    return true
  }

  /** A scan's end: the whole tree kept, a part spliced into it, or the part alone. */
  #settle(
    rootId: string,
    rootPath: string,
    at: string[] | null,
    result: Awaited<ReturnType<typeof scanFolder>>,
    ms: number,
  ): void {
    if (!result.ok) {
      this.#deps.post({ t: 'ended', rootId, at, reason: result.reason })
      return
    }
    if (at === null) this.#held = { rootId, path: rootPath, tree: result.tree }
    const held = this.#held?.rootId === rootId ? this.#held : null
    if (at === null || held === null) {
      const whole = at === null
      const tree = trimTree(result.tree, CACHE_NODES)
      this.#deps.post({ t: 'done', rootId, at, tree, whole, ms })
      return
    }
    if (!spliceAt(held.tree, at, result.tree)) {
      this.#deps.post({ t: 'ended', rootId, at, reason: 'not-found' })
      return
    }
    const tree = trimTree(held.tree, CACHE_NODES)
    this.#deps.post({ t: 'done', rootId, at, tree, whole: true, ms })
  }

  async #scan(rootId: string, rootPath: string, at: string[] | null): Promise<void> {
    const fs = this.#deps.fsFor(rootPath)
    const control = new Control()
    this.#control = control
    const started = this.#deps.now()
    let path = rootPath
    for (const name of at ?? []) path = fs.join(path, name)
    const name = at === null || at.length === 0 ? rootPath : (at.at(-1) as string)
    if (at !== null && !(await this.#plainWay(fs, rootPath, at))) {
      if (this.#control === control) this.#control = null
      this.#deps.post({ t: 'ended', rootId, at, reason: 'not-found' })
      return
    }
    if (at === null) this.#live = { rootId, tree: emptyDir(rootPath) }
    const from = fromRoot(rootPath, path, at)
    try {
      const result = await scanFolder({
        fs,
        path,
        name,
        now: this.#deps.now,
        control,
        partial: at !== null,
        // Where it reads is told from the root: no path of this machine goes to the page.
        onProgress: (progress) =>
          this.#deps.post({
            t: 'progress',
            rootId,
            progress: { ...progress, current: from(progress.current) },
          }),
        onTop: (kid) => {
          if (this.#live?.rootId === rootId) addLive(this.#live.tree, kid)
        },
      })
      this.#settle(rootId, rootPath, at, result, this.#deps.now() - started)
    } finally {
      if (this.#control === control) this.#control = null
      if (this.#live?.rootId === rootId) this.#live = null
    }
  }
}

/** Where the scan reads, as names from the root joined by the root's own separator. */
function fromRoot(rootPath: string, scanned: string, at: string[] | null): (p: string) => string {
  const sep = rootPath.includes('\\') ? '\\' : '/'
  return (current) =>
    [...(at ?? []), current.slice(scanned.length).replace(/^[\\/]+/, '')]
      .filter((s) => s !== '')
      .join(sep)
}

function emptyDir(name: string): DirNode {
  return {
    k: 'd',
    name,
    disk: 0,
    app: 0,
    files: 0,
    dirs: 0,
    mtime: 0,
    denied: 0,
    types: {},
    kids: [],
    rest: null,
  }
}

/** A finished top folder or file, into the root shown while the scan goes on. */
function addLive(root: DirNode, kid: DirNode | FileNode): void {
  root.kids.push(kid)
  root.disk += kid.disk
  root.app += kid.app
  root.mtime = Math.max(root.mtime, kid.mtime)
  if (kid.k === 'd') {
    root.files += kid.files
    root.dirs += 1 + kid.dirs
    root.denied += kid.denied
    for (const [type, [d, a]] of Object.entries(kid.types) as [
      keyof DirNode['types'],
      [number, number],
    ][]) {
      const was = root.types[type] ?? [0, 0]
      root.types[type] = [was[0] + d, was[1] + a]
    }
  } else {
    root.files += 1
    const was = root.types[kid.type] ?? [0, 0]
    root.types[kid.type] = [was[0] + kid.disk, was[1] + kid.app]
  }
}
