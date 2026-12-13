import type { DirNode, ViewBody } from './model.js'

/**
 * Between main and the DISK MAP worker (services/diskmap.worker.ts, docs/diskmap.md §3.4).
 * The worker holds the whole tree of the last root it scanned whole; main holds the cache.
 */

export type ToWorker =
  | {
      t: 'scan'
      rootId: string
      path: string
      /** RESCAN HERE's folder; null for the whole root. */
      at: string[] | null
    }
  | { t: 'pause' }
  | { t: 'resume' }
  | { t: 'stop' }
  | {
      t: 'view'
      nonce: number
      rootId: string
      at: string[]
      depth: number
      /** The root's names from the top of its volume, for the hints. */
      base: string[]
      now: number
    }
  | { t: 'has'; nonce: number; rootId: string; at: string[]; folder: boolean }

export interface WorkerProgress {
  files: number
  bytes: number
  current: string
  doneTop: number
}

export type FromWorker =
  | { t: 'progress'; rootId: string; progress: WorkerProgress }
  | {
      t: 'done'
      rootId: string
      at: string[] | null
      /**
       * `whole`: the root's tree, cut to the cache's size, with the part put in when `at` is
       * set. Otherwise the folder at `at` alone: the worker does not hold the root's tree, and
       * main puts it into the cache.
       */
      tree: DirNode
      whole: boolean
      ms: number
    }
  | {
      t: 'ended'
      rootId: string
      at: string[] | null
      reason: 'stopped' | 'denied' | 'not-found' | 'failed'
    }
  | { t: 'view'; nonce: number; body: ViewBody | null; live: boolean }
  | { t: 'has'; nonce: number; found: boolean }
