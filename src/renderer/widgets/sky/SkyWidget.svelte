<script lang="ts">
import cities from '@shared/geo/cities.json'
import type { CityRow } from '@shared/weather-places'
import { untrack } from 'svelte'
import { type CanvasSize, observeCanvas } from '../../lib/canvas.ts'
import { nextFrame, onBoundary } from '../../lib/frame-loop.ts'
import { appearance } from '../../stores/appearance.svelte.ts'
import { widgetState } from '../../stores/widget-state.svelte.ts'
import { seen } from '../../stores/window-state.svelte.ts'
import { clockFace, defaultObserver, type Observer, readObserver } from '../common/observer.ts'
import type { WidgetProps } from '../registry.ts'
import { type SkyData, skyData } from './assets.ts'
import { starVectors } from './catalogue.ts'
import { credit, drawSky, type Shown } from './draw.ts'
import { type Ephemeris, ephemeris, type Place } from './ephemeris.ts'
import { makeFrame } from './frame.ts'
import type { GridKind } from './grids.ts'
import { type Palette, readPalette } from './palette.ts'
import { FOV_MAX, FOV_MIN, type SkyView } from './projection.ts'
import { StarSprites } from './sprites.ts'

/**
 * SKY: the sky over one place, drawn as a chart.
 *
 * Every position is worked out here - the catalogue is bundled (HYG, CC BY-SA 4.0) and the
 * Sun, Moon and planets come from an ephemeris that runs in the page. Nothing is asked of
 * the network and no location is asked for: the observer is this pane's own choice from the
 * bundled city list, as ORBIT's is (widgets/common/observer.ts).
 *
 * The design is docs/sky.md. This is phase 1 of it: the whole sky, its furniture and the
 * stars. The Sun, Moon and planets, the view that can be aimed, the detail cards, the side
 * panel and the observer picker come after it.
 */
const { paneId, state: paneState, visible: inTab = true }: WidgetProps = $props()
/** Shown in its tab, with the window on screen: the chart is drawn only then. */
const visible = $derived(seen(inTab))

const CITY_ROWS = cities as CityRow[]
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone

const observer = $derived<Observer>(
  readObserver(paneState?.observer) ?? defaultObserver(CITY_ROWS, zone),
)
const place = $derived<Place>({
  lat: observer.lat,
  lon: observer.lon,
  heightM: observer.heightM ?? 0,
})
const mode = $derived(paneState?.mode === 'view' ? 'view' : 'all')
const limit = $derived(
  typeof paneState?.limit === 'number' ? Math.min(6.5, Math.max(3.5, paneState.limit)) : 6.5,
)
const grid = $derived<GridKind>(
  paneState?.grid === 'equatorial' || paneState?.grid === 'off' ? paneState.grid : 'horizon',
)
const fov = $derived(
  typeof paneState?.fov === 'number' ? Math.min(FOV_MAX, Math.max(FOV_MIN, paneState.fov)) : 60,
)
const az0 = $derived(typeof paneState?.az0 === 'number' ? paneState.az0 : 180)
const alt0 = $derived(typeof paneState?.alt0 === 'number' ? paneState.alt0 : 35)
const show = $derived<Shown>({
  lines: paneState?.lines !== false,
  names: paneState?.names !== false,
  mw: paneState?.mw !== false,
  grid,
  ecl: paneState?.ecl === true,
  dso: paneState?.dso !== false,
})
const refract = $derived(paneState?.refract !== false)
/**
 * A moment to draw instead of now. Nothing writes it yet - moving the time is phase 3 of
 * docs/sky.md, and the key is settled here so a layout saved later still opens - but a
 * layout, and the e2e tests, can set it to put the pane on a known sky.
 */
const fixed = $derived(typeof paneState?.at === 'number' ? paneState.at : null)

const setState = (patch: Record<string, unknown>): void => {
  widgetState.patch(paneId, patch)
}

let canvas = $state<HTMLCanvasElement | null>(null)
let size = $state.raw<CanvasSize | null>(null)
let data = $state.raw<SkyData | null>(null)
let eph = $state.raw<Ephemeris | null>(null)
let failed = $state('')
/** The minute now, so the header's clock moves without a timer of its own. */
let minute = $state(Date.now())
/**
 * While the magnitude slider is held, the limit lives here and the pane state is left alone:
 * every patch clones the layout tree, and a slider sends sixty of them a second. The state
 * is written when the slider is let go.
 */
let dragging = $state<number | null>(null)

let palette: Palette | null = null
/** What the palette was read for: a new theme or a new size makes it stale. */
let paletteFor = ''
let vectors: Float64Array | null = null
let vectorsYear = Number.NaN
const sprites = new StarSprites()

/** The sky, the ephemeris and the sprites, all of which the first open pays for. */
$effect(() => {
  if (!visible || data !== null) return
  let gone = false
  void (async () => {
    try {
      const [loaded, library] = await Promise.all([skyData(), ephemeris()])
      if (gone) return
      eph = library
      data = loaded
    } catch (error) {
      if (!gone) failed = error instanceof Error ? error.message : String(error)
    }
  })()
  return () => {
    gone = true
  }
})

$effect(() => {
  const el = canvas
  if (el === null) return
  return observeCanvas(el, (next) => {
    size = next
  })
})

/** A minute is a quarter of a degree of the sky's turning: that is the pace of a star chart. */
$effect(() => {
  if (!visible) return
  // Now, before the first boundary: coming back to the tab after ten minutes away, the next
  // boundary is up to a minute off, and until then the chart and the clock would both show
  // the sky of the moment the pane was last looked at.
  minute = Date.now()
  return onBoundary(60_000, () => {
    minute = Date.now()
  })
})

const headerTime = $derived(clockFace(new Date(fixed ?? minute), observer.timeZone))

$effect(() => {
  // Everything the drawing depends on, named so Svelte knows to run it again. The catalogue
  // and the ephemeris are in the list because the first frame is the one that arrives with
  // them: without them here, the pane waits a minute for the next boundary and looks broken.
  void data
  void eph
  void minute
  void fixed
  void appearance.revision
  void size
  void show
  void limit
  void dragging
  void mode
  void fov
  void az0
  void alt0
  void place
  void refract
  if (!visible) return
  untrack(() => draw())
})

function draw(): void {
  const el = canvas
  const s = size
  const loaded = data
  const library = eph
  if (el === null || s === null || s.width === 0 || loaded === null || library === null) return
  const ctx = el.getContext('2d')
  if (ctx === null) return
  // The theme's colours and the type steps in pixels: read again when either could have
  // changed, and not once a frame.
  const key = `${appearance.revision}|${s.width}x${s.height}`
  if (palette === null || paletteFor !== key) {
    palette = readPalette(el)
    paletteFor = key
  }
  const at = new Date(fixed ?? minute)
  const frame = makeFrame(library, at, place, refract)
  // Proper motion is three arcminutes in a quarter of a century: the catalogue's vectors are
  // made once and again only when the date has moved a year, never in a frame.
  const year = at.getUTCFullYear()
  if (vectors === null || year !== vectorsYear) {
    vectors = starVectors(
      loaded.stars,
      (at.getTime() / 86_400_000 + 2440587.5 - 2451545.0) / 365.25,
    )
    vectorsYear = year
  }
  const view: SkyView = { mode, width: s.width, height: s.height, az0, alt0, fov }
  const scene = {
    view,
    frame,
    data: loaded,
    vectors,
    palette,
    sprites,
    show,
    limit: dragging ?? limit,
    ratio: s.ratio,
    // A rough pass while the slider is moving: fewer stars, no names, no Milky Way, so the
    // chart keeps up with the hand (docs/sky.md section 5.4).
    rough: dragging !== null,
  }
  // How long the frame took, for the performance spec to read and for anyone looking at the
  // pane with the inspector open (docs/sky.md section 13). One pair of readings a frame.
  const started = performance.now()
  // The sources are drawn first, and the labels are told to keep off their corner: the
  // catalogue's licence asks for the credit to be visible.
  drawSky(ctx, scene)
  credit(ctx, scene, 'HYG · d3-celestial · astronomy-engine')
  el.dataset.drawMs = (performance.now() - started).toFixed(1)
  sunAlt = frame.body('Sun').alt
}

/** Read by the badge: daylight and twilight are worth saying, since the chart still draws. */
let sunAlt = $state(-90)

const cycleGrid = (): void => {
  const next: GridKind =
    grid === 'horizon' ? 'equatorial' : grid === 'equatorial' ? 'off' : 'horizon'
  setState({ grid: next })
}

const GRID_LABEL: Record<GridKind, string> = {
  horizon: 'GRID ALT-AZ',
  equatorial: 'GRID RA-DEC',
  off: 'GRID OFF',
}
</script>

<div class="sky" class:narrow={(size?.width ?? 0) < 420}>
  <header>
    <h2>SKY</h2>
    <span class="place">{observer.name.toUpperCase()} · {observer.lat.toFixed(2)}°{observer.lat < 0 ? 'S' : 'N'} {Math.abs(observer.lon).toFixed(2)}°{observer.lon < 0 ? 'W' : 'E'}</span>
    <span class="when">{headerTime.time} {headerTime.offset}</span>
  </header>

  <div class="bar">
    <button type="button" class:on={mode === 'all'} onclick={() => setState({ mode: 'all' })}>
      ALL SKY
    </button>
    <button type="button" class:on={mode === 'view'} onclick={() => setState({ mode: 'view' })}>
      VIEW
    </button>
    <span class="gap"></span>
    <button type="button" class:on={show.lines} onclick={() => setState({ lines: !show.lines })}>
      LINES
    </button>
    <button type="button" class:on={show.names} onclick={() => setState({ names: !show.names })}>
      NAMES
    </button>
    <button type="button" class:on={show.mw} onclick={() => setState({ mw: !show.mw })}>
      MILKY WAY
    </button>
    <button type="button" class:on={grid !== 'off'} onclick={cycleGrid}>{GRID_LABEL[grid]}</button>
    <button type="button" class:on={show.ecl} onclick={() => setState({ ecl: !show.ecl })}>
      ECLIPTIC
    </button>
    <button type="button" class:on={show.dso} onclick={() => setState({ dso: !show.dso })}>
      DEEP SKY
    </button>
    <label class="mag">
      MAG
      <input
        type="range"
        min="3.5"
        max="6.5"
        step="0.1"
        value={limit}
        oninput={(event) => {
          const next = Number(event.currentTarget.value)
          // One draw a frame, not one an event: the shared loop coalesces them.
          nextFrame(() => {
            dragging = next
          })
        }}
        onchange={(event) => {
          dragging = null
          setState({ limit: Number(event.currentTarget.value) })
        }}
      />
      <span>{(dragging ?? limit).toFixed(1)}</span>
    </label>
  </div>

  <div class="chart">
    <canvas bind:this={canvas} data-testid="sky-canvas"></canvas>
    {#if failed !== ''}
      <p class="fault">The sky could not be read: {failed}</p>
    {:else if data === null}
      <p class="loading">READING THE CATALOGUE…</p>
    {:else if sunAlt > -0.5}
      <span class="badge">DAYLIGHT</span>
    {:else if sunAlt > -18}
      <span class="badge">TWILIGHT</span>
    {/if}
  </div>
</div>

<style>
.sky {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 0.25rem;
  padding: 0.35rem 0.45rem 0.4rem;
  color: var(--text);
}

header {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
}

h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--step-0);
  letter-spacing: 0.08em;
}

.place {
  font-size: var(--step--2);
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.when {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: var(--step--2);
  color: var(--text-muted);
}

.bar {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  overflow-x: auto;
  scrollbar-width: none;
}

.bar button {
  flex: none;
  padding: 0.1rem 0.35rem;
  border: 1px solid var(--panel-rule);
  border-radius: 2px;
  background: transparent;
  color: var(--text-muted);
  font-family: var(--font-ui);
  font-size: var(--step--2);
  letter-spacing: 0.06em;
  cursor: pointer;
}

.bar button.on {
  border-color: var(--accent);
  color: var(--accent);
}

.gap {
  width: 0.4rem;
}

.mag {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  margin-left: auto;
  font-size: var(--step--2);
  color: var(--text-muted);
}

.mag input {
  width: 5rem;
  accent-color: var(--accent);
}

.chart {
  position: relative;
  flex: 1;
  min-height: 0;
}

canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.badge,
.loading,
.fault {
  position: absolute;
  top: 0.4rem;
  right: 0.5rem;
  margin: 0;
  padding: 0.05rem 0.3rem;
  border: 1px solid var(--panel-rule);
  font-family: var(--font-mono);
  font-size: var(--step--2);
  color: var(--text-muted);
}

.loading,
.fault {
  top: 50%;
  right: auto;
  left: 50%;
  transform: translate(-50%, -50%);
  border: none;
}

.fault {
  color: var(--warn);
}

.narrow .bar button:nth-child(n + 7) {
  display: none;
}
</style>
