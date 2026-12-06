import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import { norm360, refraction, separation } from '../../src/renderer/widgets/sky/astro.js'
import type { Place } from '../../src/renderer/widgets/sky/ephemeris.js'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import { frameKey, makeFrame } from '../../src/renderer/widgets/sky/frame.js'
import { equatorialGrid, meridian } from '../../src/renderer/widgets/sky/grids.js'
import type { SkyView } from '../../src/renderer/widgets/sky/projection.js'

/**
 * The one door (docs/sky.md section 4.1) and the lines that are not in any catalogue.
 *
 * The chart's promise is that everything on it is in one coordinate system. The drawing's
 * hot loop cannot call the door for each of nine thousand stars - it applies the same matrix
 * itself - so the test that keeps the promise is this one: the loop's arithmetic, written
 * out again here, must give what the door gives.
 */

const sky = wrap(Astronomy)
const TOKYO: Place = { lat: 35.6895, lon: 139.6917, heightM: 40 }
const DEG = 180 / Math.PI

/** What draw.ts's `stars` does to one star, in the same order it does it. */
function asTheLoopDoes(
  frame: ReturnType<typeof makeFrame>,
  v: readonly [number, number, number],
): { alt: number; az: number } {
  const m = frame.matrix
  const [ab0, ab1, ab2] = frame.aberration
  const [x, y, z] = v
  const east = m[0][0] * x + m[0][1] * y + m[0][2] * z + ab0
  const north = m[1][0] * x + m[1][1] * y + m[1][2] * z + ab1
  const up = m[2][0] * x + m[2][1] * y + m[2][2] * z + ab2
  const length = Math.hypot(east, north, up)
  let alt = Math.asin(Math.min(1, Math.max(-1, up / length))) * DEG
  if (frame.refract) alt += refraction(alt)
  return { alt, az: norm360(Math.atan2(east, north) * DEG) }
}

const unit = (ra: number, dec: number): [number, number, number] => [
  Math.cos(dec / DEG) * Math.cos(ra / DEG),
  Math.cos(dec / DEG) * Math.sin(ra / DEG),
  Math.sin(dec / DEG),
]

describe('the one door', () => {
  it('gives the drawing exactly what the drawing works out for itself', () => {
    for (const iso of ['2026-11-29T12:00:00Z', '2027-06-21T03:00:00Z']) {
      for (const place of [TOKYO, { lat: -33.8688, lon: 151.2093, heightM: 58 }]) {
        for (const refract of [true, false]) {
          const frame = makeFrame(sky, new Date(iso), place, refract)
          for (const ra of [0, 88.8, 201, 310]) {
            for (const dec of [-70, -10, 0, 45, 85]) {
              const v = unit(ra, dec)
              const door = frame.fromVector(v)
              const loop = asTheLoopDoes(frame, v)
              expect(loop.alt, `${iso} ${ra} ${dec}`).toBeCloseTo(door.alt, 9)
              if (Math.abs(door.alt) < 89.9) expect(loop.az).toBeCloseTo(door.az, 7)
            }
          }
        }
      }
    }
  })

  it('agrees with itself whichever way a position is handed in', () => {
    const frame = makeFrame(sky, new Date('2026-11-29T12:00:00Z'), TOKYO, true)
    for (const [ra, dec] of [
      [101.287, -16.716],
      [0, 60],
      [280, -40],
    ]) {
      const a = frame.fromJ2000(ra ?? 0, dec ?? 0)
      const b = frame.fromVector(unit(ra ?? 0, dec ?? 0))
      expect(a.alt).toBeCloseTo(b.alt, 9)
      expect(a.az).toBeCloseTo(b.az, 9)
    }
  })

  it('puts a star where the library puts the same star', () => {
    // The whole pipeline against a second implementation: aberration in J2000, the rotation
    // to the equinox of date, apparent sidereal time, the latitude.
    const at = new Date('2026-11-29T15:00:00Z')
    const frame = makeFrame(sky, at, TOKYO, false)
    const star = { ra: 101.287155, dec: -16.716116 }
    Astronomy.DefineStar(Astronomy.Body.Star1, star.ra / 15, star.dec, 1000)
    const observer = new Astronomy.Observer(TOKYO.lat, TOKYO.lon, TOKYO.heightM)
    const eq = Astronomy.Equator(Astronomy.Body.Star1, at, observer, true, true)
    const theirs = Astronomy.Horizon(at, observer, eq.ra, eq.dec)
    const mine = frame.fromJ2000(star.ra, star.dec)
    expect(Math.abs(mine.alt - theirs.altitude) * 3600).toBeLessThan(5)
    expect(Math.abs(mine.az - theirs.azimuth) * 3600).toBeLessThan(10)
  })

  it('carries the aberration, and only as far as it reaches', () => {
    const at = new Date('2026-03-20T12:00:00Z')
    const frame = makeFrame(sky, at, TOKYO, false)
    const v = frame.aberration
    // The Earth's speed over the speed of light: 20.5 arcseconds at most.
    expect(Math.hypot(v[0], v[1], v[2]) * 3600 * DEG).toBeLessThan(21)
    expect(Math.hypot(v[0], v[1], v[2]) * 3600 * DEG).toBeGreaterThan(19)
  })

  it('answers an of-date position without carrying it from J2000 again', () => {
    const frame = makeFrame(sky, new Date('2026-11-29T12:00:00Z'), TOKYO, false)
    // The pole of date is overhead at the latitude, whatever the precession has done to
    // where J2000's pole now points.
    const pole = frame.fromOfDate(0, 90)
    expect(pole.alt).toBeCloseTo(TOKYO.lat, 6)
    const poleFromJ2000 = frame.fromJ2000(0, 90)
    // A quarter of a century apart: the two poles are not the same direction.
    expect(separation({ ra: 0, dec: pole.alt }, { ra: 0, dec: poleFromJ2000.alt })).toBeGreaterThan(
      0.001,
    )
  })
})

const view: SkyView = { mode: 'all', width: 600, height: 600, az0: 0, alt0: 45, fov: 60 }

describe('the lines the chart draws itself', () => {
  it('draws the meridian over the pole, not twice up the same side', () => {
    const frame = makeFrame(sky, new Date('2026-11-29T12:00:00Z'), TOKYO, false)
    void frame
    const paths = meridian(view)
    const points = paths.flat()
    expect(points.length).toBeGreaterThan(100)
    const xs = points.map((p) => p.x)
    const ys = points.map((p) => p.y)
    // South is the bottom of the chart and north the top: a meridian that stopped at the
    // zenith would reach only one of them (it did, until the phase 1 review).
    expect(Math.max(...ys)).toBeGreaterThan(550)
    expect(Math.min(...ys)).toBeLessThan(50)
    // And it is a straight line down the middle, not a loop.
    for (const x of xs) expect(Math.abs(x - 300)).toBeLessThan(1)
  })

  it('puts the equator of date on the chart once', () => {
    const frame = makeFrame(sky, new Date('2026-11-29T12:00:00Z'), TOKYO, false)
    const grid = equatorialGrid(view, frame)
    expect(grid.equator.length).toBeGreaterThan(0)
    // The equator belongs to the equator, not to the parallels beside it: walking it twice
    // was 181 wasted positions a frame.
    const equatorPoints = grid.equator.flat().length
    expect(equatorPoints).toBeLessThan(200)
    // Every parallel is drawn, and the labels name the hours.
    expect(grid.labels.some((l) => l.text === '0h')).toBe(true)
    expect(grid.labels.some((l) => l.text === '+30°' || l.text === '-30°')).toBe(true)
  })
})

describe('the key a kept frame is found by', () => {
  const at = new Date('2026-11-29T12:00:00Z')

  it('changes when any argument of makeFrame does', () => {
    // The page keeps the last frame and reuses it while the key is the same. Leave one
    // argument out of the key and a drag redraws with the figures of another moment,
    // another observer or another atmosphere - the one the frame happened to be built for.
    const base = frameKey(at, TOKYO, true)
    const others = [
      frameKey(new Date(at.getTime() + 1000), TOKYO, true),
      frameKey(at, { ...TOKYO, lat: TOKYO.lat + 0.01 }, true),
      frameKey(at, { ...TOKYO, lon: TOKYO.lon + 0.01 }, true),
      frameKey(at, { ...TOKYO, heightM: 4205 }, true),
      frameKey(at, TOKYO, false),
    ]
    for (const other of others) expect(other).not.toBe(base)
    expect(new Set(others).size).toBe(others.length)
  })

  it('is the same key for the same frame', () => {
    expect(frameKey(at, { ...TOKYO }, true)).toBe(frameKey(new Date(at.getTime()), TOKYO, true))
  })
})
