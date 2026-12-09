import { LOW_BATTERY_PERCENT } from '../../lib/format.js'
import type { ChartBox, ChartColors } from '../common/chart-types.js'
import { type AxisTick, type LivePoint, referenceLabel, trendLabelTops } from './battery-view.js'

/**
 * Drawing the BATTERY pane's charts (docs/battery.md §5.1). The charge: its line in
 * the style of what the machine was doing (in use solid, standby dashed, off dotted),
 * a faint fill under it, a lane under the axis where it was on AC, the live line
 * read by this page after the report, and a dot for the value now. The trends: one
 * line over the life record, with its highest and lowest written at the left.
 */

/** A report interval with the charge at both ends. */
export interface ChargeSpan {
  from: number
  to: number
  start: number
  end: number
  /** null across a time off whose AC the record cannot say (`acOf`): no lane there. */
  ac: boolean | null
  state: 'active' | 'standby' | 'suspend'
}

export interface ChargeModel {
  from: number
  to: number
  spans: readonly ChargeSpan[]
  /** The live line, in runs broken at gaps. */
  live: readonly (readonly LivePoint[])[]
  ticks: readonly AxisTick[]
}

/** Where the plot sits in the canvas: the same for drawing and for the pointer. */
export interface ChargeGeometry {
  left: number
  right: number
  top: number
  /** The 0 % line. */
  bottom: number
  lane: number
  x: (at: number) => number
  y: (percent: number) => number
  at: (x: number) => number
}

export function chargeGeometry(
  box: ChartBox,
  fontPx: number,
  from: number,
  to: number,
): ChargeGeometry {
  const left = Math.ceil(fontPx * 2.4)
  const right = box.width - 4
  const top = 4
  const lane = Math.max(3, Math.round(fontPx * 0.45))
  const bottom = Math.max(top + 1, box.height - Math.ceil(fontPx * 1.9) - lane - 2)
  const span = Math.max(1, to - from)
  const width = Math.max(1, right - left)
  return {
    left,
    right,
    top,
    bottom,
    lane,
    x: (at) => left + ((at - from) / span) * width,
    y: (percent) => top + (1 - percent / 100) * (bottom - top),
    at: (x) => from + ((x - left) / width) * span,
  }
}

const clip = (span: ChargeSpan, from: number): { at: number; percent: number } => {
  if (span.from >= from) return { at: span.from, percent: span.start }
  const t = (from - span.from) / Math.max(1, span.to - span.from)
  return { at: from, percent: span.start + (span.end - span.start) * t }
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  g: ChargeGeometry,
  box: ChartBox,
  c: ChartColors,
  ticks: readonly AxisTick[],
): void {
  ctx.font = `${c.fontPx}px ${c.font}`
  ctx.lineWidth = 1
  ctx.fillStyle = c.muted
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  for (const p of [0, 50, 100]) {
    const y = Math.round(g.y(p)) + 0.5
    ctx.strokeStyle = c.faint
    ctx.beginPath()
    ctx.moveTo(g.left, y)
    ctx.lineTo(box.width, y)
    ctx.stroke()
    ctx.fillText(String(p), 0, y)
  }
  // The low line, as the gauge turns red below it.
  ctx.strokeStyle = c.danger
  ctx.globalAlpha = 0.7
  ctx.setLineDash([2, 3])
  ctx.beginPath()
  ctx.moveTo(g.left, Math.round(g.y(LOW_BATTERY_PERCENT)) + 0.5)
  ctx.lineTo(box.width, Math.round(g.y(LOW_BATTERY_PERCENT)) + 0.5)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.globalAlpha = 1

  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'center'
  const nowWidth = ctx.measureText('NOW').width
  for (const tick of ticks) {
    const x = Math.round(g.x(tick.at)) + 0.5
    if (x >= g.left && x <= g.right) {
      ctx.strokeStyle = c.faint
      ctx.beginPath()
      ctx.moveTo(x, g.top)
      ctx.lineTo(x, g.bottom)
      ctx.stroke()
    }
    const mid = g.x(tick.mid)
    const half = ctx.measureText(tick.text).width / 2
    if (tick.text !== '' && mid - half > g.left && mid + half < g.right - nowWidth - 4)
      ctx.fillText(tick.text, mid, box.height - 1)
  }
  ctx.textAlign = 'right'
  ctx.fillText('NOW', box.width - 2, box.height - 1)
  ctx.textAlign = 'left'
}

function drawSpans(
  ctx: CanvasRenderingContext2D,
  g: ChargeGeometry,
  c: ChartColors,
  m: ChargeModel,
): void {
  const shown = m.spans.filter((s) => s.to > m.from)
  const first = shown[0]
  if (first === undefined) return
  // The fill first, faint, so the line's style stays what is read.
  ctx.globalAlpha = 0.08
  ctx.fillStyle = c.accent
  ctx.beginPath()
  ctx.moveTo(g.x(clip(first, m.from).at), g.bottom)
  for (const span of shown) {
    const start = clip(span, m.from)
    ctx.lineTo(g.x(start.at), g.y(start.percent))
    ctx.lineTo(g.x(span.to), g.y(span.end))
  }
  ctx.lineTo(g.x(shown.at(-1)?.to ?? m.to), g.bottom)
  ctx.fill()
  ctx.globalAlpha = 1

  for (const span of shown) {
    const start = clip(span, m.from)
    const active = span.state === 'active'
    ctx.strokeStyle = active ? c.accent : c.dim
    ctx.lineWidth = active ? 1.6 : 1.2
    ctx.setLineDash(span.state === 'standby' ? [4, 3] : span.state === 'suspend' ? [1, 3] : [])
    ctx.beginPath()
    ctx.moveTo(g.x(start.at), g.y(start.percent))
    ctx.lineTo(g.x(span.to), g.y(span.end))
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.lineWidth = 1
}

/** The lane says one thing only: where the power came from. */
function drawLane(
  ctx: CanvasRenderingContext2D,
  g: ChargeGeometry,
  c: ChartColors,
  m: ChargeModel,
): void {
  ctx.fillStyle = c.accent
  const y = g.bottom + 2
  const bar = (from: number, to: number) => {
    const a = g.x(Math.max(from, m.from))
    ctx.fillRect(a, y, Math.max(1, g.x(to) - a), g.lane)
  }
  for (const span of m.spans) if (span.ac === true && span.to > m.from) bar(span.from, span.to)
  for (const run of m.live)
    run.forEach((p, i) => {
      const next = run[i + 1]
      if (p.ac && next !== undefined && next.at > m.from) bar(p.at, next.at)
    })
}

function drawLive(
  ctx: CanvasRenderingContext2D,
  g: ChargeGeometry,
  c: ChartColors,
  m: ChargeModel,
): void {
  ctx.strokeStyle = c.strong
  ctx.fillStyle = c.strong
  ctx.lineWidth = 2.2
  ctx.lineJoin = 'round'
  for (const run of m.live) {
    const shown = run.filter((p) => p.at >= m.from)
    if (shown.length < 2) continue
    ctx.beginPath()
    for (const [i, p] of shown.entries()) {
      if (i === 0) ctx.moveTo(g.x(p.at), g.y(p.percent))
      else ctx.lineTo(g.x(p.at), g.y(p.percent))
    }
    ctx.stroke()
  }
  ctx.lineWidth = 1
}

/** The value now: at 7D and 14D the live tail is under a pixel wide, so it is a dot. */
function drawNow(
  ctx: CanvasRenderingContext2D,
  g: ChargeGeometry,
  c: ChartColors,
  m: ChargeModel,
): void {
  const last = m.live.at(-1)?.at(-1)
  const end = m.spans.at(-1)
  const point = last ?? (end === undefined ? null : { at: end.to, percent: end.end })
  if (point === null) return
  ctx.fillStyle = c.strong
  ctx.beginPath()
  ctx.arc(g.x(point.at), g.y(point.percent), 3, 0, Math.PI * 2)
  ctx.fill()
}

export function drawCharge(
  ctx: CanvasRenderingContext2D,
  box: ChartBox,
  c: ChartColors,
  m: ChargeModel,
): void {
  const g = chargeGeometry(box, c.fontPx, m.from, m.to)
  drawGrid(ctx, g, box, c, m.ticks)
  drawSpans(ctx, g, c, m)
  drawLane(ctx, g, c, m)
  drawLive(ctx, g, c, m)
  drawNow(ctx, g, c, m)
}

export interface TrendModel {
  points: readonly { at: number; v: number }[]
  format: (v: number) => string
  /** A level to mark, dashed: the design capacity for the wear line. */
  reference?: { v: number; label: string }
  /** The first label at the bottom left: the month the line starts. */
  startLabel: string
}

/**
 * A small trend line. Its range follows the values, so the highest and lowest are
 * written at the left, small: the size of a swing can be read.
 */
export function drawTrend(
  ctx: CanvasRenderingContext2D,
  box: ChartBox,
  c: ChartColors,
  m: TrendModel,
): void {
  const first = m.points[0]
  const last = m.points.at(-1)
  if (first === undefined || last === undefined || m.points.length < 2) return
  const values = m.points.map((p) => p.v)
  const hi = Math.max(...values)
  const lo = Math.min(...values)
  const all = m.reference === undefined ? values : [...values, m.reference.v]
  const top = Math.max(...all)
  const bottomValue = Math.min(...all)
  const pad = (top - bottomValue) * 0.08 || 1
  ctx.font = `${c.fontPx}px ${c.font}`
  const hiText = m.format(hi)
  const loText = m.format(lo)
  const gutter = Math.max(ctx.measureText(hiText).width, ctx.measureText(loText).width) + 4
  const y0 = 2
  const y1 = box.height - c.fontPx - 3
  const span = Math.max(1, last.at - first.at)
  const x = (at: number) => gutter + ((at - first.at) / span) * (box.width - gutter - 1)
  const y = (v: number) =>
    y0 + (1 - (v - bottomValue + pad) / (top - bottomValue + 2 * pad)) * (y1 - y0)

  if (m.reference !== undefined) {
    ctx.strokeStyle = c.faint
    ctx.setLineDash([3, 3])
    ctx.beginPath()
    ctx.moveTo(gutter, y(m.reference.v))
    ctx.lineTo(box.width, y(m.reference.v))
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.strokeStyle = c.accent
  ctx.lineWidth = 1.4
  ctx.beginPath()
  for (const [i, p] of m.points.entries()) {
    if (i === 0) ctx.moveTo(x(p.at), y(p.v))
    else ctx.lineTo(x(p.at), y(p.v))
  }
  ctx.stroke()
  ctx.lineWidth = 1

  ctx.fillStyle = c.muted
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const tops = trendLabelTops(y(hi), y(lo), c.fontPx, box.height)
  ctx.fillText(hiText, 0, tops.hi)
  // A flat line's highest and lowest are one figure: written once (found in review).
  if (tops.lo !== null && loText !== hiText) ctx.fillText(loText, 0, tops.lo)
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(m.startLabel, gutter, box.height - 1)
  ctx.textAlign = 'right'
  ctx.fillText('NOW', box.width - 1, box.height - 1)
  if (m.reference !== undefined) {
    const at = referenceLabel(y(m.reference.v), c.fontPx, box.height)
    ctx.textBaseline = at.baseline
    ctx.fillText(m.reference.label, box.width - 1, at.y)
  }
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
}
