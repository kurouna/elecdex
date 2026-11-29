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

const RAD = Math.PI / 180
const DEG = 180 / Math.PI

/** Altitudes below this are under the horizon by more than refraction can lift: not drawn. */
export const HORIZON_FLOOR = -0.5

/** The narrowest and widest VIEW, in degrees across the long side. */
export const FOV_MIN = 12
export const FOV_MAX = 140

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

/** A direction over the observer, onto the canvas, or null when this view does not show it. */
export function project(view: SkyView, alt: number, az: number): Projected | null {
  const frame = frameOf(view)
  if (view.mode === 'all') {
    if (alt < HORIZON_FLOOR) return null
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
  if (outside(view, sx, sy)) return null
  return { x: sx, y: sy, k }
}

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

/**
 * Where the view goes when a grab at one point of the canvas is dragged to another: the two
 * points are unprojected and the difference taken, so the sky stays under the finger. A fixed
 * number of degrees per pixel does not - the wider the field and the further from the middle,
 * the further the sky slides away from the hand.
 *
 * Within two degrees of the zenith the azimuth of the grabbed point means nothing - every
 * direction meets there - so the turn is left alone and only the altitude follows the hand.
 */
export function dragTo(
  view: SkyView,
  from: { x: number; y: number },
  to: { x: number; y: number },
): { az0: number; alt0: number } {
  const a = unproject(view, from.x, from.y)
  const b = unproject(view, to.x, to.y)
  if (a === null || b === null) return { az0: view.az0, alt0: view.alt0 }
  const alt0 = Math.min(89, Math.max(-89, view.alt0 - (b.alt - a.alt)))
  if (Math.abs(a.alt) > 88 || Math.abs(b.alt) > 88) return { az0: view.az0, alt0 }
  const dAz = ((b.az - a.az + 540) % 360) - 180
  return { az0: (((view.az0 - dAz) % 360) + 360) % 360, alt0 }
}
