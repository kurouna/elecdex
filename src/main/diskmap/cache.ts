import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { type DirNode, FILE_TYPES, type VolumeInfo } from '@shared/diskmap/model'
import { replaceFile } from '../store/replace-file.js'
import type { CacheEntry, CacheStore } from './service.js'

/**
 * DISK MAP's last scans (docs/diskmap.md §3.5), two files a root in userData/diskmap:
 * `<id>.current.json` and `<id>.previous.json`, each cut to 50,000 nodes. They hold folder
 * names of this machine and never leave it. Nothing here is the user's work: a file that does
 * not read as a tree is taken as none, and written over.
 */

const ID = /^[0-9a-z]{1,32}$/
const MAX_DEPTH = 1000
const TYPES = new Set<string>(FILE_TYPES)

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

function isTypes(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false
  return Object.entries(v).every(
    ([type, pair]) =>
      TYPES.has(type) && Array.isArray(pair) && pair.length === 2 && pair.every(num),
  )
}

function isRest(v: unknown): boolean {
  if (v === null) return true
  if (typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  return (
    [r.disk, r.app, r.files, r.dirs, r.mtime, r.cut].every(num) &&
    typeof r.type === 'string' &&
    TYPES.has(r.type)
  )
}

function isNode(v: unknown, depth: number): boolean {
  if (typeof v !== 'object' || v === null || depth > MAX_DEPTH) return false
  const n = v as Record<string, unknown>
  if (typeof n.name !== 'string' || !num(n.disk) || !num(n.app) || !num(n.mtime)) return false
  if (n.k === 'f') return typeof n.type === 'string' && TYPES.has(n.type)
  if (n.k !== 'd') return false
  if (!num(n.files) || !num(n.dirs) || !num(n.denied) || !isTypes(n.types)) return false
  if (!isRest(n.rest)) return false
  return Array.isArray(n.kids) && n.kids.every((kid) => isNode(kid, depth + 1))
}

function readEntry(file: string): CacheEntry | null {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    if (raw.version !== 1 || !num(raw.scannedAt) || !num(raw.ms)) return null
    const tree = raw.tree as DirNode
    if (!isNode(tree, 0) || tree.k !== 'd') return null
    const v = raw.volume as Record<string, unknown> | null
    const volume: VolumeInfo | null =
      v !== null && typeof v === 'object' && num(v.total) && num(v.free)
        ? { total: v.total, free: v.free }
        : null
    return { scannedAt: raw.scannedAt, ms: raw.ms, tree, volume }
  } catch {
    return null
  }
}

export class DiskCache implements CacheStore {
  readonly #folder: string
  /** Read once, then kept: a view is answered many times from the same tree. */
  readonly #loaded = new Map<string, CacheEntry | null>()

  constructor(folder: string) {
    this.#folder = folder
  }

  #file(id: string, which: 'current' | 'previous'): string {
    return path.join(this.#folder, `${id}.${which}.json`)
  }

  #read(id: string, which: 'current' | 'previous'): CacheEntry | null {
    if (!ID.test(id)) return null
    const key = `${id}.${which}`
    if (!this.#loaded.has(key)) this.#loaded.set(key, readEntry(this.#file(id, which)))
    return this.#loaded.get(key) ?? null
  }

  #write(id: string, which: 'current' | 'previous', entry: CacheEntry): void {
    mkdirSync(this.#folder, { recursive: true })
    const file = this.#file(id, which)
    const temp = `${file}.tmp`
    writeFileSync(temp, JSON.stringify({ version: 1, ...entry }))
    replaceFile(temp, file)
    this.#loaded.set(`${id}.${which}`, entry)
  }

  load(id: string): CacheEntry | null {
    return this.#read(id, 'current')
  }

  loadPrevious(id: string): CacheEntry | null {
    return this.#read(id, 'previous')
  }

  saveWhole(id: string, entry: CacheEntry): void {
    if (!ID.test(id)) return
    const was = this.load(id)
    if (was !== null) {
      // The file that was current becomes previous as it is: one tree written, not two.
      try {
        replaceFile(this.#file(id, 'current'), this.#file(id, 'previous'))
        this.#loaded.set(`${id}.previous`, was)
      } catch {
        this.#write(id, 'previous', was)
      }
    }
    this.#write(id, 'current', entry)
  }

  saveCurrent(id: string, entry: CacheEntry): void {
    if (!ID.test(id)) return
    this.#write(id, 'current', entry)
  }

  forget(id: string): void {
    if (!ID.test(id)) return
    for (const which of ['current', 'previous'] as const) {
      const file = this.#file(id, which)
      rmSync(file, { force: true })
      rmSync(`${file}.tmp`, { force: true })
      this.#loaded.set(`${id}.${which}`, null)
    }
  }
}
