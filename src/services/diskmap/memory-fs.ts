import type { ScanEntry, ScanFs, ScanStat } from './fs.js'

/**
 * A made-up file system, for the scan's unit tests and the e2e stand-in
 * (`ELECDEX_DISKMAP_STUB`): the scan runs its real code over it and never reads this machine.
 */

export interface MemFile {
  kind: 'file'
  size: number
  /** Blocks of 512 bytes; undefined as a file system without them answers. */
  blocks: number | undefined
  ino: bigint | null
  nlink: number
  mtime: number
  /** Listed, then gone by its lstat (ENOENT). */
  vanish: boolean
}

export interface MemDir {
  kind: 'dir'
  kids: Record<string, MemNode>
  dev: number
  denied: boolean
  mtime: number
  /** Its listing breaks off with EIO after this many entries (a drive pulled mid-scan). */
  breaksAfter: number | null
}

export interface MemLink {
  kind: 'link'
}

export type MemNode = MemFile | MemDir | MemLink

export function memFile(
  size: number,
  opts: {
    blocks?: number | undefined
    ino?: bigint
    nlink?: number
    mtime?: number
    vanish?: boolean
  } = {},
): MemFile {
  return {
    kind: 'file',
    size,
    // A 4 KB cluster's worth of blocks, as NTFS allocates, unless told.
    blocks: 'blocks' in opts ? opts.blocks : Math.ceil(size / 4096) * 8,
    ino: opts.ino ?? null,
    nlink: opts.nlink ?? 1,
    mtime: opts.mtime ?? 1_700_000_000_000,
    vanish: opts.vanish ?? false,
  }
}

export function memDir(
  kids: Record<string, MemNode>,
  opts: { dev?: number; denied?: boolean; mtime?: number; breaksAfter?: number } = {},
): MemDir {
  return {
    kind: 'dir',
    kids,
    dev: opts.dev ?? 1,
    denied: opts.denied ?? false,
    mtime: opts.mtime ?? 0,
    breaksAfter: opts.breaksAfter ?? null,
  }
}

export const memLink = (): MemLink => ({ kind: 'link' })

const fail = (code: string): Error => Object.assign(new Error(code), { code })

export interface MemoryFsOptions {
  /** Called on every lstat: the tests count them, and move their clock. */
  onLstat?: () => void
  /** Waits this long on each folder read, for a scan that takes its time (`slow`). */
  delayMs?: number
}

function statOf(node: MemNode, dev: number, ino: bigint): ScanStat {
  const file = node.kind === 'file' ? node : null
  let blocks: bigint | undefined = 0n
  if (file !== null) blocks = file.blocks === undefined ? undefined : BigInt(file.blocks)
  return {
    dev: BigInt(dev),
    ino,
    size: BigInt(file?.size ?? 0),
    blocks,
    nlink: BigInt(file?.nlink ?? 1),
    mtimeMs: file?.mtime ?? (node.kind === 'dir' ? node.mtime : 0),
    isDirectory: () => node.kind === 'dir',
    isFile: () => node.kind === 'file',
    isSymbolicLink: () => node.kind === 'link',
  }
}

/** The scan's file system over `root`, found at `rootPath` (either separator is taken). */
export function memoryFs(root: MemDir, rootPath: string, opts: MemoryFsOptions = {}): ScanFs {
  const split = (p: string): string[] => p.split(/[\\/]+/).filter((s) => s !== '')
  const base = split(rootPath)
  let nextIno = 1000n
  const inos = new WeakMap<MemNode, bigint>()
  const inoOf = (node: MemNode): bigint => {
    if (node.kind === 'file' && node.ino !== null) return node.ino
    let ino = inos.get(node)
    if (ino === undefined) {
      nextIno += 1n
      ino = nextIno
      inos.set(node, ino)
    }
    return ino
  }
  const find = (p: string): { node: MemNode; dev: number } | null => {
    const parts = split(p)
    if (
      parts.length < base.length ||
      base.some((b, i) => b.toLowerCase() !== parts[i]?.toLowerCase())
    )
      return null
    let node: MemNode = root
    let dev = root.dev
    for (const name of parts.slice(base.length)) {
      if (node.kind !== 'dir') return null
      const next: MemNode | undefined = node.kids[name]
      if (next === undefined) return null
      node = next
      if (node.kind === 'dir') dev = node.dev
    }
    return { node, dev }
  }
  const entry = (name: string, node: MemNode): ScanEntry => ({
    name,
    isDirectory: () => node.kind === 'dir',
    isFile: () => node.kind === 'file',
    isSymbolicLink: () => node.kind === 'link',
  })
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
  return {
    opendir: async (p) => {
      const found = find(p)
      if (found === null) throw fail('ENOENT')
      if (found.node.kind !== 'dir') throw fail('ENOTDIR')
      if (found.node.denied) throw fail('EACCES')
      if (opts.delayMs) await wait(opts.delayMs)
      const kids = Object.entries(found.node.kids)
      const breaksAfter = found.node.breaksAfter
      return {
        async *[Symbol.asyncIterator]() {
          for (const [i, [name, node]] of kids.entries()) {
            if (i === breaksAfter) throw fail('EIO')
            yield entry(name, node)
          }
        },
        close: async () => {},
      }
    },
    lstat: async (p): Promise<ScanStat> => {
      opts.onLstat?.()
      const found = find(p)
      if (found === null || (found.node.kind === 'file' && found.node.vanish)) throw fail('ENOENT')
      return statOf(found.node, found.dev, inoOf(found.node))
    },
    join: (folder, name) => `${folder.replace(/[\\/]+$/, '')}\\${name}`,
  }
}
