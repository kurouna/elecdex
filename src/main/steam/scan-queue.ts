/**
 * One scan at a time (docs/steam.md §5.4). What may start one - a pane seen again, a watched
 * folder, settings' root, an id not in the catalog - can come together: a request while a scan
 * runs only marks that another is wanted, and that one runs once after, however many came.
 * Requests merge: a full scan covers any narrower one. Each scan carries the generation it began
 * in; `newGeneration` (the roots changed) makes a running scan's result stale, to be thrown away.
 * Pure: the scan itself is passed in.
 */
export type ScanRequest = { kind: 'full' } | { kind: 'libraries'; dirs: ReadonlySet<string> }

export function mergeRequests(a: ScanRequest | null, b: ScanRequest): ScanRequest {
  if (a === null) return b
  if (a.kind === 'full' || b.kind === 'full') return { kind: 'full' }
  return { kind: 'libraries', dirs: new Set([...a.dirs, ...b.dirs]) }
}

export class ScanQueue {
  readonly #run: (request: ScanRequest, generation: number) => Promise<void>
  #generation = 0
  #pending: ScanRequest | null = null
  #running: Promise<void> | null = null

  constructor(run: (request: ScanRequest, generation: number) => Promise<void>) {
    this.#run = run
  }

  get generation(): number {
    return this.#generation
  }

  get running(): boolean {
    return this.#running !== null
  }

  /** The roots changed: a scan begun before is stale. */
  newGeneration(): void {
    this.#generation += 1
  }

  /** Asks for a scan; resolves when every scan asked so far has run. */
  request(request: ScanRequest): Promise<void> {
    this.#pending = mergeRequests(this.#pending, request)
    if (this.#running === null) this.#running = this.#drain()
    return this.#running
  }

  /** Resolves when no scan runs or waits. */
  idle(): Promise<void> {
    return this.#running ?? Promise.resolve()
  }

  async #drain(): Promise<void> {
    try {
      while (this.#pending !== null) {
        const next = this.#pending
        this.#pending = null
        try {
          await this.#run(next, this.#generation)
        } catch (error) {
          console.error('[elecdex] steam scan failed', error)
        }
      }
    } finally {
      this.#running = null
    }
  }
}
