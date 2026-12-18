import { watch as fsWatch } from 'node:fs'
import type { DirWatcher } from '../fs/dir-watches.js'

/**
 * The watch the STEAM pane gives DirWatches (docs/steam.md §5.4): one folder, not recursive, held
 * open without keeping elecdex alive, closed on its own `error` (a drive pulled) so that no
 * unhandled event takes main down - as the file pane's in ipc/fs.ts. Only the names that change
 * the list get through: a manifest, or libraryfolders.vdf. A download's own files
 * (downloading/, temp/, shadercache/ …) are dropped here, before any reading.
 */

/** Whether a changed name can change the list. Any case, on every system; a missing name counts. */
export function isListFile(name: string | null | undefined): boolean {
  if (name === null || name === undefined) return true
  return /^appmanifest_\d+\.acf$/i.test(name) || /^libraryfolders\.vdf$/i.test(name)
}

/** What watch needs of node:fs's watcher, for a test's stand-in. */
export interface WatchHandle {
  on(event: 'error', listener: () => void): unknown
  close(): void
}

export type WatchOpener = (
  dir: string,
  listener: (event: string, name: string | Buffer | null) => void,
) => WatchHandle

const openFs: WatchOpener = (dir, listener) => fsWatch(dir, { persistent: false }, listener)

export function watchListFiles(
  dir: string,
  onChange: () => void,
  onError: () => void,
  open: WatchOpener = openFs,
): DirWatcher {
  const watcher = open(dir, (_event, name) => {
    if (isListFile(name === null ? null : String(name))) onChange()
  })
  watcher.on('error', () => {
    watcher.close()
    onError()
  })
  return watcher
}
