import { promises as fsp } from 'node:fs'
import path from 'node:path'
import type { ScanDir, ScanFs } from './fs.js'

/** NTFS keeps a file's bytes in its own MFT record, at most 4 KB, when they fit. */
const MFT_RECORD = 4096n
/** 2 MB, the largest cluster NTFS has: one cluster is the most so small a file needs. */
const LARGEST_CLUSTER_BLOCKS = 4096n

/**
 * The blocks a file takes, without the ones Windows makes up. For some small files with the
 * compressed attribute (Windows Setup leaves them in Panther) it answers an allocation size that
 * is not one: 468 GB for 152 bytes, 5.9 EB for 206. Such a file lies in its MFT record and takes
 * no cluster. The volume's size would not tell them apart, as the first of these shows. An empty
 * file is left alone: space may have been set aside for it before anything is written.
 */
export function allocatedBlocks(
  size: bigint,
  blocks: bigint | undefined,
  platform: NodeJS.Platform = process.platform,
): bigint | undefined {
  if (platform !== 'win32' || blocks === undefined) return blocks
  const madeUp = size > 0n && size < MFT_RECORD && blocks > LARGEST_CLUSTER_BLOCKS
  return madeUp ? 0n : blocks
}

/**
 * Node's file system for the scan. `opendir` reads a folder a few entries at a time (never tens
 * of thousands in one answer), and `lstat` with bigint keeps 64-bit file ids whole (§2).
 */
export const nodeScanFs: ScanFs = {
  opendir: async (folder) => {
    const dir = await fsp.opendir(folder, { bufferSize: 64 })
    let closed = false
    const scanDir: ScanDir = {
      async *[Symbol.asyncIterator]() {
        try {
          for (;;) {
            const entry = await dir.read()
            if (entry === null) return
            yield entry
          }
        } finally {
          await scanDir.close()
        }
      },
      close: async () => {
        if (closed) return
        closed = true
        await dir.close().catch(() => {})
      },
    }
    return scanDir
  },
  lstat: async (file) => {
    const st = await fsp.lstat(file, { bigint: true })
    return {
      dev: st.dev,
      ino: st.ino,
      size: st.size,
      blocks: allocatedBlocks(st.size, (st as { blocks?: bigint }).blocks),
      nlink: st.nlink,
      mtimeMs: Number(st.mtimeMs),
      isDirectory: () => st.isDirectory(),
      isFile: () => st.isFile(),
      isSymbolicLink: () => st.isSymbolicLink(),
    }
  },
  join: (folder, name) => path.join(folder, name),
}
