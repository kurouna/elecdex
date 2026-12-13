import { promises as fsp } from 'node:fs'
import path from 'node:path'
import type { ScanDir, ScanFs } from './fs.js'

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
      blocks: (st as { blocks?: bigint }).blocks,
      nlink: st.nlink,
      mtimeMs: Number(st.mtimeMs),
      isDirectory: () => st.isDirectory(),
      isFile: () => st.isFile(),
      isSymbolicLink: () => st.isSymbolicLink(),
    }
  },
  join: (folder, name) => path.join(folder, name),
}
