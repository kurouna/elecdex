/**
 * The two ways this pane puts the sky on a flat canvas, and the way back from the canvas to
 * the sky. Pure: a view is a few numbers, and nothing here touches a context.
 *
 * ALL SKY is azimuthal equidistant about the zenith - the angle from the zenith is the radius,
 * so a star's altitude can be read off with a ruler, which is what a planisphere is for. VIEW
 * is stereographic, which is conformal: the shapes of the constellations hold, so a zoomed
 * view looks like the sky rather than a smear.
 *
 * Both answer null for what is not on this screen, and `unproject` answers null outside the
 * drawing - so one test can walk a view both ways and see that it comes back.
 */

import { separationAltAz } from './astro.js'

const RAD = Math.PI / 180
const DEG = 180 / Math.PI

/** Altitudes below this are under the horizon by more than refraction can lift: not drawn. */
export const HORIZON_FLOOR = -0.5

/**
 * The narrowest and widest VIEW, in degrees across the long side.
 *
 * The narrow end is where the Moon and the planets are drawn at their true size: at 3
 * degrees the Moon is a third of the long side, at 1 it is half of it and the terminator
 * is a great curve across the chart; under a degree the frame is inside the disc and there
 * is nothing left to see (measured, docs/sky.md sections 17.26 and 17.30).
 *
 * The wide end is a hemisphere: at 180 the whole sky above the horizon is in the frame with
 * the skyline an arc across it. Stereographic draws more than that happily, but a view
 * wider than the sky is ALL SKY's job, and it reads the altitudes off with a ruler.
 */
export const FOV_MIN = 1
export const FOV_MAX = 180

export interface SkyView {
  mode: 'all' | 'view'
  /** Canvas size in CSS pixels. */
  width: number
  height: number
  /** VIEW only: the direction the middle of the canvas looks, in degrees. */
  az0: number
  alt0: number
  /** VIEW only: the field across the long side, in degrees. */
  fov: number
}

export interface Projected {
  x: number
  y: number
  /** The stereographic stretch at that point: sizes and symbols are drawn through it. */
  k: number
}

interface Frame {
  cx: number
  cy: number
  /** ALL SKY: the radius of the horizon circle, in CSS pixels. */
  r: number
  /** VIEW: pixels per unit of the stereographic plane. */
  scale: number
}

/** The frame a view draws in: where the middle is, and how big the sky is on it. */
export function frameOf(view: SkyView): Frame {
  const pad = 6
  const cx = view.width / 2
  const cy = view.height / 2
  const r = Math.min(view.width, view.height) / 2 - pad - (view.mode === 'all' ? 12 : 0)
  // The field is measured across the long side, which is what the readout says it is.
  const scale = Math.max(view.width, view.height) / 2 / (2 * Math.tan((view.fov / 4) * RAD))
  return { cx, cy, r, scale }
}

/**
 * How far past the edge of the canvas a point still counts as on it. A line with one end just
 * outside still has to be drawn, and clipped, rather than dropped.
 */
const MARGIN = 80

const outside = (view: SkyView, x: number, y: number): boolean =>
  x < -MARGIN || x > view.width + MARGIN || y < -MARGIN || y > view.height + MARGIN

/**
 * A direction over the observer, onto the canvas, or null when this view does not show it.
 *
 * `whole` keeps a point that lands off the canvas. A LINE or a FILLED ring needs it: drop the
 * part that is off-screen and a polyline is joined by a chord across the picture, and a ring
 * is filled between its visible arc and that chord rather than inside itself. The canvas clips
 * what it draws, so the geometry can go outside; only what is BEHIND the viewer is dropped,
 * because there the projection turns inside out (docs/sky.md section 17.21).
 */
export function project(view: SkyView, alt: number, az: number, whole = false): Projected | null {
  const frame = frameOf(view)
  if (view.mode === 'all') {
    // `whole` keeps what is under the horizon too: the radius simply passes the rim, and
    // the chart clips to the disc, so a filled shape that crosses the skyline is cut by the
    // skyline instead of being closed by a chord (docs/sky.md section 17.22).
    if (alt < HORIZON_FLOOR && !whole) return null
    const r = ((90 - alt) / 90) * frame.r
    // North up, east left: the chart is held overhead, the way the sky is looked at.
    return { x: frame.cx - r * Math.sin(az * RAD), y: frame.cy - r * Math.cos(az * RAD), k: 1 }
  }
  const a = alt * RAD
  const d = (az - view.az0) * RAD
  const x = Math.cos(a) * Math.sin(d)
  const y = Math.cos(a) * Math.cos(d)
  const z = Math.sin(a)
  const tilt = view.alt0 * RAD
  const y2 = y * Math.cos(tilt) + z * Math.sin(tilt)
  const z2 = -y * Math.sin(tilt) + z * Math.cos(tilt)
  // Behind the viewer the projection turns inside out; a little past the edge is kept so that
  // a line leaving the screen still has a far end to be clipped against.
  if (y2 < -0.1) return null
  const k = 2 / (1 + y2)
  const sx = frame.cx + x * k * frame.scale
  const sy = frame.cy - z2 * k * frame.scale
  if (!whole && outside(view, sx, sy)) return null
  return { x: sx, y: sy, k }
}

/**
 * For a LINE or a shape that may cross the edge of the canvas: the point even where it
 * falls outside, which the canvas then clips. A grid line is walked in two-degree steps,
 * and in the narrowest field two degrees is most of the canvas, so dropping the step that
 * lands outside leaves the line drawn between the two steps nearest the middle and stopped
 * (measured: the meridian reached only 200..600 of 800 pixels at three degrees, and the
 * ecliptic was gone altogether below twenty - docs/sky.md section 17.27).
 *
 * On the whole-sky chart it is `project` unchanged: there, off the chart means under the
 * horizon, and a line must still be cut at the rim.
 */
export const projectWide = (view: SkyView, alt: number, az: number): Projected | null =>
  project(view, alt, az, view.mode === 'view')

/** The canvas back to a direction over the observer, or null off the drawing. */
export function unproject(view: SkyView, x: number, y: number): { alt: number; az: number } | null {
  const frame = frameOf(view)
  if (view.mode === 'all') {
    const dx = x - frame.cx
    const dy = y - frame.cy
    const r = Math.hypot(dx, dy)
    // As far down as `project` draws, and no further: a band that is drawn but cannot be read
    // back is a band where stars appear and clicks on them miss.
    if (r > (frame.r * (90 - HORIZON_FLOOR)) / 90) return null
    return {
      alt: 90 - (r / frame.r) * 90,
      az: (((Math.atan2(-dx, -dy) * DEG) % 360) + 360) % 360,
    }
  }
  if (outside(view, x, y)) return null
  const sx = (x - frame.cx) / frame.scale
  const sy = (frame.cy - y) / frame.scale
  const rho = Math.hypot(sx, sy)
  const c = 2 * Math.atan(rho / 2)
  const x1 = rho === 0 ? 0 : Math.sin(c) * (sx / rho)
  const y1 = rho === 0 ? 1 : Math.cos(c)
  const z1 = rho === 0 ? 0 : Math.sin(c) * (sy / rho)
  const tilt = view.alt0 * RAD
  const yy = y1 * Math.cos(tilt) - z1 * Math.sin(tilt)
  const zz = y1 * Math.sin(tilt) + z1 * Math.cos(tilt)
  return {
    alt: Math.asin(Math.min(1, Math.max(-1, zz))) * DEG,
    az: (((view.az0 + Math.atan2(x1, yy) * DEG) % 360) + 360) % 360,
  }
}

/** A point held inside the drawing: a hand that has left the canvas still drags at its edge. */
const onCanvas = (view: SkyView, point: { x: number; y: number }): { x: number; y: number } => ({
  x: Math.min(view.width - 1, Math.max(1, point.x)),
  y: Math.min(view.height - 1, Math.max(1, point.y)),
})

/**
 * The altitude up to which the sky is followed exactly, and what that costs in azimuth: at
 * the zenith every azimuth meets, so holding a point under the finger there turns the whole
 * chart round (docs/sky.md section 17.29).
 */
const SPIN_ALT = 75
const SPIN_GAIN = 1 / Math.cos(SPIN_ALT * RAD)

/**
 * Where the view goes when a grab at one point of the canvas is dragged to another: the two
 * points are unprojected and the difference taken, so the sky stays under the finger. A fixed
 * number of degrees per pixel does not - the wider the field and the further from the middle,
 * the further the sky slides away from the hand.
 *
 * Two things keep a drag from running away with the chart:
 *
 * - the hand is held to the canvas. A pointer dragged past the edge keeps its capture and goes
 *   on sending moves; unprojected it is nothing, and the view answered was the view the drag
 *   STARTED from - the sky jumped home mid-drag and stayed there (measured: 23 degrees of
 *   altitude in one step, section 17.29).
 * - the turn is capped. Near the zenith a small sideways drag asks for an enormous turn of the
 *   azimuth (measured: 33 degrees for 42 px with the view 85 degrees up), and the chart spins
 *   round under the hand. The view may turn by what the same drag would need at SPIN_ALT and
 *   no further: below that altitude nothing changes, above it the grabbed point slides rather
 *   than the chart spinning.
 *
 * Within two degrees of the zenith the azimuth of the grabbed point means nothing - every
 * direction meets there - so the turn is left alone and only the altitude follows the hand.
 */
export function dragTo(
  view: SkyView,
  from: { x: number; y: number },
  to: { x: number; y: number },
): { az0: number; alt0: number } {
  const hand = onCanvas(view, from)
  const target = onCanvas(view, to)
  const grabbed = unproject(view, hand.x, hand.y)
  if (grabbed === null) return { az0: view.az0, alt0: view.alt0 }
  const asked = unproject(view, target.x, target.y)
  // How far the hand has taken the sky, and so how far the view may turn to follow it.
  const maxTurn = asked === null ? 360 : Math.max(separationAltAz(grabbed, asked) * SPIN_GAIN, 0.01)
  let az0 = view.az0
  let alt0 = view.alt0
  // Corrected over and over, not once. Taking the difference of the two directions a single
  // time is only right near the middle of the view at a low altitude: tipping the view is
  // not a shift in altitude for a point off the axis, and measured at a 140-degree field
  // with the view 70 degrees up, one step left the grabbed star 350 px from the hand. Each
  // turn re-measures where the grabbed sky now lies and corrects again; eight close every
  // case this pane allows to under a third of a pixel, except where the view runs into the
  // zenith, which no turn can get past.
  for (let turn = 0; turn < 8; turn++) {
    const here = { ...view, az0, alt0 }
    const at = project(here, grabbed.alt, grabbed.az)
    const want = unproject(here, target.x, target.y)
    const has = at === null ? null : unproject(here, at.x, at.y)
    if (want === null || has === null) break
    // Near the pole the azimuth of a direction means nothing, and no turn of the view can
    // bring it anywhere: the altitude alone follows the hand.
    const spinnable = Math.abs(want.alt) < 88 && Math.abs(has.alt) < 88
    const nextAlt = Math.min(89, Math.max(-89, alt0 - (want.alt - has.alt)))
    const dAz = spinnable ? ((want.az - has.az + 540) % 360) - 180 : 0
    const nextAz = (((az0 - dAz) % 360) + 360) % 360
    if (Math.abs(nextAlt - alt0) < 1e-4 && Math.abs(dAz) < 1e-4) {
      alt0 = nextAlt
      az0 = nextAz
      break
    }
    alt0 = nextAlt
    az0 = nextAz
  }
  const turned = ((az0 - view.az0 + 540) % 360) - 180
  if (Math.abs(turned) > maxTurn) {
    az0 = (((view.az0 + Math.sign(turned) * maxTurn) % 360) + 360) % 360
  }
  return { az0, alt0 }
}

/**
 * The aim that keeps the sky under the pointer where it is as the field changes: zooming
 * with the wheel moves the view toward what is being looked at, as dragging keeps the sky
 * under the finger (above). Corrected over and over for the same reason `dragTo` is - the
 * tip of the view is not a shift in altitude for a point off the axis.
 */
export function zoomAt(
  view: SkyView,
  fov: number,
  at: { x: number; y: number },
): { az0: number; alt0: number } {
  const grabbed = unproject(view, at.x, at.y)
  if (grabbed === null) return { az0: view.az0, alt0: view.alt0 }
  let az0 = view.az0
  let alt0 = view.alt0
  for (let turn = 0; turn < 8; turn++) {
    const under = unproject({ ...view, fov, az0, alt0 }, at.x, at.y)
    if (under === null) break
    // Near the pole the azimuth of a direction means nothing, as in `dragTo`.
    const spinnable = Math.abs(grabbed.alt) < 88 && Math.abs(under.alt) < 88
    const dAlt = grabbed.alt - under.alt
    const dAz = spinnable ? ((grabbed.az - under.az + 540) % 360) - 180 : 0
    alt0 = Math.min(89, Math.max(-89, alt0 + dAlt))
    az0 = (((az0 + dAz) % 360) + 360) % 360
    if (Math.abs(dAlt) < 1e-4 && Math.abs(dAz) < 1e-4) break
  }
  return { az0, alt0 }
}
