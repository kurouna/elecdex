/**
 * The file system as the DISK MAP scan sees it (docs/diskmap.md §3.2): a folder listed a few
 * entries at a time, and `lstat` with 64-bit ids. Node's own (node-fs.ts) on a real run; a
 * made-up one (memory-fs.ts) for the tests and the e2e stand-in, which never reads this machine.
 */

export interface ScanEntry {
  name: string
  isDirectory(): boolean
  isFile(): boolean
  isSymbolicLink(): boolean
}

export interface ScanStat {
  dev: bigint
  ino: bigint
  size: bigint
  /** 512-byte blocks allocated; undefined where the file system gives none. */
  blocks: bigint | undefined
  nlink: bigint
  mtimeMs: number
  isDirectory(): boolean
  isFile(): boolean
  isSymbolicLink(): boolean
}

export interface ScanDir extends AsyncIterable<ScanEntry> {
  close(): Promise<void>
}

export interface ScanFs {
  opendir(path: string): Promise<ScanDir>
  lstat(path: string): Promise<ScanStat>
  join(folder: string, name: string): string
}
