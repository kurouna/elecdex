import {
  averagePower,
  type BatteryReportOk,
  batteryHealths,
  CHARGE_MIN_GAIN,
  chargeSessions,
  cyclePace,
  healthOf,
  lastCharge,
  lastSleep,
  lastUnplugged,
  periodPower,
  pluggedSince,
  REPORT_DAYS,
} from '@shared/battery'
import type { Battery } from '@shared/metrics'
import { LOW_BATTERY_PERCENT } from '../../lib/format.js'

/**
 * The BATTERY pane's words and figures (docs/battery.md §5), worked out from the
 * report and the live reading so the pane only lays them out. Pure: the unit tests
 * read every line here.
 */

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export type ChargeRange = '24h' | '7d' | '14d'

export const CHARGE_RANGES: readonly ChargeRange[] = ['24h', '7d', '14d']

export const RANGE_MS: Record<ChargeRange, number> = { '24h': DAY, '7d': 7 * DAY, '14d': 14 * DAY }

/** A point of the live line: `power.battery` as it was read. */
export interface LivePoint {
  at: number
  percent: number
  ac: boolean
}

/**
 * The chart's time span. With the record (Windows) the range back from now. With none (Linux,
 * macOS) the pane's own line, at least the last hour, and always up to its newest point: a point
 * is read every 30 seconds, sooner than `now` moves, and a point past the right edge would be
 * drawn off the canvas and could not be read by the pointer.
 */
export function chartSpan(
  range: ChargeRange,
  liveOnly: boolean,
  points: readonly LivePoint[],
  now: number,
): { from: number; to: number } {
  if (!liveOnly) return { from: now - RANGE_MS[range], to: now }
  const to = Math.max(now, points.at(-1)?.at ?? now)
  const first = points[0]?.at ?? to
  return { from: Math.min(first, to - 3_600_000), to }
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

const two = (n: number) => String(n).padStart(2, '0')

/** "15:30", local. */
export const clockText = (at: number): string => {
  const d = new Date(at)
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

/** "TODAY 13:00", "MON 21:40", or "12/3 21:40" more than a week back. */
export function whenText(at: number, now: number): string {
  const d = new Date(at)
  const today = new Date(now)
  if (d.toDateString() === today.toDateString()) return `TODAY ${clockText(at)}`
  if (now - at < 6 * DAY) return `${WEEKDAYS[d.getDay()] ?? ''} ${clockText(at)}`
  return `${d.getMonth() + 1}/${d.getDate()} ${clockText(at)}`
}

/**
 * The CHARGE head's note: when the report was read and, when it could not be read again, why.
 * Short, the reason stays and `report` goes: an ellipsis cut the reason in a narrow pane
 * (found in review).
 */
export function reportLabel(scannedAt: number, failure: string | null, short: boolean): string {
  const read = `report ${clockText(scannedAt)}`
  if (failure === null) return read
  return short ? `${clockText(scannedAt)} · ${failure}` : `${read} · not updated (${failure})`
}

/**
 * The CHARGE head's note, whatever the platform: what the line is, and why it was not read
 * again - one place, so the pane cannot write one without the other (found in review).
 */
export function headLabel(o: {
  liveOnly: boolean
  since: number
  scannedAt: number | null
  failure: string | null
  short: boolean
}): string {
  if (o.liveOnly) return liveLabel(o.since, o.failure, o.short)
  if (o.scannedAt === null) return ''
  return reportLabel(o.scannedAt, o.failure, o.short)
}

/**
 * The head's note on Linux and macOS, where the line is the pane's own: since when, and why the
 * capacities were not read again - the label had hidden it (found in review).
 */
export function liveLabel(since: number, failure: string | null, short = false): string {
  const read = `since ${clockText(since)} · while open`
  if (failure === null) return read
  // Short, `while open` goes and the reason stays: an ellipsis cut it in a small pane (found in
  // review).
  return short ? `since ${clockText(since)} · ${failure}` : `${read} · ${failure}`
}

/** "3H 10M", "33M", "4D 7H": the two largest parts. */
export function durationText(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '--'
  const minutes = Math.round(seconds / 60)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  if (days > 0) return `${days}D ${hours}H`
  if (hours > 0) return `${hours}H ${two(mins)}M`
  return `${mins}M`
}

const thousands = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

// ---------------------------------------------------------------- now

export interface NowView {
  percent: number | null
  word: 'DISCHARGING' | 'CHARGING' | 'ON AC' | 'LOW'
  low: boolean
  plugged: boolean
  charging: boolean
  left: string | null
  subtitle: string
}

export function nowView(battery: Battery): NowView {
  const percent =
    battery.percent === null ? null : Math.max(0, Math.min(100, Math.round(battery.percent)))
  const plugged = battery.isCharging || battery.acConnected
  const low = !plugged && percent !== null && percent < LOW_BATTERY_PERCENT
  const word = battery.isCharging ? 'CHARGING' : plugged ? 'ON AC' : low ? 'LOW' : 'DISCHARGING'
  const left =
    !plugged && battery.remainingSeconds !== null
      ? `${durationText(battery.remainingSeconds)} LEFT`
      : null
  const parts = [
    percent === null ? '--%' : `${percent}%`,
    word === 'DISCHARGING' || word === 'LOW' ? 'ON BATTERY' : word,
    left,
  ]
  return {
    percent,
    word,
    low,
    plugged,
    charging: battery.isCharging,
    left,
    subtitle: parts.filter((p) => p !== null).join(' · '),
  }
}

// ---------------------------------------------------------------- the charge chart's axis

export interface AxisTick {
  /** Where the grid line goes. */
  at: number
  /** Where the label is centred: a weekday sits in the middle of its day. */
  mid: number
  text: string
}

const midnight = (at: number): number => {
  const d = new Date(at)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * The time axis: hours over a day, weekdays over a week, dates every other day over
 * two weeks (two weeks of weekdays would not say which week).
 */
const dateTicks = (from: number, to: number): AxisTick[] => {
  const ticks: AxisTick[] = []
  for (let day = midnight(to), i = 0; day >= from; day = midnight(day - HOUR), i++) {
    const d = new Date(day)
    ticks.push({ at: day, mid: day, text: i % 2 === 1 ? `${d.getMonth() + 1}/${d.getDate()}` : '' })
  }
  return ticks
}

/** The first day may start before the chart does: its line falls outside, its name is kept. */
const weekdayTicks = (from: number, to: number): AxisTick[] => {
  const ticks: AxisTick[] = []
  for (let day = midnight(to); day + DAY > from; day = midnight(day - HOUR))
    ticks.push({ at: day, mid: day + DAY / 2, text: WEEKDAYS[new Date(day).getDay()] ?? '' })
  return ticks
}

const hourTicks = (from: number, to: number): AxisTick[] => {
  const span = to - from
  const step = span > 6 * HOUR ? 6 * HOUR : span > 2 * HOUR ? HOUR : 15 * MINUTE
  const ticks: AxisTick[] = []
  const first = midnight(from) + Math.ceil((from - midnight(from)) / step) * step
  for (let t = first; t <= to; t += step) ticks.push({ at: t, mid: t, text: clockText(t) })
  return ticks
}

export function axisTicks(from: number, to: number): AxisTick[] {
  const span = to - from
  const ticks =
    span > 8 * DAY
      ? dateTicks(from, to)
      : span > 2 * DAY
        ? weekdayTicks(from, to)
        : hourTicks(from, to)
  return ticks.sort((a, b) => a.mid - b.mid)
}

// ---------------------------------------------------------------- the cards

export interface Row {
  key: string
  label: string
  value: string
  /** What the row means, for its detail card. */
  hint?: string
}

const pct = (fraction: number) => `${Math.round(fraction * 100)}%`

/** "36,947 / 42,772 mWh", or "36.9 / 42.8 Wh" narrow; null without both figures or a unit. */
export function capacityText(report: BatteryReportOk, short: boolean): string | null {
  if (report.unit === null) return null
  let full = 0
  let design = 0
  for (const b of report.batteries) {
    if (b.full === null || b.design === null) return null
    full += b.full
    design += b.design
  }
  if (short) {
    const big = report.unit === 'mWh' ? 'Wh' : 'Ah'
    return `${(full / 1000).toFixed(1)} / ${(design / 1000).toFixed(1)} ${big}`
  }
  return `${thousands.format(full)} / ${thousands.format(design)} ${report.unit}`
}

const CHEMISTRY: Record<string, string> = {
  LION: 'LI-ION',
  'LI-ION': 'LI-ION',
  LIP: 'LI-PO',
  LIPO: 'LI-PO',
}

export interface HealthView {
  /** 0-1, or null when the battery does not say. */
  health: number | null
  /** The bar's share, 0-1: a battery above its design fills it, never past (found in review). */
  bar: number
  big: string
  rows: Row[]
}

/** The sessions inside the report's two weeks. */
export function chargesIn(report: BatteryReportOk, now: number): number | null {
  if (report.platform !== 'windows') return null
  const since = now - REPORT_DAYS * DAY
  return chargeSessions(report.usage, report.last).filter((s) => s.from >= since).length
}

function cellsRow(report: BatteryReportOk): Row[] {
  if (report.batteries.length < 2) return []
  const each = batteryHealths(report.batteries).map((h) => (h === null ? '--' : pct(h)))
  return [{ key: 'cells', label: `${report.batteries.length} cells`, value: each.join(' / ') }]
}

function sinceRow(report: BatteryReportOk, now: number, short: boolean): Row[] {
  if (report.since === null) return []
  const d = new Date(report.since)
  const start = `${MONTHS[d.getMonth()] ?? ''} ${d.getFullYear()}`
  const pace = cyclePace(report.periods, report.since, now)
  const rounded = pace === null ? null : Math.round(pace)
  // The label says IN USE, so the value does not say SINCE: written whole it was cut in the
  // narrowest wide pane (found in review).
  const paced = rounded === null ? '' : short ? ` · ${rounded}/MO` : ` · ${rounded} CYC/MO`
  return [{ key: 'since', label: 'in use', value: `${start}${paced}` }]
}

/**
 * The maker and the chemistry. The maker is the system's own words, of any length: short, the
 * chemistry alone, the pair in the row's card (found in review: HEWLETT-PACKARD · LI-ION was cut).
 */
function makerRow(report: BatteryReportOk, short: boolean): Row[] {
  const first = report.batteries[0]
  const chemistry = first?.chemistry ?? null
  const maker = first?.manufacturer ? first.manufacturer.toUpperCase() : null
  const kind = chemistry ? (CHEMISTRY[chemistry.toUpperCase()] ?? chemistry).toUpperCase() : null
  const both = [maker, kind].filter((p): p is string => p !== null && p !== '').join(' · ')
  if (both === '') return []
  // One of the two alone is short already.
  if (!short || maker === null || kind === null)
    return [{ key: 'cell', label: 'cell', value: both }]
  return [{ key: 'cell', label: 'cell', value: kind, hint: `Made by ${maker}.` }]
}

const YEAR_MS = 365 * 24 * 3_600_000

/**
 * A trend line's first label: its month, and the year's last two digits once the line runs
 * longer than a year - JUN to NOW over two years read as one June (found in review).
 */
export function trendStart(points: readonly { at: number }[]): string {
  const first = points[0]
  if (first === undefined) return ''
  const d = new Date(first.at)
  const month = MONTHS[d.getMonth()] ?? ''
  const last = points.at(-1)?.at ?? first.at
  return last - first.at > YEAR_MS
    ? `${month} ${String(d.getFullYear() % 100).padStart(2, '0')}`
    : month
}

export function healthView(report: BatteryReportOk, now: number, short: boolean): HealthView {
  const health = healthOf(report.batteries)
  const capacity = capacityText(report, short)
  const cycles = report.batteries.map((b) => b.cycles).filter((c): c is number => c !== null)
  const charges = chargesIn(report, now)
  const rows: Row[] = [
    ...cellsRow(report),
    ...(capacity === null ? [] : [{ key: 'capacity', label: 'capacity', value: capacity }]),
    {
      key: 'cycles',
      label: 'cycles',
      value: cycles.length > 0 ? cycles.join(' / ') : '--',
      hint: "Full charges' worth used since new, as the battery counts them.",
    },
    ...(charges === null
      ? []
      : [
          {
            key: 'charges',
            label: 'charges · 14d',
            value: String(charges),
            hint: `Times it was plugged in and charged ${CHARGE_MIN_GAIN} points or more, in the last ${REPORT_DAYS} days.`,
          },
        ]),
    ...sinceRow(report, now, short),
    ...makerRow(report, short),
  ]
  const bar = Math.min(1, Math.max(0, health ?? 0))
  return { health, bar, big: health === null ? '--' : pct(health), rows }
}

export interface RuntimeView {
  big: string
  was: string
  standby: string
  standbyWas: string
}

export function runtimeView(report: BatteryReportOk): RuntimeView | null {
  const r = report.runtime
  if (r === null) return null
  return {
    big: durationText(r.full.active),
    was: durationText(r.design.active),
    standby: durationText(r.full.standby),
    standbyWas: durationText(r.design.standby),
  }
}

export interface PowerView {
  /** W in use on battery; null with relative capacities, where only %/h is known. */
  watts: string | null
  standby: string | null
  perHour: string | null
}

/** Watts from the report's unit an hour: mWh/h is mW. Amp-hours carry no power. */
export function powerView(report: BatteryReportOk, now: number): PowerView | null {
  if (report.periods.length === 0) return null
  const full = report.batteries.reduce<number | null>(
    (sum, b) => (sum === null || b.full === null ? null : sum + b.full),
    0,
  )
  const p = averagePower(report.periods, full, now)
  const perHour =
    p.standbyPercentPerHour === null ? null : `${p.standbyPercentPerHour.toFixed(1)}%/H`
  if (report.unit !== 'mWh') return { watts: null, standby: null, perHour }
  return {
    watts: p.active === null ? null : (p.active / 1000).toFixed(1),
    standby: p.standby === null ? null : `${Math.round(p.standby)} mW`,
    perHour,
  }
}

/** The points of each trend line: wear, runtime on a full charge, power in use. */
export function trends(report: BatteryReportOk): {
  wear: { at: number; v: number }[]
  runtime: { at: number; v: number }[]
  watts: { at: number; v: number }[]
} {
  const since = report.since ?? Number.NEGATIVE_INFINITY
  const periods = report.periods.filter((p) => p.start >= since)
  return {
    wear: periods
      .filter((p) => p.design > 0)
      .map((p) => ({ at: p.end, v: (p.full / p.design) * 100 })),
    runtime: periods
      .filter((p) => p.activeRuntime !== null)
      .map((p) => ({ at: p.end, v: (p.activeRuntime ?? 0) / 3600 })),
    watts:
      report.unit === 'mWh'
        ? periods.flatMap((p) => {
            const w = periodPower(p)
            return w === null ? [] : [{ at: p.end, v: w / 1000 }]
          })
        : [],
  }
}

/** When the live line last flipped to `ac`, and the charge then; null if it never did. */
function liveSwitch(live: readonly LivePoint[], ac: boolean): LivePoint | null {
  for (let i = live.length - 1; i > 0; i--) {
    const point = live[i]
    const before = live[i - 1]
    if (point?.ac === ac && before?.ac === !ac) return point
  }
  return null
}

/**
 * RECENT (docs/battery.md §4.1): the last full charge, or the last charge and how far it
 * went where the maker stops at 80 %; how long since unplugging and how much has gone
 * since - from the charge then, not from 100 - or since when it has been on AC; and the
 * last time off or asleep.
 */
export function recentRows(
  report: BatteryReportOk,
  battery: Battery,
  live: readonly LivePoint[],
  now: number,
  short = false,
): Row[] {
  const plugged = battery.isCharging || battery.acConnected
  // After the report, the live line knows better: it has seen the plug go in or out. It starts
  // at the report's last point, so a plug between that and the first live point is seen too.
  const last = report.last
  const tail = last === null ? live : [last, ...live.filter((p) => p.at > last.at)]
  return [
    ...(plugged ? onAcRow(report, tail, now, short) : []),
    ...chargeRow(report, now, short),
    ...(plugged ? [] : unpluggedRow(report, battery, tail, now, short)),
    ...sleepRow(report, short),
  ]
}

function onAcRow(
  report: BatteryReportOk,
  tail: readonly LivePoint[],
  now: number,
  short: boolean,
): Row[] {
  const since = liveSwitch(tail, true)?.at ?? pluggedSince(report.usage, report.last)
  if (since === null) return []
  return [{ key: 'onac', label: 'on ac since', value: shortWhen(since, now, short) }]
}

/** Short, today is the clock alone: in a narrow card the day went before the percent did. */
const shortWhen = (at: number, now: number, short: boolean): string => {
  const text = whenText(at, now)
  return short && text.startsWith('TODAY ') ? text.slice('TODAY '.length) : text
}

function chargeRow(report: BatteryReportOk, now: number, short: boolean): Row[] {
  const charge = lastCharge(report.usage, report.last)
  if (charge === null) return []
  const when = shortWhen(charge.at, now, short)
  if (charge.kind === 'full') return [{ key: 'full', label: 'last full', value: when }]
  // Short with its percent, another day is the day alone: MON 00:40 · 80% was cut (found in
  // review). Today is the clock alone.
  const day = short && when.includes(' ') ? when.slice(0, when.indexOf(' ')) : when
  const value = `${day} · ${Math.round(charge.percent)}%`
  return [{ key: 'full', label: 'last charge', value }]
}

function unpluggedRow(
  report: BatteryReportOk,
  battery: Battery,
  tail: readonly LivePoint[],
  now: number,
  short: boolean,
): Row[] {
  const unplug = liveSwitch(tail, false) ?? lastUnplugged(report.usage, report.last)
  if (unplug === null) return []
  const drop =
    battery.percent === null ? null : Math.max(0, Math.round(unplug.percent - battery.percent))
  // `now` moves by ten minutes over weeks, and the live line may have seen the unplug since.
  const sep = short ? ' ' : ' · '
  const value = `${durationText(Math.max(0, now - unplug.at) / 1000)}${drop === null ? '' : `${sep}−${drop}%`}`
  return [{ key: 'unplugged', label: 'unplugged', value }]
}

function sleepRow(report: BatteryReportOk, short: boolean): Row[] {
  const sleep = lastSleep(report.usage)
  if (sleep === null) return []
  const day = WEEKDAYS[new Date(sleep.from).getDay()] ?? ''
  return [
    {
      key: 'sleep',
      label: 'last sleep',
      value: `${durationText((sleep.to - sleep.from) / 1000)}${short ? ' ' : ' · '}${day}`,
    },
  ]
}

/**
 * Where a trend's highest and lowest labels go (their tops), each beside its point: in the left
 * column, apart from the month under the line. A flat line put them on each other (found in
 * review: 88 % and 86 % under the 100 % line); the lowest goes under the highest, or is left out
 * where the two cannot fit.
 */
export function trendLabelTops(
  hiY: number,
  loY: number,
  fontPx: number,
  height: number,
): { hi: number; lo: number | null } {
  const hi = Math.max(0, hiY - fontPx / 2)
  const lo = Math.max(Math.min(loY - fontPx / 2, height - fontPx), hi + fontPx)
  return { hi, lo: lo > height - fontPx ? null : lo }
}

/**
 * Where a trend's reference label (DESIGN) goes: under its line, or over it where under would
 * meet NOW at the foot - a battery above its design puts the line there (found in review).
 */
export function referenceLabel(
  refY: number,
  fontPx: number,
  height: number,
): { y: number; baseline: 'top' | 'bottom' } {
  const foot = height - 1 - fontPx
  return refY + 2 + fontPx > foot
    ? { y: refY - 2, baseline: 'bottom' }
    : { y: refY + 2, baseline: 'top' }
}
