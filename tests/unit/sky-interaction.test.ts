import { readFileSync } from 'node:fs'
import path from 'node:path'
import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import { raDecOf, refraction, separation, unrefract } from '../../src/renderer/widgets/sky/astro.js'
import { sunTilt } from '../../src/renderer/widgets/sky/bodies.js'
import { readCatalogue, starVectors } from '../../src/renderer/widgets/sky/catalogue.js'
import type { Place } from '../../src/renderer/widgets/sky/ephemeris.js'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import { makeFrame } from '../../src/renderer/widgets/sky/frame.js'
import { pickAt, skyReading } from '../../src/renderer/widgets/sky/pick.js'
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

  it('finds a deep-sky object low in the sky where the chart drew it', () => {
    // The pointer is turned into a TRUE direction and the catalogue's stars are true, but a
    // deep-sky object was compared through `fromJ2000`, whose altitude carries the air: the
    // mark was tested a whole refraction from where it was drawn (section 17.23). In a
    // twelve-degree field that is 42 px, so the symbol opened no card at all.
    const narrow: SkyView = { mode: 'view', width: 1200, height: 800, az0: 0, alt0: 0, fov: 12 }
    const low: number[] = []
    for (const [i, dso] of skyData.dsos.entries()) {
      const where = frame.fromJ2000(dso.ra, dso.dec)
      if (where.alt > 0.5 && where.alt < 6) low.push(i)
    }
    expect(low.length, 'deep-sky objects low in the sky').toBeGreaterThan(0)
    let hits = 0
    for (const i of low) {
      const place = frame.fromJ2000(skyData.dsos[i]?.ra ?? 0, skyData.dsos[i]?.dec ?? 0)
      // The air is worth more than the reach down here, which is the whole point.
      expect(place.alt - unrefract(place.alt)).toBeGreaterThan(0.1)
      const view = { ...narrow, az0: place.az, alt0: place.alt }
      const at = project(view, place.alt, place.az)
      if (at === null) continue
      // A star within reach always beats a deep-sky object (pick.ts), so some of these
      // answer with a star; none of them may answer with nothing or the wrong object.
      const got = pickAt({ ...scene, view, dso: true, limit: 3.5 }, [], at.x, at.y)
      expect(got, `${i}`).not.toBeNull()
      if (got?.kind === 'dso') {
        expect(got.index, `${i}`).toBe(i)
        hits++
      }
    }
    // And at least one of them really is the object the pointer is on.
    expect(hits).toBeGreaterThan(0)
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

  it('takes the air back out before it prints a right ascension', () => {
    // The strip's reading is of the TRUE direction: the chart draws apparent altitudes, so
    // a right ascension read straight off one is out by the refraction - which at the
    // horizon is 0.57 degrees, the width of the Sun (docs/sky.md section 17.23).
    const frame = makeFrame(sky, AT, TOKYO, true)
    // A place low in the sky, where the air matters.
    const low = project(view, 0.5, 90)
    const read = skyReading(view, frame, low?.x ?? 0, low?.y ?? 0)
    expect(read).not.toBeNull()
    // The altitude is still the apparent one, as drawn and as the strip says.
    expect(read?.alt ?? 0).toBeCloseTo(0.5, 6)
    const trueAlt = unrefract(read?.alt ?? 0)
    expect((read?.alt ?? 0) - trueAlt).toBeGreaterThan(0.4)
    const want = raDecOf(trueAlt, read?.az ?? 0, frame.lst, TOKYO.lat)
    expect(read?.dec ?? 0).toBeCloseTo(want.dec, 6)
    // And it is not the figure the apparent altitude would have given: the two places are
    // the whole refraction apart, which is what was printed before.
    const naive = raDecOf(read?.alt ?? 0, read?.az ?? 0, frame.lst, TOKYO.lat)
    const apart = separation({ ra: read?.ra ?? 0, dec: read?.dec ?? 0 }, naive)
    expect(apart).toBeCloseTo((read?.alt ?? 0) - trueAlt, 2)
    expect(apart).toBeGreaterThan(0.4)
  })

  it('leaves the altitude alone when REFRACTION is off', () => {
    const frame = makeFrame(sky, AT, TOKYO, false)
    const low = project(view, 0.5, 90)
    const read = skyReading(view, frame, low?.x ?? 0, low?.y ?? 0)
    const want = raDecOf(read?.alt ?? 0, read?.az ?? 0, frame.lst, TOKYO.lat)
    expect(read?.dec ?? 0).toBeCloseTo(want.dec, 9)
  })

  it('answers nothing off the chart', () => {
    const frame = makeFrame(sky, AT, TOKYO, true)
    expect(skyReading(view, frame, 5, 5)).toBeNull()
  })
})

describe('which way the Moon is lit, at the very edge', () => {
  it('still points at the Sun for a Moon on the floor of the chart', () => {
    // The tilt is measured by stepping a sixth of a degree towards the Sun. With that step
    // projected as a place to DRAW, a Moon within a third of a degree of the floor had its
    // step land below it, `project` answered null, and the terminator fell flat on its side
    // (docs/sky.md section 17.23).
    const frame = makeFrame(sky, AT, TOKYO, false)
    const scene = { view, frame, palette: null as never, limit: 6.5, degreesPerPixel: 0.2 }
    // Just above the floor, with the Sun below: the last tenth of a degree before moonset.
    const moon = { alt: -0.4, az: 270 }
    const at = project(view, moon.alt, moon.az)
    expect(at).not.toBeNull()
    const tilt = sunTilt(scene, moon.alt, moon.az, -8, 272, at ?? { x: 0, y: 0 })
    // Not the fallback: the Sun is almost straight down from it on this chart, and zero
    // would mean "to the right", which is what the fault drew.
    expect(tilt).not.toBe(0)
    const straight = onScreenAngle(scene.view, moon, { alt: -8, az: 272 })
    const apart = Math.abs(((tilt - straight + Math.PI * 3) % (Math.PI * 2)) - Math.PI)
    expect(apart).toBeLessThan(0.6)
  })
})

/** The angle from one direction to another as the canvas sees it, both kept whole. */
function onScreenAngle(
  view: SkyView,
  from: { alt: number; az: number },
  to: { alt: number; az: number },
): number {
  const a = project(view, from.alt, from.az, true)
  const b = project(view, to.alt, to.az, true)
  return Math.atan2((b?.y ?? 0) - (a?.y ?? 0), (b?.x ?? 0) - (a?.x ?? 0))
}
