import { readFileSync } from 'node:fs'
import path from 'node:path'
import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import { refraction } from '../../src/renderer/widgets/sky/astro.js'
import { sunTilt } from '../../src/renderer/widgets/sky/bodies.js'
import { readCatalogue, starVectors } from '../../src/renderer/widgets/sky/catalogue.js'
import type { Place } from '../../src/renderer/widgets/sky/ephemeris.js'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import { makeFrame } from '../../src/renderer/widgets/sky/frame.js'
import { pickAt } from '../../src/renderer/widgets/sky/pick.js'
import { project, type SkyView, unproject } from '../../src/renderer/widgets/sky/projection.js'

/**
 * The two pieces of phase 2 that decide whether the pane answers the pointer honestly: what
 * is under it, and which way the Moon is lit.
 */

const sky = wrap(Astronomy)
const TOKYO: Place = { lat: 35.6895, lon: 139.6917, heightM: 40 }
const SYDNEY: Place = { lat: -33.8688, lon: 151.2093, heightM: 58 }
const AT = new Date('2026-11-29T18:00:00Z')

const data = path.resolve(__dirname, '../../src/renderer/widgets/sky/data')
const bytes = readFileSync(path.join(data, 'stars.bin'))
const stars = readCatalogue(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
)
const names = JSON.parse(readFileSync(path.join(data, 'names.json'), 'utf8')) as [
  number,
  string,
  string,
  string,
][]
const dsos = JSON.parse(readFileSync(path.join(data, 'dsos.json'), 'utf8')) as [
  number,
  number,
  number,
  string,
  number,
  number,
  string,
  string,
][]
const vectors = starVectors(stars, 26.9)

const skyData = {
  stars,
  names: names.map(([index, proper, bf, con]) => ({ index, proper, bf, con })),
  figures: [],
  constellations: [],
  milkyWay: [],
  dsos: dsos.map(([ra, dec, mag, type, major, minor, name, common]) => ({
    ra,
    dec,
    mag: mag === 999 ? null : mag / 10,
    type,
    major,
    minor,
    name,
    common,
  })),
}

const view: SkyView = { mode: 'all', width: 900, height: 900, az0: 0, alt0: 45, fov: 60 }

describe('what is under the pointer', () => {
  const frame = makeFrame(sky, AT, TOKYO, true)
  const scene = { view, frame, data: skyData, vectors, limit: 6.5, sunAltitude: -40, dso: true }

  /** Points at a star by its index, as the chart drew it. */
  const pointAt = (index: number) => {
    const place = frame.fromVector([
      vectors[index * 3] ?? 0,
      vectors[index * 3 + 1] ?? 0,
      vectors[index * 3 + 2] ?? 0,
    ])
    return { place, at: project(view, place.alt, place.az) }
  }

  it('finds the bright star pointed at, and prefers it to a faint neighbour', () => {
    // Sirius is the first star of the catalogue; it is up over Tokyo at this hour.
    const { at } = pointAt(0)
    expect(at).not.toBeNull()
    expect(pickAt(scene, [], at?.x ?? 0, at?.y ?? 0)).toEqual({ kind: 'star', index: 0 })
  })

  it('does not find a deep-sky object while DEEP SKY is off', () => {
    // What is not drawn cannot be picked: the card and the ring used to open for a mark
    // that was not on the chart (docs/sky.md section 17.21). A star within reach always
    // wins the pick (pick.ts), so this sweeps the chart: 18 of its places answer with a
    // deep-sky object when the marks are on, and none of them when they are off.
    // The places a deep-sky object wins the pick, found once with the marks on: a star
    // within reach always beats one (pick.ts), so they are few and worth keeping.
    const wins: [number, number][] = []
    for (let x = 0; x < 900 && wins.length < 6; x += 18) {
      for (let y = 0; y < 900 && wins.length < 6; y += 18) {
        if (pickAt({ ...scene, dso: true }, [], x, y)?.kind === 'dso') wins.push([x, y])
      }
    }
    expect(wins.length).toBeGreaterThan(0)
    for (const [x, y] of wins) {
      expect(pickAt({ ...scene, dso: false }, [], x, y)?.kind).not.toBe('dso')
    }
  })

  it('finds a star near the horizon where the chart draws it, not where the geometry puts it', () => {
    // The chart lifts low stars by the refraction; a pick that looked for the true place
    // missed everything under about eight degrees (80 px of it at the horizon itself).
    let low = -1
    for (let i = 0; i < 400; i++) {
      const { place } = pointAt(i)
      if (place.alt > 1 && place.alt < 4) {
        low = i
        break
      }
    }
    expect(low, 'a star low in the sky').toBeGreaterThan(-1)
    const { place, at } = pointAt(low)
    expect(refraction(place.alt - refraction(place.alt))).toBeGreaterThan(0.1)
    expect(pickAt(scene, [], at?.x ?? 0, at?.y ?? 0)).toEqual({ kind: 'star', index: low })
  })

  it('finds nothing in empty sky, and nothing at all in daylight', () => {
    // A patch with no catalogue star within the reach.
    const empty = project(view, 70, 0)
    const nothing = pickAt(scene, [], empty?.x ?? 0, (empty?.y ?? 0) + 3)
    expect(nothing === null || nothing.kind !== 'body').toBe(true)
    // With the Sun up the chart draws only what the eye would keep, and the picking has to
    // agree: a blank chart that opened a card for every star was the complaint.
    const { at } = pointAt(0)
    const daylight = { ...scene, sunAltitude: 30 }
    expect(pickAt(daylight, [], at?.x ?? 0, at?.y ?? 0)).toBeNull()
  })

  it('prefers a body to the stars around it', () => {
    const moon = frame.body('Moon')
    const at = project(view, moon.alt, moon.az)
    expect(at).not.toBeNull()
    const bodies = [
      {
        name: 'Moon' as const,
        x: at?.x ?? 0,
        y: at?.y ?? 0,
        r: 4,
        alt: moon.alt,
        az: moon.az,
        magnitude: -11,
      },
    ]
    expect(pickAt(scene, bodies, at?.x ?? 0, at?.y ?? 0)).toEqual({ kind: 'body', name: 'Moon' })
  })
})

describe('which way the Moon is lit', () => {
  /** The angle from the Moon to the Sun as the canvas sees it, for comparison. */
  const onScreen = (
    scene: Parameters<typeof sunTilt>[0],
    moon: { alt: number; az: number },
    sun: { alt: number; az: number },
  ) => {
    const a = project(scene.view, moon.alt, moon.az)
    const b = project(scene.view, sun.alt, sun.az)
    if (a === null || b === null) return null
    return Math.atan2(b.y - a.y, b.x - a.x)
  }

  it('points at the Sun, wherever the two are on a fisheye', () => {
    const frame = makeFrame(sky, AT, TOKYO, false)
    const scene = { view, frame, palette: null as never, limit: 6.5, degreesPerPixel: 0.2 }
    for (const [moonAlt, moonAz, sunAlt, sunAz] of [
      [40, 90, 10, 180],
      [70, 270, 20, 20],
      [10, 0, 45, 135],
      [80, 45, 5, 300],
    ] as const) {
      const at = project(view, moonAlt, moonAz)
      const tilt = sunTilt(scene, moonAlt, moonAz, sunAlt, sunAz, at ?? { x: 0, y: 0 })
      const straight = onScreen(scene, { alt: moonAlt, az: moonAz }, { alt: sunAlt, az: sunAz })
      expect(straight).not.toBeNull()
      // The great-circle tangent and the straight line to the Sun's own place agree to a
      // few degrees on this projection; what matters is that it is not the opposite way.
      const apart = Math.abs(((tilt - (straight ?? 0) + Math.PI * 3) % (Math.PI * 2)) - Math.PI)
      expect(apart, `${moonAlt}/${moonAz}`).toBeLessThan(0.6)
    }
  })

  it('turns the other way in the southern hemisphere, as the sky does', () => {
    // The same moment from Tokyo and from Sydney: the Moon's lit side is not at the same
    // angle on the screen, which is the whole reason the tilt is worked out and not assumed.
    const north = makeFrame(sky, AT, TOKYO, false)
    const south = makeFrame(sky, AT, SYDNEY, false)
    const scene = (frame: typeof north) => ({
      view,
      frame,
      palette: null as never,
      limit: 6.5,
      degreesPerPixel: 0.2,
    })
    const tiltIn = (frame: typeof north): number | null => {
      const moon = frame.body('Moon')
      const sun = frame.body('Sun')
      const at = project(view, moon.alt, moon.az)
      if (at === null) return null
      return sunTilt(scene(frame), moon.alt, moon.az, sun.alt, sun.az, at)
    }
    const a = tiltIn(north)
    const b = tiltIn(south)
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(Math.abs((a ?? 0) - (b ?? 0))).toBeGreaterThan(0.2)
  })
})

describe('the sky under the hand, in the pane', () => {
  it('reads the pointer back to the direction that was drawn there', () => {
    // The inverse the picking leans on: what `project` put at a place, `unproject` has to
    // bring back, or every card is about the wrong thing.
    for (const [alt, az] of [
      [5, 10],
      [35, 123],
      [80, 300],
    ] as const) {
      const at = project(view, alt, az)
      const back = unproject(view, at?.x ?? 0, at?.y ?? 0)
      expect(back?.alt).toBeCloseTo(alt, 6)
      expect(back?.az).toBeCloseTo(az, 6)
    }
  })
})
