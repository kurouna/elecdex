import { crossing, galToEq, norm360 } from './astro.js'
import type { SkyFrame } from './frame.js'
import { HORIZON_FLOOR, type Projected, project, projectWide, type SkyView } from './projection.js'

/**
 * The lines that are not in any catalogue: the two coordinate grids, the ecliptic, the
 * galactic equator, the meridian, and the four points worth a mark.
 *
 * Which frame each is drawn in matters and is not the same for all of them. The equatorial
 * grid, the ecliptic and the equinox belong to the equator of date - the frame the chart
 * itself is in - so they go through `frame.fromOfDate`. The galactic equator and the
 * galactic centre are defined on the J2000 equator, so they go through `frame.fromJ2000`
 * and are carried forward like a star.
 */

export type GridKind = 'horizon' | 'equatorial' | 'off'

/** A run of points on the canvas, already broken where the projection could not follow. */
export type Path = Projected[]

const STEP = 2

/** The obliquity of the ecliptic at a date, in degrees (IAU 1976, enough for a line). */
export function obliquity(at: Date): number {
  const t = (at.getTime() / 86_400_000 + 2440587.5 - 2451545.0) / 36525
  return 23.439291 - 0.0130042 * t - 1.64e-7 * t * t
}

/**
 * A great or small circle, walked in two-degree steps and cut at the horizon.
 *
 * The cut is searched between the two steps either side of it, not taken at the step
 * itself (docs/sky.md section 5.5: a line that crosses the horizon is cut there, not
 * dropped and not left short of it). Two degrees is eight pixels on the whole-sky chart
 * and most of the canvas in the narrowest view, so the difference is the difference
 * between a grid that meets the skyline and one that stops wherever a step happened to
 * land.
 */
function walk(
  view: SkyView,
  at: (step: number) => { alt: number; az: number } | null,
  steps: number,
): Path[] {
  const paths: Path[] = []
  let run: Path = []
  // Wide: a line is clipped by the canvas, not cut short by it (projection.ts).
  const put = (sky: { alt: number; az: number }): void => {
    const point = projectWide(view, sky.alt, sky.az)
    if (point !== null) run.push(point)
  }
  const altAt = (t: number): number => at(t)?.alt ?? Number.NaN
  let before: { alt: number; az: number } | null = null
  for (let i = 0; i <= steps; i++) {
    const sky = at(i)
    const up = sky !== null && sky.alt >= HORIZON_FLOOR
    if (up && before === null && i > 0 && at(i - 1) !== null) {
      // Coming up out of the ground: start the run at the skyline.
      const cut = at(crossing((t) => -altAt(t), i - 1, i, -HORIZON_FLOOR))
      if (cut !== null) put(cut)
    }
    if (up && sky !== null) put(sky)
    if (!up) {
      // Going into the ground: end the run there, and keep what came before.
      if (before !== null && sky !== null) {
        const cut = at(crossing(altAt, i - 1, i, HORIZON_FLOOR))
        if (cut !== null) put(cut)
      }
      if (run.length > 1) paths.push(run)
      run = []
    }
    before = up ? sky : null
  }
  if (run.length > 1) paths.push(run)
  return paths
}

/** The lines of constant altitude and azimuth: what the eye measures the sky in. */
export function horizonGrid(view: SkyView): {
  lines: Path[]
  labels: { text: string; at: Projected }[]
} {
  const lines: Path[] = []
  const labels: { text: string; at: Projected }[] = []
  for (let az = 0; az < 360; az += 15) {
    lines.push(...walk(view, (i) => ({ alt: i * STEP, az }), Math.round(90 / STEP)))
  }
  for (let alt = 0; alt <= 80; alt += 15) {
    lines.push(...walk(view, (i) => ({ alt, az: i * STEP }), Math.round(360 / STEP)))
    if (alt > 0) {
      const at = project(view, alt, 180)
      if (at !== null) labels.push({ text: `${alt}°`, at })
    }
  }
  return { lines, labels }
}

/**
 * The hour circles and parallels of the equator of date, with the equator itself and the
 * meridian apart so the drawing can weight them. The numbers go on: a grid without them is
 * decoration (docs/sky.md section 2).
 */
export function equatorialGrid(
  view: SkyView,
  frame: SkyFrame,
): { lines: Path[]; equator: Path[]; labels: { text: string; at: Projected }[] } {
  const lines: Path[] = []
  const equator: Path[] = []
  const labels: { text: string; at: Projected }[] = []
  for (let hour = 0; hour < 24; hour += 2) {
    const ra = hour * 15
    lines.push(
      ...walk(
        view,
        (i) => {
          const dec = -88 + i * STEP
          return dec > 88 ? null : frame.fromOfDate(ra, dec)
        },
        Math.round(176 / STEP),
      ),
    )
    // The hour, where the circle crosses the equator and is still on the chart.
    const onEquator = frame.fromOfDate(ra, 0)
    const at = project(view, onEquator.alt, onEquator.az)
    if (at !== null) labels.push({ text: `${hour}h`, at })
  }
  for (let dec = -75; dec <= 75; dec += 15) {
    if (dec === 0) continue
    const ring = walk(view, (i) => frame.fromOfDate(i * STEP, dec), Math.round(360 / STEP))
    lines.push(...ring)
    if (dec % 30 === 0 && dec !== 0) {
      const sky = frame.fromOfDate(norm360(frame.lst), dec)
      const at = project(view, sky.alt, sky.az)
      if (at !== null) labels.push({ text: `${dec > 0 ? '+' : ''}${dec}°`, at })
    }
  }
  equator.push(...walk(view, (i) => frame.fromOfDate(i * STEP, 0), Math.round(360 / STEP)))
  return { lines, equator, labels }
}

/**
 * The meridian, drawn whatever the grid is: south is where everything transits.
 *
 * Up the southern half to the zenith and down the northern half. The altitude has to come
 * back down past the zenith: left climbing, an altitude of 90.5 degrees is the same
 * direction as 89.5 degrees on the other side, so the northern half silently retraced the
 * southern one and the line stopped at the zenith (found in the phase 1 review).
 */
export const meridian = (view: SkyView): Path[] =>
  walk(view, (i) => ({ alt: i <= 90 ? -0.5 + i : 179.5 - i, az: i <= 90 ? 180 : 0 }), 181)

/** The ecliptic of date: the Sun's road, and near enough the Moon's and the planets'. */
export function ecliptic(view: SkyView, frame: SkyFrame): Path[] {
  const e = (obliquity(frame.at) * Math.PI) / 180
  return walk(
    view,
    (i) => {
      const lon = (i * STEP * Math.PI) / 180
      const ra = (Math.atan2(Math.cos(e) * Math.sin(lon), Math.cos(lon)) * 180) / Math.PI
      const dec = (Math.asin(Math.sin(e) * Math.sin(lon)) * 180) / Math.PI
      return frame.fromOfDate(norm360(ra), dec)
    },
    Math.round(360 / STEP),
  )
}

/** The galactic equator, which is defined on the J2000 equator and carried forward from it. */
export const galacticEquator = (view: SkyView, frame: SkyFrame): Path[] =>
  walk(
    view,
    (i) => {
      const eq = galToEq(i * STEP, 0)
      return frame.fromJ2000(eq.ra, eq.dec)
    },
    Math.round(360 / STEP),
  )

export interface SkyMark {
  text: string
  at: Projected
}

/** The four points a chart should be able to show: the poles, the equinox, the centre. */
export function marks(view: SkyView, frame: SkyFrame): SkyMark[] {
  const out: SkyMark[] = []
  const add = (text: string, sky: { alt: number; az: number }): void => {
    const at = project(view, sky.alt, sky.az)
    if (at !== null) out.push({ text, at })
  }
  add('NCP', frame.fromOfDate(0, 90))
  add('SCP', frame.fromOfDate(0, -90))
  // Spelt out, not the astrological sign: that glyph comes out of the font as a colour
  // emoji on Windows, and a chart does not want one.
  add('EQX', frame.fromOfDate(0, 0))
  // Sagittarius A*, which is (0, 0) in galactic coordinates by definition.
  const centre = galToEq(0, 0)
  add('GC', frame.fromJ2000(centre.ra, centre.dec))
  return out
}
