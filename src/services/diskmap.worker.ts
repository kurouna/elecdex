/**
 * The DISK MAP scan, run as an Electron utilityProcess (docs/diskmap.md §3.2): a process of its
 * own at low priority, so a scan of a whole drive never holds main or the metrics collector up,
 * and STOP or a closed pane ends it by killing it.
 *
 * Protocol over process.parentPort: shared/diskmap/protocol.ts.
 * `ELECDEX_DISKMAP_STUB` scans made-up drives (services/diskmap/stub.ts), never this machine.
 */
import os from 'node:os'
import type { ToWorker } from '../shared/diskmap/protocol.js'
import type { ScanFs } from './diskmap/fs.js'
import { memDir, memoryFs } from './diskmap/memory-fs.js'
import { nodeScanFs } from './diskmap/node-fs.js'
import { diskMapStubFrom, stubDriveC, stubDriveD, stubFolder } from './diskmap/stub.js'
import { WorkerCore } from './diskmap/worker-core.js'

const port = process.parentPort
if (!port) throw new Error('diskmap.worker must be started with utilityProcess.fork()')

try {
  // IDLE_PRIORITY_CLASS on Windows: the scan gives way to everything else.
  os.setPriority(0, os.constants.priority.PRIORITY_LOW)
} catch {
  // Not allowed here: the scan runs at normal priority, one folder at a time all the same.
}

const stub = diskMapStubFrom(process.env.ELECDEX_DISKMAP_STUB)

/** Scans of the whole C: so far: `grow` adds a checkpoint from the second on. */
let scansOfC = 0

function stubFs(rootPath: string): ScanFs {
  const drive = rootPath.slice(0, 2).toUpperCase()
  const tree =
    stub === 'denied' && drive === 'C:'
      ? memDir({}, { denied: true })
      : drive === 'C:' && /^C:[\\/]*$/.test(rootPath)
        ? stubDriveC(stub === 'grow' && ++scansOfC > 1)
        : drive === 'D:' && /^D:[\\/]*$/.test(rootPath)
          ? stubDriveD()
          : stubFolder()
  let reads = 0
  return memoryFs(tree, rootPath, {
    delayMs: stub === 'slow' ? 60 : 0,
    onLstat: () => {
      reads += 1
      // Dies part of the way in, as a worker that ran out of memory would.
      if (stub === 'crash' && reads === 200) process.exit(3)
    },
  })
}

const core = new WorkerCore({
  fsFor: (rootPath) => (stub === null ? nodeScanFs : stubFs(rootPath)),
  post: (message) => port.postMessage(message),
  now: () => Date.now(),
})

port.on('message', ({ data }: { data: ToWorker }) => core.handle(data))
