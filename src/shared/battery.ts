/**
 * The BATTERY pane's report and the figures derived from it (docs/battery.md §4.1).
 *
 * `power.report` carries what the OS has recorded about the battery: on Windows the
 * charge as intervals over the last two weeks and the wear over its life, read from
 * `powercfg /batteryreport`; on Linux and macOS only the batteries' capacities. Every
 * figure the pane and CLUSTER show is worked out here, from the report and the live
 * `power.battery` reading, so the tests reach all of it without a page.
 */

/** What the machine was doing over an interval: in use, in modern standby, or off / hibernating. */
export type UsageState = 'active' | 'standby' | 'suspend'

/**
 * One interval of the record, with the charge at its start. It lasts until the next one
 * starts: the record has no holes (a powered-off stretch is a `suspend` interval).
 */
export interface UsageSpan {
  from: number
  to: number
  /** Charge at the start, 0-100, of the full charge capacity at the time. */
  percent: number
  ac: boolean
  state: UsageState
}

/** The record's last point: the charge when the report was made. */
export interface ReportEnd {
  at: number
  percent: number
  ac: boolean
}

export interface BatteryPack {
  design: number | null
  full: number | null
  cycles: number | null
  chemistry: string | null
  manufacturer: string | null
}

/** Hours and energy (in the report's capacity unit) over a period. */
export interface DrainTotal {
  hours: number
  energy: number
}

/** One period of the battery's life (a week, or lately a day), as at its end. */
export interface ReportPeriod {
  start: number
  end: number
  design: number
  full: number
  cycles: number | null
  /** Seconds a full charge lasts in use, and in standby, as the OS estimates it. */
  activeRuntime: number | null
  standbyRuntime: number | null
  /** Running on battery: in use, and in standby. Suspend counts in neither. */
  activeDc: DrainTotal
  standbyDc: DrainTotal
  /** The battery was replaced in this period: the trend lines start over here. */
  changed: boolean
}

export interface RuntimePair {
  active: number | null
  standby: number | null
}

/** Why the report could not be read: a fixed code, never the OS's words or a path. */
export type ReportFailure = 'timeout' | 'exit' | 'no-file' | 'parse'

/** mWh or mAh; null when the battery reports only relative values. */
export type CapacityUnit = 'mWh' | 'mAh' | null

export interface BatteryReportOk {
  kind: 'ok'
  platform: 'windows' | 'linux' | 'darwin'
  scannedAt: number
  unit: CapacityUnit
  batteries: BatteryPack[]
  /** Windows only; empty elsewhere. */
  usage: UsageSpan[]
  last: ReportEnd | null
  periods: ReportPeriod[]
  /** Seconds a full charge lasts, at the design capacity (new) and the full one (now). */
  runtime: { design: RuntimePair; full: RuntimePair } | null
  /** When this battery's record starts: the first period, or the last replacement. */
  since: number | null
}

export type BatteryReport =
  | { kind: 'none' }
  | { kind: 'failed'; reason: ReportFailure }
  | BatteryReportOk

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** A charge counts when it put in at least this many points (docs/battery.md §3.1). */
export const CHARGE_MIN_GAIN = 5

/** At or above this, on AC, the battery is full. */
export const FULL_PERCENT = 99

/** How far back the report reaches, and the figures that average over it. */
export const REPORT_DAYS = 14

/** The charge at the end of span `i`: the next span's start, or the report's last point. */
export function spanEnd(usage: readonly UsageSpan[], i: number, last: ReportEnd | null): number {
  const span = usage[i]
  if (span === undefined) return Number.NaN
  return usage[i + 1]?.percent ?? last?.percent ?? span.percent
}

/** The charge at a moment, drawn straight between the record's points; null outside it. */
export function percentAt(
  usage: readonly UsageSpan[],
  last: ReportEnd | null,
  at: number,
): number | null {
  const i = usage.findIndex((span) => span.from <= at && at < span.to)
  const span = usage[i]
  if (span === undefined) return last !== null && at === last.at ? last.percent : null
  const end = spanEnd(usage, i, last)
  const length = span.to - span.from
  return length > 0 ? span.percent + ((end - span.percent) * (at - span.from)) / length : end
}

/** The fraction of the design a full charge holds: Σfull ÷ Σdesign over the batteries that report both. */
export function healthOf(batteries: readonly BatteryPack[]): number | null {
  let full = 0
  let design = 0
  for (const pack of batteries) {
    if (pack.full === null || pack.design === null || pack.design <= 0) continue
    full += pack.full
    design += pack.design
  }
  return design > 0 ? full / design : null
}

/** Each battery's own fraction, for the `2 CELLS · 92% / 48%` line. */
export function batteryHealths(batteries: readonly BatteryPack[]): (number | null)[] {
  return batteries.map((pack) =>
    pack.full !== null && pack.design !== null && pack.design > 0 ? pack.full / pack.design : null,
  )
}

export interface ChargeSession {
  from: number
  to: number
  start: number
  end: number
}

/**
 * Whether span `i` was on AC; null when the record cannot say. Windows writes the AC flag of
 * a time off or hibernating as it went down, and records no plug or unplug until it is back.
 * Across one, a battery that put in `CHARGE_MIN_GAIN` points or more was charged (on AC), and
 * one that lost as many was not; otherwise the flag holds for a time off that went down on
 * battery (unplugged then, it was unplugged before), and is unknown for one that went down on AC
 * (found in review: `Ac="1"` over 41 hours that went 100 to 97).
 */
export function acOf(
  usage: readonly UsageSpan[],
  i: number,
  last: ReportEnd | null,
): boolean | null {
  const span = usage[i]
  if (span === undefined) return null
  if (span.state !== 'suspend') return span.ac
  const change = spanEnd(usage, i, last) - span.percent
  if (change >= CHARGE_MIN_GAIN) return true
  if (change <= -CHARGE_MIN_GAIN || !span.ac) return false
  return null
}

/**
 * Every run of intervals on AC, with the charge at its start and its end. A time off whose AC
 * is unknown neither ends a run nor adds to it: plugged in at night and still on AC in the
 * morning is one run, and one unplugged while off ends where the record last saw AC.
 */
function acRuns(usage: readonly UsageSpan[], last: ReportEnd | null): ChargeSession[] {
  const runs: ChargeSession[] = []
  let open: ChargeSession | null = null
  for (const [i, span] of usage.entries()) {
    const ac = acOf(usage, i, last)
    if (ac === null) continue
    if (!ac) {
      open = null
      continue
    }
    const end = spanEnd(usage, i, last)
    if (open === null) {
      open = { from: span.from, to: span.to, start: span.percent, end }
      runs.push(open)
    } else {
      open.to = span.to
      open.end = end
    }
  }
  return runs
}

/**
 * The charges in the record: runs on AC that put in `CHARGE_MIN_GAIN` points or more.
 * Left plugged in at full, or a flicker of the AC flag, is not a charge.
 */
export function chargeSessions(
  usage: readonly UsageSpan[],
  last: ReportEnd | null,
): ChargeSession[] {
  return acRuns(usage, last).filter((run) => run.end - run.start >= CHARGE_MIN_GAIN)
}

/** The last moment on AC at full charge, or null when the record has none. */
export function lastFull(usage: readonly UsageSpan[], last: ReportEnd | null): number | null {
  if (last?.ac && last.percent >= FULL_PERCENT) return last.at
  for (let i = usage.length - 1; i >= 0; i--) {
    const span = usage[i]
    if (span === undefined || acOf(usage, i, last) !== true) continue
    if (spanEnd(usage, i, last) >= FULL_PERCENT) return span.to
    if (span.percent >= FULL_PERCENT) return span.from
  }
  return null
}

/** Where the last full charge, or failing one the last charge, left the battery. */
export type LastCharge =
  | { kind: 'full'; at: number }
  | { kind: 'charge'; at: number; percent: number }

/**
 * The last full charge; on a machine whose maker stops charging at 80 %, which never
 * gets there, the last charge and how far it went (docs/battery.md §4.1).
 */
export function lastCharge(usage: readonly UsageSpan[], last: ReportEnd | null): LastCharge | null {
  const full = lastFull(usage, last)
  if (full !== null) return { kind: 'full', at: full }
  const sessions = chargeSessions(usage, last)
  const session = sessions[sessions.length - 1]
  return session === undefined ? null : { kind: 'charge', at: session.to, percent: session.end }
}

/** The AC flag of the record's last span that has one; null when none does. */
function lastKnownAc(usage: readonly UsageSpan[], last: ReportEnd | null): boolean | null {
  for (let i = usage.length - 1; i >= 0; i--) {
    const ac = acOf(usage, i, last)
    if (ac !== null) return ac
  }
  return null
}

/** When the battery was last unplugged, and its charge then; null while on AC or never. */
export function lastUnplugged(
  usage: readonly UsageSpan[],
  last: ReportEnd | null,
): { at: number; percent: number } | null {
  if (last?.ac === true) return null
  // Unplugged in the last minute before the report, folded into the span before it.
  if (last !== null && lastKnownAc(usage, last) === true)
    return { at: last.at, percent: last.percent }
  // The first span on battery after the last one on AC, past any time off between them whose
  // AC is unknown: unplugged while off, it is where the record first saw the battery.
  let unplugged: UsageSpan | null = null
  for (let i = usage.length - 1; i >= 0; i--) {
    const span = usage[i]
    const ac = acOf(usage, i, last)
    if (span === undefined || ac === null) continue
    if (ac) return unplugged === null ? null : { at: unplugged.from, percent: unplugged.percent }
    unplugged = span
  }
  return null
}

/** Since when the machine has been on AC; null while on battery. */
export function pluggedSince(usage: readonly UsageSpan[], last: ReportEnd | null): number | null {
  if (last !== null && !last.ac) return null
  // Plugged in in the last minute before the report, folded into the span before it.
  if (last !== null && lastKnownAc(usage, last) === false) return last.at
  const runs = acRuns(usage, last)
  return runs[runs.length - 1]?.from ?? null
}

/** The last time off or hibernating; failing that, the last standby. */
export function lastSleep(usage: readonly UsageSpan[]): { from: number; to: number } | null {
  const pick = (state: UsageState) => [...usage].reverse().find((span) => span.state === state)
  const span = pick('suspend') ?? pick('standby')
  return span === undefined ? null : { from: span.from, to: span.to }
}

/** Periods that end within the last `days`. */
const recentPeriods = (periods: readonly ReportPeriod[], now: number, days: number) =>
  periods.filter((p) => p.end > now - days * DAY)

const ratio = (total: { hours: number; energy: number }): number | null =>
  total.hours > 0 ? total.energy / total.hours : null

/**
 * Average power on battery over the last `days`, weighted by time: in use (unit/h,
 * so mW for mWh) and in standby. Standby is also given as % of a full charge an hour.
 */
export function averagePower(
  periods: readonly ReportPeriod[],
  full: number | null,
  now: number,
  days = REPORT_DAYS,
): { active: number | null; standby: number | null; standbyPercentPerHour: number | null } {
  const active = { hours: 0, energy: 0 }
  const standby = { hours: 0, energy: 0 }
  for (const p of recentPeriods(periods, now, days)) {
    active.hours += p.activeDc.hours
    active.energy += p.activeDc.energy
    standby.hours += p.standbyDc.hours
    standby.energy += p.standbyDc.energy
  }
  const standbyRate = ratio(standby)
  return {
    active: ratio(active),
    standby: standbyRate,
    standbyPercentPerHour:
      standbyRate !== null && full !== null && full > 0 ? (standbyRate / full) * 100 : null,
  }
}

/** Each period's average power in use, for the trend line; null where it never ran on battery. */
export const periodPower = (period: ReportPeriod): number | null => ratio(period.activeDc)

/** Average month, for the cycle pace. */
const MONTH = 30.44 * DAY

/** Cycles a month since `since`; null under a month of record or without cycle counts. */
export function cyclePace(
  periods: readonly ReportPeriod[],
  since: number | null,
  now: number,
): number | null {
  if (since === null || now - since < MONTH) return null
  const counted = periods.filter((p) => p.start >= since && p.cycles !== null)
  const first = counted[0]?.cycles
  const latest = counted[counted.length - 1]?.cycles
  if (first == null || latest == null) return null
  return (latest - first) / ((now - since) / MONTH)
}
