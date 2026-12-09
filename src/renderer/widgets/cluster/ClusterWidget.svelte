<script lang="ts">
import {
  busiestCore,
  type ClusterTier,
  clusterLamps,
  clusterLanes,
  clusterMessage,
  clusterTier,
  designSize,
  type LaneSecond,
  laneStats,
  recordSecond,
  showCores,
  showSpec,
} from '@shared/cluster'
import type { QuakeState } from '@shared/quakes'
import { untrack } from 'svelte'
import { onBoundary } from '../../lib/frame-loop.ts'
import { anchorOf, type CardAnchor, type CardSize, HoverRest } from '../../lib/hover-card.ts'
import { appearance } from '../../stores/appearance.svelte.ts'
import { awake } from '../../stores/awake.svelte.ts'
import { metrics } from '../../stores/metrics.svelte.ts'
import { seen } from '../../stores/window-state.svelte.ts'
import type { WidgetProps } from '../registry.ts'
import ClusterCard from './ClusterCard.svelte'
import CoreBars from './CoreBars.svelte'
import type { CardKey, CardReadings } from './cluster-cards.ts'
import {
  clockText,
  clusterSlots,
  dateText,
  hasGpu,
  LANE_CELLS,
  laneFigure,
  laneSecond,
  type Readings,
  slotFigure,
  specItems,
  statText,
} from './cluster-view.ts'
import Figure from './Figure.svelte'
import Lamps from './Lamps.svelte'
import LaneChart from './LaneChart.svelte'
import Spec from './Spec.svelte'

/**
 * CLUSTER: the machine on one pane, like a car's instrument cluster
 * (docs/cluster.md). The lamps and the message line, the clock and the date,
 * sixty seconds of six lanes (seven with a GPU that can be read), every core's
 * load where there is room, and the slots - all from the metric sources main
 * already provides, the AWAKE store and the quake list, so nothing outside this
 * folder knows the pane is here.
 *
 * A reading is drawn the frame it arrives; the lanes step once per cpu.load
 * sample. Everything shown follows the readings only while the pane is seen; the
 * lanes' own history goes on behind a tab (the four sources it charts are
 * `keepWhileHidden`), so it has no gap when the pane comes back.
 */
const { visible: inTab = true }: WidgetProps = $props()
const visible = $derived(seen(inTab))

/* ---- The lanes' history: a second per cpu.load sample ---- */

let history = $state.raw<readonly LaneSecond[]>([])
let lastAt = 0
let ioAt = 0
let pingAt = 0

const loadSample = $derived(metrics.sample('cpu.load'))

$effect(() => {
  const load = loadSample
  if (load === null || load.at <= lastAt) return
  lastAt = load.at
  untrack(() => {
    const mem = metrics.get('mem.usage')
    const gpu = metrics.get('gpu.usage')
    const net = metrics.get('net.throughput')
    // Disk I/O and the ping come less often: each goes in the second it arrived, once.
    const io = metrics.sample('disk.io')
    const ping = metrics.sample('net.ping')
    const ioNew = io !== null && io.at > ioAt
    const pingNew = ping !== null && ping.at > pingAt
    if (ioNew) ioAt = io.at
    if (pingNew) pingAt = ping.at
    history = recordSecond(
      history,
      laneSecond(load, {
        mem,
        gpu,
        net,
        io: ioNew ? io.data : null,
        ping: pingNew ? ping.data : null,
      }),
    )
  })
})

/* ---- The clock, the quake list, the readings ---- */

let now = $state(Date.now())
$effect(() => {
  if (!visible) return
  now = Date.now()
  return onBoundary(1000, () => {
    now = Date.now()
  })
})

const quakeAlerts = $derived(appearance.settings.quakes.notify)
let quakes = $state.raw<QuakeState | null>(null)
$effect(() => {
  if (!visible || !quakeAlerts) return
  return window.elecdex.quakes.observe((state) => {
    quakes = state
  })
})

const readings = $derived.by((): Readings => {
  const uptime = metrics.sample('os.uptime')
  return {
    load: metrics.get('cpu.load'),
    mem: metrics.get('mem.usage'),
    net: metrics.get('net.throughput'),
    io: metrics.get('disk.io'),
    ping: metrics.get('net.ping'),
    link: metrics.get('net.interface'),
    swap: metrics.get('mem.swap'),
    volumes: metrics.get('disk.volumes'),
    conns: metrics.get('net.connections'),
    procs: metrics.get('proc.list'),
    battery: metrics.get('power.battery'),
    uptime: uptime === null ? null : uptime.data.seconds + Math.max(0, now - uptime.at) / 1000,
    gpu: metrics.get('gpu.usage'),
    awake: awake.state,
    os: metrics.get('os.info'),
    hardware: metrics.get('hardware.system'),
    cpu: metrics.get('cpu.info'),
  }
})

/** Everything the pane writes, kept still while it is out of sight. */
const view = $derived.by(() => {
  const lamps = clusterLamps({
    history,
    link: readings.link,
    volumes: readings.volumes,
    battery: readings.battery,
    gpu: hasGpu(readings),
    awake: readings.awake.level !== 'off',
    quakeAlerts,
    quakes,
    topProcess: readings.procs?.top[0]?.name ?? null,
    now,
  })
  const date = new Date(now)
  return {
    history,
    readings,
    lamps,
    message: clusterMessage(lamps),
    clock: clockText(date),
    date: dateText(date),
  }
})
let shown = $state.raw(untrack(() => view))
// Read only while seen: behind a tab the history still moves each second, and the view made of
// it was computed and thrown away (found in review).
$effect(() => {
  if (!visible) return
  shown = view
})

/* ---- What is drawn here: the GPU's lane, lamp and slot only where it can be read ---- */

const gpu = $derived(hasGpu(shown.readings))
const lanes = $derived(clusterLanes(gpu))
const slotKeys = $derived(clusterSlots(gpu))

/* ---- Its size: the tier, and whether the cores row goes in ---- */

let rootEl = $state<HTMLElement | null>(null)
let tier = $state<ClusterTier>('wide')
/** Before the first measure the tier is only a default: the first is judged on its own. */
let measured = false
let cores = $state(false)
let spec = $state(false)
/** The pane's last size in design pixels, judged again when a lane comes or goes. */
let box = $state.raw<{ width: number; height: number } | null>(null)

$effect(() => {
  const el = rootEl
  if (el === null) return
  const observer = new ResizeObserver((entries) => {
    // The whole of the pane's body, padding and all: the room the tiers are measured against
    // (CLUSTER_ROOM), not what is left inside the padding - in design pixels, as the type
    // grows with the window's height. Its root font is a style, read without a layout.
    const border = entries[0]?.borderBoxSize[0]
    if (border === undefined || border.inlineSize <= 0) return
    const rootFont = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    box = designSize(border.inlineSize, border.blockSize, rootFont)
  })
  observer.observe(el)
  return () => observer.disconnect()
})

$effect(() => {
  const size = box
  const shape = { lanes: lanes.length, slots: slotKeys.length }
  if (size === null) return
  untrack(() => {
    // The first measure has no tier to hold to (found in review: a pane first opened just under
    // a line stayed the default, which the same pane resized there would not).
    const next = clusterTier(size.width, size.height, measured ? tier : undefined, shape)
    measured = true
    if (next !== tier) tier = next
    const withCores = showCores(next, size.width, size.height, shape)
    if (withCores !== cores) cores = withCores
    const withSpec = showSpec(next, size.width, size.height, shape)
    if (withSpec !== spec) spec = withSpec
  })
})

const small = $derived(tier === 'short' || tier === 'compact')
const stats = $derived(tier === 'wide')

/* ---- Detail cards ---- */

let hover = $state.raw<{
  key: CardKey
  anchor: CardAnchor
  bounds: CardSize
  /** How far the narrow tier's column was scrolled: the card's layer is moved down by it. */
  scroll: number
} | null>(null)
const resting = new HoverRest<CardKey>(() => (hover = null))

function cardFor(key: CardKey) {
  return (event: { box: DOMRect; x: number | null } | null): void => {
    if (event === null) {
      resting.leave(key)
      return
    }
    const show = (): void => {
      if (rootEl === null) return
      const pane = rootEl.getBoundingClientRect()
      hover = {
        key,
        anchor: anchorOf(pane, event.box, event.x),
        bounds: { width: pane.width, height: pane.height },
        scroll: rootEl.scrollTop,
      }
    }
    resting.enter(key, show, event.x === null)
  }
}

$effect(() => {
  if (!visible) resting.leave()
})
$effect(() => () => resting.dispose())

/**
 * The battery report, only while the POWER card is open (docs/battery.md §14): the pane
 * open alone never starts powercfg. Opened again within ten minutes, the broker answers
 * with the last one (the scheduler does not read it again).
 */
// Only where there is a battery: a desk machine has no report to read (found in review).
const powerCardOpen = $derived(
  hover?.key === 'power' && visible && readings.battery?.hasBattery === true,
)
$effect(() => (powerCardOpen ? metrics.retain('power.report') : undefined))

const cardReadings = $derived.by(
  (): CardReadings => ({
    ...shown.readings,
    now,
    tier,
    history: shown.history,
    message: shown.message,
    report: powerCardOpen ? metrics.get('power.report') : null,
  }),
)
</script>

{#snippet slots(where: string)}
  <div class="slots {where}" data-testid="cluster-slots">
    {#each slotKeys as key (key)}
      {@const f = slotFigure(key, shown.readings, tier === 'narrow')}
      <Figure {...f} onhover={cardFor(key)} testid="cluster-slot-{key}" />
    {/each}
  </div>
{/snippet}

<div
  bind:this={rootEl}
  class="cluster"
  data-tier={tier}
  data-cores={cores ? '' : undefined}
  data-testid="cluster"
>
  <div class="top">
    <Lamps
      lamps={shown.lamps}
      message={shown.message}
      wrap={tier !== 'wide'}
      {visible}
      onhover={cardFor('message')}
    />
    <div class="when">
      <Figure label="LOCAL TIME" value={shown.clock} size={small ? 'lg' : 'xl'} quiet={small} testid="cluster-clock" />
      <Figure
        label="DATE"
        value={shown.date.value}
        note={shown.date.note}
        word
        size="md"
        quiet={small}
        onhover={cardFor('date')}
        testid="cluster-date"
      />
      {#if tier === 'wide'}{@render slots('beside')}{/if}
    </div>
    {#if spec && (tier === 'wide' || tier === 'medium')}
      <Spec
        items={specItems(shown.readings)}
        columns={tier === 'medium' ? 4 : 0}
        onhover={cardFor('spec')}
      />
    {/if}
  </div>

  <div class="lanes">
    {#each lanes as lane (lane)}
      {@const f = laneFigure(lane, shown.readings)}
      <div class="lane" data-lane={lane}>
        <Figure {...f} note="" meter={null} size="md" cells={LANE_CELLS[lane]} onhover={cardFor(lane)} testid="cluster-figure-{lane}" />
        <div class="bars"><LaneChart {lane} history={shown.history} {visible} /></div>
        {#if stats}
          {@const s = laneStats(shown.history, lane)}
          <div class="stats">
            <Figure label="PEAK" {...statText(lane, s.peak)} size="xs" align="end" />
            <Figure label="AVG" {...statText(lane, s.average)} size="xs" align="end" />
          </div>
        {/if}
      </div>
      {#if lane === 'cpu' && cores}
        {@const all = shown.readings.load?.cores ?? []}
        {@const top = busiestCore(all)?.index ?? 0}
        <div class="lane cores-row">
          <Figure label="CORES" value={String(all.length)} unit="THREADS" size="md" onhover={cardFor('cores')} testid="cluster-cores-figure" />
          <div class="bars"><CoreBars cores={all} /></div>
          {#if stats}
            <div class="stats">
              <Figure label="BUSIEST" value={String(Math.round(all[top] ?? 0))} unit="% #{top}" size="xs" align="end" />
              <Figure label="OVER 85%" value={String(all.filter((load) => load >= 85).length)} unit="CORES" size="xs" align="end" />
            </div>
          {/if}
        </div>
      {/if}
    {/each}
    {#if tier === 'wide'}
      <div class="axis" aria-hidden="true">
        <span></span>
        <span class="ticks"><span>−60 s</span><span>−45</span><span>−30</span><span>−15</span><span>NOW</span></span>
        <span></span>
      </div>
    {/if}
  </div>

  {#if tier === 'medium' || tier === 'narrow'}{@render slots('below')}{/if}
  <!-- Narrow: what the machine is goes last, under what it is doing. -->
  {#if spec && tier === 'narrow'}
    <Spec items={specItems(shown.readings)} columns={2} onhover={cardFor('spec')} />
  {/if}

  {#if hover !== null}
    <!-- Over what the pane shows, scrolled or not (found in review: scrolled, the card was off). -->
    <div class="card-layer" style:top="{hover.scroll}px" style:height="{hover.bounds.height}px">
      <ClusterCard key={hover.key} readings={cardReadings} anchor={hover.anchor} bounds={hover.bounds} />
    </div>
  {/if}
</div>

<style>
.cluster {
  position: relative;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 0.75rem;
  height: 100%;
  min-height: 0;
  padding: 0.6rem 0.9rem;
  overflow: hidden;
}

.card-layer {
  position: absolute;
  z-index: 20;
  left: 0;
  right: 0;
  pointer-events: none;
}

.top {
  display: grid;
  gap: 0.6rem;
}

.when {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.25rem 1.75rem;
}

.when > :global(*) {
  flex: none;
}

.lanes {
  display: grid;
  grid-auto-rows: minmax(2.9rem, 1fr);
  gap: 0.4rem 1.4rem;
  min-height: 0;
}

.lane {
  display: grid;
  grid-template-columns: 9.5rem minmax(0, 1fr) 11.5rem;
  gap: 0.9rem;
  min-height: 0;
  padding-top: 0.35rem;
  border-top: 1px solid var(--panel-rule);
}

.lane > :global(.figure) {
  align-self: center;
}

.bars {
  position: relative;
  min-height: 1.1rem;
}

.bars > :global(*) {
  position: absolute;
  inset: 0;
}

.stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6rem;
  align-self: center;
}

.slots {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(7.4rem, 1fr));
  gap: 0.9rem 1.4rem;
  align-content: start;
}

.axis {
  display: grid;
  grid-template-columns: 9.5rem minmax(0, 1fr) 11.5rem;
  gap: 0.9rem;
  align-self: start;
  font-family: var(--font-mono);
  font-size: var(--step--2);
  color: var(--text-muted);
}

.ticks {
  display: flex;
  justify-content: space-between;
  padding-top: 0.25rem;
  border-top: 1px solid var(--panel-rule);
}

/* ---- wide: the clock over the date, the slots beside them; lanes kept from swelling ---- */
[data-tier='wide'] {
  grid-template-rows: auto minmax(0, 1fr);
}

[data-tier='wide'] .when {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: auto auto;
  align-items: end;
  gap: 0.4rem 2rem;
}

[data-tier='wide'] .when > :global(:nth-child(1)) {
  grid-area: 1 / 1;
}

[data-tier='wide'] .when > :global(:nth-child(2)) {
  grid-area: 2 / 1;
}

/* Five to a row, two rows (user decision 2026-10-17): nine without a GPU, the tenth cell empty. */
[data-tier='wide'] .slots.beside {
  grid-area: 1 / 2 / 3 / 3;
  grid-template-columns: repeat(5, minmax(6.9rem, 1fr));
  gap: 0.6rem 1.25rem;
  align-self: center;
  padding-left: 1.5rem;
  border-left: 1px solid var(--panel-rule);
}

/* Capped, so a tall pane gives lanes room without turning their bars into slabs. */
[data-tier='wide'] .lanes {
  grid-auto-rows: minmax(2.6rem, 5.5rem);
  align-content: start;
}

/* The cores row: two lane rows high, so its bars can be read. */
.cores-row {
  grid-row: span 2;
}

/* ---- medium: the slots below; peak and average go to the cards ---- */
[data-tier='medium'] .lane {
  grid-template-columns: 8.1rem minmax(0, 1fr);
}

/* ---- short: two columns of lanes, no slots ---- */
[data-tier='short'],
[data-tier='compact'] {
  grid-template-rows: auto minmax(0, 1fr);
  gap: 0.5rem;
  padding-block: 0.4rem;
}

[data-tier='short'] .lanes {
  grid-template-columns: 1fr 1fr;
  grid-auto-rows: minmax(0, 1fr);
}

[data-tier='short'] .lane {
  grid-template-columns: 7rem minmax(0, 1fr);
  padding-top: 0.2rem;
}

/* ---- compact: one column of lanes, no slots ---- */
[data-tier='compact'] .lanes {
  grid-auto-rows: minmax(2.1rem, 1fr);
}

[data-tier='compact'] .lane {
  grid-template-columns: 6.5rem minmax(0, 1fr);
  padding-top: 0.2rem;
}

/* ---- narrow: a column that scrolls, each part at its own height ---- */
[data-tier='narrow'] {
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

[data-tier='narrow'] > * {
  flex: none;
}

[data-tier='narrow'] .lanes {
  grid-auto-rows: 2.9rem;
}

[data-tier='narrow'] .lane {
  grid-template-columns: 6.5rem minmax(0, 1fr);
}
</style>
