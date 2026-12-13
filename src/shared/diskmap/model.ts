/**
 * DISK MAP's tree and what goes between the scan, main and the page (docs/diskmap.md §3.4, §8).
 *
 * The scan keeps folders and the large files only: a folder's small files are one sum, its rest.
 * A folder's totals always equal its kids' plus its rest. Sizes are in bytes: `disk` is what the
 * files take on the volume (blocks x 512), `app` their own length.
 */

export const FILE_TYPES = [
  'video',
  'image',
  'audio',
  'archive',
  'code',
  'app',
  'doc',
  'system',
  'disk image',
  'other',
] as const
export type FileType = (typeof FILE_TYPES)[number]

/** Per type, [on disk, apparent]; only the types there are. */
export type TypeTotals = Partial<Record<FileType, [number, number]>>

/** What a folder holds that is not a node: its small files, and what the cache had no room for. */
export interface RestNode {
  disk: number
  app: number
  files: number
  /** Folders folded in here when the tree was cut to size (`trimTree`). */
  dirs: number
  mtime: number
  /** The type with the most bytes among its files, for its colour. */
  type: FileType
  /** Nodes folded in by `trimTree`: when 0, what is not a node here is only small files. */
  cut: number
}

export interface DirNode {
  k: 'd'
  name: string
  disk: number
  app: number
  /** Files and folders under it, at every depth. */
  files: number
  dirs: number
  /** The newest file's modification time under it (ms). */
  mtime: number
  /** Folders under it, itself included, that could not be read. */
  denied: number
  /** This folder could not be read. */
  locked?: true
  /** Scanned alone (RESCAN HERE): hard links were counted once only within it. */
  links?: 'within'
  /** What lies in it, for the hints (`MARK` in hints.ts). */
  marks?: number
  types: TypeTotals
  kids: TreeNode[]
  rest: RestNode | null
}

export interface FileNode {
  k: 'f'
  name: string
  disk: number
  app: number
  mtime: number
  type: FileType
}

export type TreeNode = DirNode | FileNode

/** The larger of the two sizes: what decides what is kept and what is lumped. */
export const weight = (n: { disk: number; app: number }): number => Math.max(n.disk, n.app)

/** A file of this size or more is always a node. */
export const FILE_NODE_MIN = 10_000_000
/** Below 10 MB, at most this many files of a folder are nodes ... */
export const FILE_NODES_PER_DIR = 8
/** ... each at least this share of the folder ... */
export const FILE_NODE_SHARE = 0.01
/** ... and this many bytes. */
export const FILE_NODE_FLOOR = 64 * 1024
/** The cache keeps this many nodes, the largest (§3.5). */
export const CACHE_NODES = 50_000
/** In a view, what is under this share of the folder opened is lumped per parent. */
export const VIEW_SMALL_SHARE = 0.002
/** A view goes at most this deep. */
export const MAX_VIEW_DEPTH = 6
export const MAX_AT_DEPTH = 64
export const MAX_NAME = 255

/** A name in a path the page sends: one name, never a step out or a separator (§3.6). */
export function isNodeName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_NAME &&
    value !== '.' &&
    value !== '..' &&
    !/[\0/\\]/.test(value)
  )
}

/** Names from the root to a node; walked in main's tree only, never used as a path on disk. */
export function isAtPath(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= MAX_AT_DEPTH && value.every(isNodeName)
}

/** A node as the page gets it (`view`). */
export interface ViewNode {
  /** Folder, file, a folder's rest, or what was too small to send one by one. */
  k: 'd' | 'f' | 'r' | 's'
  /** Empty for a rest and a small group. */
  name: string
  disk: number
  app: number
  files: number
  dirs: number
  mtime: number
  type: FileType | null
  /** Since the last full scan; null where it cannot be told. */
  grew: number | null
  locked?: true
  links?: 'within'
  /** How many nodes a small group holds. */
  count?: number
  /** Not yet scanned in the scan under way: the last scan's size. */
  pending?: true
  kids?: ViewNode[]
  /** A folder with more under it than was sent. */
  more?: true
}

/** A row of LARGEST FILES; `at` from the folder the view is of. */
export interface FileRow {
  at: string[]
  disk: number
  app: number
  mtime: number
  type: FileType
}

export type HintKind =
  | 'deps'
  | 'package-cache'
  | 'temp'
  | 'recycle'
  | 'windows-update'
  | 'crash-dumps'
  | 'disk-image'
  | 'old-download'
  | 'browser-cache'
  | 'cache'

/** A row of USUALLY SAFE TO CLEAR; `at` from the folder the view is of. */
export interface HintRow {
  at: string[]
  kind: HintKind
  disk: number
  app: number
}

/** A row of GREW SINCE; `at` from the root. */
export interface GrowthRow {
  at: string[]
  grew: number
}

/** What the tree answers about one folder: worker and cache answer the same. */
export interface ViewBody {
  node: ViewNode
  largest: FileRow[]
  hints: HintRow[]
  types: TypeTotals
}

export interface VolumeInfo {
  total: number
  free: number
}

/** `view`'s answer (§3.4). */
export interface DiskView extends ViewBody {
  rootId: string
  at: string[]
  /** The root's own totals: the volume strip and the share of what was scanned. */
  rootDisk: number
  rootApp: number
  rootDenied: number
  rootTop: { name: string; disk: number }[]
  growth: GrowthRow[]
  /** The full scan the tree comes from, and the one growth is counted from. */
  scannedAt: number
  scanMs: number
  previousAt: number | null
  volume: VolumeInfo | null
  /** Answered from the scan under way. */
  live: boolean
}

export type RootKind = 'drive' | 'folder'

export interface DiskRoot {
  id: string
  label: string
  kind: RootKind
  /** The volume it is on. */
  total: number | null
  free: number | null
  /** When it was last scanned whole, if it ever was. */
  scannedAt: number | null
}

export type ScanStart = { ok: true } | { busy: string } | { problem: 'not-found' | 'invalid' }

/** The scan under way, the same for every page. */
export interface ActiveScan {
  rootId: string
  label: string
  /** RESCAN HERE's folder; null for the whole root. */
  at: string[] | null
  paused: boolean
  files: number
  bytes: number
  /** Where it is reading, from the root. */
  current: string
  /** Top folders done: the map asks again as it grows. */
  doneTop: number
  /** What 100% is (§5.1): the last scan's size, or the volume's used space; null if unknown. */
  base: number | null
  startedAt: number
}

export type OutcomeKind = 'done' | 'stopped' | 'failed' | 'denied' | 'not-found'

export interface Outcome {
  kind: OutcomeKind
  at: number
  /** Changes whenever the root's tree changes: the page asks for its view again. */
  revision: number
  /** The scan was RESCAN HERE's. */
  partial: boolean
}

export interface DiskMapBoard {
  active: ActiveScan | null
  outcomes: Record<string, Outcome>
  /** Changes with every outcome and FORGET: the roots, and a forgotten root's view, are asked again. */
  revision: number
}
