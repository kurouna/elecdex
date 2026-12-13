import { fileURLToPath } from 'node:url'
import type { FromWorker } from '@shared/diskmap/protocol'
import { utilityProcess } from 'electron'
import type { WorkerLink } from './service.js'

/** The scan's utilityProcess (services/diskmap.worker.ts), as the service talks to it. */

const WORKER = fileURLToPath(new URL('./diskmap.worker.js', import.meta.url))

export function spawnDiskMapWorker(): WorkerLink {
  const child = utilityProcess.fork(WORKER, [], { serviceName: 'elecdex disk map' })
  let exited = false
  const exits: ((code: number) => void)[] = []
  child.on('exit', (code) => {
    exited = true
    for (const fn of exits) fn(code)
  })
  return {
    post: (message) => {
      if (!exited) child.postMessage(message)
    },
    onMessage: (fn) => child.on('message', (message: FromWorker) => fn(message)),
    onExit: (fn) => exits.push(fn),
    kill: () => {
      if (!exited) child.kill()
    },
  }
}
