import type {
  BatteryReport,
  BatteryReportOk,
  ReportPeriod,
  UsageSpan,
  UsageState,
} from '@shared/battery'
import type { Battery } from '@shared/metrics'

/**
 * A made-up battery, for the tests and the screenshots (docs/battery.md §4.4): every
 * machine - CI's runners have none - draws the same pane, and powercfg, sysfs and
 * ioreg are never touched. `ELECDEX_BATTERY_STUB`: `1` (and `demo`) a laptop's two
 * weeks on Windows, `linux` the capacities only, `failed` a report that cannot be
 * read, `none` a desk machine.
 */

export type BatteryStub = '1' | 'demo' | 'linux' | 'failed' | 'stale' | 'charging' | 'none'

export function batteryStubFrom(value: string | undefined): BatteryStub | null {
  return value === '1' ||
    value === 'demo' ||
    value === 'linux' ||
    value === 'failed' ||
    value === 'stale' ||
    value === 'charging' ||
    value === 'none'
    ? value
    : null
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** The charge now, on battery, and the OS's guess at what is left. */
const NOW_PERCENT = 72
const NOW_LEFT = 3 * 3600 + 10 * 60

export function stubBattery(stub: BatteryStub): Battery {
  if (stub === 'none')
    return {
      hasBattery: false,
      percent: null,
      isCharging: false,
      acConnected: true,
      remainingSeconds: null,
    }
  // `charging`: the same battery plugged in, so RECENT reads ON AC SINCE.
  const charging = stub === 'charging'
  return {
    hasBattery: true,
    percent: NOW_PERCENT,
    isCharging: charging,
    acConnected: charging,
    remainingSeconds: charging ? null : NOW_LEFT,
  }
}

/**
 * One day, by the hour from local midnight: what the machine did, on AC or not, and the
 * charge at the start. Asleep overnight on battery, a morning in use, charged over
 * lunch, an afternoon in use, charged in the evening.
 */
const DAY_PLAN: readonly [hour: number, state: UsageState, ac: boolean, percent: number][] = [
  [0, 'standby', false, 97],
  [8, 'active', false, 94],
  [12, 'active', true, 41],
  [14, 'active', false, 88],
  [18, 'active', true, 47],
  [20.5, 'standby', false, 100],
]

/** Local midnight before `at`: the plan follows the clock on the wall, as a person does. */
const midnight = (at: number): number => {
  const d = new Date(at)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** The record: two weeks of the day above, then two hours of use down to the charge now. */
function stubUsage(now: number, charging = false): UsageSpan[] {
  const end = Math.floor(now / HOUR) * HOUR
  const lastLeg = end - 2 * HOUR
  const starts: { at: number; state: UsageState; ac: boolean; percent: number }[] = []
  // By midnights rather than by 24 hours: a day with a clock change is still a day.
  for (let day = midnight(end - 15 * DAY); day < lastLeg; day = midnight(day + 26 * HOUR))
    for (const [hour, state, ac, percent] of DAY_PLAN)
      starts.push({ at: day + hour * HOUR, state, ac, percent })
  const kept = starts.filter((s) => s.at >= end - 14 * DAY && s.at < lastLeg)
  // Charging, the last leg is on AC: the report has seen the plug go in.
  kept.push({ at: lastLeg, state: 'active', ac: charging, percent: charging ? 60 : 84 })
  return kept.map((s, i) => ({
    from: s.at,
    to: kept[i + 1]?.at ?? now,
    percent: s.percent,
    ac: s.ac,
    state: s.state,
  }))
}

const DESIGN = 50_000

/** Twenty-six weeks of slow wear, the last week by day, as the OS writes them. */
function stubPeriods(now: number): ReportPeriod[] {
  const end = Math.floor(now / DAY) * DAY
  const bounds: [number, number][] = []
  for (let w = 26; w >= 2; w--) bounds.push([end - w * 7 * DAY, end - (w - 1) * 7 * DAY])
  for (let d = 7; d >= 1; d--) bounds.push([end - d * DAY, end - (d - 1) * DAY])
  return bounds.map(([start, stop], i) => {
    const days = (stop - start) / DAY
    const full = DESIGN * (0.97 - (0.11 * i) / bounds.length)
    return {
      start,
      end: stop,
      design: DESIGN,
      full,
      cycles: 20 + Math.round((25 * i) / bounds.length),
      activeRuntime: Math.round((full / 11_400) * 3600),
      standbyRuntime: Math.round((full / 330) * 3600),
      activeDc: { hours: 5 * days, energy: 5 * days * (11_000 + 1_400 * Math.sin(i)) },
      standbyDc: { hours: 9 * days, energy: 9 * days * (330 + 40 * Math.cos(i)) },
      changed: false,
    }
  })
}

let staleReads = 0

/** For the tests: a collector that starts again. */
export function resetStaleReads(): void {
  staleReads = 0
}

export function stubReport(stub: BatteryStub, now: number): BatteryReport {
  if (stub === 'none') return { kind: 'none' }
  if (stub === 'failed') return { kind: 'failed', reason: 'exit' }
  // `stale`: the first read answers, every one after it times out - a report kept on screen
  // that could not be read again.
  if (stub === 'stale' && staleReads++ > 0) return { kind: 'failed', reason: 'timeout' }
  const full = 43_000
  const linux = stub === 'linux'
  const usage = linux ? [] : stubUsage(now, stub === 'charging')
  const periods = linux ? [] : stubPeriods(now)
  const report: BatteryReportOk = {
    kind: 'ok',
    platform: linux ? 'linux' : 'windows',
    scannedAt: now,
    unit: 'mWh',
    batteries: [
      { design: DESIGN, full, cycles: 45, chemistry: 'LIon', manufacturer: 'Elecdex Power Co' },
    ],
    usage,
    last: linux ? null : { at: now, percent: NOW_PERCENT, ac: stub === 'charging' },
    periods,
    runtime: linux
      ? null
      : {
          design: { active: 4 * 3600 + 23 * 60, standby: (5 * DAY) / 1000 },
          full: { active: 3 * 3600 + 47 * 60, standby: (4 * DAY + 7 * HOUR) / 1000 },
        },
    since: periods[0]?.start ?? null,
  }
  return report
}
