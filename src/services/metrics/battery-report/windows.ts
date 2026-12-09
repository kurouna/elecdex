import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type BatteryReport, REPORT_DAYS, type ReportFailure } from '@shared/battery'
import { parseWindowsReport } from './parse-windows.js'

/**
 * Windows: `powercfg /batteryreport /xml` into a folder of our own, read and removed
 * (docs/battery.md §3.1). Measured from the collector's execFile on an i5-1335U:
 * 460-640 ms wall, 5-12 ms in the synchronous spawn, 16-47 ms of CPU; the file is
 * about 130 kB for 14 days. Every ten minutes while the pane is seen, it is nothing.
 */

const TIMEOUT_MS = 15_000
const PREFIX = 'elecdex-battery-'
/** Older than any run can take: another elecdex's collector may be writing a younger one. */
const LEFTOVER_MS = 10 * 60_000

/**
 * Removes the folders a collector killed in the middle of a report left behind (the
 * report records when the machine was used). Once per collector, before its first report.
 */
export async function sweepLeftovers(base: string, now: number): Promise<void> {
  const names = await readdir(base).catch((): string[] => [])
  for (const name of names) {
    if (!name.startsWith(PREFIX)) continue
    const dir = path.join(base, name)
    const at = await stat(dir).then(
      (s) => s.mtimeMs,
      () => now,
    )
    if (now - at > LEFTOVER_MS)
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}
let swept = false

function runPowercfg(out: string): Promise<ReportFailure | null> {
  return new Promise((resolve) => {
    execFile(
      'powercfg.exe',
      ['/batteryreport', '/xml', '/duration', String(REPORT_DAYS), '/output', out],
      { windowsHide: true, timeout: TIMEOUT_MS },
      (error) => {
        if (error === null) resolve(null)
        else resolve(error.killed ? 'timeout' : 'exit')
      },
    )
  })
}

/**
 * `run` and `base` are for the tests: the runner that writes the report, and the folder the
 * report's own folder is made in.
 */
export async function readWindowsReport(
  run: (out: string) => Promise<ReportFailure | null> = runPowercfg,
  base: string = tmpdir(),
): Promise<BatteryReport> {
  if (!swept) {
    swept = true
    await sweepLeftovers(base, Date.now())
  }
  let dir: string
  try {
    dir = await mkdtemp(path.join(base, PREFIX))
  } catch {
    // A fixed code, never the error's text: it holds the path, and the path the user's name.
    return { kind: 'failed', reason: 'no-file' }
  }
  try {
    const out = path.join(dir, 'report.xml')
    const failed = await run(out)
    if (failed !== null) return { kind: 'failed', reason: failed }
    let xml: string
    try {
      xml = await readFile(out, 'utf8')
    } catch {
      return { kind: 'failed', reason: 'no-file' }
    }
    return (await parseWindowsReport(xml)) ?? { kind: 'failed', reason: 'parse' }
  } finally {
    // The report records when the machine was used: it does not stay on the disk.
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}
