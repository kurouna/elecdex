import type {
  BatteryPack,
  BatteryReportOk,
  CapacityUnit,
  DrainTotal,
  ReportEnd,
  ReportPeriod,
  RuntimePair,
  UsageSpan,
  UsageState,
} from '@shared/battery'

/**
 * `powercfg /batteryreport /xml`, read into a BatteryReport (docs/battery.md §3.1).
 *
 * Only the elements and attributes in the allow-list below are read: the report also
 * holds the battery's serial number and ID, the report's GUID, the computer's name,
 * product and BIOS, none of which leaves this module. The XML is the same in every
 * language: times in ISO 8601, durations as ISO 8601 periods or 100 ns ticks.
 *
 * fast-xml-parser is imported on first use: the collector starts without it.
 */

type Node = Record<string, unknown>

/** An interval shorter than this is folded into the one before: the AC flag flickers. */
export const MIN_SPAN_MS = 60_000

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const child = (node: unknown, name: string): Node | null => {
  if (!isNode(node)) return null
  const value = node[name]
  return isNode(value) ? value : null
}

const children = (node: unknown, name: string): Node[] => {
  if (!isNode(node)) return []
  const value = node[name]
  const list = Array.isArray(value) ? value : value === undefined ? [] : [value]
  return list.filter(isNode)
}

const text = (node: Node | null, name: string): string | null => {
  const value = node?.[name]
  if (typeof value === 'string') return value.trim() === '' ? null : value.trim()
  if (typeof value === 'number') return String(value)
  return null
}

const numberOf = (node: Node | null, name: string): number | null => {
  const raw = text(node, name)
  if (raw === null) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

const timeOf = (node: Node | null, name: string): number | null => {
  const raw = text(node, name)
  if (raw === null) return null
  const t = Date.parse(raw)
  return Number.isFinite(t) ? t : null
}

const PERIOD =
  /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/

/** An ISO 8601 period with days, hours, minutes and seconds (`P1DT4H37M27S`), in seconds. */
export function periodSeconds(value: string | null): number | null {
  if (value === null) return null
  const m = PERIOD.exec(value)
  if (m === null || value === 'P' || value === 'PT') return null
  const [, d, h, min, s] = m
  return Number(d ?? 0) * 86_400 + Number(h ?? 0) * 3_600 + Number(min ?? 0) * 60 + Number(s ?? 0)
}

/** UsageEntry's Duration: 100 ns ticks, as an integer. */
const ticksToMs = (ticks: number): number => ticks / 10_000

function stateOf(entryType: string | null): UsageState | 'end' | null {
  switch (entryType) {
    case 'Active':
      return 'active'
    case 'ConnectedStandby':
      return 'standby'
    case 'Suspend':
      return 'suspend'
    case 'ReportGenerated':
      return 'end'
    default:
      return null
  }
}

interface Entry {
  from: number
  durationMs: number
  percent: number
  ac: boolean
  state: UsageState | 'end'
}

function readEntry(node: Node): Entry | null {
  const from = timeOf(node, 'Timestamp')
  const state = stateOf(text(node, 'EntryType'))
  const charge = numberOf(node, 'ChargeCapacity')
  const full = numberOf(node, 'FullChargeCapacity')
  if (from === null || state === null || charge === null || full === null || full <= 0) return null
  return {
    from,
    durationMs: ticksToMs(numberOf(node, 'Duration') ?? 0),
    percent: Math.min(100, Math.max(0, (charge / full) * 100)),
    ac: text(node, 'Ac') === '1',
    state,
  }
}

/**
 * The record as intervals: each lasts until the next starts, an interval under a
 * minute is folded into the one before (the AC flag flickers every second or two),
 * and ReportGenerated - whose Duration means nothing - is only the end point.
 */
export function readUsage(nodes: readonly Node[]): { usage: UsageSpan[]; last: ReportEnd | null } {
  const entries = nodes
    .map(readEntry)
    .filter((e): e is Entry => e !== null)
    .sort((a, b) => a.from - b.from)
  const endEntry = entries.filter((e) => e.state === 'end').pop()
  const kept: Entry[] = []
  for (const entry of entries) {
    if (entry.state === 'end') continue
    if (kept.length > 0 && entry.durationMs < MIN_SPAN_MS) continue
    kept.push(entry)
  }
  const usage: UsageSpan[] = []
  for (const [i, entry] of kept.entries()) {
    const next = kept[i + 1]?.from ?? endEntry?.from ?? entry.from + entry.durationMs
    if (entry.state === 'end') continue
    usage.push({
      from: entry.from,
      to: Math.max(entry.from, next),
      percent: entry.percent,
      ac: entry.ac,
      state: entry.state,
    })
  }
  const last: ReportEnd | null =
    endEntry === undefined
      ? null
      : { at: endEntry.from, percent: endEntry.percent, ac: endEntry.ac }
  return { usage, last }
}

const drain = (node: Node, time: string, energy: string): DrainTotal => ({
  hours: (periodSeconds(text(node, time)) ?? 0) / 3600,
  energy: numberOf(node, energy) ?? 0,
})

function readPeriod(node: Node): ReportPeriod | null {
  const start = timeOf(node, 'StartDate')
  const end = timeOf(node, 'EndDate')
  const design = numberOf(node, 'DesignCapacity')
  const full = numberOf(node, 'FullChargeCapacity')
  if (start === null || end === null || design === null || full === null || end <= start)
    return null
  return {
    start,
    end,
    design,
    full,
    cycles: numberOf(node, 'CycleCount'),
    activeRuntime: periodSeconds(text(node, 'EstimatedFullChargeActiveTime')) || null,
    standbyRuntime: periodSeconds(text(node, 'EstimatedFullChargeCsTime')) || null,
    activeDc: drain(node, 'ActiveDcTime', 'ActiveDcEnergy'),
    standbyDc: drain(node, 'CsDcTime', 'CsDcEnergy'),
    changed: text(node, 'BatteryChanged') === '1',
  }
}

/**
 * The life record, in order, without overlaps: lately it goes by day, before that by week, and
 * the last week can overlap the first day. The finer period is kept whole, and a longer one keeps
 * the parts no finer one covers, its time on battery shared out by length - dropping it whole
 * lost four days of a fortnight's average (found in review). Placed finest first, so any shape
 * of overlap comes out the same, whatever the order in the file. A replaced battery's mark goes
 * on the part that starts at the moment it was replaced.
 */
export function readPeriods(nodes: readonly Node[]): ReportPeriod[] {
  const periods = nodes.map(readPeriod).filter((p): p is ReportPeriod => p !== null)
  const finestFirst = [...periods].sort(
    (a, b) => a.end - a.start - (b.end - b.start) || a.start - b.start,
  )
  const placed: ReportPeriod[] = []
  for (const period of finestFirst) {
    for (const [start, end] of uncovered(period, placed)) {
      const part = clipped(period, start, end)
      if (part !== null) placed.push(part)
    }
  }
  // A part is split at the moment a battery was replaced, and the part from it carries the mark:
  // the part before belongs to the old battery (found in review: marking the whole part that
  // held the moment put `since` a period early, on the old battery's cycles).
  const replaced = periods.filter((p) => p.changed).map((p) => p.start)
  return placed
    .sort((a, b) => a.start - b.start)
    .flatMap((p) => splitAt(p, replaced))
    .map((p) => ({ ...p, changed: replaced.includes(p.start) }))
}

/** A part cut at each of `moments` strictly inside it. */
function splitAt(period: ReportPeriod, moments: readonly number[]): ReportPeriod[] {
  const cuts = [...new Set(moments)]
    .filter((at) => period.start < at && at < period.end)
    .sort((a, b) => a - b)
  const edges = [period.start, ...cuts, period.end]
  return edges
    .slice(1)
    .map((end, i) => clipped(period, edges[i] ?? period.start, end))
    .filter((p): p is ReportPeriod => p !== null)
}

/** The stretches of `period` that none of `placed` covers. */
function uncovered(period: ReportPeriod, placed: readonly ReportPeriod[]): [number, number][] {
  let pieces: [number, number][] = [[period.start, period.end]]
  for (const other of placed) {
    pieces = pieces.flatMap(([start, end]): [number, number][] => {
      if (other.end <= start || other.start >= end) return [[start, end]]
      const out: [number, number][] = []
      if (other.start > start) out.push([start, other.start])
      if (other.end < end) out.push([other.end, end])
      return out
    })
  }
  return pieces
}

/** A period cut to [start, end), its time on battery shared out by length; null when empty. */
function clipped(period: ReportPeriod, start: number, end: number): ReportPeriod | null {
  const length = period.end - period.start
  if (end <= start || length <= 0) return null
  const share = (end - start) / length
  const part = (drain: DrainTotal): DrainTotal => ({
    hours: drain.hours * share,
    energy: drain.energy * share,
  })
  return {
    ...period,
    start,
    end,
    activeDc: part(period.activeDc),
    standbyDc: part(period.standbyDc),
  }
}

/** When this battery's record starts: after the last replacement, or at the first period. */
export function sinceOf(periods: readonly ReportPeriod[]): number | null {
  const changed = periods.filter((p) => p.changed).pop()
  return changed?.start ?? periods[0]?.start ?? null
}

function readPack(node: Node): BatteryPack {
  return {
    design: numberOf(node, 'DesignCapacity'),
    full: numberOf(node, 'FullChargeCapacity'),
    cycles: numberOf(node, 'CycleCount'),
    chemistry: text(node, 'Chemistry'),
    manufacturer: text(node, 'Manufacturer'),
  }
}

function readRuntime(node: Node | null): { design: RuntimePair; full: RuntimePair } | null {
  if (node === null) return null
  const pair = (part: Node | null): RuntimePair => ({
    active: periodSeconds(text(part, 'ActiveRuntime')),
    standby: periodSeconds(text(part, 'ConnectedStandbyRuntime')),
  })
  return {
    design: pair(child(node, 'DesignCapacity')),
    full: pair(child(node, 'FullChargeCapacity')),
  }
}

/** The parsed document (fast-xml-parser's tree) as a report. Pure: the tests call it. */
export function reportFromDocument(doc: unknown): BatteryReportOk | null {
  const root = child(doc, 'BatteryReport')
  if (root === null) return null
  const batteryNodes = children(child(root, 'Batteries'), 'Battery')
  if (batteryNodes.length === 0) return null
  const scannedAt = timeOf(child(root, 'ReportInformation'), 'ScanTime')
  const { usage, last } = readUsage(children(child(root, 'RecentUsage'), 'UsageEntry'))
  const periods = readPeriods(children(child(root, 'History'), 'HistoryEntry'))
  const relative = batteryNodes.some((b) => text(b, 'RelativeCapacity') === '1')
  const unit: CapacityUnit = relative ? null : 'mWh'
  return {
    kind: 'ok',
    platform: 'windows',
    scannedAt: scannedAt ?? last?.at ?? 0,
    unit,
    batteries: batteryNodes.map(readPack),
    usage,
    last,
    periods,
    runtime: readRuntime(child(root, 'RuntimeEstimates')),
    since: sinceOf(periods),
  }
}

/** Every element that can repeat, as an array even when there is one. */
const REPEATED = new Set(['Battery', 'UsageEntry', 'HistoryEntry', 'Drain'])

/** The XML as a report; null when it is not a battery report or names no battery. */
export async function parseWindowsReport(xml: string): Promise<BatteryReportOk | null> {
  const { XMLParser } = await import('fast-xml-parser')
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    removeNSPrefix: true,
    parseTagValue: false,
    parseAttributeValue: false,
    processEntities: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    isArray: (name) => REPEATED.has(name),
  })
  try {
    return reportFromDocument(parser.parse(xml.replace(/^﻿/, '')))
  } catch {
    // A file cut short or not XML at all: the caller reports it as unreadable.
    return null
  }
}
