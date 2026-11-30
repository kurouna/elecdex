import { airmass, norm360 } from './astro.js'
import { starRgb } from './colour.js'
import type { BodyName } from './ephemeris.js'
import { PLANETS } from './ephemeris.js'
import { extinction, starRadius } from './extinction.js'
import type { SkyFrame } from './frame.js'
import { drawMoonDisc } from './moon-disc.js'
import { type Palette, starInk } from './palette.js'
import { project, projectWide, type SkyView } from './projection.js'

/**
 * The Sun, the Moon and the planets on the chart.
 *
 * Their places come from the ephemeris through the same door as everything else (frame.ts):
 * apparent, of date, and from the ground rather than from the centre of the Earth - the
 * Moon's parallax alone is a degree, two Moon widths, and a chart that skips it is wrong
 * where anyone can see.
 *
 * Their colours are their own, as the stars' are: each carries the colour index it really
 * has, so the same `starInk` that colours a star by its temperature colours Mars red and
 * Neptune blue, and dims them all on a printed chart.
 */

/** Kilometres in an astronomical unit, for turning a distance into an apparent size. */
const AU_KM = 149_597_870.7

interface BodyLook {
  /** The colour index the body would be measured at. */
  bv: number
  /** Its diameter in kilometres, for the bodies big enough to draw as discs. */
  diameterKm?: number
}

const LOOK: Record<BodyName, BodyLook> = {
  Sun: { bv: 0.65, diameterKm: 1_392_700 },
  Moon: { bv: 0.92, diameterKm: 3474.8 },
  Mercury: { bv: 0.93 },
  Venus: { bv: 0.82 },
  Mars: { bv: 1.4 },
  Jupiter: { bv: 0.83 },
  Saturn: { bv: 1.09 },
  Uranus: { bv: 0.56 },
  Neptune: { bv: 0.41 },
}

/** The bodies a chart draws, in the order they are drawn (brightest last, over the rest). */
export const DRAWN: readonly BodyName[] = [...PLANETS, 'Moon', 'Sun']

export interface BodyOnChart {
  name: BodyName
  x: number
  y: number
  /** The radius it was drawn at, in CSS pixels: the picking and the labels use it. */
  r: number
  alt: number
  az: number
  magnitude: number
}

/**
 * The apparent radius of a body in degrees, or null for one that is a point at any zoom
 * this chart offers (every planet: Jupiter at its best is 50 arcseconds, which is half a
 * pixel in the narrowest field).
 */
function apparentRadius(name: BodyName, distanceAu: number): number | null {
  const km = LOOK[name].diameterKm
  if (km === undefined || distanceAu <= 0) return null
  return (Math.atan(km / 2 / (distanceAu * AU_KM)) * 180) / Math.PI
}

export interface BodyScene {
  view: SkyView
  frame: SkyFrame
  palette: Palette
  limit: number
  /** Degrees of sky to a CSS pixel at the middle of the view, for the real-size discs. */
  degreesPerPixel: number
}

/**
 * Draws them, and answers where each landed so the names and the picking can use the same
 * places the eye sees.
 */
export function drawBodies(ctx: CanvasRenderingContext2D, scene: BodyScene): BodyOnChart[] {
  const out: BodyOnChart[] = []
  const sun = scene.frame.body('Sun')
  for (const name of DRAWN) {
    const place = scene.frame.body(name)
    if (place.alt < -1) continue
    // Wide: at three degrees the Moon is a third of the long side, so its disc is still
    // on the chart when its middle is not (projection.ts).
    const point = projectWide(scene.view, place.alt, place.az)
    if (point === null) continue
    const look = LOOK[name]
    const lit = scene.frame.illumination(name)
    // The planets do not follow the magnitude slider: Neptune is 7.8 and would never be
    // drawn, and the slider is about how deep the star catalogue is read (docs/sky.md §9).
    const seen = lit.magnitude + extinction(airmass(place.alt))
    const symbol = Math.max(1.6, starRadius(seen, Math.max(scene.limit, 2), 1))
    const degrees = apparentRadius(name, place.distanceAu)
    // A disc once the view is close enough for its real size to beat the symbol; the Moon
    // at a twelve-degree field is thirty pixels across, and anyone who knows the sky can
    // tell a chart that still draws it as a dot.
    const real = degrees === null ? 0 : degrees / scene.degreesPerPixel
    const r = Math.max(symbol, real)
    const ink = starInk(scene.palette, look.bv, 1)
    if (name === 'Moon') {
      drawMoonDisc(ctx, {
        x: point.x,
        y: point.y,
        r,
        lit: lit.fraction,
        tilt: sunTilt(scene, place.alt, place.az, sun.alt, sun.az, point),
        bright: ink,
        dark: scene.palette.light ? scene.palette.muted : `rgba(90,100,120,0.55)`,
      })
    } else {
      if (name === 'Sun' && !scene.palette.light) glow(ctx, point.x, point.y, r, look.bv)
      ctx.fillStyle = ink
      ctx.beginPath()
      ctx.arc(point.x, point.y, r, 0, Math.PI * 2)
      ctx.fill()
      if (name === 'Saturn') ring(ctx, point.x, point.y, r, lit.ringTilt ?? 0, ink)
    }
    out.push({
      name,
      x: point.x,
      y: point.y,
      r,
      alt: place.alt,
      az: place.az,
      magnitude: lit.magnitude,
    })
  }
  return out
}

/**
 * The light the Sun spills round itself, so it reads as the Sun and not as a yellow dot.
 * In its own colour, not a second warm one invented here: the sky at dusk is the one place
 * the chart leaves the theme (docs/sky.md section 5.2), and one is enough.
 */
function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, bv: number): void {
  const [red, green, blue] = starRgb(bv)
  const halo = ctx.createRadialGradient(x, y, r * 0.8, x, y, r * 6)
  halo.addColorStop(0, `rgba(${red},${green},${blue},0.4)`)
  halo.addColorStop(1, 'transparent')
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(x, y, r * 6, 0, Math.PI * 2)
  ctx.fill()
}

/**
 * Saturn's ring. At every field this chart offers the planet itself is under a pixel, so
 * this is the ring as a symbol rather than as a measurement: the right shape, flattened by
 * the tilt the ephemeris gives, so Saturn is the one planet you can pick out by looking.
 */
function ring(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  tiltDegrees: number,
  ink: string,
): void {
  const open = Math.abs(Math.sin((tiltDegrees * Math.PI) / 180))
  ctx.strokeStyle = ink
  ctx.lineWidth = Math.max(0.6, r * 0.3)
  ctx.beginPath()
  ctx.ellipse(x, y, r * 2.3, Math.max(0.4, r * 2.3 * open), -0.35, 0, Math.PI * 2)
  ctx.stroke()
}

/**
 * Which way the Sun lies from the Moon, on the screen. Exported for the test that holds it:
 * on a fisheye, and in the southern hemisphere, a wrong answer here turns the Moon over.
 *
 * Found by stepping a little along the great circle from the Moon towards the Sun and
 * projecting that point: the position angle minus the parallactic angle is only right on a
 * projection whose up is the zenith, and on a fisheye of the whole sky - or anywhere in the
 * southern hemisphere - it is visibly wrong (docs/sky.md section 5.5).
 */
export function sunTilt(
  scene: BodyScene,
  alt: number,
  az: number,
  sunAlt: number,
  sunAz: number,
  at: { x: number; y: number },
): number {
  const rad = Math.PI / 180
  const unit = (a: number, z: number): [number, number, number] => [
    Math.cos(a * rad) * Math.sin(z * rad),
    Math.cos(a * rad) * Math.cos(z * rad),
    Math.sin(a * rad),
  ]
  const m = unit(alt, az)
  const s = unit(sunAlt, sunAz)
  const dot = m[0] * s[0] + m[1] * s[1] + m[2] * s[2]
  // The part of the Sun's direction that is across the line of sight: the tangent of the
  // great circle joining them.
  const tangent: [number, number, number] = [
    s[0] - dot * m[0],
    s[1] - dot * m[1],
    s[2] - dot * m[2],
  ]
  const length = Math.hypot(tangent[0], tangent[1], tangent[2])
  if (length < 1e-9) return 0
  const step = 0.005
  const p: [number, number, number] = [
    m[0] + (tangent[0] / length) * step,
    m[1] + (tangent[1] / length) * step,
    m[2] + (tangent[2] / length) * step,
  ]
  const n = Math.hypot(p[0], p[1], p[2])
  // `whole`: 0.005 radians is 0.29 degrees, and this step is taken to measure an ANGLE, not
  // to draw anything. Without it, a Moon drawn within 0.29 degrees of the chart's floor had
  // its step land below the floor, `project` answered null, and the terminator fell flat on
  // its side for the last third of a degree before moonset (docs/sky.md section 17.23).
  const towards = project(
    scene.view,
    (Math.asin(p[2] / n) * 180) / Math.PI,
    norm360((Math.atan2(p[0] / n, p[1] / n) * 180) / Math.PI),
    true,
  )
  if (towards === null) return 0
  return Math.atan2(towards.y - at.y, towards.x - at.x)
}
