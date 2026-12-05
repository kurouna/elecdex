<script lang="ts">
import type { AiAskResult } from '@shared/ai'
import cities from '@shared/geo/cities.json'
import {
  type AskPlan,
  askReading,
  clampQuery,
  DEFAULT_QUERY,
  type Query,
  readAskReply,
} from '@shared/sky/ask'
import type { CityRow } from '@shared/weather-places'
import { untrack } from 'svelte'
import { afterBlink } from '../../lib/blink.ts'
import { type CanvasSize, observeCanvas } from '../../lib/canvas.ts'
import { nextFrame, onBoundary, onFrame } from '../../lib/frame-loop.ts'
import { HoverRest, POINTER_OFFSET } from '../../lib/hover-card.ts'
import { composing } from '../../lib/ime.ts'
import { keepTyped, recallTyped } from '../../lib/pane-memory.ts'
import { appearance } from '../../stores/appearance.svelte.ts'
import { widgetState } from '../../stores/widget-state.svelte.ts'
import { seen } from '../../stores/window-state.svelte.ts'
import HoverCard from '../common/HoverCard.svelte'
import { clockFace, defaultObserver, type Observer, readObserver } from '../common/observer.ts'
import SettingsButton from '../common/SettingsButton.svelte'
import type { WidgetProps } from '../registry.ts'
import AskBar from './AskBar.svelte'
import { type CurveSample, curveKey, drawAltitudeCurve, sampleDay } from './altitude-curve.ts'
import { type SkyData, skyData } from './assets.ts'
import { minutesToRise } from './astro.ts'
import type { BodyOnChart } from './bodies.ts'
import { apart, type CardContent, cardFor } from './card.ts'
import { starVectors } from './catalogue.ts'
import { credit, drawSky, type Shown } from './draw.ts'
import { type BodyName, type Ephemeris, ephemeris, PLANETS, type Place } from './ephemeris.ts'
import { makeFrame } from './frame.ts'
import type { GridKind } from './grids.ts'
import { eclipses, localDay, moonName, type PanelFacts, panelFacts } from './night.ts'
import {
  NV_INTERCEPT_LIGHT,
  NV_MATRIX_DARK,
  NV_MATRIX_LIGHT,
  NV_SLOPE_DARK,
  NV_SLOPE_LIGHT,
} from './night-vision.ts'
import ObserverPicker from './ObserverPicker.svelte'
import { type Palette, readPalette } from './palette.ts'
import { momentIn, numberIn } from './pane-state.ts'
import { type Picked, pickAt, type SkyReading, samePick, skyReading } from './pick.ts'
import {
  type AskAnswer,
  type Candidate,
  type FoundObject,
  findBody,
  findObject,
  planTargets,
} from './plan.ts'
import { dragTo, FOV_MAX, FOV_MIN, project, type SkyView, zoomAt } from './projection.ts'
import SidePanel from './SidePanel.svelte'
import SkySettings from './SkySettings.svelte'
import { StarSprites } from './sprites.ts'
import TimeStrip from './TimeStrip.svelte'
import { clockOrDate } from './time.ts'
import { type PlanetTrack, planetTrack } from './track.ts'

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
const limit = $derived(numberIn(paneState?.limit, 3.5, 6.5, 6.5))
const grid = $derived<GridKind>(
  paneState?.grid === 'equatorial' || paneState?.grid === 'off' ? paneState.grid : 'horizon',
)
const fov = $derived(numberIn(paneState?.fov, FOV_MIN, FOV_MAX, 60))
const az0 = $derived(numberIn(paneState?.az0, 0, 360, 180))
const alt0 = $derived(numberIn(paneState?.alt0, -89, 89, 35))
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
 * The whole pane in shades of red, for a chart read in the dark (section 5.8).
 *
 * NOT pane state, by the design's own decision (section 10): it is switched on and off in the
 * field, and a pane that opened red the next morning - or a saved layout that carried the red
 * with it - would be a surprise. It lives in the module's memory by pane id, as the time
 * offset does, so moving the pane does not put the lights back on (section 17.21).
 */
let nightVision = $state(untrack(() => recallTyped(paneId, 'night')) === 'on')
$effect(() => keepTyped(paneId, 'night', nightVision ? 'on' : ''))
/**
 * The filter is the pane's own: two SKY panes on one page must not share an id. The pane id
 * comes from layout.json and may be any string, so it is reduced to letters and digits here:
 * an element whose `filter: url(#…)` does not parse is not drawn at all.
 */
const nvId = $derived(`sky-nv-${paneId.replace(/[^a-zA-Z0-9_-]/g, '')}-${paneId.length}`)
/**
 * A moment to draw instead of now. The pane never writes it - moving the time is the
 * offset below, which is not kept on disk - but the key is settled (docs/sky.md section 7)
 * so a layout saved by a later version still opens, and a layout or a test can set it to
 * put the pane on a known sky.
 */
const fixed = $derived(momentIn(paneState?.at))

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
 * Minutes away from now. Kept by pane id rather than in pane state: a moved pane remounts
 * and must not jump back to now, but a pane opened tomorrow should show tomorrow's sky
 * (the user's decision, docs/sky.md section 7).
 */
let offset = $state(Number(untrack(() => recallTyped(paneId, 'offset'))) || 0)
$effect(() => keepTyped(paneId, 'offset', offset === 0 ? '' : String(offset)))

/** 0 stopped, then x60, x600, a day a second (docs/sky.md section 7.2). */
let speed = $state(0)
const RATES = [0, 60, 600, 86_400]

/**
 * While time is running the chart is on the shared ten-frames-a-second loop, and only
 * then: stopped, it goes back to the minute boundary like any other pane.
 */
$effect(() => {
  if (!visible || speed === 0) return
  let last = performance.now()
  return onFrame((now) => {
    const rate = RATES[speed] ?? 0
    offset += ((now - last) / 60_000) * rate
    last = now
  })
})

/**
 * While the magnitude slider is held, the limit lives here and the pane state is left alone:
 * every patch clones the layout tree, and a slider sends sixty of them a second. The state
 * is written when the slider is let go.
 */
let dragging = $state<number | null>(null)
/** Counts the slider's events, so a frame-deferred one that is overtaken is dropped. */
let dragSeq = 0

let palette = $state.raw<Palette | null>(null)
/** The matrix night vision puts the pane through, and the curve before it (night-vision.ts). */
const nvLight = $derived(palette?.light === true)
const nvMatrix = $derived(nvLight ? NV_MATRIX_LIGHT : NV_MATRIX_DARK)
const nvSlope = $derived(nvLight ? NV_SLOPE_LIGHT : NV_SLOPE_DARK)
const nvIntercept = $derived(nvLight ? NV_INTERCEPT_LIGHT : 0)
/** The frame the chart was last drawn for: the picking, the card and the strip ask it. */
let lastFrame = $state.raw<ReturnType<typeof makeFrame> | null>(null)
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
      // A retry that worked takes the fault away with it: it used to sit over a drawn chart.
      failed = ''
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

/** What the pane leaves behind when it goes: its timers, and a pending write. */
$effect(() => () => {
  rest.dispose()
  if (settle !== null) clearTimeout(settle)
  stopEclipseSearch()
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

/** The moment the chart is drawn for: now, moved by the offset, or a fixed one for a test. */
const moment = (): number => (fixed ?? minute) + offset * 60_000
const headerTime = $derived(
  clockFace(new Date((fixed ?? minute) + offset * 60_000), observer.timeZone),
)

$effect(() => {
  // Everything the drawing depends on, named so Svelte knows to run it again. The catalogue
  // and the ephemeris are in the list because the first frame is the one that arrives with
  // them: without them here, the pane waits a minute for the next boundary and looks broken.
  void data
  void eph
  void minute
  void fixed
  void offset
  void appearance.revision
  void size
  void show
  void limit
  void dragging
  void card
  void secondCard
  void track
  void drag
  void wheeling
  void mode
  void fov
  void fovNow
  void az0
  void alt0
  void aimed
  void place
  void refract
  // Night vision is in the list because the palette is keyed on it: the quiet text is held
  // nearer the bright text while the filter is on, so the canvas has to be drawn again as
  // the button is pressed, not at the next boundary a minute later (docs/sky.md 17.27).
  void nightVision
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
  const key = `${appearance.revision}|${s.width}x${s.height}|${nightVision ? 'nv' : ''}`
  if (palette === null || paletteFor !== key) {
    palette = readPalette(el)
    paletteFor = key
  }
  const at = new Date(moment())
  // The frame holds the Sun, the Moon and the planets, which cost about five milliseconds
  // of ephemeris between them. Only the moment and the place change them - not the way the
  // view is turned - so a drag or the magnitude slider reuses the one already built.
  const frameKey = `${at.getTime()}|${place.lat}|${place.lon}|${place.heightM}|${refract}`
  const frame =
    lastFrame !== null && frameFor === frameKey ? lastFrame : makeFrame(library, at, place, refract)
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
    chosen: [card, secondCard].filter((one) => one !== null).map((one) => one.altAz),
    track,
    limit: dragging ?? limit,
    ratio: s.ratio,
    // A rough pass while the slider is moving: fewer stars, no names, no Milky Way, so the
    // chart keeps up with the hand (docs/sky.md section 5.4).
    // A press alone is not a drag: until the pointer has moved, the chart keeps its names
    // and its Milky Way (section 17.21).
    rough: dragging !== null || (drag !== null && moved) || wheeling,
  }
  // How long the frame took, for the performance spec to read and for anyone looking at the
  // pane with the inspector open (docs/sky.md section 13). One pair of readings a frame.
  const started = performance.now()
  // The sources are drawn first, and the labels are told to keep off their corner: the
  // catalogue's licence asks for the credit to be visible.
  bodies = drawSky(ctx, scene)
  credit(ctx, scene)
  el.dataset.drawMs = (performance.now() - started).toFixed(1)
  // Whose path is on the chart, for the same reasons `drawMs` is here: a test and anyone
  // with the inspector open can see what the picture holds (docs/sky.md section 8).
  el.dataset.track = trackName
  // Kept only now that the drawing has got through: set before it, a throw would leave the
  // next frame reading a cache that was never filled.
  lastFrame = frame
  frameFor = frameKey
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
/** When the curve was sampled, and what for: it is not redrawn for every minute. */
let curveAt = 0
let curveFor = ''
/** What the curve was sampled for: the thing, the place and the air (altitude-curve.ts). */
const curveWants = (picked: Picked): string => curveKey(keyOf(picked), place, refract)
let curveCanvas = $state<HTMLCanvasElement | null>(null)
/** The chosen planet's three months against the stars (track.ts), and what it was made for. */
let track = $state.raw<PlanetTrack | null>(null)
let trackFor = ''
/** Whose path is on the chart, which the canvas carries as `data-track`. */
const trackName = $derived(track === null ? '' : track.name)

/** The planet a selection is, or null: the Sun and the Moon get no track (docs/sky.md 8). */
const trackable = (picked: Picked | null): BodyName | null =>
  picked !== null && picked.kind === 'body' && PLANETS.includes(picked.name as never)
    ? picked.name
    : null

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

/** The view as the chart is drawing it, which is ahead of pane state while a hand is on it. */
const liveView = (): SkyView | null =>
  size === null
    ? null
    : {
        mode,
        width: size.width,
        height: size.height,
        az0: aimed?.az0 ?? az0,
        alt0: aimed?.alt0 ?? alt0,
        fov: fovNow ?? fov,
      }

function pickFrom(point: { x: number; y: number }): Picked | null {
  const loaded = data
  const current = lastFrame
  const view = liveView()
  if (loaded === null || current === null || vectors === null || view === null) return null
  return pickAt(
    {
      view,
      frame: current,
      data: loaded,
      vectors,
      limit: dragging ?? limit,
      sunAltitude: sunAlt,
      dso: show.dso,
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
    // The view first, the reading after it: read before the drag, the strip showed the sky
    // that was under the hand one move ago - about two degrees behind at a sixty-degree
    // field (docs/sky.md section 17.29).
    dragView(point)
    readPointer(point)
    return
  }
  readPointer(point)
  const picked = pickFrom(point)
  if (picked === null) {
    rest.leave()
    return
  }
  // The pointer coming to rest opens the card; moving on from one open card to the next
  // opens that one at once (lib/hover-card.ts, as every other pane's cards work).
  rest.enter(keyOf(picked), () => {
    // Only when it is a different thing: `show` is called on every move once a card is open,
    // and a new object each time rebuilt the card and resampled a day of the ephemeris.
    if (!samePick(hovered, picked)) hovered = picked
  })
}

/** What the strip says the pointer is over: the direction, and the place on the sky. */
function readPointer(point: { x: number; y: number }): void {
  const view = liveView()
  const current = lastFrame
  if (view === null || current === null) return
  reading = skyReading(view, current, point.x, point.y)
}

function onPointerLeave(): void {
  pointer = null
  reading = null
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

/** The chart's keys. Escape is not among them: the pane takes it at its root (paneEscape). */
function onKey(event: KeyboardEvent): void {
  if (composing(event)) return
  // Escape is the pane's, at its root: it has to work with the keyboard anywhere in the
  // pane, not only on the canvas (settingsPanelEscape, section 17.21).
  if (event.key === 'Escape') return
  // A chord belongs to the workspace, not to the chart.
  if (event.ctrlKey || event.altKey || event.metaKey) return
  if (event.key === '/') {
    // The chart has the focus, so there is nothing being typed into to steal from.
    findBox?.focus()
    event.preventDefault()
    return
  }
  if (mode !== 'view') return
  const step = event.shiftKey ? 2 : 10
  // From the view as it is drawn: held down, a key that read pane state recomputed the same
  // target for 180 ms and the view moved one step however long it was held.
  const nowAz = aimed?.az0 ?? az0
  const nowAlt = aimed?.alt0 ?? alt0
  if (event.key === 'ArrowLeft') aim(nowAz - step, nowAlt)
  else if (event.key === 'ArrowRight') aim(nowAz + step, nowAlt)
  else if (event.key === 'ArrowUp') aim(nowAz, nowAlt + step)
  else if (event.key === 'ArrowDown') aim(nowAz, nowAlt - step)
  else if (event.key === '+' || event.key === '=') zoom(-1)
  else if (event.key === '-') zoom(1)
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
/** True while the wheel is turning: the rough pass, as a drag has. */
let wheeling = $state(false)
/** The view while it is being dragged, which pane state learns about when the hand lets go. */
let aimed = $state.raw<{ az0: number; alt0: number } | null>(null)
let fovNow = $state.raw<number | null>(null)
let settle: ReturnType<typeof setTimeout> | null = null

const aim = (nextAz: number, nextAlt: number): void => {
  aimed = {
    az0: ((nextAz % 360) + 360) % 360,
    alt0: Math.min(89, Math.max(-89, nextAlt)),
  }
  settleSoon()
}

/**
 * The field changes by a RATIO, never by a number of degrees: ten degrees is a fifteenth
 * of the widest view and three times the narrowest, so a fixed step crawls at one end and
 * jumps the whole field at the other. One notch of a wheel is a fifth either way.
 */
const ZOOM_STEP = 1.2

/** Zooms to `next`, keeping the sky under `at` where it is (null: about the middle). */
function zoomTo(next: number, at: { x: number; y: number } | null): void {
  const want = Math.min(FOV_MAX, Math.max(FOV_MIN, next))
  const view = liveView()
  if (want === (fovNow ?? fov)) return
  if (at !== null && view !== null && mode === 'view') aimed = zoomAt(view, want, at)
  fovNow = want
  settleSoon()
}

/** `steps` notches in (negative) or out (positive). */
const zoom = (steps: number, at: { x: number; y: number } | null = null): void => {
  zoomTo((fovNow ?? fov) * ZOOM_STEP ** steps, at)
}

/**
 * Pane state is written when the hand stops, not while it moves: every patch clones the
 * layout tree, and a wheel or a held key sends dozens of events a second (docs/sky.md 5.4).
 *
 * One pending write for the turn and the field together. Two timers sharing one handle lost
 * a wheel that was followed by an arrow key inside the same moment, and left the chart
 * drawing a view pane state had never heard of.
 */
function settleSoon(): void {
  if (settle !== null) clearTimeout(settle)
  settle = setTimeout(() => {
    settle = null
    const turn = aimed
    const field = fovNow
    const patch: Record<string, unknown> = {}
    if (turn !== null) {
      patch.az0 = turn.az0
      patch.alt0 = turn.alt0
    }
    if (field !== null) patch.fov = field
    if (Object.keys(patch).length > 0) setState(patch)
    aimed = null
    fovNow = null
    wheeling = false
  }, 180)
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return
  // Before the mode is looked at: left in ALL SKY, `moved` stayed true after one drag in
  // VIEW and every click afterwards was taken for the end of that drag.
  moved = false
  if (mode !== 'view') return
  const point = at(event)
  if (point === null) return
  drag = { ...point, az0: aimed?.az0 ?? az0, alt0: aimed?.alt0 ?? alt0 }
  // A card opened by resting here would hang on the pointer for the whole drag, which is
  // the one thing a held card is not allowed to do (section 17.26).
  rest.leave()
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
  // Set now, not in the frame callback: the release reads it, and the shared loop can be
  // as slow as five frames a second with another pane subscribed to it.
  aimed = dragTo(view, { x: held.x, y: held.y }, point)
}

function endDrag(): void {
  if (drag === null) return
  drag = null
  const next = aimed
  if (next !== null && moved) setState({ az0: next.az0, alt0: next.alt0 })
  // Always let go of the drag's own view: left set, the chart went on drawing it while the
  // picking and a remount used pane state, and the two disagreed.
  aimed = null
}

function onWheel(event: WheelEvent): void {
  if (mode !== 'view') return
  event.preventDefault()
  // By how far it was turned, not by a fixed step: a trackpad sends dozens of small events
  // and would otherwise run the whole field in one gesture. Lines and pages are the two
  // other ways a wheel measures itself. One notch of a mouse (100) is one step.
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1
  const steps = Math.max(-3, Math.min(3, (event.deltaY * unit) / 100))
  wheeling = true
  zoom(steps, at(event))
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
  void offset
  void place
  void refract
  const frame = lastFrame
  const library = eph
  const loaded = data
  const carried = vectors
  if (
    picked === null ||
    frame === null ||
    library === null ||
    loaded === null ||
    carried === null
  ) {
    card = null
    secondCard = null
    curve = null
    track = null
    trackFor = ''
    return
  }
  untrack(() => {
    card = cardFor(picked, frame, library, loaded, observer.timeZone, carried)
    secondCard =
      other === null ? null : cardFor(other, frame, library, loaded, observer.timeZone, carried)
    // The curve is a day of the ephemeris (4 to 9 ms). Its window shifts by a hundredth of
    // itself in fifteen minutes, so it is drawn again when the moment has really moved -
    // not ten times a second while time is running.
    const moved = curve === null || Math.abs(moment() - curveAt) > 15 * 60_000
    const key = curveWants(picked)
    if (card !== null && (moved || curveFor !== key)) {
      curve = sampleDay(frame, library, card.track, place)
      curveAt = moment()
      curveFor = key
    } else if (card === null) {
      curve = null
    }
    keepTrack(picked, library)
  })
})

/**
 * A planet's path against the stars: three months of ephemeris at three-day steps, so it is
 * worked out for the planet and the observer's day and never in a frame (docs/sky.md 8).
 */
function keepTrack(picked: Picked, library: Ephemeris): void {
  const planet = trackable(picked)
  if (planet === null) {
    track = null
    trackFor = ''
    return
  }
  const day = localDay(new Date(moment()), observer.timeZone)
  // The zone is in it because the dates on the marks are written in it (track.ts).
  const wants = `${planet}|${day}|${observer.timeZone}|${place.lat}|${place.lon}|${place.heightM}`
  if (trackFor === wants) return
  trackFor = wants
  track = planetTrack(library, planet, new Date(moment()), place, observer.timeZone)
}

/**
 * The moment the curve's "now" line is drawn for, to five minutes.
 *
 * The curve is 11 rem wide and holds a whole day, so one of its pixels is about eight
 * minutes: rounding keeps the line exactly where it belongs and keeps the canvas from being
 * redrawn ten times a second while time is running, which reading the clock itself would
 * (the effect would then follow `offset`, which the frame loop writes - section 17.23).
 */
const CURVE_STEP = 5 * 60_000
const curveNow = $derived(
  Math.round(((fixed ?? minute) + offset * 60_000) / CURVE_STEP) * CURVE_STEP,
)

/** The curve into its own small canvas, in the theme's own colours. */
$effect(() => {
  const el = curveCanvas
  const samples = curve
  void appearance.revision
  // The clock is read HERE, not inside the untracked draw: the curve itself is resampled
  // only every quarter of an hour, and with the moment hidden from Svelte the "now" mark on
  // it stood still through a quarter of an hour of the slider and through a whole
  // time-lapse, while the chart beside it moved (docs/sky.md section 17.23).
  const now = curveNow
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
      now,
      size?.ratio ?? 1,
    ),
  )
})

/** The angle between the two chosen things, when there are two. */
const between = $derived(
  card !== null && secondCard !== null ? apart(card.at, secondCard.at) : null,
)

/**
 * Where a held card waits when the thing it is about is not on the chart at all - turned
 * away from in VIEW, or under the horizon: the chart's own corner. Anywhere that follows
 * the pointer is a card that will not go away (docs/sky.md section 17.26).
 */
const PARKED = { x: 0, y: 0 }

/** Where the card hangs: the pointer while it is hovering, the thing itself once it is held. */
const anchor = $derived.by(() => {
  const held = pinned
  const view = liveView()
  if (held === null || card === null || view === null) return pointer
  const place = project(view, card.altAz.alt, card.altAz.az)
  return place === null ? PARKED : { x: place.x, y: place.y }
})

/** Whether the held thing is off the chart, which the card says rather than leave it a puzzle. */
const offChart = $derived(anchor === PARKED)

// ---------------------------------------------------------------------------
// Where in time, and what the side panel says
// ---------------------------------------------------------------------------

let facts = $state.raw<PanelFacts | null>(null)
/** The local day the panel was worked out for: what the eclipse lookup keys on. */
let factsDay = $state('')
let choosing = $state(false)
/** The sliders panel: REFRACTION and what the pane can and cannot promise (section 10.2). */
let settingsOpen = $state(false)
/** Whether the time strip's date box is open: its Escape is its own, not the pane's. */
let boxOpen = $state(false)
let reading = $state.raw<SkyReading | null>(null)

/**
 * The side panel's figures: a dozen searches through the ephemeris, so they are worked out
 * once for the observer's own day and kept until the day or the place changes - never once
 * a minute (docs/sky.md section 13).
 */
let factsFor = ''
/**
 * What the panel's figures depend on. REFRACTION is in it because it moves rise, set and
 * transit, and the height because it moves rise and set by a minute a kilometre - and the
 * eclipse search keys on the SAME string, because it writes into these figures and a
 * rebuild it did not notice wiped its two lines for good (docs/sky.md section 17.21).
 */
const factsKey = (day: string): string =>
  `${day}|${place.lat}|${place.lon}|${place.heightM}|${observer.timeZone}|${refract}`
$effect(() => {
  const library = eph
  void minute
  void fixed
  void offset
  void refract
  if (!visible || library === null) return
  const day = localDay(new Date(moment()), observer.timeZone)
  const key = factsKey(day)
  untrack(() => {
    if (factsFor !== key || facts === null) {
      factsFor = key
      facts = panelFacts(library, new Date(moment()), place, observer.timeZone, refract)
      factsDay = day
      // These figures carry no eclipses: whatever the search found is gone with them, so
      // it is due again even for a key it has already answered (section 17.22).
      eclipsesFor = ''
      return
    }
    // The hour has moved but the day has not: only the figures that follow the minute.
    // The Moon's among them - half a day on the slider is half a day of age and five
    // points of lit fraction, and the little disc is drawn from them.
    const lit = library.illumination('Moon', new Date(moment()))
    const phaseAngle = library.moonPhaseAngle(new Date(moment()))
    const age = (moment() - library.lastNewMoon(new Date(moment())).getTime()) / 86_400_000
    facts = {
      ...facts,
      sun: { ...facts.sun, alt: library.place('Sun', new Date(moment()), place, refract).alt },
      moon: {
        ...facts.moon,
        alt: library.place('Moon', new Date(moment()), place, refract).alt,
        lit: lit.fraction,
        age,
        phaseAngle,
        called: moonName(phaseAngle, age),
      },
      planets: facts.planets.map((planet) => {
        const where = library.place(planet.name as BodyName, new Date(moment()), place, refract)
        return { ...planet, alt: where.alt, az: where.az }
      }),
    }
  })
})

/**
 * The eclipses, after the first frame is up: finding one that reaches this place means
 * walking the whole Earth's track, and it is the slowest thing the pane asks for.
 */
let eclipsesFor = ''
/** The key a search is waiting on, and its timer: both plain, so reading them is not a dependency. */
let eclipsePending = ''
let eclipseTimer: ReturnType<typeof setTimeout> | null = null
$effect(() => {
  const library = eph
  const day = factsDay
  if (!visible || library === null || day === '') {
    // Nothing is searched for behind a tab or in a minimised window: a search waiting on
    // its 400 ms when the pane goes out of sight is dropped (CLAUDE.md's `seen` rule).
    if (!visible) stopEclipseSearch()
    return
  }
  // The SAME key as the panel's figures: `panelFacts` rebuilds with both eclipses null,
  // so any rebuild this key did not notice - REFRACTION, the observer's height - wiped the
  // two lines and the early return kept them away (section 17.21).
  const key = factsKey(day)
  // Never keyed on `facts`, which this writes into. And a re-run does not throw the
  // waiting search away: `place` is a fresh object on every pane-state patch (a toggle, a
  // view turned), so clearing the timer and then taking the early return lost the search
  // for good, ten times a second while time was running (section 17.21). The key is
  // marked done only once the search has landed, so a cancelled one is tried again.
  if (eclipsesFor === key || eclipsePending === key) return
  stopEclipseSearch()
  eclipsePending = key
  eclipseTimer = setTimeout(() => {
    eclipseTimer = null
    eclipsePending = ''
    const found = eclipses(library, new Date(moment()), place)
    eclipsesFor = key
    untrack(() => {
      facts =
        facts === null ? null : { ...facts, lunarEclipse: found.lunar, solarEclipse: found.solar }
    })
  }, 400)
})

function stopEclipseSearch(): void {
  if (eclipseTimer !== null) clearTimeout(eclipseTimer)
  eclipseTimer = null
  eclipsePending = ''
}

/** Read by the badge: daylight and twilight are worth saying, since the chart still draws. */
let sunAlt = $state(-90)

/**
 * Too narrow for the side panel beside the chart: it goes under it instead (section 2.2).
 *
 * Measured on the PANE, not on the canvas. Taking it from the canvas made the two states
 * imply each other for any pane between about 630 and 890 px - with the panel beside it the
 * canvas is narrow, and the moment the panel moves under it the canvas is wide again - and
 * the class would flip on every delivery of the observer, redrawing at frame rate for ever.
 */
let paneWidth = $state(0)
const narrow = $derived(paneWidth > 0 && paneWidth < 620)
/** Beside the chart still, but in a narrower column and with two buttons put away. */
const medium = $derived(paneWidth >= 620 && paneWidth < 880)
const room = $derived<'wide' | 'medium' | 'band'>(narrow ? 'band' : medium ? 'medium' : 'wide')

/** Watches the pane itself, reading the size from the entry (panes-layout.md). */
function watchPane(el: HTMLElement): () => void {
  const observer = new ResizeObserver((entries) => {
    const box = entries.at(-1)?.contentBoxSize?.[0]
    paneWidth = box?.inlineSize ?? entries.at(-1)?.contentRect.width ?? el.clientWidth
  })
  observer.observe(el)
  return () => observer.disconnect()
}

/**
 * Pressing a planet in the panel: it is chosen, and in VIEW the chart turns to it. Mercury
 * low in the dusk and Neptune at magnitude 7.8 are not findable by hand (docs/sky.md 17.5).
 */
let findBox = $state<HTMLInputElement | null>(null)
let finding = $state(untrack(() => recallTyped(paneId, 'find')))
let findMiss = $state(false)
$effect(() => keepTyped(paneId, 'find', finding))

/**
 * FIND: a proper name, a designation, a Messier or NGC number, a Hipparcos number. Low in
 * the dusk, Mercury is not findable by hand, and nor is M13 among nine thousand points
 * (docs/sky.md section 6).
 */
function runFind(el?: HTMLElement | null): void {
  const loaded = data
  const frame = lastFrame
  if (loaded === null || frame === null) return
  // A body by name before the catalogue: "mars" matches the star Marsic by its first four
  // letters, and "sun" the Sunflower Galaxy (docs/sky.md section 17.18).
  const body = findBody(finding)
  const found = body === null ? findObject(loaded, finding) : null
  if (body === null && found === null) {
    findMiss = true
    findSaid = ''
    return
  }
  findMiss = false
  // A choice that changes what is shown blinks three beats first, as the launcher's tiles
  // and the observatory rows do (docs/sky.md section 5.7).
  afterBlink(el ?? null, () => {
    findSaid = body === null ? applyFind(found as FoundObject) : goTo(loaded, body).said
  })
}

/** What FIND said it did: a chart that looks the same is no answer at all. */
let findSaid = $state('')

function applyFind(found: FoundObject): string {
  const loaded = data
  // Built for the moment now shown, not the one last drawn: ASK moves the time and then
  // looks the object up, and the frame before the jump would aim at where it used to be.
  const frame = frameNow()
  if (loaded === null || frame === null) return ''
  pinned =
    found.kind === 'star'
      ? { kind: 'star', index: found.index }
      : { kind: 'dso', index: found.index }
  second = null
  // Turn the view to it, and say where it is when it is under the horizon rather than
  // leaving the chart looking the same.
  const where =
    found.kind === 'star'
      ? frame.fromVector([
          vectors?.[found.index * 3] ?? 0,
          vectors?.[found.index * 3 + 1] ?? 0,
          vectors?.[found.index * 3 + 2] ?? 0,
        ])
      : frame.fromJ2000(loaded.dsos[found.index]?.ra ?? 0, loaded.dsos[found.index]?.dec ?? 0)
  if (mode === 'view') aim(where.az, Math.max(-20, Math.min(85, where.alt)))
  // Under the horizon it cannot be drawn, so the caller says where it is - and when it
  // comes up, which is what section 6 promises and what the observer actually wants.
  if (where.alt > 0) return `${found.name} · ${where.alt.toFixed(0)}° up`
  // From the catalogue through the frame, NOT back from the altitude on the chart: below
  // the horizon the refraction is not zero - it is continued, about 0.74° - so inverting
  // the drawn altitude puts the object too far north and the pane promised a rise for a
  // star that never rises from here (docs/sky.md section 17.21).
  const j2000 =
    found.kind === 'star'
      ? {
          ra: ((loaded.stars.ra[found.index] ?? 0) * 180) / Math.PI,
          dec: ((loaded.stars.dec[found.index] ?? 0) * 180) / Math.PI,
        }
      : { ra: loaded.dsos[found.index]?.ra ?? 0, dec: loaded.dsos[found.index]?.dec ?? 0 }
  const eq = frame.ofDate(j2000.ra, j2000.dec)
  const wait = minutesToRise(eq.ra, eq.dec, frame.lst, place.lat)
  if (wait === null) return `${found.name} · never rises here`
  return `${found.name} · rises ${askClock(new Date(moment() + wait * 60_000))}`
}

function goToBody(name: BodyName): void {
  pinned = { kind: 'body', name }
  second = null
  const frame = frameNow()
  if (frame === null || mode !== 'view') return
  const where = frame.body(name)
  aim(where.az, Math.max(-20, Math.min(85, where.alt)))
}

// ---------------------------------------------------------------------------
// ASK: words and fields, one search
// ---------------------------------------------------------------------------

const aiProviders = $derived(appearance.settings.ai.providers)
/** ASK's provider: the pane's while the settings list it, else the first configured one. */
const askProvider = $derived(
  aiProviders.find((p) => p.id === paneState?.askProvider) ?? aiProviders[0] ?? null,
)
/** Its model: the pane's choice for that provider, else the one the settings chose for it. */
const askModel = $derived(
  askProvider === null
    ? ''
    : (askModelOf(paneState?.askModels, askProvider.id) ?? askProvider.model),
)

/** The model chosen for each provider, as the pane kept it. */
function askModels(raw: unknown): Record<string, string> {
  if (raw === null || typeof raw !== 'object') return {}
  const kept: Record<string, string> = {}
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string' && value !== '' && id.length <= 64) kept[id] = value.slice(0, 200)
  }
  return kept
}

/** A model chosen for ASK: kept per provider, so changing provider does not lose the other. */
function chooseAskModel(next: string): void {
  if (askProvider === null) return
  setState({ askModels: { ...askModels(paneState?.askModels), [askProvider.id]: next } })
}

function askModelOf(raw: unknown, id: string): string | undefined {
  return askModels(raw)[id]
}

/**
 * The search, and the words that fill it in. Both live in the module's memory by pane id
 * rather than on disk, as the time offset and FIND do (docs/sky.md section 7): a pane moved
 * or split keeps the question it was asking, and a pane opened tomorrow starts clean. The
 * provider and the model are pane state, since they are a setting rather than a question.
 */
let query = $state<Query>(untrack(() => recallQuery(paneId)))
$effect(() => keepTyped(paneId, 'ask', JSON.stringify(query)))
let words = $state(untrack(() => recallTyped(paneId, 'words')))
$effect(() => keepTyped(paneId, 'words', words))
let asking = $state(false)
let answer = $state.raw<AskAnswer | null>(null)
/** Counts the sends, so a slow answer to an abandoned question is dropped. */
let askSerial = 0

/**
 * A pane that goes while a question is out there drops the answer: moving a pane remounts
 * the widget (panes-layout.md), and the old instance's answer would otherwise still turn
 * the chart and patch the pane state the new one is drawing from.
 */
$effect(() => () => {
  askSerial++
})

/**
 * An answer belongs to the night and the place it was worked out for. Change either and it
 * is cleared rather than left sitting there reading as though it were about this sky.
 */
let answerFor = ''
$effect(() => {
  const key = `${observer.name}|${place.lat}|${place.lon}`
  if (answerFor === key) return
  answerFor = key
  untrack(() => {
    answer = null
  })
})

function recallQuery(id: string): Query {
  try {
    const kept = recallTyped(id, 'ask')
    return kept === '' ? { ...DEFAULT_QUERY } : clampQuery(JSON.parse(kept) as Partial<Query>)
  } catch {
    return { ...DEFAULT_QUERY }
  }
}

/**
 * The frame for the moment the chart is showing, built when the chart has not drawn it yet.
 *
 * Everything that points at something - FIND, a planet in the panel, a row of an answer -
 * goes through this rather than reading the last frame drawn: after the time has been moved
 * the last frame is the one before the jump, and aiming from it points at where the thing
 * used to be (docs/sky.md section 17.17).
 */
function frameNow(): ReturnType<typeof makeFrame> | null {
  const library = eph
  if (library === null) return null
  const at = new Date(moment())
  const key = `${at.getTime()}|${place.lat}|${place.lon}|${place.heightM}|${refract}`
  return lastFrame !== null && frameFor === key ? lastFrame : makeFrame(library, at, place, refract)
}

/** The clock, with the date when the moment is not the chart's own day (a polar night). */
const askClock = (at: Date): string => clockOrDate(at, observer.timeZone, new Date(moment()))

/**
 * One search, run here from the catalogue and the ephemeris - whether the fields were filled
 * in by hand or by a model reading a sentence. Nothing a model said reaches a number in the
 * answer (docs/sky.md section 10.5).
 */
function applyPlan(plan: AskPlan): void {
  const loaded = data
  const library = eph
  if (loaded === null || library === null) return
  // The chart moves first, and to a day counted from today rather than from wherever it is
  // now: asking for "in three days" twice used to land six days out while both readings
  // said +3 d (docs/sky.md section 17.18).
  if (plan.days !== 0) {
    speed = 0
    offset = plan.days * 1440
  }
  // The Sun, the Moon and the planets are looked for before the catalogue: "mars" matches
  // the star Marsic among nine thousand names, and "jupiter" matches nothing at all.
  const { said, name } = plan.find === '' ? { said: '', name: '' } : goTo(loaded, plan.find)
  const { window, found } = planTargets(library, loaded, new Date(moment()), place, plan.query, {
    refract,
  })
  answer = {
    reading: askReading(plan, name),
    ignored: plan.ignored,
    rows: found,
    window:
      window.kind === 'none'
        ? ''
        : `${observer.name} · ${window.kind === 'nautical' ? 'nautical' : 'dark'} ${askClock(window.from)}–${askClock(window.to)}`,
    note:
      window.kind === 'none'
        ? 'the sky does not get dark that night'
        : found.length === 0
          ? 'nothing in the catalogue meets those conditions that night'
          : '',
    said,
  }
}

/** Points the chart at something named in words; what was done, and the name it was done to. */
function goTo(loaded: SkyData, wanted: string): { said: string; name: string } {
  const body = findBody(wanted)
  // What is not on the chart cannot be found on it either: DEEP SKY off means the marks
  // are not drawn, and pinning one aimed the view at nothing (section 17.21).
  if (body !== null) {
    goToBody(body)
    const where = frameNow()?.body(body)
    if (where === undefined) return { said: body, name: body }
    if (where.alt > 0) return { said: `${body} · ${where.alt.toFixed(0)}° up`, name: body }
    // The ephemeris's own search for a body, as the panel's RISE line uses (section 17.21).
    const rises = eph?.riseSet(body, new Date(moment()), place, 'rise', refract) ?? null
    return {
      said: rises === null ? `${body} · does not rise today` : `${body} · rises ${askClock(rises)}`,
      name: body,
    }
  }
  const found = findObject(loaded, wanted)
  if (found === null) return { said: `${wanted}: not in the catalogue`, name: '' }
  return { said: applyFind(found), name: found.name }
}

/** RUN: the fields as they stand, with no model in it and no sentence behind them. */
function runFields(el: HTMLElement | null): void {
  // No `ignored`: what an earlier sentence asked for and could not be expressed is about
  // that sentence, and this search is the fields' own (docs/sky.md section 17.18).
  afterBlink(el, () => applyPlan({ query, find: '', days: 0, ignored: [] }))
}

/**
 * SEND: the sentence to the provider, the reply read as data, and the search run here.
 *
 * What goes out is the words, the place's name and the moment - never the catalogue, never
 * the chart - and only when this button is pressed.
 */
async function sendWords(): Promise<void> {
  const provider = askProvider
  const asked = words.trim()
  if (provider === null || asked === '' || asking) return
  asking = true
  const serial = ++askSerial
  let result: AiAskResult
  try {
    result = await window.elecdex.ai.askSky({
      providerId: provider.id,
      model: askModel,
      question: asked,
      place: observer.name,
      when: whenWords(),
    })
  } catch (error) {
    result = { ok: false, problem: (error as Error).message }
  }
  // A question left behind (another send, or the pane gone): its answer is nobody's.
  if (serial !== askSerial) return
  asking = false
  const failed = (problem: string): void => {
    answer = {
      reading: 'COULD NOT BE READ',
      ignored: [],
      rows: [],
      window: '',
      note: problem,
      said: '',
    }
  }
  if (!result.ok) {
    failed(result.problem)
    return
  }
  const read = readAskReply(result.text)
  if (!read.ok) {
    failed(read.problem)
    return
  }
  // The fields show what the model made of the sentence, so the next RUN starts from it.
  query = read.plan.query
  applyPlan(read.plan)
}

/** The moment the chart is showing, in the observer's own clock: the model reads the words against it. */
function whenWords(): string {
  return new Date(moment()).toLocaleString('en-CA', {
    timeZone: observer.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
}

/**
 * A row of an answer: the chart goes to the moment that thing is highest, and then the thing
 * is looked up again at that moment. A planet's place in the row is the one number that does
 * not keep - it moves while the chart does - so it is asked for afresh rather than carried.
 */
function pickRow(row: Candidate, el: HTMLElement | null): void {
  afterBlink(el, () => {
    const loaded = data
    if (loaded === null) return
    speed = 0
    // Whole minutes: the strip prints the offset, and an unrounded one read `+177.37646666m`.
    offset = Math.round((row.best.getTime() - (fixed ?? minute)) / 60_000)
    // Said beside the row that was pressed, never in the toolbar's FIND box, which is
    // somebody else's question.
    const { said } = goTo(loaded, row.name)
    if (answer !== null) answer = { ...answer, said }
  })
}

/**
 * What Escape is the pane's own, said with the plain mark on the pane's root: anything the
 * pointer opened or chose here. The mark is read by the workspace only for a key pressed
 * INSIDE the pane (lib/escape-owner.ts), which is what it must be - `"anywhere"` would have
 * taken Escape from the whole page for as long as a star stayed pinned (section 17.22).
 */
const ownsEscape = $derived(settingsOpen || pinned !== null || second !== null)

/**
 * Escape, taken at the pane's root because the keyboard is wherever the last click left it:
 * a toolbar button, the FIND box, a row of the panel. A handler inside the settings panel
 * would never hear it (docs/sky.md 17.20, 17.21).
 *
 * The overlays that have an Escape of their own - the observer picker, the date box - get
 * it first: this runs in the capture phase, before theirs, so without that check closing
 * the picker dropped the chosen star instead (section 17.22).
 */
function paneEscape(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || composing(event)) return
  if (choosing || boxOpen) return
  if (settingsOpen) settingsOpen = false
  else if (pinned !== null || second !== null) {
    pinned = null
    second = null
  } else return
  event.stopPropagation()
  event.preventDefault()
}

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

<div
  class="sky"
  class:narrow
  class:medium
  class:night={nightVision}
  style={nightVision ? `filter: url(#${nvId})` : undefined}
  data-owns-escape={ownsEscape ? '' : undefined}
  onkeydowncapture={paneEscape}
  {@attach watchPane}
>
  <!-- NIGHT VISION: the whole pane through a luminance-to-red matrix, so a chart read in
       the field does not undo an hour of dark adaptation (docs/sky.md section 5.8). -->
  {#if nightVision}
    <svg class="nv" aria-hidden="true" focusable="false">
      <filter id={nvId} color-interpolation-filters="sRGB">
        <feColorMatrix type="matrix" values={nvMatrix} />
        <!-- And a straight line over what came out: on a dark theme a gain, which leaves
             the sky black; on a light one a steeper gain with the paper taken off, so the
             paper goes black rather than dark red (night-vision.ts). -->
        <feComponentTransfer>
          <feFuncR type="linear" slope={nvSlope} intercept={nvIntercept} />
          <feFuncG type="linear" slope={nvSlope} intercept={nvIntercept} />
          <feFuncB type="linear" slope={nvSlope} intercept={nvIntercept} />
        </feComponentTransfer>
      </filter>
    </svg>
  {/if}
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
    <!-- The two that go first when the pane narrows (section 2.2): both are layers people
         set once, unlike the lines and the names. -->
    <button
      type="button"
      class="roomy"
      class:on={show.ecl}
      onclick={() => setState({ ecl: !show.ecl })}
    >
      ECLIPTIC
    </button>
    <button
      type="button"
      class="roomy"
      class:on={show.dso}
      onclick={() => setState({ dso: !show.dso })}
    >
      DEEP SKY
    </button>
    <label class="find" data-owns-escape={finding !== '' ? '' : undefined}>
      <input
        type="text"
        placeholder="find"
        spellcheck="false"
        bind:this={findBox}
        bind:value={finding}
        class:miss={findMiss}
        data-testid="sky-find"
        oninput={() => {
          findMiss = false
          findSaid = ''
        }}
        onkeydown={(event) => {
          // While an IME is converting, Enter and Escape belong to the conversion.
          if (composing(event)) return
          if (event.key === 'Enter') runFind(event.currentTarget)
          if (event.key === 'Escape') {
            // Its own, while there is something in it to clear: otherwise the workspace's
            // Escape would also put a forward pane back, or close a popped-up SKY.
            if (finding === '') return
            finding = ''
            findSaid = ''
            findMiss = false
            event.stopPropagation()
            event.preventDefault()
          }
        }}
      />
      {#if findSaid !== ''}<span class="said" data-testid="sky-find-said">{findSaid}</span>{/if}
    </label>
    <button
      type="button"
      class="observer"
      class:on={choosing}
      data-testid="sky-observer"
      onclick={() => {
        choosing = !choosing
        if (choosing) settingsOpen = false
      }}>⌖ {observer.name.toUpperCase()}</button
    >
    <button
      type="button"
      class="nightvision"
      class:on={nightVision}
      aria-pressed={nightVision}
      title="night vision: the pane in shades of red"
      aria-label="night vision"
      data-testid="sky-night"
      onclick={() => (nightVision = !nightVision)}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M11.2 1.8a6.4 6.4 0 1 0 3 7.9 5 5 0 0 1-3-7.9Z"
          fill="currentColor"
          stroke="none"
        />
      </svg>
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
          // One draw a frame, not one an event: the shared loop coalesces them. Counted,
          // because the callback runs on the NEXT frame and `change` can land before it -
          // every time with the arrow keys - which left `dragging` set and the chart stuck
          // in its rough pass: no names, no Milky Way (section 17.21).
          const seq = ++dragSeq
          nextFrame(() => {
            if (seq === dragSeq) dragging = next
          })
        }}
        onchange={(event) => {
          dragSeq++
          dragging = null
          setState({ limit: Number(event.currentTarget.value) })
        }}
      />
      <span>{(dragging ?? limit).toFixed(1)}</span>
    </label>
    <!-- The shared sliders icon, in a slot of its own: it places itself in the corner of
         whatever is positioned around it, and here that is this one square of the bar. -->
    <span class="settings-slot">
      <SettingsButton
        open={settingsOpen}
        label="sky settings"
        testid="sky-settings-toggle"
        ontoggle={() => {
          settingsOpen = !settingsOpen
          // One at a time: both open in the same corner, over each other.
          if (settingsOpen) choosing = false
        }}
      />
    </span>
  </div>

  <!-- The chart takes the pointer and the keyboard: Escape is its own only while something
       is chosen (lib/escape-owner.ts). -->
  <div class="body">
    <div class="chart">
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
      onpointercancel={endDrag}
      onlostpointercapture={endDrag}
      onpointerleave={onPointerLeave}
      onclick={onClick}
      onwheel={onWheel}
      class:grabbing={drag !== null}
    ></canvas>
    <!-- A card that follows the pointer while it is only hovered, and that stays beside the
         thing itself once it is held: a held card that ran away with the mouse, and went out
         with it, was no use to anybody. -->
    {#if card !== null && anchor !== null && size !== null}
      <HoverCard
        anchor={{
          x: anchor.x + POINTER_OFFSET,
          top: anchor.y - POINTER_OFFSET,
          bottom: anchor.y + POINTER_OFFSET,
        }}
        bounds={size}
        testid="sky-card"
        data-pinned={pinned !== null ? '' : undefined}
      >
        <p class="card-title">{card.title}</p>
        {#if card.subtitle !== ''}<p class="card-sub">{card.subtitle}</p>{/if}
        {#if offChart}<p class="card-sub" data-testid="sky-card-off">not on the chart</p>{/if}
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
    {#if settingsOpen}
      <SkySettings
        {refract}
        onrefract={(on) => setState({ refract: on })}
        onclose={() => (settingsOpen = false)}
      />
    {/if}
    {#if choosing}
      <ObserverPicker
        {observer}
        onchoose={(next) => setState({ observer: next })}
        onclose={() => (choosing = false)}
      />
    {/if}
    </div>
    {#if facts !== null}
      <SidePanel
        {facts}
        zone={observer.timeZone}
        {palette}
        {room}
        now={new Date(moment())}
        onpick={goToBody}
      >
        <!-- ASK sits at the foot of the panel, inside its scroll (docs/sky.md section 2). -->
        <AskBar
          {query}
          onquery={(next) => (query = clampQuery(next))}
          {words}
          onwords={(text) => {
            words = text
          }}
          onrun={runFields}
          onsend={() => void sendWords()}
          {asking}
          {answer}
          onpick={pickRow}
          zone={observer.timeZone}
          now={new Date(moment())}
          providers={aiProviders}
          provider={askProvider}
          model={askModel}
          onprovider={(id) => setState({ askProvider: id })}
          onmodel={chooseAskModel}
        />
      </SidePanel>
    {/if}
  </div>

  <TimeStrip
    onbox={(open) => (boxOpen = open)}
    {offset}
    onoffset={(minutes) => {
      offset = minutes
      speed = 0
    }}
    {speed}
    onspeed={() => (speed = (speed + 1) % 4)}
    at={new Date(moment())}
    zone={observer.timeZone}
    lst={lastFrame?.lst ?? 0}
    julian={moment() / 86_400_000 + 2440587.5}
    now={fixed ?? minute}
    {reading}
  />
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

.body {
  display: flex;
  flex: 1;
  gap: 0.4rem;
  min-height: 0;
}

.chart {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

/* Narrow: the panel goes under the chart as a band that scrolls sideways (section 2.2). */
.narrow .body {
  flex-direction: column;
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
  /* The answer the user asked for, so it is read-sized (panes-layout.md). */
  color: var(--accent);
  font-size: var(--step--1);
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

/*
 * What goes away as the pane narrows (section 2.2): the two layers people set once, and
 * then the magnitude slider. Named, not counted - a button added to the bar used to change
 * which ones disappeared.
 */
.medium .roomy,
.narrow .roomy {
  display: none;
}

/* The slider goes only when the panel has left the chart's side. */

.narrow .bar .mag {
  display: none;
}

/* The pane in shades of red. The filter is on the pane, so the panel goes with the chart.
   Red carries a fifth of what the eye reads as brightness, so a token at half alpha - a
   planet under the horizon, the credit, the help under ASK - comes out at 1.4:1 against
   the pane and is simply not there. While the filter is on, the quiet text is held nearer
   the bright text; the chart's own labels read the same token (palette.ts, and the palette
   is read again as the filter goes on). Measured in docs/sky.md section 17.26. */
.sky.night {
  background: var(--app-bg);
  --text-muted: color-mix(in srgb, var(--text) 78%, transparent);
}

.nv {
  position: absolute;
  width: 0;
  height: 0;
}

.settings-slot {
  position: relative;
  display: inline-block;
  width: 1.4rem;
  height: 1.4rem;
  flex: 0 0 auto;
}

.nightvision {
  display: inline-flex;
  align-items: center;
  padding: 0 0.25rem;
}

.nightvision svg {
  width: 0.85rem;
  height: 0.85rem;
}

.find input {
  width: 6rem;
  padding: 0.05rem 0.3rem;
  border: 1px solid var(--panel-rule);
  background: transparent;
  color: var(--text);
  font-family: var(--font-ui);
  font-size: var(--step--2);
}

.find input.miss {
  border-color: var(--warn);
}

.said {
  margin-left: 0.25rem;
  color: var(--accent);
  font-size: var(--step--2);
  white-space: nowrap;
}

.observer {
  font-family: var(--font-mono);
}

.observer.on {
  border-color: var(--accent);
  color: var(--accent);
}
</style>
