import { randomBytes } from 'node:crypto'
import path from 'node:path'
import type { RootKind } from '@shared/diskmap/model'
import { type DriveInfo, isNetworkPath } from '@shared/fs'
import { z } from 'zod'
import type { MountEntry } from '../fs/listing.js'
import { validatePath } from '../fs/listing.js'
import { JsonStore } from '../store/json-store.js'

/**
 * DISK MAP's roots (docs/diskmap.md §3.6): the drives, less those on the network, and the
 * folders picked, each known to the page by an id main gave it (diskmap-roots.json). The page
 * never sends a path.
 */

/** Linux file systems that are another machine's disk. */
const NETWORK_FS = new Set(['cifs', 'smb3', 'smbfs', 'nfs', 'nfs4', 'fuse.sshfs', 'davfs', '9p'])

export interface DriveDeps {
  platform: NodeJS.Platform
  /** The real path (`fs.realpath.native`): a mapped drive resolves to its share. */
  realpath: (p: string) => Promise<string>
  mounts: () => Promise<MountEntry[]>
}

const sameFolder = (a: string, b: string): boolean =>
  a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase()

/**
 * `listDrives`' answer without what is on the network (`listDrives` is the filesystem pane's,
 * which keeps them): on Windows a drive whose real path is a share, or the folder of another
 * drive (`subst`); on Linux the network file systems. macOS keeps all (§12).
 */
export async function localDrives(
  drives: readonly DriveInfo[],
  deps: DriveDeps,
): Promise<DriveInfo[]> {
  if (deps.platform === 'linux') {
    const mounts = await deps.mounts().catch(() => [])
    const remote = new Set(mounts.filter((m) => NETWORK_FS.has(m.fstype)).map((m) => m.mount))
    return drives.filter((d) => !remote.has(d.path))
  }
  if (deps.platform !== 'win32') return [...drives]
  // One drive that cannot answer (a throw or a rejection) is left out; the others stay.
  const resolved = await Promise.all(
    drives.map((d) =>
      Promise.resolve()
        .then(() => deps.realpath(d.path))
        .catch(() => null),
    ),
  )
  const kept: DriveInfo[] = []
  const seen: string[] = []
  for (const [i, d] of drives.entries()) {
    const real = resolved[i]
    if (real === null || real === undefined || isNetworkPath(real)) continue
    // A subst drive is a folder of a drive already listed: the same place twice.
    if (!sameFolder(real, d.path)) continue
    if (seen.some((s) => sameFolder(s, real))) continue
    seen.push(real)
    kept.push(d)
  }
  return kept
}

/** A folder picked as a root: a plain absolute local path, as it really is; null otherwise. */
export async function rootFolder(
  raw: unknown,
  deps: { realpath: (p: string) => Promise<string> },
): Promise<string | null> {
  const valid = validatePath(raw)
  if (valid === null) return null
  const real = await Promise.resolve()
    .then(() => deps.realpath(valid))
    .catch(() => null)
  if (real === null || isNetworkPath(real)) return null
  return real
}

/** The path of the node `at` under `root`; null if the names would leave it. */
export function pathUnder(root: string, at: readonly string[]): string | null {
  const full = path.join(root, ...at)
  const rel = path.relative(root, full)
  // `..cache` is a name of its own; only `..` itself, or a step up, leaves the root.
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null
  return full
}

/** A root's names from the top of its volume: the drive or `/` left off. */
export function baseOf(root: string): string[] {
  return root
    .replace(/^[A-Za-z]:/, '')
    .split(/[\\/]+/)
    .filter((s) => s !== '')
}

const EntrySchema = z.object({
  id: z.string().regex(/^[0-9a-f]{16}$/),
  path: z.string().min(1).max(4096),
  kind: z.enum(['drive', 'folder']),
  lastUsed: z.number(),
})

const FileSchema = z.object({
  version: z.literal(1).default(1),
  // A broken entry is dropped alone.
  roots: z
    .array(z.unknown())
    .transform((items) =>
      items.flatMap((item) => {
        const parsed = EntrySchema.safeParse(item)
        return parsed.success ? [parsed.data] : []
      }),
    )
    .catch([])
    .default([]),
})

export interface RootEntry {
  id: string
  path: string
  kind: RootKind
  lastUsed: number
}

/** Folders picked are kept to this many, the most recent. */
const KEEP_FOLDERS = 20

export class RootCatalog {
  readonly #store: JsonStore<z.infer<typeof FileSchema>>

  constructor(file: string) {
    this.#store = new JsonStore({
      file,
      schema: FileSchema,
      makeDefault: () => ({ version: 1, roots: [] }),
    })
  }

  get(id: string): RootEntry | null {
    return this.#store.read().roots.find((entry) => entry.id === id) ?? null
  }

  all(): RootEntry[] {
    return [...this.#store.read().roots]
  }

  /** Finds or adds the root at `rootPath`; either way it is used now. */
  add(rootPath: string, kind: RootKind, now: number): RootEntry {
    const file = this.#store.read()
    const found = file.roots.find(
      (entry) => sameFolder(entry.path, rootPath) && entry.kind === kind,
    )
    // A drive is listed every time the roots are asked for: written once, not on every look.
    if (found !== undefined && kind === 'drive') return found
    const entry: RootEntry = found
      ? { ...found, lastUsed: now }
      : { id: randomBytes(8).toString('hex'), path: rootPath, kind, lastUsed: now }
    const others = file.roots.filter((item) => item.id !== entry.id)
    const drives = others.filter((item) => item.kind === 'drive')
    const folders = others
      .filter((item) => item.kind === 'folder')
      .sort((a, b) => b.lastUsed - a.lastUsed)
      .slice(0, kind === 'folder' ? KEEP_FOLDERS - 1 : KEEP_FOLDERS)
    this.#store.write({ version: 1, roots: [entry, ...drives, ...folders] })
    return entry
  }

  remove(id: string): void {
    const file = this.#store.read()
    this.#store.write({ version: 1, roots: file.roots.filter((entry) => entry.id !== id) })
  }
}
