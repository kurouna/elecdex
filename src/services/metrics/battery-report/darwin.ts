import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { BatteryReport } from '@shared/battery'

/**
 * macOS: the battery's capacities from `ioreg -rn AppleSmartBattery` (docs/battery.md
 * §3.3). Its text form puts each of the battery's own properties on a line of its own
 * and nested dictionaries inline, so a line-anchored match reads only the top level.
 * Only the keys below are read; the serial number and the rest never leave here.
 */

const ioreg = promisify(execFile)

const KEYS = ['DesignCapacity', 'AppleRawMaxCapacity', 'MaxCapacity', 'CycleCount'] as const
type Key = (typeof KEYS)[number]

/** The top-level integer properties named in KEYS. */
export function ioregNumbers(text: string): Partial<Record<Key, number>> {
  const out: Partial<Record<Key, number>> = {}
  for (const key of KEYS) {
    const m = new RegExp(`^[\\s|]*"${key}" = (\\d+)\\s*$`, 'm').exec(text)
    if (m?.[1] !== undefined) out[key] = Number(m[1])
  }
  return out
}

/**
 * The report from ioreg's text. Apple Silicon's MaxCapacity is a percentage, fixed
 * at 100: the raw figure is AppleRawMaxCapacity (mAh). Some Intel Macs have no raw
 * figure, and there MaxCapacity is in mAh - taken only when it is above 100.
 */
export function darwinReport(text: string, now: number): BatteryReport {
  const n = ioregNumbers(text)
  if (n.DesignCapacity === undefined) return { kind: 'none' }
  const max = n.MaxCapacity
  const full = n.AppleRawMaxCapacity ?? (max !== undefined && max > 100 ? max : null)
  return {
    kind: 'ok',
    platform: 'darwin',
    scannedAt: now,
    unit: 'mAh',
    batteries: [
      {
        design: n.DesignCapacity > 0 ? n.DesignCapacity : null,
        full,
        cycles: n.CycleCount ?? null,
        chemistry: null,
        manufacturer: null,
      },
    ],
    usage: [],
    last: null,
    periods: [],
    runtime: null,
    since: null,
  }
}

type Runner = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
) => Promise<{ stdout: string }>

/** `run` is for the tests. A timeout is said as one, as on Windows (found in review). */
export async function readDarwinReport(run: Runner = ioreg): Promise<BatteryReport> {
  try {
    const { stdout } = await run('ioreg', ['-rn', 'AppleSmartBattery'], {
      timeout: 10_000,
      maxBuffer: 4 * 1024 * 1024,
    })
    return darwinReport(stdout, Date.now())
  } catch (error) {
    const killed = (error as { killed?: boolean } | null)?.killed === true
    return { kind: 'failed', reason: killed ? 'timeout' : 'exit' }
  }
}
