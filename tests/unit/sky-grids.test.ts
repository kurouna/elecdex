import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import { makeFrame } from '../../src/renderer/widgets/sky/frame.js'
import type { Path } from '../../src/renderer/widgets/sky/grids.js'
import {
  ecliptic,
  equatorialGrid,
  galacticEquator,
  horizonGrid,
  meridian,
} from '../../src/renderer/widgets/sky/grids.js'
import { type SkyView, unproject } from '../../src/renderer/widgets/sky/projection.js'

/**
 * The lines that are not in any catalogue (grids.ts). They are walked in two-degree steps,
 * and in the narrowest field two degrees is most of the canvas: a line crossing the view
 * has to be kept whole, or it is drawn between the two steps nearest the middle and stops
 * (docs/sky.md section 17.27).
 */

const sky = wrap(Astronomy)
const TOKYO = { lat: 35.6895, lon: 139.6917, heightM: 40 }
const frame = makeFrame(sky, new Date('2026-11-29T12:00:00Z'), TOKYO, true)

const WIDTH = 1200
const HEIGHT = 800

const view = (fov: number, over: Partial<SkyView> = {}): SkyView => ({
  mode: 'view',
  width: WIDTH,
  height: HEIGHT,
  az0: 180,
  alt0: 40,
  fov,
  ...over,
})

/** How far up and down the canvas the line reaches, over every run of it. */
const reach = (paths: Path[]): { top: number; bottom: number } => {
  const ys = paths.flat().map((p) => p.y)
  return { top: Math.min(...ys), bottom: Math.max(...ys) }
}

describe('a line that crosses the view is drawn across it', () => {
  it('carries the meridian past both edges in the narrowest field', () => {
    // Measured before the fix: 200..600 at three degrees and 100..700 at six, on a canvas
    // 800 tall - the line simply stopped a hundred pixels short of each edge.
    for (const fov of [3, 6, 12, 60]) {
      const { top, bottom } = reach(meridian(view(fov)))
      expect(top, `meridian top at ${fov}`).toBeLessThanOrEqual(0)
      expect(bottom, `meridian bottom at ${fov}`).toBeGreaterThanOrEqual(HEIGHT)
    }
  })

  it('still draws the ecliptic when one step is wider than the canvas', () => {
    // It was gone altogether below about twenty degrees: no two steps in a row landed
    // within the margin, so every run was a single point and was thrown away.
    const paths = ecliptic(view(3, { az0: 170, alt0: 30 }), frame)
    expect(paths.length).toBeGreaterThan(0)
    expect(paths.flat().length).toBeGreaterThan(1)
  })

  it('draws the galactic equator and the grids at the same field', () => {
    const narrow = view(3, { az0: 60, alt0: 35 })
    expect(galacticEquator(narrow, frame).flat().length).toBeGreaterThan(1)
    expect(horizonGrid(view(3, { alt0: 10 })).lines.flat().length).toBeGreaterThan(1)
    expect(equatorialGrid(narrow, frame).lines.flat().length).toBeGreaterThan(1)
  })

  /** Every point of these lines that lands on the canvas, with the sky it stands for. */
  const onCanvas = (v: SkyView, paths: Path[]): { alt: number; az: number }[] =>
    paths
      .flat()
      .filter((p) => p.x >= 0 && p.x <= v.width && p.y >= 0 && p.y <= v.height)
      .map((p) => unproject(v, p.x, p.y))
      .filter((sky): sky is { alt: number; az: number } => sky !== null)

  const everyLine = (v: SkyView): Path[] => [
    ...equatorialGrid(v, frame).lines,
    ...equatorialGrid(v, frame).equator,
    ...ecliptic(v, frame),
    ...galacticEquator(v, frame),
    ...meridian(v),
  ]

  it('draws nothing on the canvas in a view that looks into the ground', () => {
    // The chart draws the sky above the horizon (section 2.1). A grid hanging under the
    // skyline where no star is drawn reads as a chart that has lost its stars
    // (docs/sky.md section 17.28).
    const down = view(60, { alt0: -45 })
    expect(onCanvas(down, everyLine(down))).toEqual([])
  })

  it('cuts a line at the horizon, not at the step before it', () => {
    // Two degrees is a step, and a step is eight pixels on the whole sky and most of the
    // canvas in the narrowest view: cut at the step, the grid stops short of the skyline.
    const low = view(30, { az0: 90, alt0: 5 })
    const seen = onCanvas(low, everyLine(low))
    expect(seen.length).toBeGreaterThan(10)
    for (const sky of seen) expect(sky.alt).toBeGreaterThan(-0.6)
    // And something reaches it: the cut itself, half a degree under the true horizon.
    expect(seen.filter((sky) => Math.abs(sky.alt + 0.5) < 0.15).length).toBeGreaterThan(0)
  })

  it('keeps the whole sky inside its circle, where off the chart means under the horizon', () => {
    // ALL SKY is a disc, and a point past the rim is a direction under the horizon: there
    // the line must still be cut, which is why the wide projection is for VIEW alone.
    const whole = { mode: 'all', width: WIDTH, height: HEIGHT, az0: 0, alt0: 0, fov: 60 } as const
    // The disc, and the half-degree of refraction the chart draws past it (HORIZON_FLOOR).
    const rim = ((Math.min(WIDTH, HEIGHT) / 2 - 6 - 12) * 90.5) / 90
    const points = [
      ...equatorialGrid(whole, frame).lines.flat(),
      ...ecliptic(whole, frame).flat(),
      ...galacticEquator(whole, frame).flat(),
      ...meridian(whole).flat(),
    ]
    expect(points.length).toBeGreaterThan(50)
    for (const p of points) {
      expect(Math.hypot(p.x - WIDTH / 2, p.y - HEIGHT / 2)).toBeLessThanOrEqual(rim + 1)
    }
  })
})
