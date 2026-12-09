import type { BatteryReport } from '@shared/battery'
import type { Battery } from '@shared/metrics'
import { readDarwinReport } from './darwin.js'
import { readLinuxReport } from './linux.js'
import { type BatteryStub, batteryStubFrom, stubBattery, stubReport } from './stub.js'
import { readWindowsReport } from './windows.js'

/**
 * `power.report`, the BATTERY pane's record (docs/battery.md §4.1): read every ten
 * minutes while the pane is seen, and never on a machine without a battery - the live
 * reading is asked first, so a desk PC never starts powercfg.
 */

export const batteryStub: BatteryStub | null = batteryStubFrom(process.env.ELECDEX_BATTERY_STUB)

export { stubBattery }

export async function readBatteryReport(live: () => Promise<Battery>): Promise<BatteryReport> {
  if (batteryStub !== null) return stubReport(batteryStub, Date.now())
  if (!(await live()).hasBattery) return { kind: 'none' }
  return seenBattery(await readPlatformReport())
}

function readPlatformReport(): Promise<BatteryReport> {
  if (process.platform === 'win32') return readWindowsReport()
  if (process.platform === 'linux') return readLinuxReport()
  if (process.platform === 'darwin') return readDarwinReport()
  return Promise.resolve({ kind: 'none' })
}

/**
 * The live reading has a battery, so a reader that finds none failed to read it (found in
 * review: `none` left the pane reading forever). Said as `no-file`, which the pane shows.
 */
export function seenBattery(report: BatteryReport): BatteryReport {
  return report.kind === 'none' ? { kind: 'failed', reason: 'no-file' } : report
}
