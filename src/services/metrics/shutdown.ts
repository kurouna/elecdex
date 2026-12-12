/** The part of `process` the collector's shutdown needs: a test gives an emitter. */
export interface ExitingProcess {
  on(event: 'exit', listener: () => void): unknown
  on(event: 'SIGTERM', listener: () => void): unknown
  exit(code?: number): void
}

/**
 * Runs `end` as the collector goes, however it goes: stopped by main (`utilityProcess.kill` is a
 * SIGTERM outside Windows, which without a listener ends the process without an 'exit' event) or
 * ended by a crash. Only a SIGKILL escapes it.
 */
export function endOnExit(proc: ExitingProcess, end: () => void): void {
  proc.on('exit', end)
  proc.on('SIGTERM', () => {
    end()
    proc.exit(0)
  })
}
