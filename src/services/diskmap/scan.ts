import { MARK } from '../../shared/diskmap/hints.js'
import {
  type DirNode,
  FILE_NODE_FLOOR,
  FILE_NODE_MIN,
  FILE_NODE_SHARE,
  FILE_NODES_PER_DIR,
  type FileNode,
  type FileType,
  type RestNode,
  type TypeTotals,
  weight,
} from '../../shared/diskmap/model.js'
import { typeOf } from '../../shared/diskmap/types.js'
import type { ScanFs, ScanStat } from './fs.js'

/**
 * The DISK MAP scan (docs/diskmap.md §3.2, §3.3): one folder at a time, entries a few at a time,
 * nothing opened, no link followed, one volume. It looks at STOP and PAUSE before every entry,
 * so a folder of 80,000 files stops as soon as it is pressed, and tells its progress at most
 * every 250 ms.
 */

export interface ScanControl {
  stopped: boolean
  paused: boolean
  /** Settles when the scan may go on: resumed, or stopped. */
  resumed(): Promise<void>
}

export interface ScanProgress {
  files: number
  /** On disk. */
  bytes: number
  /** The folder being read. */
  current: string
  /** Top folders finished. */
  doneTop: number
}

export interface ScanOptions {
  fs: ScanFs
  path: string
  /** The root's name in the tree. */
  name: string
  now: () => number
  control: ScanControl
  onProgress: (progress: ScanProgress) => void
  /** A top folder (or file) is done: the map can show it while the rest is read. */
  onTop?: (kid: DirNode | FileNode) => void
  /** RESCAN HERE: hard links are counted once within this folder only. */
  partial?: boolean
  progressMs?: number
}

export type ScanResult =
  | { ok: true; tree: DirNode }
  | { ok: false; reason: 'stopped' | 'denied' | 'not-found' }

const DENIED = new Set(['EACCES', 'EPERM'])
const codeOf = (error: unknown): string => String((error as { code?: unknown }).code ?? '')

class Stopped extends Error {}

function addType(into: TypeTotals, type: FileType, disk: number, app: number): void {
  const at = into[type] ?? [0, 0]
  into[type] = [at[0] + disk, at[1] + app]
}

/** A folder's files as they are read: the large ones kept, the rest summed. */
class FileSorter {
  readonly big: FileNode[] = []
  /** The largest below 10 MB, largest first, at most FILE_NODES_PER_DIR. */
  top: FileNode[] = []
  readonly rest: RestNode = { disk: 0, app: 0, files: 0, dirs: 0, mtime: 0, type: 'other', cut: 0 }
  readonly #tally = new Map<FileType, number>()

  add(file: FileNode): void {
    const w = weight(file)
    if (w >= FILE_NODE_MIN) {
      this.big.push(file)
      return
    }
    if (w < FILE_NODE_FLOOR) {
      this.toRest(file)
      return
    }
    const at = this.top.findIndex((other) => weight(other) < w)
    this.top.splice(at === -1 ? this.top.length : at, 0, file)
    if (this.top.length > FILE_NODES_PER_DIR) this.toRest(this.top.pop() as FileNode)
  }

  toRest(file: FileNode): void {
    this.rest.disk += file.disk
    this.rest.app += file.app
    this.rest.files += 1
    this.rest.mtime = Math.max(this.rest.mtime, file.mtime)
    this.#tally.set(file.type, (this.#tally.get(file.type) ?? 0) + file.disk + 1)
  }

  /** The file nodes, once the folder's total is known: a small file must be 1% of it. */
  nodes(folderWeight: number): FileNode[] {
    const kept = this.top.filter((file) => weight(file) >= folderWeight * FILE_NODE_SHARE)
    for (const file of this.top) if (!kept.includes(file)) this.toRest(file)
    let best: FileType = 'other'
    let most = -1
    for (const [type, bytes] of this.#tally) {
      if (bytes > most) {
        best = type
        most = bytes
      }
    }
    this.rest.type = best
    return [...this.big, ...kept]
  }
}

const emptyDir = (name: string): DirNode => ({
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
})

/** A folder as it is read: its node, its files sorted, what it was seen to hold. */
interface Reading {
  node: DirNode
  files: FileSorter
  marks: number
  folder: string
  top: boolean
}

/** One scan's state: the hard links seen, the progress, the volume it keeps to. */
class Scanner {
  readonly #opts: ScanOptions
  readonly #seenLinks = new Set<bigint>()
  readonly progress: ScanProgress
  #lastTold: number
  volume = 0n

  constructor(opts: ScanOptions) {
    this.#opts = opts
    this.progress = { files: 0, bytes: 0, current: opts.path, doneTop: 0 }
    this.#lastTold = opts.now()
  }

  /** Before every entry: STOP, PAUSE, and the progress when it is time. */
  async checkpoint(): Promise<void> {
    const { control } = this.#opts
    if (control.stopped) throw new Stopped()
    while (control.paused) {
      await control.resumed()
      if (control.stopped) throw new Stopped()
    }
    const t = this.#opts.now()
    if (t - this.#lastTold >= (this.#opts.progressMs ?? 250)) {
      this.#lastTold = t
      this.tell()
    }
  }

  tell(): void {
    this.#opts.onProgress({ ...this.progress })
  }

  /** A file's node; null for a hard link already counted. */
  fileOf(name: string, st: ScanStat): FileNode | null {
    if (st.nlink > 1n) {
      const key = (st.dev << 64n) | st.ino
      if (this.#seenLinks.has(key)) return null
      this.#seenLinks.add(key)
    }
    const app = Number(st.size)
    // No blocks (a file system without them): its length stands for its size on disk.
    const disk = st.blocks === undefined ? app : Number(st.blocks) * 512
    return { k: 'f', name, disk, app, mtime: st.mtimeMs, type: typeOf(name) }
  }

  async readDir(folder: string, name: string, top: boolean): Promise<DirNode> {
    const node = emptyDir(name)
    this.progress.current = folder
    let dir: Awaited<ReturnType<ScanFs['opendir']>>
    try {
      dir = await this.#opts.fs.opendir(folder)
    } catch (error) {
      // Gone since it was listed: an empty folder. Anything else is a folder it may not read.
      if (codeOf(error) !== 'ENOENT' && codeOf(error) !== 'ENOTDIR') {
        node.locked = true
        node.denied = 1
      }
      return node
    }
    const reading: Reading = { node, files: new FileSorter(), marks: 0, folder, top }
    try {
      for await (const entry of dir) {
        await this.checkpoint()
        if (!entry.isSymbolicLink()) await this.#entry(reading, entry.name)
      }
    } catch (error) {
      if (error instanceof Stopped) throw error
      // The listing broke off (a drive pulled, an I/O error): what was read counts, and the
      // folder is marked as one the scan could not read whole.
      node.denied += 1
    } finally {
      await dir.close().catch(() => undefined)
    }
    return this.#finish(reading)
  }

  async #entry(reading: Reading, name: string): Promise<void> {
    const full = this.#opts.fs.join(reading.folder, name)
    let st: ScanStat
    try {
      st = await this.#opts.fs.lstat(full)
    } catch {
      return
    }
    if (st.isSymbolicLink()) return
    if (st.isDirectory()) {
      // Another volume mounted here: not this one's (ncdu -x).
      if (st.dev !== this.volume) return
      if (name === 'ProjectSettings') reading.marks |= MARK.unity
      const kid = await this.readDir(full, name, false)
      reading.node.kids.push(kid)
      if (reading.top) this.#topDone(kid)
      this.progress.current = reading.folder
      return
    }
    if (st.isFile()) this.#file(reading, name, st)
  }

  #file(reading: Reading, name: string, st: ScanStat): void {
    if (name === 'Cargo.toml') reading.marks |= MARK.cargo
    if (name === 'CACHEDIR.TAG') reading.marks |= MARK.cachedirTag
    const file = this.fileOf(name, st)
    if (file === null) return
    const { node } = reading
    this.progress.files += 1
    this.progress.bytes += file.disk
    node.files += 1
    node.disk += file.disk
    node.app += file.app
    node.mtime = Math.max(node.mtime, file.mtime)
    addType(node.types, file.type, file.disk, file.app)
    reading.files.add(file)
  }

  #topDone(kid: DirNode | FileNode): void {
    this.progress.doneTop += 1
    this.#opts.onTop?.(kid)
  }

  /** The folder's totals from its kids, and its files sorted into nodes and its rest. */
  #finish({ node, files, marks, top }: Reading): DirNode {
    for (const kid of node.kids as DirNode[]) {
      node.disk += kid.disk
      node.app += kid.app
      node.files += kid.files
      node.dirs += 1 + kid.dirs
      node.denied += kid.denied
      node.mtime = Math.max(node.mtime, kid.mtime)
      for (const [type, [d, a]] of Object.entries(kid.types) as [FileType, [number, number]][])
        addType(node.types, type, d, a)
    }
    const fileNodes = files.nodes(weight(node))
    if (top) for (const file of fileNodes) this.#topDone(file)
    node.kids.push(...fileNodes)
    if (files.rest.files > 0) node.rest = files.rest
    if (marks !== 0) node.marks = marks
    return node
  }
}

export async function scanFolder(opts: ScanOptions): Promise<ScanResult> {
  let rootStat: ScanStat
  try {
    rootStat = await opts.fs.lstat(opts.path)
  } catch (error) {
    return { ok: false, reason: DENIED.has(codeOf(error)) ? 'denied' : 'not-found' }
  }
  if (!rootStat.isDirectory()) return { ok: false, reason: 'not-found' }
  const scanner = new Scanner(opts)
  scanner.volume = rootStat.dev
  try {
    const tree = await scanner.readDir(opts.path, opts.name, true)
    if (tree.locked) return { ok: false, reason: 'denied' }
    if (opts.partial) tree.links = 'within'
    scanner.tell()
    return { ok: true, tree }
  } catch (error) {
    if (error instanceof Stopped) return { ok: false, reason: 'stopped' }
    throw error
  }
}
