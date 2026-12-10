<script lang="ts">
import { acOf, type BatteryReport, type BatteryReportOk, spanEnd } from '@shared/battery'
import { untrack } from 'svelte'
import { onBoundary } from '../../lib/frame-loop.ts'
import { anchorOf, type CardAnchor, type CardSize, HoverRest } from '../../lib/hover-card.ts'
import { metrics } from '../../stores/metrics.svelte.ts'
import { paneMeta } from '../../stores/pane-meta.svelte.ts'
import { widgetState } from '../../stores/widget-state.svelte.ts'
import { seen } from '../../stores/window-state.svelte.ts'
import type { ChartBox, ChartColors } from '../common/chart-types.ts'
import HistoryChart from '../common/HistoryChart.svelte'
import HoverCard from '../common/HoverCard.svelte'
import BatteryGauge from '../monitor/BatteryGauge.svelte'
import type { WidgetProps } from '../registry.ts'
import {
  axisTicks,
  CHARGE_RANGES,
  type ChargeRange,
  chartSpan,
  clockText,
  headLabel,
  healthView,
  nowView,
  powerView,
  type Row,
  recentRows,
  runtimeView,
  trendStart,
  trends,
} from './battery-view.ts'
import {
  type ChargeModel,
  type ChargeSpan,
  chargeGeometry,
  drawCharge,
  drawTrend,
} from './chart-draw.ts'
import { batteryHistory, liveAt, runsOf, tailRuns } from './history.svelte.ts'

/**
 * The battery (docs/battery.md §5): the charge now, the charge over the last day or
 * two weeks as the OS recorded it, and what that record says about the battery -
 * its wear, how long a full charge lasts, the power drawn on battery, and the last
 * charge, unplug and sleep.
 *
 * Windows keeps the record itself (`power.report`, read every ten minutes while the
 * pane is seen); this page only adds the live tail since. Linux and macOS keep none
 * that elecdex reads, so there the line is what the pane has read since it opened.
 */
const { paneId, state: paneState, visible: inTab = true }: WidgetProps = $props()
const visible = $derived(seen(inTab))

const range = $derived.by((): ChargeRange => {
  const value = paneState?.range
  return CHARGE_RANGES.find((r) => r === value) ?? '7d'
})

// The live reading is kept behind a tab (`keepWhileHidden`): the line goes on.
const liveSample = $derived(metrics.sample('power.battery'))
$effect(() => {
  const sample = liveSample
  untrack(() => batteryHistory.push(sample))
})

/** The figures follow only while seen. */
let battery = $state.raw(untrack(() => liveSample?.data ?? null))
$effect(() => {
  const next = liveSample?.data ?? null
  if (visible && next !== null) battery = next
})

const reportSample = $derived(metrics.sample('power.report'))
$effect(() => {
  const sample = reportSample
  if (sample !== null) untrack(() => batteryHistory.keepReport(sample.data, sample.at))
})
const report = $derived<BatteryReportOk | null>(batteryHistory.report)
const failure = $derived.by(() => {
  const latest: BatteryReport | null = reportSample?.data ?? null
  return latest?.kind === 'failed' ? latest.reason : null
})
const nextRead = $derived(reportSample === null ? null : reportSample.at + 600_000)

// The right edge moves on: by the minute over a day or the pane's own hour (Linux, macOS), by
// ten over weeks; never while unseen.
let now = $state(Date.now())
$effect(() => {
  if (!visible) return
  untrack(() => (now = Date.now()))
  return onBoundary(liveOnly || range === '24h' ? 60_000 : 600_000, () => (now = Date.now()))
})

const none = $derived(battery !== null && !battery.hasBattery)
const windowsRecord = $derived(report?.platform === 'windows')
const liveOnly = $derived(report !== null && !windowsRecord)
const nowFigures = $derived(battery === null ? null : nowView(battery))

$effect(() => {
  paneMeta.set(paneId, {
    subtitle: none ? 'ON AC POWER' : (nowFigures?.subtitle ?? ''),
  })
})

// ---------------------------------------------------------------- the size

let root = $state<HTMLElement | null>(null)
let width = $state(0)
let height = $state(0)
let rem = $state(16)
$effect(() => {
  const el = root
  if (el === null) return
  const observer = new ResizeObserver((entries) => {
    const box = entries.at(-1)?.contentRect
    if (box === undefined) return
    width = box.width
    height = box.height
    // The type grows with the window's height (reset.css): read with each size, never once at
    // mount, or a pane mounted in a small window measures itself in that window's type. Its
    // root font is a style, read without a layout.
    rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  })
  observer.observe(el)
  return () => observer.disconnect()
})
/** min: gauge, charge and chart only; narrow: stacked, cards two by two, short figures. */
const shape = $derived(
  // Below 20 rem two cards across cut even the short figures (found in review at 18.4 rem).
  width > 0 && (width < 20 * rem || height < 13 * rem)
    ? 'small'
    : width > 0 && width < 44 * rem
      ? 'narrow'
      : 'wide',
)
const short = $derived(shape !== 'wide')
/**
 * HEALTH's figures, written short below 56 rem too: four cards across a pane of 44 to 56 rem
 * leave its capacity and IN USE too little room, and they were cut (found in review).
 */
const shortFigures = $derived(short || width < 56 * rem)

// ---------------------------------------------------------------- the charge chart

const spans = $derived.by((): ChargeSpan[] => {
  if (report === null || !windowsRecord) return []
  const { usage, last } = report
  return usage.map((span, i) => ({
    from: span.from,
    to: span.to,
    start: span.percent,
    end: spanEnd(usage, i, last),
    ac: acOf(usage, i, last),
    state: span.state,
  }))
})

/**
 * The line as last seen: the readings go on behind a tab and in a minimised window (they are
 * charted), but the chart and RECENT are drawn again only while seen (found in review: a
 * minimised window redrew the canvas every 30 s).
 */
let shownPoints = $state.raw(untrack(() => batteryHistory.points))
$effect(() => {
  const points = batteryHistory.points
  if (visible) shownPoints = points
})

const liveRuns = $derived.by(() => {
  if (!windowsRecord || report === null || report.last === null) return runsOf(shownPoints)
  return tailRuns(shownPoints, report.last)
})

const span = $derived(chartSpan(range, liveOnly, shownPoints, now))

const chargeModel = $derived<ChargeModel>({
  from: span.from,
  to: span.to,
  spans,
  live: liveRuns,
  ticks: axisTicks(span.from, span.to),
})

const drawChargeChart = $derived(
  (ctx: CanvasRenderingContext2D, box: ChartBox, colors: ChartColors) =>
    drawCharge(ctx, box, colors, chargeModel),
)

const loading = $derived(report === null && failure === null)
const unavailable = $derived(report === null && failure !== null)
const reportLabel = $derived(
  headLabel({
    liveOnly,
    since: shownPoints[0]?.at ?? now,
    scannedAt: report?.scannedAt ?? null,
    failure,
    short,
  }),
)
/** A kept report that could not be read again: said even in a small pane, where the head goes. */
const failing = $derived(failure !== null && (report !== null || liveOnly))
const liveLegend = $derived(liveOnly || range === '24h')

// The readout under the pointer: the charge at that moment, drawn straight between points.
let readout = $state<{ x: number; text: string } | null>(null)
let chartBox = $state<HTMLElement | null>(null)

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

function stateWord(s: ChargeSpan): string {
  if (s.state === 'suspend') return 'OFF'
  if (s.state === 'standby') return 'STANDBY'
  return s.ac ? 'AC' : 'BATTERY'
}

function readAt(at: number): string | null {
  const day = `${WEEKDAYS[new Date(at).getDay()] ?? ''} ${clockText(at)}`
  const near = liveAt(liveRuns, at)
  if (near !== null) {
    return `${day}  ${Math.round(near.percent)}%  ${near.ac ? 'AC' : 'BATTERY'} · LIVE`
  }
  const hit = spans.find((s) => s.from <= at && at < s.to)
  if (hit === undefined) return null
  const percent =
    hit.start + ((hit.end - hit.start) * (at - hit.from)) / Math.max(1, hit.to - hit.from)
  return `${day}  ~${Math.round(percent)}%  ${stateWord(hit)}`
}

function point(event: PointerEvent): void {
  const el = chartBox
  if (el === null) return
  const box = el.getBoundingClientRect()
  const fontPx = Number.parseFloat(getComputedStyle(el).fontSize) || 10
  const g = chargeGeometry({ width: box.width, height: box.height }, fontPx, span.from, span.to)
  const x = event.clientX - box.left
  const at = g.at(x)
  const text = x < g.left || at > span.to ? null : readAt(at)
  readout = text === null ? null : { x, text }
}

// ---------------------------------------------------------------- the cards

const health = $derived(report === null ? null : healthView(report, now, shortFigures))
const runtime = $derived(report === null || !windowsRecord ? null : runtimeView(report))
const power = $derived(report === null || !windowsRecord ? null : powerView(report, now))
const recent = $derived(
  report === null || battery === null || !windowsRecord
    ? []
    : recentRows(report, battery, shownPoints, now, shortFigures),
)
const trendPoints = $derived(report === null || !windowsRecord ? null : trends(report))

const trendDraw = (
  points: readonly { at: number; v: number }[],
  format: (v: number) => string,
  reference?: { v: number; label: string },
) => {
  const model = {
    points,
    format,
    startLabel: trendStart(points),
    ...(reference === undefined ? {} : { reference }),
  }
  return (ctx: CanvasRenderingContext2D, box: ChartBox, colors: ChartColors) =>
    drawTrend(ctx, box, colors, model)
}
const wearDraw = $derived(
  trendDraw(trendPoints?.wear ?? [], (v) => `${Math.round(v)}%`, { v: 100, label: 'DESIGN' }),
)
const runtimeDraw = $derived(trendDraw(trendPoints?.runtime ?? [], (v) => `${v.toFixed(1)}H`))
const wattsDraw = $derived(trendDraw(trendPoints?.watts ?? [], (v) => `${Math.round(v)}W`))

/** Below this height the trend lines go, then the second lines of RUNTIME and POWER. */
const withTrends = $derived(height === 0 || height > 26 * rem)

// The rows with a meaning to tell (CYCLES, CHARGES) open a detail card.
let hint = $state.raw<{ row: Row; anchor: CardAnchor; bounds: CardSize } | null>(null)
const resting = new HoverRest<string>(() => (hint = null))
function hintFor(row: Row, event: PointerEvent | FocusEvent): void {
  const target = event.currentTarget as HTMLElement
  const x = 'clientX' in event ? event.clientX : null
  if (x === null && !target.matches(':focus-visible')) return
  resting.enter(
    row.key,
    () => {
      if (root === null) return
      const box = root.getBoundingClientRect()
      hint = {
        row,
        anchor: anchorOf(box, target.getBoundingClientRect(), x),
        bounds: { width: box.width, height: box.height },
      }
    },
    x === null,
  )
}
$effect(() => {
  if (!visible) resting.leave()
})
$effect(() => () => resting.dispose())

const setRange = (next: ChargeRange) => widgetState.patch(paneId, { range: next })
</script>

{#snippet rowLine(row: Row)}
  {#if row.hint === undefined}
    <div class="row" data-row={row.key}><span>{row.label}</span><span>{row.value}</span></div>
  {:else}
    <div
      class="row hinted"
      data-row={row.key}
      role="note"
      tabindex="-1"
      onpointerenter={(event) => hintFor(row, event)}
      onpointerleave={() => resting.leave(row.key)}
      onfocus={(event) => hintFor(row, event)}
      onblur={() => resting.leave(row.key)}
    >
      <span>{row.label}</span><span>{row.value}</span>
    </div>
  {/if}
{/snippet}

<div class="battery {shape}" bind:this={root} data-testid="battery" data-shape={shape}>
  {#if none}
    <div class="center" data-testid="battery-none">
      <span class="num">NO BATTERY</span>
      <span class="label">on ac power</span>
    </div>
  {:else}
    <div class="now" data-testid="battery-now">
      {#if nowFigures?.percent != null}
        <span class="gauge"
          ><BatteryGauge
            percent={nowFigures.percent}
            low={nowFigures.low}
            charging={nowFigures.charging}
            plugged={nowFigures.plugged}
          /></span
        >
      {/if}
      <span class="num pct" data-testid="battery-percent"
        >{nowFigures?.percent ?? '--'}<span class="label"> %</span></span
      >
      <span class="state" class:low={nowFigures?.low} data-testid="battery-state">{nowFigures?.word ?? ''}</span>
      {#if nowFigures?.left}<span class="left" data-testid="battery-left">{nowFigures.left}</span>{/if}
    </div>

    <div class="charge">
      <div class="head" class:failing>
        <span class="label">charge</span>
        <span class="label report" class:stale={failing} data-testid="battery-report-label"
          >{reportLabel}</span
        >
        <span class="spacer"></span>
        {#if !liveOnly}
          {#each CHARGE_RANGES as r (r)}
            <button
              type="button"
              class="range"
              aria-pressed={range === r}
              data-testid={`battery-range-${r}`}
              onclick={() => setRange(r)}>{r}</button
            >
          {/each}
        {/if}
      </div>
      <div
        class="chartbox"
        bind:this={chartBox}
        role="img"
        aria-label="battery charge over time"
        onpointermove={point}
        onpointerleave={() => (readout = null)}
      >
        <HistoryChart draw={drawChargeChart} testid="battery-chart" />
        {#if readout !== null}
          <i class="cross" style:left={`${readout.x}px`}></i>
          <span class="readout" data-testid="battery-readout">{readout.text}</span>
        {/if}
        {#if loading}
          <div class="overlay" data-testid="battery-loading">reading battery report…</div>
        {:else if unavailable}
          <div class="overlay" data-testid="battery-unavailable">
            <span
              ><b>history unavailable</b><br />report: {failure}{nextRead === null
                ? ''
                : ` · next read ${clockText(nextRead)}`}</span
            >
          </div>
        {/if}
      </div>
      <div class="legend">
        {#if liveOnly}
          <span class="live"><i></i>read while open</span>
        {:else}
          <span class="act"><i></i>active</span><span class="sb"><i></i>standby</span><span class="sus"
            ><i></i>off / hibernate</span
          ><span class="ac"><i></i>on ac</span>
          {#if liveLegend}<span class="live"><i></i>live</span>{/if}
        {/if}
      </div>
    </div>

    <div class="lower" class:loading data-testid="battery-cards">
      {#if unavailable}
        <span class="label">no report read yet</span>
      {:else}
        <section class="card" data-testid="battery-health">
          <span class="label">health</span>
          <span class="num big">{health?.big ?? '--'}<small>of design</small></span>
          <span class="wearbar"><span style:transform={`scaleX(${health?.bar ?? 0})`}></span></span>
          {#each health?.rows ?? [] as row (row.key)}{@render rowLine(row)}{/each}
          {#if withTrends && windowsRecord}
            <div class="mini"><HistoryChart draw={wearDraw} testid="battery-trend-wear" /></div>
          {/if}
        </section>
        {#if !liveOnly}
          <section class="card" data-testid="battery-runtime">
            <span class="label">runtime on full charge</span>
            <span class="num big">{runtime?.big ?? '--'}<small>new {runtime?.was ?? '--'}</small></span>
            {#if withTrends || !short}
              <div class="row">
                <span>standby</span><span>{runtime?.standby ?? '--'}{shortFigures ? '' : ' '}<span class="was"
                    >{shortFigures ? '/' : '/ '}{runtime?.standbyWas ?? '--'}</span
                  ></span>
              </div>
            {/if}
            {#if withTrends}
              <div class="mini"><HistoryChart draw={runtimeDraw} testid="battery-trend-runtime" /></div>
            {/if}
          </section>
          <section class="card" data-testid="battery-power">
            <span class="label">power on battery · 14d</span>
            {#if power !== null && power.watts === null && report?.unit === null}
              <span class="num big">{power.perHour ?? '--'}<small>in standby</small></span>
              <div class="row"><span>capacity</span><span>relative only</span></div>
            {:else}
              <span class="num big">{power?.watts ?? '--'}<small>w avg</small></span>
              {#if withTrends || !short}
                <div class="row">
                  <span>standby</span><span
                    >{(shortFigures
                      ? [power?.perHour ?? power?.standby]
                      : [power?.standby, power?.perHour]
                    )
                      .filter(Boolean)
                      .join(' · ') || '--'}</span
                  >
                </div>
              {/if}
              {#if withTrends}
                <div class="mini"><HistoryChart draw={wattsDraw} testid="battery-trend-power" /></div>
              {/if}
            {/if}
          </section>
          <section class="card" data-testid="battery-recent">
            <span class="label">recent</span>
            {#each recent as row (row.key)}{@render rowLine(row)}{/each}
          </section>
        {/if}
      {/if}
    </div>
  {/if}

  {#if hint !== null}
    <HoverCard anchor={hint.anchor} bounds={hint.bounds} testid="battery-card">
      <p class="hint">{hint.row.hint}</p>
    </HoverCard>
  {/if}
</div>

<style>
.battery {
  position: relative;
  display: grid;
  grid-template-columns: 10rem minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) auto;
  gap: var(--space-2) var(--space-3);
  height: 100%;
  min-height: 0;
  padding: var(--space-1);
  font-family: var(--font-ui);
}

.battery.narrow {
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
}

.battery.small {
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  gap: var(--space-1);
}

.label {
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide, 0.12em);
  text-transform: uppercase;
  color: var(--text-muted);
}

.num {
  font-family: var(--font-display);
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.center {
  grid-column: 1 / -1;
  grid-row: 1 / -1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
}

.center .num {
  font-size: var(--step-2);
  letter-spacing: 0.1em;
}

/* NOW */
.now {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.narrow .now,
.small .now {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem var(--space-3);
}

.gauge {
  font-size: var(--step-3);
  line-height: 1;
}

.narrow .gauge,
.small .gauge {
  font-size: var(--step-1);
}

.pct {
  font-size: var(--step-3);
}

.narrow .pct,
.small .pct {
  font-size: var(--step-2);
}

.state {
  font-size: var(--step-0);
  letter-spacing: var(--tracking-wide, 0.12em);
}

.state.low {
  color: var(--danger);
}

.left {
  font-family: var(--font-mono);
  font-size: var(--step--1);
}

.small .left {
  display: none;
}

/* CHARGE */
.charge {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  white-space: nowrap;
}

.small .head:not(.failing),
.small .legend {
  display: none;
}

/* Small, a failure keeps its note alone, over the chart's top: it takes no height from a pane
   at its smallest (found in review). */
.small .head.failing {
  position: absolute;
  top: 0;
  /* Past the axis gutter, the chart's own 2.4 font sizes (chart-draw.ts): over 100 both were
     garbled (found in review). Backed like the readout, which draws over it. */
  left: calc(var(--step--2) * 2.4 + 1px);
  z-index: 1;
  max-width: calc(100% - var(--step--2) * 2.4 - 1px);
  padding: 0 var(--space-1);
  background: color-mix(in srgb, var(--app-bg) 82%, transparent);
  pointer-events: none;
}

.small .head.failing > :not(.report) {
  display: none;
}

.report {
  overflow: hidden;
  text-overflow: ellipsis;
}

.report.stale {
  color: var(--text);
}

.spacer {
  flex: 1;
}

.range {
  background: transparent;
  color: inherit;
  border: 1px solid var(--panel-rule);
  padding: 0 0.45rem;
  cursor: pointer;
  font-family: var(--font-ui);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide, 0.12em);
  text-transform: uppercase;
}

.range:hover {
  border-color: var(--accent);
}

.range[aria-pressed='true'] {
  background: var(--accent);
  color: var(--app-bg);
  border-color: var(--accent);
}

.chartbox {
  position: relative;
  flex: 1;
  min-height: 3rem;
  margin-top: 0.25rem;
  font-size: var(--step--2);
  cursor: crosshair;
}

/* Small, the chart takes what is left: at its least, 3 rem pushed its foot past the pane
   (found in review). */
.small .chartbox {
  min-height: 1.5rem;
  margin-top: 0;
}

.cross {
  position: absolute;
  top: 0;
  bottom: 1.2rem;
  width: 1px;
  background: var(--text-muted);
  opacity: 0.7;
  pointer-events: none;
}

.readout {
  position: absolute;
  top: 0;
  right: 0;
  /* Over a small pane's failure note: the reading the pointer asked for comes first. */
  z-index: 2;
  padding: 0 var(--space-1);
  background: color-mix(in srgb, var(--app-bg) 82%, transparent);
  font-family: var(--font-mono);
  font-size: var(--step--2);
  white-space: pre;
  pointer-events: none;
}

.overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: var(--step--1);
  letter-spacing: var(--tracking-wide, 0.12em);
  text-transform: uppercase;
  color: var(--text-muted);
  text-align: center;
  line-height: 1.6;
  pointer-events: none;
}

.overlay b {
  color: var(--text);
  font-weight: 500;
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-3);
  margin-top: 0.15rem;
  font-size: var(--step--2);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.legend i {
  display: inline-block;
  width: 1rem;
  margin-right: 0.3rem;
  vertical-align: 0.2em;
}

.legend .act i {
  border-top: 1.5px solid var(--accent);
}

.legend .sb i {
  border-top: 1.5px dashed var(--accent-dim);
}

.legend .sus i {
  border-top: 1.5px dotted var(--accent-dim);
}

.legend .ac i {
  height: 0.28rem;
  background: var(--accent);
  vertical-align: 0.1em;
}

.legend .live i {
  border-top: 2.5px solid var(--accent-strong);
}

/* The four cards: the frame keeps its height while the report is read. */
.lower {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-3);
  padding-top: var(--space-1);
  border-top: 1px solid var(--panel-rule);
}

.narrow .lower {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2) var(--space-3);
}

.small .lower {
  display: none;
}

.lower.loading {
  visibility: hidden;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 0.12rem;
  min-width: 0;
}

.big {
  font-size: var(--step-2);
}

.big small {
  margin-left: 0.25rem;
  font-family: var(--font-ui);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide, 0.12em);
  text-transform: uppercase;
  color: var(--text-muted);
}

.row {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--step--1);
  white-space: nowrap;
}

.row > span:first-child {
  align-self: center;
  font-size: var(--step--2);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.row > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: var(--font-mono);
}

.row.hinted {
  cursor: help;
}

.was {
  color: var(--text-muted);
}

.wearbar {
  position: relative;
  display: block;
  height: 0.4rem;
  margin: 0.1rem 0 0.15rem;
  border-right: 1px solid var(--panel-border);
}

.wearbar::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  background: var(--accent-dim);
}

/* Scaled, not resized, as the memory bars are. */
.wearbar > span {
  position: absolute;
  left: 0;
  top: 25%;
  width: 100%;
  height: 50%;
  background: var(--accent);
  transform-origin: left;
}

.mini {
  position: relative;
  height: 2.6rem;
  margin-top: 0.15rem;
  font-size: var(--step--2);
}

.narrow .mini {
  height: 2rem;
}

.hint {
  margin: 0;
  font-size: var(--step--1);
  max-width: 22rem;
}
</style>
