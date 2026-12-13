import { promises as fsp, realpath as realpathCb } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { CH } from '@shared/channels'
import { type DiskRoot, isAtPath, MAX_VIEW_DEPTH, type VolumeInfo } from '@shared/diskmap/model'
import { app, BrowserWindow, dialog, shell, type WebContents } from 'electron'
import { diskMapStubFrom, STUB_DRIVES, STUB_VOLUMES } from '../../services/diskmap/stub.js'
import { DiskCache } from '../diskmap/cache.js'
import { baseOf, localDrives, pathUnder, RootCatalog, rootFolder } from '../diskmap/roots.js'
import { DiskMapService, type RootRecord } from '../diskmap/service.js'
import { spawnDiskMapWorker } from '../diskmap/worker.js'
import { listDrives, parseProcMounts, withTimeout } from '../fs/listing.js'
import type { ClipboardWriter } from './clipboard.js'
import { whenPageGoes } from './page-gone.js'
import { registerTable } from './table.js'

/**
 * DISK MAP's IPC (docs/diskmap.md §8). No method takes a path: roots are main's ids, nodes are
 * names from the root, walked in main's tree. The scan runs in its own process, only on a press.
 * `ELECDEX_DISKMAP_STUB` scans made-up drives and never opens the file manager; COPY PATH still
 * writes the clipboard, which the tests' own stub (`ELECDEX_CLIPBOARD_STUB`) keeps off the machine.
 */

const isRootId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{16}$/.test(value)

const realpathNative = promisify(realpathCb.native)

/** The real path, off main's thread, given up on as a drive's size is: a lost share can hang. */
async function realpath(p: string): Promise<string> {
  const real = await withTimeout(realpathNative(p), 1500)
  if (real === null) throw new Error(`no answer for ${p}`)
  return real
}

export function registerDiskMapIpc(clipboard: ClipboardWriter): { dispose: () => void } {
  const stub = diskMapStubFrom(process.env.ELECDEX_DISKMAP_STUB)
  const folder = app.getPath('userData')
  const catalog = new RootCatalog(path.join(folder, 'diskmap-roots.json'))
  const cache = new DiskCache(path.join(folder, 'diskmap'))

  const volume = async (rootPath: string): Promise<VolumeInfo | null> => {
    if (stub !== null)
      return STUB_VOLUMES[rootPath.slice(0, 2).toUpperCase()] ?? STUB_VOLUMES['C:'] ?? null
    try {
      const st = await fsp.statfs(rootPath)
      return { total: st.blocks * st.bsize, free: st.bavail * st.bsize }
    } catch {
      return null
    }
  }

  const record = (id: string): RootRecord | null => {
    const entry = catalog.get(id)
    if (entry === null) return null
    const label = entry.kind === 'drive' ? entry.path.replace(/[\\/]+$/, '') || '/' : entry.path
    return { id, path: entry.path, label, kind: entry.kind, base: baseOf(entry.path) }
  }

  const pages = new Set<WebContents>()
  const service = new DiskMapService<WebContents>({
    root: record,
    cache,
    spawn: spawnDiskMapWorker,
    volume,
    now: () => Date.now(),
    send: (page, board) => {
      if (!page.isDestroyed()) page.send(CH.diskmap.board, board)
    },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout),
  })

  const track = (page: WebContents): void => {
    if (pages.has(page)) return
    pages.add(page)
    whenPageGoes(page, pages, () => {
      pages.delete(page)
      service.dropPage(page)
    })
  }

  const describe = async (id: string): Promise<DiskRoot | null> => {
    const entry = catalog.get(id)
    if (entry === null) return null
    const v = await volume(entry.path)
    const label = record(id)?.label ?? entry.path
    return {
      id,
      label,
      kind: entry.kind,
      total: v?.total ?? null,
      free: v?.free ?? null,
      scannedAt: service.scannedAt(id),
    }
  }

  const roots = async (): Promise<DiskRoot[]> => {
    const drives =
      stub !== null
        ? STUB_DRIVES
        : await localDrives(await listDrives(), {
            platform: process.platform,
            realpath,
            mounts: async () => parseProcMounts(await fsp.readFile('/proc/self/mounts', 'utf8')),
          })
    const now = Date.now()
    const out: DiskRoot[] = []
    for (const d of drives) {
      const entry = catalog.add(d.path, 'drive', now)
      out.push({
        id: entry.id,
        label: d.label,
        kind: 'drive',
        total: d.total,
        free: d.free,
        scannedAt: service.scannedAt(entry.id),
      })
    }
    const folders = catalog
      .all()
      .filter((e) => e.kind === 'folder')
      .sort((a, b) => b.lastUsed - a.lastUsed)
    for (const entry of folders) {
      const root = await describe(entry.id)
      if (root !== null) out.push(root)
    }
    return out
  }

  /** The path of a node main could walk to, under its root; null otherwise. */
  const pathOf = async (id: unknown, at: unknown): Promise<string | null> => {
    if (!isRootId(id) || !isAtPath(at)) return null
    const root = record(id)
    if (root === null || !(await service.has(id, at))) return null
    return pathUnder(root.path, at)
  }

  const unregister = registerTable({
    on: {
      [CH.diskmap.hold]: (event, id) => {
        if (!isRootId(id)) return
        track(event.sender)
        service.hold(event.sender, id)
      },
      [CH.diskmap.release]: (event, id) => {
        if (isRootId(id)) service.release(event.sender, id)
      },
      [CH.diskmap.subscribe]: (event, id) => {
        if (!isRootId(id)) return
        track(event.sender)
        service.subscribe(event.sender, id)
      },
      [CH.diskmap.unsubscribe]: (event, id) => {
        if (isRootId(id)) service.unsubscribe(event.sender, id)
      },
      [CH.diskmap.pause]: (_event, id) => {
        if (isRootId(id)) service.pause(id)
      },
      [CH.diskmap.resume]: (_event, id) => {
        if (isRootId(id)) service.resume(id)
      },
      [CH.diskmap.stop]: (_event, id) => {
        if (isRootId(id)) service.stop(id)
      },
    },
    handle: {
      [CH.diskmap.roots]: () => roots(),
      [CH.diskmap.pickFolder]: async (event) => {
        const owner = BrowserWindow.fromWebContents(event.sender)
        const options: Electron.OpenDialogOptions = {
          title: 'Map a folder',
          properties: ['openDirectory'],
          buttonLabel: 'Map',
        }
        const picked = owner
          ? await dialog.showOpenDialog(owner, options)
          : await dialog.showOpenDialog(options)
        const chosen = picked.canceled ? undefined : picked.filePaths[0]
        if (chosen === undefined) return null
        const real = stub !== null ? chosen : await rootFolder(chosen, { realpath })
        if (real === null) return { problem: 'not a local folder' }
        return describe(catalog.add(real, 'folder', Date.now()).id)
      },
      [CH.diskmap.scan]: (event, id, at) => {
        if (!isRootId(id) || !(at === null || isAtPath(at))) return { problem: 'invalid' }
        track(event.sender)
        return service.start(id, at)
      },
      [CH.diskmap.view]: (_event, id, at, depth) => {
        if (!isRootId(id) || !isAtPath(at)) return null
        if (
          typeof depth !== 'number' ||
          !Number.isInteger(depth) ||
          depth < 1 ||
          depth > MAX_VIEW_DEPTH
        )
          return null
        return service.view(id, at, depth)
      },
      [CH.diskmap.reveal]: async (_event, id, at) => {
        const full = await pathOf(id, at)
        if (full === null) return false
        if (stub === null) shell.showItemInFolder(full)
        return true
      },
      [CH.diskmap.copyPath]: async (_event, id, at) => {
        const full = await pathOf(id, at)
        if (full === null) return false
        await clipboard.writeText(full)
        return true
      },
      [CH.diskmap.forget]: (_event, id) => {
        if (!isRootId(id)) return false
        const entry = catalog.get(id)
        if (entry === null) return false
        service.forget(id)
        if (entry.kind === 'folder') catalog.remove(id)
        return true
      },
      [CH.diskmap.watching]: () => service.watching(),
    },
  })

  return {
    dispose: () => {
      service.dispose()
      unregister()
    },
  }
}
