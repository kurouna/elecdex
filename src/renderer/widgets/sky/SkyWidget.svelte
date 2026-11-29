<script lang="ts">
import cities from '@shared/geo/cities.json'
import type { CityRow } from '@shared/weather-places'
import { untrack } from 'svelte'
import { type CanvasSize, observeCanvas } from '../../lib/canvas.ts'
import { nextFrame, onBoundary } from '../../lib/frame-loop.ts'
import { HoverRest, POINTER_OFFSET } from '../../lib/hover-card.ts'
import { appearance } from '../../stores/appearance.svelte.ts'
import { widgetState } from '../../stores/widget-state.svelte.ts'
import { seen } from '../../stores/window-state.svelte.ts'
import HoverCard from '../common/HoverCard.svelte'
import { clockFace, defaultObserver, type Observer, readObserver } from '../common/observer.ts'
import type { WidgetProps } from '../registry.ts'
import { type CurveSample, drawAltitudeCurve, sampleDay } from './altitude-curve.ts'
import { type SkyData, skyData } from './assets.ts'
import type { BodyOnChart } from './bodies.ts'
import { apart, type CardContent, cardFor } from './card.ts'
import { starVectors } from './catalogue.ts'
import { credit, drawSky, type Shown } from './draw.ts'
import { type Ephemeris, ephemeris, type Place } from './ephemeris.ts'
import { makeFrame } from './frame.ts'
import type { GridKind } from './grids.ts'
import { type Palette, readPalette } from './palette.ts'
import { type Picked, pickAt, samePick } from './pick.ts'
import { dragTo, FOV_MAX, FOV_MIN, type SkyView } from './projection.ts'
import { StarSprites } from './sprites.ts'

/**
 * SKY: the sky over one place, drawn as a chart.
 *
 * Every position is worked out here - the catalogue is bundled (HYG, CC BY-SA 4.0) and the
 * Sun, Moon and planets come from an ephemeris that runs in the page. Nothing is asked of
 * the network and no location is asked for: the observer is this pane's own choice from the
 * bundled city list, as ORBIT's is (widgets/common/observer.ts).
 *
 * The design is docs/sky.md. Phases 1 and 2 of it: the whole sky with its furniture, the
 * Sun, Moon and planets where they stand over this place, a view that can be aimed, and a
 * detail card for whatever is pointed at. The side panel, the observer picker and the time
 * controls come after.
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
/** The frame the chart was last drawn for: the picking and the card ask the same one. */
let lastFrame: ReturnType<typeof makeFrame> | null = null
/** What that frame was built for, so turning the view does not build it again. */
let frameFor = ''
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
  void fovNow
  void az0
  void alt0
  void aimed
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
  // The frame holds the Sun, the Moon and the planets, which cost about five milliseconds
  // of ephemeris between them. Only the moment and the place change them - not the way the
  // view is turned - so a drag or the magnitude slider reuses the one already built.
  const frameKey = `${at.getTime()}|${place.lat}|${place.lon}|${place.heightM}|${refract}`
  let frame = lastFrame
  if (frame === null || frameFor !== frameKey) {
    frame = makeFrame(library, at, place, refract)
    frameFor = frameKey
  }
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
  const view: SkyView = {
    mode,
    width: s.width,
    height: s.height,
    az0: aimed?.az0 ?? az0,
    alt0: aimed?.alt0 ?? alt0,
    fov: fovNow ?? fov,
  }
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
    rough: dragging !== null || drag !== null,
  }
  // How long the frame took, for the performance spec to read and for anyone looking at the
  // pane with the inspector open (docs/sky.md section 13). One pair of readings a frame.
  const started = performance.now()
  // The sources are drawn first, and the labels are told to keep off their corner: the
  // catalogue's licence asks for the credit to be visible.
  bodies = drawSky(ctx, scene)
  credit(ctx, scene, 'HYG · d3-celestial · astronomy-engine')
  el.dataset.drawMs = (performance.now() - started).toFixed(1)
  lastFrame = frame
  sunAlt = frame.body('Sun').alt
}

// ---------------------------------------------------------------------------
// Pointing at the sky
// ---------------------------------------------------------------------------

/** Where the Sun, Moon and planets were drawn this frame: what the picking tests first. */
let bodies: BodyOnChart[] = []
let pointer = $state.raw<{ x: number; y: number } | null>(null)
let hovered = $state.raw<Picked | null>(null)
/** A pick that was clicked: it stays until it is clicked again, or Escape. */
let pinned = $state.raw<Picked | null>(null)
/** The second thing of a Shift+click, for the angle between them. */
let second = $state.raw<Picked | null>(null)
let card = $state.raw<CardContent | null>(null)
let secondCard = $state.raw<CardContent | null>(null)
let curve = $state.raw<CurveSample[] | null>(null)
let curveCanvas = $state<HTMLCanvasElement | null>(null)

const rest = new HoverRest<string>(() => {
  hovered = null
})
const keyOf = (picked: Picked): string =>
  picked.kind === 'body' ? `body:${picked.name}` : `${picked.kind}:${picked.index}`

/** What the card is about: what was clicked, or what the pointer has come to rest on. */
const shown = $derived(pinned ?? hovered)

/** The chart's own pixels, from a pointer event. */
function at(event: PointerEvent | MouseEvent | WheelEvent): { x: number; y: number } | null {
  const el = canvas
  if (el === null) return null
  const box = el.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

function pickFrom(point: { x: number; y: number }): Picked | null {
  const loaded = data
  const current = lastFrame
  if (loaded === null || current === null || vectors === null || size === null) return null
  return pickAt(
    {
      view: { mode, width: size.width, height: size.height, az0, alt0, fov },
      frame: current,
      data: loaded,
      vectors,
      limit: dragging ?? limit,
    },
    bodies,
    point.x,
    point.y,
  )
}

function onPointerMove(event: PointerEvent): void {
  const point = at(event)
  if (point === null) return
  pointer = point
  if (drag !== null) {
    dragView(point)
    return
  }
  const picked = pickFrom(point)
  if (picked === null) {
    rest.leave()
    return
  }
  // The pointer coming to rest opens the card; moving on from one open card to the next
  // opens that one at once (lib/hover-card.ts, as every other pane's cards work).
  rest.enter(keyOf(picked), () => {
    hovered = picked
  })
}

function onPointerLeave(): void {
  pointer = null
  rest.leave()
  endDrag()
}

function onClick(event: MouseEvent): void {
  const point = at(event)
  if (point === null || moved) return
  const picked = pickFrom(point)
  if (picked === null) {
    pinned = null
    second = null
    return
  }
  if (event.shiftKey && pinned !== null && !samePick(pinned, picked)) {
    // The angle between two things: the observation a chart is asked for most often after
    // "where is it" (docs/sky.md section 6).
    second = picked
    return
  }
  pinned = samePick(pinned, picked) ? null : picked
  second = null
}

/** Escape clears the selection, and only while there is one (lib/escape-owner.ts). */
function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    if (pinned === null && second === null) return
    pinned = null
    second = null
    event.stopPropagation()
    event.preventDefault()
    return
  }
  if (mode !== 'view') return
  const step = event.shiftKey ? 2 : 10
  if (event.key === 'ArrowLeft') aim(az0 - step, alt0)
  else if (event.key === 'ArrowRight') aim(az0 + step, alt0)
  else if (event.key === 'ArrowUp') aim(az0, alt0 + step)
  else if (event.key === 'ArrowDown') aim(az0, alt0 - step)
  else if (event.key === '+' || event.key === '=') zoom(-10)
  else if (event.key === '-') zoom(10)
  else return
  event.preventDefault()
}

// ---------------------------------------------------------------------------
// Aiming the view
// ---------------------------------------------------------------------------

/** While a drag is in hand: where it started, and the view it started from. */
let drag = $state.raw<{ x: number; y: number; az0: number; alt0: number } | null>(null)
/** Whether this drag moved at all: a press that did not is a click on what is under it. */
let moved = false
/** The view while it is being dragged, which pane state learns about when the hand lets go. */
let aimed = $state.raw<{ az0: number; alt0: number } | null>(null)
let fovNow = $state.raw<number | null>(null)
let settle: ReturnType<typeof setTimeout> | null = null

const aim = (nextAz: number, nextAlt: number): void => {
  const az = ((nextAz % 360) + 360) % 360
  const alt = Math.min(89, Math.max(-89, nextAlt))
  aimed = { az0: az, alt0: alt }
  later(() => {
    setState({ az0: az, alt0: alt })
    aimed = null
  })
}

const zoom = (by: number): void => {
  const next = Math.min(FOV_MAX, Math.max(FOV_MIN, (fovNow ?? fov) + by))
  fovNow = next
  later(() => {
    setState({ fov: next })
    fovNow = null
  })
}

/**
 * Pane state is written when the hand stops, not while it moves: every patch clones the
 * layout tree, and a drag or a wheel sends dozens of events a second (docs/sky.md 5.4).
 */
function later(write: () => void): void {
  if (settle !== null) clearTimeout(settle)
  settle = setTimeout(() => {
    settle = null
    write()
  }, 180)
}

function onPointerDown(event: PointerEvent): void {
  if (mode !== 'view' || event.button !== 0) return
  const point = at(event)
  if (point === null) return
  moved = false
  drag = { ...point, az0, alt0 }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function dragView(point: { x: number; y: number }): void {
  const held = drag
  if (held === null || size === null) return
  if (Math.hypot(point.x - held.x, point.y - held.y) > 2) moved = true
  const view: SkyView = {
    mode,
    width: size.width,
    height: size.height,
    az0: held.az0,
    alt0: held.alt0,
    fov: fovNow ?? fov,
  }
  // The sky stays under the finger: the two points are turned back into directions and the
  // difference taken (projection.ts).
  const next = dragTo(view, { x: held.x, y: held.y }, point)
  nextFrame(() => {
    aimed = next
  })
}

function endDrag(): void {
  if (drag === null) return
  drag = null
  const next = aimed
  if (next !== null && moved) setState({ az0: next.az0, alt0: next.alt0 })
  if (!moved) aimed = null
}

function onWheel(event: WheelEvent): void {
  if (mode !== 'view') return
  event.preventDefault()
  zoom(event.deltaY > 0 ? 6 : -6)
}

/**
 * The card's own numbers, worked out once when the selection or the minute changes - never
 * in a frame. The altitude curve walks a day of the ephemeris, which is the most expensive
 * thing this pane does and is why it waits for a pick.
 */
$effect(() => {
  const picked = shown
  const other = second
  void minute
  void fixed
  void place
  const frame = lastFrame
  const library = eph
  const loaded = data
  if (picked === null || frame === null || library === null || loaded === null) {
    card = null
    secondCard = null
    curve = null
    return
  }
  untrack(() => {
    card = cardFor(picked, frame, library, loaded, observer.timeZone)
    secondCard = other === null ? null : cardFor(other, frame, library, loaded, observer.timeZone)
    curve = card === null ? null : sampleDay(frame, library, card.track, place)
  })
})

/** The curve into its own small canvas, in the theme's own colours. */
$effect(() => {
  const el = curveCanvas
  const samples = curve
  void appearance.revision
  if (el === null || samples === null || palette === null) return
  const ink = palette
  untrack(() =>
    drawAltitudeCurve(
      el,
      samples,
      {
        ground: ink.light ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.04)',
        twilight: ink.light ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.07)',
        night: ink.light ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.14)',
        line: ink.accent,
        rule: ink.muted,
        now: ink.text,
      },
      fixed ?? minute,
      size?.ratio ?? 1,
    ),
  )
})

/** The angle between the two chosen things, when there are two. */
const between = $derived(
  card !== null && secondCard !== null ? apart(card.altAz, secondCard.altAz) : null,
)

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

  <!-- The chart takes the pointer and the keyboard: Escape is its own only while something
       is chosen (lib/escape-owner.ts). -->
  <div class="chart" data-owns-escape={pinned !== null || second !== null ? '' : undefined}>
    <canvas
      bind:this={canvas}
      data-testid="sky-canvas"
      data-press="off"
      tabindex="0"
      aria-label="Star chart of the sky over {observer.name}"
      onkeydown={onKey}
      onpointermove={onPointerMove}
      onpointerdown={onPointerDown}
      onpointerup={endDrag}
      onpointerleave={onPointerLeave}
      onclick={onClick}
      onwheel={onWheel}
      class:grabbing={drag !== null}
    ></canvas>
    {#if card !== null && pointer !== null && size !== null}
      <HoverCard
        anchor={{
          x: pointer.x + POINTER_OFFSET,
          top: pointer.y - POINTER_OFFSET,
          bottom: pointer.y + POINTER_OFFSET,
        }}
        bounds={size}
        testid="sky-card"
        data-pinned={pinned !== null ? '' : undefined}
      >
        <p class="card-title">{card.title}</p>
        {#if card.subtitle !== ''}<p class="card-sub">{card.subtitle}</p>{/if}
        {#if between !== null && secondCard !== null}
          <p class="card-apart">{between.toFixed(2)}° from {secondCard.title}</p>
        {/if}
        {#each card.rows as row (row.label)}
          <p class="card-row"><span>{row.label}</span>{row.value}</p>
        {/each}
        <!-- Whether it can be observed is one question - is it high while it is dark? -
             and this is that question drawn (docs/sky.md section 8). -->
        <canvas class="curve" bind:this={curveCanvas} data-testid="sky-curve"></canvas>
      </HoverCard>
    {/if}
    {#if failed !== ''}
      <p class="fault">The sky could not be read: {failed}</p>
    {:else if data === null}
      <p class="loading">READING THE CATALOGUE…</p>
    {:else if sunAlt > -0.5}
      <span class="badge">DAYLIGHT</span>
    {:else if sunAlt > -18}
      <span class="badge">TWILIGHT</span>
    {/if}
    {#if !refract}
      <span class="badge no-refraction" data-testid="sky-no-refraction">NO REFRACTION</span>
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

canvas:focus-visible {
  outline: 1px solid var(--accent);
  outline-offset: -1px;
}

canvas.grabbing {
  cursor: grabbing;
}

.card-title {
  margin: 0;
  font-family: var(--font-display);
  letter-spacing: 0.04em;
}

.card-sub,
.card-apart {
  margin: 0 0 0.2rem;
  color: var(--text-muted);
  font-size: var(--step--2);
}

.card-apart {
  color: var(--accent);
}

.card-row {
  display: flex;
  gap: 0.5rem;
  margin: 0;
  white-space: nowrap;
}

.card-row span {
  min-width: 5.5rem;
  color: var(--text-muted);
}

.curve {
  width: 11rem;
  height: 2.75rem;
  margin-top: 0.3rem;
  border: 1px solid var(--panel-rule);
}

.no-refraction {
  top: auto;
  bottom: 0.4rem;
  right: 0.5rem;
  color: var(--warn);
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
