import { type BatteryReport, healthOf, lastCharge } from '@shared/battery'
import {
  type ClusterMessage,
  type ClusterTier,
  formatRate,
  fullestVolume,
  type LaneId,
  type LaneSecond,
  laneStats,
  volumePercent,
} from '@shared/cluster'
import { engineFigures } from '@shared/gpu'
import type { CpuLoad, ProcessList } from '@shared/metrics'
import { formatBytes, formatTotal, osVersionLabel } from '../../lib/format.js'
import type { CardRow } from '../../lib/hover-card.ts'
import { chargesIn, durationText, powerView, whenText } from '../battery/battery-view.js'
import { cpuName, type Readings } from './cluster-view.js'

/**
 * What the CLUSTER pane's detail cards say (docs/cluster.md §7): only what the
 * row has no room for, never the row again. Pure, so a unit test holds it.
 */

export const CARD_KEYS = [
  'date',
  'cpu',
  'cores',
  'mem',
  'gpu',
  'io',
  'rx',
  'tx',
  'ping',
  'ram',
  'vram',
  'swap',
  'disk',
  'conn',
  'top',
  'power',
  'uptime',
  'link',
  'address',
  'message',
  'spec',
] as const
export type CardKey = (typeof CARD_KEYS)[number]

/** The readings the figures are drawn from, with what only a card needs. */
export interface CardReadings extends Readings {
  now: number
  tier: ClusterTier
  history: readonly LaneSecond[]
  message: ClusterMessage
  /** The battery report, read only while the POWER card is open (docs/battery.md §14). */
  report: BatteryReport | null
}

export const CARD_TITLES: Readonly<Record<CardKey, string>> = {
  date: 'DATE',
  cpu: 'CPU LOAD',
  cores: 'CORES',
  mem: 'MEMORY',
  gpu: 'GPU LOAD',
  io: 'DISK I/O',
  rx: 'NETWORK ▼ RX',
  tx: 'NETWORK ▲ TX',
  ping: 'PING',
  ram: 'MEMORY',
  vram: 'VRAM',
  swap: 'SWAP',
  disk: 'DISK',
  conn: 'CONNECTIONS',
  top: 'TOP PROCESS',
  power: 'POWER',
  uptime: 'UPTIME',
  link: 'LINK',
  address: 'ADDRESS',
  message: 'ALERTS',
  spec: 'THIS MACHINE',
}

/** Where each card's figures come from, said quietly at its foot. */
const SOURCES: Readonly<Record<CardKey, string>> = {
  date: 'the system clock',
  cpu: 'cpu.load · proc.list',
  cores: 'cpu.load',
  mem: 'mem.usage',
  gpu: 'gpu.usage',
  io: 'disk.io · every 2 s',
  rx: 'net.throughput',
  tx: 'net.throughput',
  ping: 'net.ping · every 5 s',
  ram: 'mem.usage',
  vram: 'gpu.usage',
  swap: 'mem.swap · every 10 s',
  disk: 'disk.volumes · every 30 s',
  conn: 'net.connections · every 5 s',
  top: 'proc.list',
  power: 'power.battery · every 30 s · power.report while open',
  uptime: 'os.uptime',
  link: 'net.interface · net.throughput',
  address: 'net.interface',
  message: 'lamps lit for 10 s or more',
  spec: 'os.info · hardware.system · cpu.info · gpu.usage · the UTILITY pane',
}

const row = (label: string, value: string, muted = false): CardRow =>
  muted ? { label, value, muted } : { label, value }

const percent = (value: number): string => `${Math.round(value)}%`

/** A lane's peak and mean, where the lane has no column for them (every tier but wide). */
function statsRows(r: CardReadings, lane: LaneId, format: (value: number) => string): CardRow[] {
  if (r.tier === 'wide') return []
  const { peak, average } = laneStats(r.history, lane)
  if (peak === null || average === null) return []
  return [row('PEAK 60 s', format(peak)), row('AVG 60 s', format(average))]
}

const rate = (mbps: number): string => {
  const { value, unit } = formatRate(mbps)
  return `${value} ${unit}`
}

/** Cores by load, busiest first, as "#3 41%". */
function rankedCores(load: CpuLoad | null): string[] {
  return (load?.cores ?? [])
    .map((value, index) => ({ value, index }))
    .sort((a, b) => b.value - a.value)
    .map(({ value, index }) => `#${index} ${percent(value)}`)
}

function topProcesses(procs: ProcessList | null, count: number): string {
  const top = (procs?.top ?? []).slice(0, count)
  return top.length === 0 ? '--' : top.map((p) => `${p.name} ${percent(p.cpu)}`).join(' · ')
}

function dateRows(r: CardReadings): CardRow[] {
  const now = new Date(r.now)
  // Counted in whole calendar days, so a day an hour short (summer time) is still a day.
  const day =
    (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) -
      Date.UTC(now.getFullYear(), 0, 0)) /
    86_400_000
  const year = new Date(now.getFullYear(), 1, 29).getMonth() === 1 ? 366 : 365
  return [row('DAY', `${day} of ${year}`), row('QUARTER', `Q${Math.floor(now.getMonth() / 3) + 1}`)]
}

function cpuRows(r: CardReadings): CardRow[] {
  return [
    ...statsRows(r, 'cpu', percent),
    row('BUSIEST', rankedCores(r.load).slice(0, 3).join(' · ') || '--'),
    row('TOP', topProcesses(r.procs, 3)),
    row('NOTE', '% of one core, summed per program', true),
  ]
}

function coreRows(r: CardReadings): CardRow[] {
  const ranked = rankedCores(r.load)
  return [
    row('BUSIEST', ranked.slice(0, 4).join(' · ') || '--'),
    row('QUIETEST', ranked.slice(-2).join(' · ') || '--'),
  ]
}

function memRows(r: CardReadings): CardRow[] {
  const mem = r.mem
  const usage =
    mem === null ? [] : [row('USED', formatBytes(mem.used)), row('FREE', formatBytes(mem.free))]
  return [...statsRows(r, 'mem', percent), ...usage]
}

/** The engine kinds the GPU reports, in a fixed order; Linux reports none. */
function engineText(r: CardReadings): string | null {
  const known = engineFigures(r.gpu ?? null).map((e) => `${e.label} ${percent(e.value)}`)
  return known.length === 0 ? null : known.join(' · ')
}

function gpuRows(r: CardReadings): CardRow[] {
  const engines = engineText(r)
  return [
    ...statsRows(r, 'gpu', percent),
    row('ADAPTER', r.gpu?.name ?? '--'),
    ...(engines === null ? [] : [row('ENGINES', engines)]),
    row(
      'NOTE',
      'the busiest engine, as Task Manager counts it; no lamp: a busy GPU is working',
      true,
    ),
  ]
}

/** The memory slot says how much of how much: its card, what is free and the minute's peak. */
function ramRows(r: CardReadings): CardRow[] {
  const { peak } = laneStats(r.history, 'mem')
  return [
    row('FREE', r.mem === null ? '--' : formatBytes(r.mem.free)),
    row('PEAK 60 s', peak === null ? '--' : percent(peak)),
  ]
}

function vramRows(r: CardReadings): CardRow[] {
  const gpu = r.gpu
  const shared =
    gpu?.sharedUsed == null
      ? '--'
      : gpu.sharedTotal === null
        ? formatBytes(gpu.sharedUsed)
        : `${formatBytes(gpu.sharedUsed)} of ${formatBytes(gpu.sharedTotal)}`
  return [
    row('ADAPTER', gpu?.name ?? '--'),
    row('SHARED', shared),
    row('NOTE', 'past its own memory, a model spills into shared memory and slows', true),
  ]
}

function ioRows(r: CardReadings): CardRow[] {
  const io = r.io
  const speed = (value: number | null): string =>
    value === null ? 'not reported' : `${formatBytes(value)}/s`
  return [
    ...statsRows(r, 'io', percent),
    row('READ', speed(io?.readSec ?? null)),
    row('WRITE', speed(io?.writeSec ?? null)),
  ]
}

function netRows(r: CardReadings, lane: 'rx' | 'tx'): CardRow[] {
  const total = lane === 'rx' ? r.net?.rxTotal : r.net?.txTotal
  return [
    ...statsRows(r, lane, rate),
    row('INTERFACE', r.net?.iface ?? '--'),
    row('SINCE LINK UP', total === undefined ? '--' : formatTotal(total)),
    row('SCALE', 'shared by RX and TX, up to the minute’s peak'),
  ]
}

function pingRows(r: CardReadings): CardRow[] {
  return [
    ...statsRows(r, 'ping', (value) => `${Math.round(value)} ms`),
    row('HOST', r.ping?.host ?? '--'),
    row('NOTE', 'an echo that never came back is a red stroke', true),
  ]
}

function swapRows(r: CardReadings): CardRow[] {
  const swap = r.swap
  if (swap === null || swap.total <= 0) return [row('SWAP', 'none')]
  return [row('USED', `${formatBytes(swap.used)} of ${formatBytes(swap.total)}`)]
}

function diskRows(r: CardReadings): CardRow[] {
  const volumes = (r.volumes?.volumes ?? []).filter((volume) => volume.total > 0)
  if (volumes.length === 0) return [row('VOLUMES', '--')]
  const fullest = fullestVolume(r.volumes)
  return volumes.map((volume) =>
    row(
      volume.mount,
      `${percent(volumePercent(volume))} of ${formatBytes(volume.total)}${volume === fullest ? ' · shown' : ''}`,
    ),
  )
}

function connRows(r: CardReadings): CardRow[] {
  const conns = r.conns
  if (conns === null) return [row('PEERS', '--')]
  const top = [...conns.countries]
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .map((country) => `${country.code} ${country.count}`)
  return [
    row('COUNTRIES', top.join(' · ') || '--'),
    row('UNPLACED', String(conns.unresolved)),
    row('NOTE', 'distinct public addresses this machine talks to', true),
  ]
}

function powerRows(r: CardReadings): CardRow[] {
  const battery = r.battery
  if (battery === null || !battery.hasBattery) return [row('BATTERY', 'none on this machine')]
  const state = battery.isCharging ? 'charging' : battery.acConnected ? 'on AC' : 'on battery'
  const plugged = battery.isCharging || battery.acConnected
  const left =
    plugged || battery.remainingSeconds === null
      ? []
      : [row('LEFT', durationText(battery.remainingSeconds))]
  return [row('STATE', state), ...left, ...reportRows(r)]
}

/**
 * What the battery report adds, as the BATTERY pane works it out: until it has been read
 * (a second or three) the card has only the two rows above. Linux and macOS have no
 * record, so only the health and the cycles.
 */
function reportRows(r: CardReadings): CardRow[] {
  const report = r.report
  // A report that failed says so: it had looked like one still being read (found in review).
  if (report?.kind === 'failed') return [row('REPORT', `not read (${report.reason})`)]
  if (report?.kind !== 'ok') return []
  const health = healthOf(report.batteries)
  const cycles = report.batteries.map((b) => b.cycles).filter((c): c is number => c !== null)
  const rows = [
    ...(health === null ? [] : [row('HEALTH', `${Math.round(health * 100)}% of design`)]),
    ...(cycles.length === 0 ? [] : [row('CYCLES', cycles.join(' / '))]),
  ]
  if (report.platform !== 'windows') return rows
  const charges = chargesIn(report, r.now)
  const lasts = report.runtime?.full.active ?? null
  const watts = powerView(report, r.now)?.watts ?? null
  const charge = lastCharge(report.usage, report.last)
  return [
    ...rows,
    ...(charges === null ? [] : [row('CHARGES · 14D', String(charges))]),
    ...(lasts === null ? [] : [row('FULL CHARGE LASTS', durationText(lasts))]),
    ...(watts === null ? [] : [row('AVG ON BATTERY', `${watts} W`)]),
    ...(charge === null
      ? []
      : charge.kind === 'full'
        ? [row('LAST FULL', whenText(charge.at, r.now))]
        : [row('LAST CHARGE', `${whenText(charge.at, r.now)} · ${Math.round(charge.percent)}%`)]),
  ]
}

function uptimeRows(r: CardReadings, time: (at: number) => string): CardRow[] {
  return r.uptime === null ? [] : [row('BOOTED', time(r.now - r.uptime * 1000))]
}

function linkRows(r: CardReadings): CardRow[] {
  return [
    row('INTERFACE', r.link?.iface ?? r.net?.iface ?? '--'),
    row('STATE', r.link?.state ?? '--'),
  ]
}

/** The interface is under the address already: the card says what the slot has no room for. */
function addressRows(r: CardReadings): CardRow[] {
  return [
    row('STATE', r.link?.state ?? '--'),
    row('NOTE', 'this machine’s address on its own network', true),
  ]
}

/** AWAKE's hold, on the spec card: what it keeps awake, and until when. */
function awakeRows(r: CardReadings, time: (at: number) => string): CardRow[] {
  const { level, until } = r.awake
  if (level === 'off') return [row('AWAKE', 'off: the machine may sleep')]
  const what = level === 'display' ? 'the machine and its display' : 'the machine'
  return [row('AWAKE', `${what}, until ${until === null ? 'turned off' : time(until)}`)]
}

/** The spec row in full, where its line cut a value short. */
function specRows(r: CardReadings, time: (at: number) => string): CardRow[] {
  const hw = r.hardware
  const cpu = r.cpu
  return [
    row('OS', r.os ? osVersionLabel(r.os) : '--'),
    row('MACHINE', hw ? [hw.manufacturer, hw.model, hw.chassis].filter(Boolean).join(' · ') : '--'),
    row('CPU', cpu ? cpuName(cpu) : '--'),
    row('CORES', cpu ? `${cpu.physicalCores} cores, ${cpu.cores} threads` : '--'),
    ...(r.gpu?.name == null ? [] : [row('GPU', r.gpu.name)]),
    ...awakeRows(r, time),
  ]
}

function messageRows(r: CardReadings): CardRow[] {
  const all = r.message.all
  return all.length === 0 ? [row('LIT', 'nothing')] : all.map((text, i) => row(String(i + 1), text))
}

/** The rows of a card, with where its figures come from at the foot. */
export function cardRows(key: CardKey, r: CardReadings, time: (at: number) => string): CardRow[] {
  const rows: Record<CardKey, () => CardRow[]> = {
    date: () => dateRows(r),
    cpu: () => cpuRows(r),
    cores: () => coreRows(r),
    mem: () => memRows(r),
    gpu: () => gpuRows(r),
    io: () => ioRows(r),
    rx: () => netRows(r, 'rx'),
    tx: () => netRows(r, 'tx'),
    ping: () => pingRows(r),
    ram: () => ramRows(r),
    vram: () => vramRows(r),
    swap: () => swapRows(r),
    disk: () => diskRows(r),
    conn: () => connRows(r),
    top: () => [row('TOP', topProcesses(r.procs, 3))],
    power: () => powerRows(r),
    uptime: () => uptimeRows(r, time),
    link: () => linkRows(r),
    address: () => addressRows(r),
    message: () => messageRows(r),
    spec: () => specRows(r, time),
  }
  return [...rows[key](), row('FROM', SOURCES[key], true)]
}
