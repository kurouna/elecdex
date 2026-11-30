import type { SkyData } from './assets.js'
import { airmass, between, crossing, refraction } from './astro.js'
import { type BodyOnChart, drawBodies } from './bodies.js'
import { countTo } from './catalogue.js'
import { extinction, skyLimit, starRadius } from './extinction.js'
import type { SkyFrame } from './frame.js'
import {
  ecliptic,
  equatorialGrid,
  type GridKind,
  galacticEquator,
  horizonGrid,
  marks,
  meridian,
  type Path,
} from './grids.js'
import { type Box, LabelRoom } from './labels.js'
import { markInk, type Palette, skyPaint } from './palette.js'
import { frameOf, HORIZON_FLOOR, project, projectWide, type SkyView } from './projection.js'
import type { StarSprites } from './sprites.js'
import type { PlanetTrack } from './track.js'

/**
 * One frame of the chart, drawn in CSS pixels on a canvas that is `ratio` times larger.
 *
 * The order is docs/sky.md section 5: the sky, the Milky Way, the grids, the figures, the
 * deep sky, the stars, the horizon, the names. Everything that is on the sky goes through
 * `frame` (frame.ts), which is the one door; nothing here works out a position of its own.
 */

export interface Shown {
  lines: boolean
  names: boolean
  mw: boolean
  grid: GridKind
  ecl: boolean
  dso: boolean
}

export interface Scene {
  view: SkyView
  /** What is chosen, in the directions it stands: the chart puts a ring round it. */
  chosen?: readonly { alt: number; az: number }[]
  frame: SkyFrame
  data: SkyData
  /** The catalogue as J2000 unit vectors, carried by proper motion (catalogue.ts). */
  vectors: Float64Array
  palette: Palette
  sprites: StarSprites
  show: Shown
  /** The chosen planet's path against the stars, when one is chosen (track.ts). */
  track?: PlanetTrack | null
  /** The magnitude the slider is at. */
  limit: number
  /** Device pixels to a CSS pixel. */
  ratio: number
  /** A rough pass, while the view is being dragged: fewer stars, no names, no Milky Way. */
  rough: boolean
}

const DEG = 180 / Math.PI

/** Degrees of sky to a CSS pixel in the middle of the view: what a real size is drawn by. */
export function degreesPerPixel(view: SkyView): number {
  if (view.mode === 'all') return 90 / Math.max(1, frameOf(view).r)
  return view.fov / Math.max(view.width, view.height)
}

/**
 * Draws the whole chart, and answers where the Sun, Moon and planets landed - the pane
 * keeps that for the picking, so what is clicked is what was drawn.
 */
export function drawSky(ctx: CanvasRenderingContext2D, scene: Scene): BodyOnChart[] {
  const { view, palette, ratio } = scene
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, view.width, view.height)
  const sun = scene.frame.body('Sun')
  const paint = skyPaint(palette, sun.alt)
  scene.sprites.keep(palette, paint.shade, ratio)
  // One limit for the whole frame: in daylight and twilight the sky itself is the limit, and
  // the figures and the names have to use the same one or the lines stop short of stars that
  // are no longer drawn.
  const limit = Math.min(scene.limit, skyLimit(sun.alt, scene.limit))

  ctx.fillStyle = palette.surround
  ctx.fillRect(0, 0, view.width, view.height)
  ctx.save()
  clip(ctx, scene)
  ctx.fillStyle = paint.fill
  ctx.fillRect(0, 0, view.width, view.height)
  dusk(ctx, scene, sun.alt, sun.az)
  if (scene.show.mw && !scene.rough) milkyWay(ctx, scene, paint.night)
  grids(ctx, scene)
  if (scene.show.lines) figures(ctx, scene, limit)
  if (scene.show.dso) deepSky(ctx, scene)
  stars(ctx, scene, paint, limit)
  const bodies = drawBodies(ctx, {
    view,
    frame: scene.frame,
    palette,
    limit,
    degreesPerPixel: degreesPerPixel(view),
  })
  planetPath(ctx, scene)
  chosen(ctx, scene, bodies)
  ctx.restore()
  horizon(ctx, scene)
  // With NAMES off and no track there is nothing to place, and building the room and
  // measuring the corners for it would be work on the ten-frame loop for nothing.
  const naming = scene.show.names || (scene.track !== null && scene.track !== undefined)
  if (!scene.rough && naming) names(ctx, scene, limit, bodies)
  return bodies
}

function clip(ctx: CanvasRenderingContext2D, scene: Scene): void {
  const frame = frameOf(scene.view)
  ctx.beginPath()
  if (scene.view.mode === 'all') ctx.arc(frame.cx, frame.cy, frame.r, 0, Math.PI * 2)
  else ctx.rect(0, 0, scene.view.width, scene.view.height)
  ctx.clip()
}

/**
 * The light the Sun leaves along the horizon while it is just below it. The one place the
 * chart leaves the theme on purpose (docs/sky.md section 5.2): this is the Sun's own light
 * in the air, not the pane's ink, and a dusk drawn in the accent looks like a fault.
 */
function dusk(ctx: CanvasRenderingContext2D, scene: Scene, alt: number, az: number): void {
  if (alt > 2 || alt < -22) return
  // Clamped at the chart's own floor, not at -6: in ALL SKY nothing below -0.5 projects
  // at all, so the glow vanished for the whole of twilight - the one time it is for
  // (docs/sky.md section 5.2, found in review 17.21).
  // `whole` as well: this is the centre of a gradient seven tenths of the canvas wide, not a
  // point to draw. In VIEW, a Sun a little past the edge of the screen made `project` answer
  // null and the whole glow went out at once, although most of it was still on the canvas
  // (the same fault as the Moon's terminator, section 17.23).
  const near = project(scene.view, Math.max(alt, HORIZON_FLOOR), az, true)
  if (near === null) return
  const { palette, view } = scene
  const strength = (1 - Math.min(1, Math.abs(alt + 6) / 16)) * (palette.light ? 0.5 : 0.85)
  const reach = Math.min(view.width, view.height) * 0.7
  const glow = ctx.createRadialGradient(near.x, near.y, 0, near.x, near.y, reach)
  glow.addColorStop(
    0,
    `hsl(28 ${palette.light ? 70 : 75}% ${palette.light ? 72 : 30}% / ${0.5 * strength})`,
  )
  glow.addColorStop(
    0.45,
    `hsl(${palette.hue} ${palette.light ? 40 : 55}% ${palette.light ? 82 : 14}% / ${0.28 * strength})`,
  )
  glow.addColorStop(1, 'transparent')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, view.width, view.height)
}

/**
 * The Milky Way, as the five isophotes it is given as. Each level is filled as ONE path with
 * the even-odd rule: the rings are outlines and holes together and not marked apart, so
 * filling them one at a time paints the holes over (scripts/gen-sky.mjs says so too).
 */
function milkyWay(ctx: CanvasRenderingContext2D, scene: Scene, night: number): void {
  if (night < 0.05) return
  const { palette } = scene
  for (const [level, rings] of scene.data.milkyWay.entries()) {
    ctx.beginPath()
    let drew = false
    for (const ring of rings) drew = ringPath(ctx, scene, ring) || drew
    if (!drew) continue
    // The outermost isophote is the faintest; each one inside it adds a little more light.
    const weight = (level + 1) / scene.data.milkyWay.length
    // Five layers over each other: the innermost reaches about a fifth of full strength,
    // which is as much as the sky can take before the stars in it stop reading as stars.
    const alpha = night * weight * 0.055
    ctx.fillStyle = palette.light
      ? `hsl(${palette.hue} ${palette.coloured ? 14 : 0}% 55% / ${alpha * 1.6})`
      : `hsl(${palette.hue} ${palette.coloured ? 24 : 0}% 86% / ${alpha * 3.4})`
    ctx.fill('evenodd')
  }
}

/**
 * One ring of an isophote onto the current path; true when any of it was on the canvas.
 *
 * The fill is `evenodd`, so what the path encloses decides everything, and a path cut short
 * encloses the wrong thing (section 17.21, 17.22).
 *
 * In ALL SKY the ring is laid down WHOLE, under the horizon and all, and the disc clip cuts
 * it at the skyline - which is the real edge of the band. Nothing is invented: a ring that
 * winds round the nadir fills what it really covers, where laying its underground points on
 * the rim traced the whole rim and whited out the chart for the two hours a day the
 * galactic centre is underfoot (measured in review, section 17.22).
 *
 * In VIEW the far side of the sky cannot be projected at all (the stereographic turns
 * inside out behind the viewer), so there the ring keeps the old rule: what is behind is a
 * break, and so is what is under the horizon - at the same half-degree as the stars and
 * the figures, not two degrees under it as it was, which left a grey patch hanging below
 * the skyline where nothing else was drawn (docs/sky.md section 17.28).
 */
function ringPath(ctx: CanvasRenderingContext2D, scene: Scene, ring: number[]): boolean {
  const { frame, view } = scene
  const all = view.mode === 'all'
  let started = false
  let drew = false
  for (let i = 0; i < ring.length; i += 2) {
    const sky = frame.fromJ2000(ring[i] ?? 0, ring[i + 1] ?? 0)
    // Wide in a view as well: an outline is a filled shape, and dropping the vertices
    // that land off the canvas closes it with a chord straight across the picture - at
    // three degrees nearly every vertex is off the canvas (docs/sky.md section 17.27).
    const point = all
      ? project(view, sky.alt, sky.az, true)
      : sky.alt < HORIZON_FLOOR
        ? null
        : projectWide(view, sky.alt, sky.az)
    if (point === null) {
      started = false
      continue
    }
    if (started) ctx.lineTo(point.x, point.y)
    else ctx.moveTo(point.x, point.y)
    started = true
    drew = true
  }
  ctx.closePath()
  return drew
}

const stroke = (ctx: CanvasRenderingContext2D, paths: Path[]): void => {
  ctx.beginPath()
  for (const path of paths) {
    for (const [i, point] of path.entries()) {
      if (i === 0) ctx.moveTo(point.x, point.y)
      else ctx.lineTo(point.x, point.y)
    }
  }
  ctx.stroke()
}

type GridLabel = { text: string; at: { x: number; y: number } }

function grids(ctx: CanvasRenderingContext2D, scene: Scene): void {
  const { view, palette, show } = scene
  ctx.lineWidth = 1
  const labels: GridLabel[] = [...gridLines(ctx, scene)]

  // The meridian is always there: south is where everything transits, and a chart that does
  // not show it cannot be read for a transit.
  ctx.strokeStyle = markInk(palette, 0, 16, 48, 0.4)
  ctx.setLineDash([3, 4])
  stroke(ctx, meridian(view))
  ctx.setLineDash([])

  if (show.ecl) labels.push(...greatCircles(ctx, scene))
  if (labels.length === 0) return
  ctx.font = `${palette.legendPx}px ${palette.mono}`
  ctx.fillStyle = markInk(palette, 0, 20, palette.light ? 40 : 58, 0.75)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  for (const label of labels) ctx.fillText(label.text, label.at.x + 4, label.at.y)
}

/** Whichever coordinate grid is on, with its numbers. */
function gridLines(ctx: CanvasRenderingContext2D, scene: Scene): GridLabel[] {
  const { view, frame, palette, show } = scene
  if (show.grid === 'off') return []
  ctx.strokeStyle = markInk(palette, 0, 18, palette.light ? 55 : 42, 0.35)
  ctx.setLineDash([])
  if (show.grid === 'horizon') {
    const grid = horizonGrid(view)
    stroke(ctx, grid.lines)
    return grid.labels
  }
  const grid = equatorialGrid(view, frame)
  stroke(ctx, grid.lines)
  // The equator itself is the line of the grid that means something: it is drawn heavier.
  ctx.strokeStyle = markInk(palette, 0, 24, palette.light ? 42 : 58, 0.55)
  ctx.lineWidth = 1.4
  stroke(ctx, grid.equator)
  ctx.lineWidth = 1
  return grid.labels
}

/**
 * The ecliptic and the galactic equator, and the four points worth a mark. The two circles
 * must stay apart on a theme with no colour of its own, where a turned hue would invent one:
 * the dashes do that work there (docs/sky.md section 5.2).
 */
function greatCircles(ctx: CanvasRenderingContext2D, scene: Scene): GridLabel[] {
  const { view, frame, palette } = scene
  ctx.strokeStyle = markInk(palette, 40, 60, palette.light ? 45 : 62, 0.6)
  ctx.setLineDash([5, 4])
  stroke(ctx, ecliptic(view, frame))
  ctx.strokeStyle = markInk(palette, -45, 45, palette.light ? 58 : 50, 0.5)
  ctx.setLineDash([])
  stroke(ctx, galacticEquator(view, frame))
  ctx.fillStyle = markInk(palette, 40, 50, palette.light ? 40 : 66, 0.8)
  const labels: GridLabel[] = []
  for (const mark of marks(view, frame)) {
    ctx.beginPath()
    ctx.arc(mark.at.x, mark.at.y, 2.5, 0, Math.PI * 2)
    ctx.fill()
    labels.push({ text: mark.text, at: mark.at })
  }
  return labels
}

/**
 * The constellation figures, each line stopped short of the star at its end by that star's
 * own radius. Drawing to the centre lays the line over the star and muddies its colour; the
 * gap is most of what makes the chart look drawn rather than plotted.
 */
function figures(ctx: CanvasRenderingContext2D, scene: Scene, limit: number): void {
  const { palette } = scene
  ctx.strokeStyle = markInk(palette, 0, 22, 52, palette.light ? 0.5 : 0.45)
  ctx.lineWidth = 1
  ctx.setLineDash([])
  ctx.beginPath()
  const zoom = zoomOf(scene)
  for (const figure of scene.data.figures) {
    for (const [r, run] of figure.runs.entries()) {
      drawRun(ctx, scene, run, figure.magnitudes[r] ?? [], zoom, limit)
    }
  }
  ctx.stroke()
}

/**
 * Where the line between two directions meets the skyline, so a figure that crosses it is
 * drawn up to it: `up` is above the horizon and `down` under it (docs/sky.md section 5.5).
 */
function skyline(
  up: { alt: number; az: number },
  down: { alt: number; az: number },
): { alt: number; az: number } {
  return between(
    up,
    down,
    crossing((t) => between(up, down, t).alt, 0, 1, HORIZON_FLOOR),
  )
}

/** One run of a figure onto the current path, each end held off its own star. */
function drawRun(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  run: number[],
  mags: number[],
  zoom: number,
  limit: number,
): void {
  let last: { x: number; y: number; gap: number } | null = null
  let lastSky: { alt: number; az: number } | null = null
  for (let i = 0; i < run.length; i += 2) {
    const sky = scene.frame.fromJ2000(run[i] ?? 0, run[i + 1] ?? 0)
    if (sky.alt < HORIZON_FLOOR) {
      // A rising figure is drawn rising: the line runs to the skyline and stops there,
      // rather than being dropped or drawn under the ground (docs/sky.md section 5.5).
      if (last !== null && lastSky !== null) {
        const edge = skyline(lastSky, sky)
        const point = projectWide(scene.view, edge.alt, edge.az)
        if (point !== null) segment(ctx, last, { x: point.x, y: point.y, gap: 0 })
      }
      last = null
      lastSky = null
      continue
    }
    // Wide: a figure with one star on the chart and the next off it is still a line across
    // the view, and in a narrow field most of them are (projection.ts).
    const point = projectWide(scene.view, sky.alt, sky.az)
    if (point === null) {
      last = null
      lastSky = null
      continue
    }
    const here = {
      x: point.x,
      y: point.y,
      gap: starRadius(mags[i / 2] ?? 6.5, limit, zoom) + 3,
    }
    if (last !== null) segment(ctx, last, here)
    else if (lastSky !== null) {
      // Coming up out of the ground: start at the skyline.
      const edge = skyline(sky, lastSky)
      const point0 = projectWide(scene.view, edge.alt, edge.az)
      if (point0 !== null) segment(ctx, { x: point0.x, y: point0.y, gap: 0 }, here)
    }
    last = here
    lastSky = sky
  }
}

function segment(
  ctx: CanvasRenderingContext2D,
  a: { x: number; y: number; gap: number },
  b: { x: number; y: number; gap: number },
): void {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  if (length <= a.gap + b.gap + 1) return
  const ux = dx / length
  const uy = dy / length
  ctx.moveTo(a.x + ux * a.gap, a.y + uy * a.gap)
  ctx.lineTo(b.x - ux * b.gap, b.y - uy * b.gap)
}

/** How much bigger everything is drawn when the view is zoomed in. */
const zoomOf = (scene: Scene): number =>
  scene.view.mode === 'all' ? 1 : Math.min(2.6, Math.max(0.9, 60 / scene.view.fov))

const CLUSTER = new Set(['oc'])
const GLOBULAR = new Set(['gc'])
const GALAXY = new Set(['g', 's', 's0', 'sd', 'i', 'e', 'gg'])
const PLANETARY = new Set(['pn'])

/** The deep sky, by the symbols a chart has used since paper: a kind each. */
function deepSky(ctx: CanvasRenderingContext2D, scene: Scene): void {
  const { frame, view, palette } = scene
  const ink = markInk(palette, 70, 45, palette.light ? 40 : 66, 0.75)
  ctx.strokeStyle = ink
  ctx.fillStyle = ink
  ctx.lineWidth = 1
  const zoom = zoomOf(scene)
  for (const dso of scene.data.dsos) {
    const sky = frame.fromJ2000(dso.ra, dso.dec)
    if (sky.alt < HORIZON_FLOOR) continue
    // Wide: Andromeda is three degrees across, which is the whole of the narrowest field,
    // so its mark has to be drawn from a middle that is off the canvas.
    const point = projectWide(view, sky.alt, sky.az)
    if (point === null) continue
    const r = dsoRadius(view, dso.major, point.k, zoom)
    symbol(ctx, dso.type, point.x, point.y, r, Math.max(0.25, dso.minor / Math.max(dso.major, 1)))
  }
}

/**
 * The radius a deep-sky mark is drawn at, in CSS pixels.
 *
 * Zoomed in, the size is the real one: M31 is four degrees of sky, not a dot. It goes through
 * the chart's own scale, the same one the stars and the planets are drawn by - dividing by
 * the width alone, while the field is measured across the LONG side, drew every object too
 * small in a pane taller than it is wide (docs/sky.md section 17.23). On the whole sky
 * nothing is drawn at its real size: a symbol has to be large enough to read.
 */
export function dsoRadius(view: SkyView, majorArcmin: number, k: number, zoom: number): number {
  const degrees = Math.max(majorArcmin, 1) / 60
  const spread = view.mode === 'all' ? 0 : (degrees / degreesPerPixel(view)) * k
  return Math.max(3 * zoom, Math.min(60, spread / 2))
}

/** The symbol for a kind of object: the shapes a printed chart has always used. */
function symbol(
  ctx: CanvasRenderingContext2D,
  type: string,
  x: number,
  y: number,
  r: number,
  flatness: number,
): void {
  ctx.beginPath()
  if (GLOBULAR.has(type)) {
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.moveTo(x - r, y)
    ctx.lineTo(x + r, y)
    ctx.moveTo(x, y - r)
    ctx.lineTo(x, y + r)
    ctx.stroke()
    return
  }
  if (CLUSTER.has(type)) {
    ctx.setLineDash([2, 2])
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    return
  }
  if (GALAXY.has(type)) {
    ctx.ellipse(x, y, r, Math.max(1.5, r * flatness), 0, 0, Math.PI * 2)
    ctx.stroke()
    return
  }
  if (PLANETARY.has(type)) {
    ctx.arc(x, y, Math.max(2, r * 0.7), 0, Math.PI * 2)
    ctx.fill()
    return
  }
  ctx.rect(x - r, y - r, r * 2, r * 2)
  ctx.stroke()
}

/**
 * The stars. The hot loop of the pane: the whole turn from the catalogue to the horizon is
 * one matrix (frame.ts) applied here without allocating, and each star is stamped from a
 * sprite rather than drawn.
 */
function stars(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  paint: { fill: string; night: number },
  limit: number,
): void {
  const { frame, data, vectors } = scene
  const m = frame.matrix
  const [ab0, ab1, ab2] = frame.aberration
  const rough = scene.rough ? Math.min(limit, 5) : limit
  const count = countTo(data.stars, rough)
  const zoom = zoomOf(scene)
  const m0 = m[0]
  const m1 = m[1]
  const m2 = m[2]
  for (let i = 0; i < count; i++) {
    const x = vectors[i * 3] ?? 0
    const y = vectors[i * 3 + 1] ?? 0
    const z = vectors[i * 3 + 2] ?? 0
    const up = m2[0] * x + m2[1] * y + m2[2] * z + ab2
    // Half the sky is under the horizon: reject it before the expensive part.
    if (up < -0.02) continue
    const east = m0[0] * x + m0[1] * y + m0[2] * z + ab0
    const north = m1[0] * x + m1[1] * y + m1[2] * z + ab1
    const length = Math.hypot(east, north, up)
    let alt = Math.asin(Math.min(1, Math.max(-1, up / length))) * DEG
    if (frame.refract) alt += refraction(alt)
    if (alt < -0.5) continue
    // What the air has left of it: the limit climbs as a star nears the horizon.
    const seen = (data.stars.mag[i] ?? 9) + extinction(airmass(alt))
    if (seen > limit) continue
    stamp(ctx, scene, paint.fill, i, alt, Math.atan2(east, north) * DEG, seen, limit, zoom)
  }
}

/** One star onto the canvas, from the sprite for its colour and size. */
function stamp(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  skyFill: string,
  index: number,
  alt: number,
  az: number,
  seen: number,
  limit: number,
  zoom: number,
): void {
  const point = project(scene.view, alt, az)
  if (point === null) return
  const radius = starRadius(seen, limit, zoom)
  const bv = scene.data.stars.bv[index] ?? 0.65
  const sprite = scene.sprites.get(scene.palette, skyFill, bv, radius, scene.ratio)
  // The sprite's own size in CSS pixels, not the radius it was asked for: its backing store
  // is a whole number of device pixels, so at a ratio like 1.25 the two differ by a few
  // percent and every star would be drawn a fifth of a pixel up and to the left.
  const size = sprite.width / scene.ratio
  ctx.drawImage(sprite, point.x - size / 2, point.y - size / 2, size, size)
}

/**
 * How far apart two dates on a track have to land before both are worth drawing, in CSS
 * pixels. Saturn walks two degrees in three months, which on the whole sky is ten pixels:
 * six dots and six dates fanned out round that is a smear and not a scale (section 17.23).
 */
const DATE_APART = 22

/** The marks of a track that are on the canvas and far enough apart to mean something. */
function datedMarks(scene: Scene): { at: { x: number; y: number }; label: string }[] {
  const track = scene.track
  if (track === null || track === undefined) return []
  const { frame, view } = scene
  const kept: { at: { x: number; y: number }; label: string }[] = []
  let last: { x: number; y: number } | null = null
  for (const mark of track.marks) {
    const sky = frame.fromOfDate(mark.ra, mark.dec)
    if (sky.alt < HORIZON_FLOOR) continue
    const point = project(view, sky.alt, sky.az)
    if (point === null) continue
    if (last !== null && Math.hypot(point.x - last.x, point.y - last.y) < DATE_APART) continue
    last = point
    kept.push({ at: { x: point.x, y: point.y }, label: mark.label })
  }
  return kept
}

/**
 * The chosen planet's path against the stars: dotted, with a dot at every fifteenth day.
 *
 * Kept whole and cut into runs, as the skyline is: dropping the part that leaves the canvas
 * would join the two ends with a line straight across the picture (section 17.21). The dates
 * themselves are placed with the names, where there is room for them.
 */
function planetPath(ctx: CanvasRenderingContext2D, scene: Scene): void {
  const track = scene.track
  if (track === null || track === undefined) return
  const { view, palette, frame } = scene
  const runs: { x: number; y: number; k: number }[][] = []
  let run: { x: number; y: number; k: number }[] = []
  for (const step of track.path) {
    const sky = frame.fromOfDate(step.ra, step.dec)
    // The planet's road, where the sky is: under the horizon there is none to draw it on.
    const point = sky.alt < HORIZON_FLOOR ? null : project(view, sky.alt, sky.az, true)
    if (point === null) {
      if (run.length > 1) runs.push(run)
      run = []
      continue
    }
    run.push(point)
  }
  if (run.length > 1) runs.push(run)
  ctx.strokeStyle = palette.accent
  ctx.lineWidth = 1
  ctx.setLineDash([3, 3])
  if (runs.length > 0) stroke(ctx, runs)
  ctx.setLineDash([])
  ctx.fillStyle = palette.accent
  for (const mark of datedMarks(scene)) {
    const point = mark.at
    ctx.beginPath()
    ctx.arc(point.x, point.y, 2, 0, Math.PI * 2)
    ctx.fill()
  }
}

/**
 * The ring round what is chosen. Without it the card says a name and nothing on the chart
 * says which of the thousand points it belongs to (docs/sky.md section 5, step 10).
 */
function chosen(ctx: CanvasRenderingContext2D, scene: Scene, bodies: readonly BodyOnChart[]): void {
  const marks = scene.chosen ?? []
  if (marks.length === 0) return
  ctx.strokeStyle = scene.palette.accent
  ctx.lineWidth = 1.2
  ctx.setLineDash([])
  for (const mark of marks) {
    // Wide: the ring goes round the Moon, which in the narrowest field is wider than the
    // margin, so its middle can be off the canvas while most of the ring is on it.
    const at = projectWide(scene.view, mark.alt, mark.az)
    if (at === null) continue
    const ring = ringRadius(at, bodies)
    ctx.beginPath()
    ctx.arc(at.x, at.y, ring, 0, Math.PI * 2)
    ctx.stroke()
    // Open at the top and bottom, so the thing itself stays visible inside the ring.
    ctx.beginPath()
    ctx.moveTo(at.x, at.y - ring - RING_TICK)
    ctx.lineTo(at.x, at.y - ring - 2)
    ctx.moveTo(at.x, at.y + ring + 2)
    ctx.lineTo(at.x, at.y + ring + RING_TICK)
    ctx.stroke()
  }
}

/**
 * How wide the ring is round the thing at `at`: wide enough to go round it. A star is a
 * point at any field, but the Sun and the Moon are drawn at their real size, and in the
 * narrowest field the Moon is a third of the long side - a ring of nine pixels would be a
 * circle drawn in the middle of its face (docs/sky.md section 17.26).
 */
function ringRadius(at: { x: number; y: number }, bodies: readonly BodyOnChart[]): number {
  let drawn = 0
  for (const body of bodies) {
    if (Math.hypot(body.x - at.x, body.y - at.y) > 1) continue
    drawn = Math.max(drawn, body.r)
  }
  return Math.max(CHOSEN_RING, drawn + 5)
}

/** The ring round what is chosen, and the ticks above and below it, in CSS pixels. */
const CHOSEN_RING = 9
const RING_TICK = 5

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

/** The horizon, and the eight points of the compass round it. */
function horizon(ctx: CanvasRenderingContext2D, scene: Scene): void {
  const { view, palette } = scene
  const frame = frameOf(view)
  ctx.lineWidth = 1.2
  ctx.strokeStyle = palette.accent
  ctx.setLineDash([])
  if (view.mode === 'all') {
    ctx.beginPath()
    ctx.arc(frame.cx, frame.cy, frame.r, 0, Math.PI * 2)
    ctx.stroke()
  } else {
    // Kept whole and broken into runs: the skyline is one circle round the observer, and
    // dropping the part off the canvas joined its two ends with a chord straight across the
    // picture whenever the view faced north (section 17.21).
    const runs: { x: number; y: number; k: number }[][] = []
    let run: { x: number; y: number; k: number }[] = []
    for (let az = 0; az <= 360; az += 2) {
      const point = project(view, 0, az, true)
      if (point === null) {
        if (run.length > 1) runs.push(run)
        run = []
        continue
      }
      run.push(point)
    }
    if (run.length > 1) runs.push(run)
    if (runs.length > 0) stroke(ctx, runs)
  }
  compass(ctx, scene)
}

/** Where the eight points go: outside the circle on the whole sky, on the skyline in a view. */
function compassPlaces(scene: Scene): { name: string; x: number; y: number }[] {
  const { view } = scene
  const frame = frameOf(view)
  const places: { name: string; x: number; y: number }[] = []
  for (const [i, name] of COMPASS.entries()) {
    if (view.mode === 'all') {
      const az = (i * 45 * Math.PI) / 180
      const r = frame.r + 8
      places.push({ name, x: frame.cx - r * Math.sin(az), y: frame.cy - r * Math.cos(az) })
      continue
    }
    const point = project(view, 0, i * 45)
    if (point !== null) places.push({ name, x: point.x, y: point.y + 10 })
  }
  return places
}

/** The eight points, outside the circle on the whole sky and along the skyline in a view. */
function compass(ctx: CanvasRenderingContext2D, scene: Scene): void {
  const { palette } = scene
  ctx.font = `${palette.legendPx}px ${palette.display}`
  ctx.fillStyle = palette.text
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const { name, x, y } of compassPlaces(scene)) ctx.fillText(name, x, y)
}

/**
 * The room the compass letters have already taken. They are drawn before the names and are
 * not names themselves, so the room knew nothing of them: in VIEW a star's name sat on the
 * W along the skyline (docs/sky.md section 17.23).
 */
function compassBoxes(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
): { x0: number; y0: number; x1: number; y1: number }[] {
  const { palette } = scene
  const font = ctx.font
  ctx.font = `${palette.legendPx}px ${palette.display}`
  const boxes = compassPlaces(scene).map(({ name, x, y }) => {
    const half = ctx.measureText(name).width / 2 + 2
    const tall = palette.legendPx / 2 + 2
    return { x0: x - half, y0: y - tall, x1: x + half, y1: y + tall }
  })
  ctx.font = font
  return boxes
}

/**
 * The names, in the order docs/sky.md section 5.3 gives: the brightest stars first, then the
 * deep sky, then the constellations. The first to ask for a piece of the canvas keeps it.
 */
type Placer = (
  text: string,
  x: number,
  y: number,
  away: number,
  colour: string,
  font: string,
  /** Room this one name must also keep off, held for nothing else (labels.ts). */
  avoid?: readonly Box[],
) => boolean

function names(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  limit: number,
  bodies: readonly BodyOnChart[],
): void {
  const circle = frameOf(scene.view)
  const room = new LabelRoom(
    scene.view.width,
    scene.view.height,
    scene.view.mode === 'all' ? { cx: circle.cx, cy: circle.cy, r: circle.r } : null,
  )
  // The credit keeps its corner: a name drawn over the sources would take away the one
  // thing the catalogue's licence asks for.
  room.reserve(creditBox(ctx, scene))
  room.reserve(fovBox(ctx, scene))
  for (const box of compassBoxes(ctx, scene)) room.reserve(box)
  const place: Placer = (text, x, y, away, colour, font, avoid) => {
    const at = room.place(ctx, { text, x, y, away, font, colour }, avoid)
    if (at === null) return false
    ctx.font = font
    ctx.fillStyle = colour
    ctx.textAlign = at.align
    ctx.textBaseline = at.baseline
    ctx.fillText(text, at.x, at.y)
    return true
  }
  // The Sun, the Moon and the planets first: they are what a glance at the chart is for,
  // and the room is given to whoever asks first (docs/sky.md section 5.3).
  if (scene.show.names) {
    const bodyFont = `${scene.palette.labelPx}px ${scene.palette.ui}`
    for (const body of bodies) {
      place(body.name.toUpperCase(), body.x, body.y, body.r + 6, scene.palette.text, bodyFont)
    }
  }
  // Then the dates along a planet's track, before the stars and whether or not NAMES is on:
  // a dotted loop with no dates on it says nothing about when (section 17.23).
  trackDates(scene, place, chosenRings(scene))
  if (!scene.show.names) return
  starNames(ctx, scene, place, limit)
  if (scene.show.dso) dsoNames(scene, place)
  if (scene.show.lines) constellationNames(scene, place)
}

/**
 * The room the ring round each chosen thing takes. Given to the track's dates alone and not
 * held in the room: held, it took away all four tries for the chosen star's OWN name, and a
 * star lost its name for as long as the pointer rested on it (section 17.23).
 */
function chosenRings(scene: Scene): { x0: number; y0: number; x1: number; y1: number }[] {
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = []
  for (const mark of scene.chosen ?? []) {
    const at = project(scene.view, mark.alt, mark.az)
    if (at === null) continue
    boxes.push({
      x0: at.x - CHOSEN_RING - RING_TICK,
      y0: at.y - CHOSEN_RING - RING_TICK,
      x1: at.x + CHOSEN_RING + RING_TICK,
      y1: at.y + CHOSEN_RING + RING_TICK,
    })
  }
  return boxes
}

/** The dates along the chosen planet's track, where there is room for one. */
function trackDates(scene: Scene, place: Placer, rings: readonly Box[]): void {
  const font = `${scene.palette.legendPx}px ${scene.palette.mono}`
  for (const mark of datedMarks(scene)) {
    place(mark.label, mark.at.x, mark.at.y, 6, scene.palette.accent, font, rings)
  }
}

/** The stars with a name of their own, brightest first, which is the order of the room. */
function starNames(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  place: Placer,
  limit: number,
): void {
  const { frame, view, palette, data } = scene
  const zoom = zoomOf(scene)
  // Close in, fainter stars are worth naming; on the whole sky only the bright ones are.
  const named = view.mode === 'all' || view.fov > 75 ? 1.9 : 2.9
  const font = `${palette.labelPx}px ${palette.ui}`
  ctx.font = font
  for (const name of data.names) {
    if (name.proper === '') continue
    const mag = data.stars.mag[name.index] ?? 9
    if (mag > named) continue
    const i = name.index
    const sky = frame.fromVector([
      scene.vectors[i * 3] ?? 0,
      scene.vectors[i * 3 + 1] ?? 0,
      scene.vectors[i * 3 + 2] ?? 0,
    ])
    // The star itself is not drawn under the horizon (`stars`), and a name floating where
    // its star is not reads as a chart that has lost its stars (section 17.28).
    if (sky.alt < HORIZON_FLOOR) continue
    const point = project(view, sky.alt, sky.az)
    if (point === null) continue
    place(name.proper, point.x, point.y, starRadius(mag, limit, zoom) + 5, palette.text, font)
  }
}

/** The deep-sky objects bright enough to be worth a name. */
function dsoNames(scene: Scene, place: Placer): void {
  const { frame, view, palette, data } = scene
  const font = `${palette.legendPx}px ${palette.ui}`
  const ink = markInk(palette, 70, 45, palette.light ? 35 : 70, 0.9)
  for (const dso of data.dsos) {
    if ((dso.mag ?? 99) > 7) continue
    const sky = frame.fromJ2000(dso.ra, dso.dec)
    if (sky.alt < HORIZON_FLOOR) continue
    const point = project(view, sky.alt, sky.az)
    if (point === null) continue
    place(dso.name, point.x, point.y, 7, ink, font)
  }
}

/** The constellations, over the middle of their own figure. */
function constellationNames(scene: Scene, place: Placer): void {
  const { frame, view, palette, data } = scene
  const font = `${palette.legendPx}px ${palette.display}`
  const ink = markInk(palette, 0, 25, palette.light ? 45 : 60, 0.8)
  for (const constellation of data.constellations) {
    // On the whole sky only the large ones: the small ones have no room for a name.
    if (constellation.rank > 2 && view.mode === 'all') continue
    const sky = frame.fromJ2000(constellation.ra, constellation.dec)
    if (sky.alt < HORIZON_FLOOR) continue
    const point = project(view, sky.alt, sky.az)
    if (point === null) continue
    place(constellation.name.toUpperCase(), point.x, point.y, 0, ink, font)
  }
}

/** What the licences ask to be visible, in the canvas itself (CC BY-SA 4.0, BSD-3-Clause, MIT). */
export const CREDIT = 'HYG · d3-celestial · astronomy-engine'

/**
 * The sources, in the corner the chart keeps for them. HYG is CC BY-SA 4.0 and the licence
 * asks for the credit, so the names are drawn first and the label placer is told to keep
 * off the box they are in (CLAUDE.md, Attribution).
 */
export function credit(ctx: CanvasRenderingContext2D, scene: Scene): void {
  const { palette, view } = scene
  ctx.font = `${palette.legendPx}px ${palette.mono}`
  ctx.fillStyle = palette.muted
  ctx.textAlign = 'left'
  ctx.textBaseline = 'bottom'
  ctx.fillText(CREDIT, 6, view.height - 4)
  // The field of view, across the long side, which is how it is measured (docs/sky.md 4.4).
  if (view.mode === 'view') {
    ctx.textAlign = 'right'
    ctx.fillText(fovText(view), view.width - 6, view.height - 4)
  }
}

/** The field of view as the corner prints it. */
export const fovText = (view: SkyView): string => `FOV ${view.fov.toFixed(0)}° (long side)`

/** The room the field-of-view readout takes, in the other bottom corner. */
const fovBox = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
): { x0: number; y0: number; x1: number; y1: number } => {
  const { palette, view } = scene
  if (view.mode !== 'view') return { x0: 0, y0: 0, x1: 0, y1: 0 }
  const font = ctx.font
  ctx.font = `${palette.legendPx}px ${palette.mono}`
  const width = ctx.measureText(fovText(view)).width
  ctx.font = font
  return {
    x0: view.width - width - 14,
    y0: view.height - palette.legendPx - 8,
    x1: view.width,
    y1: view.height,
  }
}

/**
 * The room the credit takes, in CSS pixels - measured, not guessed.
 *
 * A fixed 260 px was the credit's width at 1080p and too narrow above about 1240 px of
 * window height, where the type grows with the viewport: a name could then be written over
 * "astronomy-engine", and the credit is a licence condition (docs/sky.md section 17.21).
 */
const creditBox = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
): { x0: number; y0: number; x1: number; y1: number } => {
  const { palette, view } = scene
  const font = ctx.font
  ctx.font = `${palette.legendPx}px ${palette.mono}`
  const width = ctx.measureText(CREDIT).width
  ctx.font = font
  return {
    x0: 0,
    y0: view.height - palette.legendPx - 8,
    x1: 6 + width + 8,
    y1: view.height,
  }
}
