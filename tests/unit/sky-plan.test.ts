import { readFileSync } from 'node:fs'
import path from 'node:path'
import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import { separation } from '../../src/renderer/widgets/sky/astro.js'
import { readCatalogue, readNames } from '../../src/renderer/widgets/sky/catalogue.js'
import type { BodyName, Place } from '../../src/renderer/widgets/sky/ephemeris.js'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import { makeFrame } from '../../src/renderer/widgets/sky/frame.js'
import { findBody, findObject, planTargets } from '../../src/renderer/widgets/sky/plan.js'
import { clampQuery, DEFAULT_QUERY } from '../../src/shared/sky/ask.js'

/**
 * The search behind the fields, and the one behind ASK: the same pure
 * function either way, so that a model never supplies a number (docs/sky.md section 10.5).
 */

const sky = wrap(Astronomy)
const TOKYO: Place = { lat: 35.6895, lon: 139.6917, heightM: 40 }
const SVALBARD: Place = { lat: 78.22, lon: 15.63, heightM: 10 }

const dir = path.resolve(__dirname, '../../src/renderer/widgets/sky/data')
const bytes = readFileSync(path.join(dir, 'stars.bin'))
const stars = readCatalogue(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
)
const dsoRows = JSON.parse(readFileSync(path.join(dir, 'dsos.json'), 'utf8')) as [
  number,
  number,
  number,
  string,
  number,
  number,
  string,
  string,
][]
const data = {
  stars,
  names: readNames(
    JSON.parse(readFileSync(path.join(dir, 'names.json'), 'utf8')) as [
      number,
      string,
      string,
      string,
    ][],
  ),
  figures: [],
  constellations: [],
  milkyWay: [],
  dsos: dsoRows.map(([ra, dec, mag, type, major, minor, name, common]) => ({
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

const AT = new Date('2026-11-29T12:00:00Z')

describe('a query is held to what can be searched for', () => {
  it('keeps the keys it knows and the values in range', () => {
    const held = clampQuery({ kinds: ['galaxy'], maxMag: 99, minAlt: -40, moonSep: 900 })
    expect(held.kinds).toEqual(['galaxy'])
    expect(held.maxMag).toBe(12)
    expect(held.minAlt).toBe(0)
    expect(held.moonSep).toBe(180)
    // A kind nobody has heard of is dropped, and an empty list means everything.
    expect(clampQuery({ kinds: ['comet' as never] }).kinds).toEqual(['any'])
    expect(clampQuery({}).maxMag).toBe(DEFAULT_QUERY.maxMag)
  })
})

describe('what is worth looking at tonight', () => {
  it('answers with things that really do get that high while it is dark', () => {
    const { window, found } = planTargets(sky, data, AT, TOKYO, {
      ...DEFAULT_QUERY,
      kinds: ['galaxy'],
      minAlt: 40,
    })
    expect(window.kind).toBe('dark')
    expect(found.length).toBeGreaterThan(0)
    for (const one of found) {
      expect(one.alt).toBeGreaterThanOrEqual(40)
      // The moment it is highest is inside the dark window, not now.
      expect(one.best.getTime()).toBeGreaterThanOrEqual(window.from.getTime() - 1000)
      expect(one.best.getTime()).toBeLessThanOrEqual(window.to.getTime() + 1000)
      expect(one.airmass).toBeLessThan(1 / Math.sin((40 * Math.PI) / 180) + 0.1)
    }
    // Highest first.
    for (let i = 1; i < found.length; i++) {
      expect(found[i]?.alt ?? 0).toBeLessThanOrEqual(found[i - 1]?.alt ?? 90)
    }
    // M31 is a galaxy that passes near the zenith from Tokyo: it should be in a list of six.
    expect(found.some((one) => one.name === 'M31')).toBe(true)
  })

  it('keeps away from the Moon as it will be then, not as it is now', () => {
    const near = planTargets(sky, data, AT, TOKYO, { ...DEFAULT_QUERY, minAlt: 20, moonSep: 0 })
    const far = planTargets(sky, data, AT, TOKYO, { ...DEFAULT_QUERY, minAlt: 20, moonSep: 90 })
    expect(far.found.length).toBeLessThanOrEqual(near.found.length)
    for (const one of far.found) {
      expect(one.moon).toBeGreaterThanOrEqual(90)
      // And the distance really is the one at the moment it peaks, measured in ONE frame:
      // the catalogue is J2000 and the ephemeris answers of date, and the two were being
      // compared straight across - 0.36 degrees of precession in 2026 (section 17.23).
      const frame = makeFrame(sky, one.best, TOKYO, true)
      const moonThen = frame.body('Moon')
      const seen =
        one.what === 'planet' ? frame.body(one.name as BodyName) : frame.ofDate(one.ra, one.dec)
      const apart = separation(seen, { ra: moonThen.ra, dec: moonThen.dec })
      expect(Math.abs(apart - one.moon)).toBeLessThan(0.01)
      // And it is not the mixed figure, which for every one of these is a third of a degree
      // away: that is what the test used to check.
      const mixed = separation({ ra: one.ra, dec: one.dec }, { ra: moonThen.ra, dec: moonThen.dec })
      if (one.what !== 'planet') expect(Math.abs(mixed - one.moon)).toBeGreaterThan(0.3)
    }
  })

  it('agrees with the library about one separation, worked out without the frame', () => {
    // The check above rebuilds the figure through the same door the code uses, so it would
    // follow the door wherever it went. This one asks astronomy-engine directly and does
    // the rotation by hand, so it holds the NUMBER and not the implementation.
    const far = planTargets(sky, data, AT, TOKYO, { ...DEFAULT_QUERY, minAlt: 20, moonSep: 90 })
    const one = far.found[0]
    expect(one).toBeDefined()
    if (one === undefined) return
    expect(one.what).not.toBe('planet')
    const observer = new Astronomy.Observer(TOKYO.lat, TOKYO.lon, TOKYO.heightM)
    const moon = Astronomy.Equator(Astronomy.Body.Moon, one.best, observer, true, true)
    // The catalogue's J2000 place, turned into the equator and equinox of that date.
    const rad = Math.PI / 180
    const v = new Astronomy.Vector(
      Math.cos(one.dec * rad) * Math.cos(one.ra * rad),
      Math.cos(one.dec * rad) * Math.sin(one.ra * rad),
      Math.sin(one.dec * rad),
      Astronomy.MakeTime(one.best),
    )
    const turned = Astronomy.RotateVector(Astronomy.Rotation_EQJ_EQD(one.best), v)
    const ra = (Math.atan2(turned.y, turned.x) / rad + 360) % 360
    const dec = Math.asin(turned.z / Math.hypot(turned.x, turned.y, turned.z)) / rad
    const moonRa = moon.ra * 15
    const apart =
      Math.acos(
        Math.sin(dec * rad) * Math.sin(moon.dec * rad) +
          Math.cos(dec * rad) * Math.cos(moon.dec * rad) * Math.cos((ra - moonRa) * rad),
      ) / rad
    // Within an arcminute: this leaves out the aberration the frame carries on both sides.
    expect(Math.abs(apart - one.moon)).toBeLessThan(0.02)
  })

  it('answers nothing, rather than daylight, where the night never gets dark', () => {
    const summer = planTargets(sky, data, new Date('2027-06-21T12:00:00Z'), SVALBARD, DEFAULT_QUERY)
    expect(summer.window.kind).toBe('none')
    expect(summer.found).toEqual([])
  })

  it('finds the planets when they are asked for, and only then', () => {
    const planets = planTargets(sky, data, AT, TOKYO, {
      ...DEFAULT_QUERY,
      kinds: ['planet'],
      minAlt: 10,
      maxMag: 12,
    })
    for (const one of planets.found) expect(one.what).toBe('planet')
    const galaxies = planTargets(sky, data, AT, TOKYO, { ...DEFAULT_QUERY, kinds: ['galaxy'] })
    expect(galaxies.found.some((one) => one.what === 'planet')).toBe(false)
  })

  it('gives the same answer for the same night', () => {
    const a = planTargets(sky, data, AT, TOKYO, DEFAULT_QUERY)
    const b = planTargets(sky, data, AT, TOKYO, DEFAULT_QUERY)
    expect(a.found.map((one) => one.name)).toEqual(b.found.map((one) => one.name))
  })
})

describe('finding something by name', () => {
  it('knows a Messier number, a proper name and a Hipparcos number', () => {
    expect(findObject(data, 'M31')?.name).toBe('M31')
    expect(findObject(data, 'm 31')?.name).toBe('M31')
    expect(findObject(data, 'Sirius')).toEqual({ kind: 'star', index: 0, name: 'Sirius' })
    expect(findObject(data, 'hip 32349')).toEqual({ kind: 'star', index: 0, name: 'HIP 32349' })
    // A common name, and the start of a proper one.
    expect(findObject(data, 'Andromeda')?.name).toBe('M31')
    expect(findObject(data, 'betel')?.name).toBe('Betelgeuse')
  })

  it('answers nothing for nothing', () => {
    expect(findObject(data, '')).toBeNull()
    expect(findObject(data, 'the pub')).toBeNull()
  })

  it('knows the Sun, the Moon and the planets before the catalogue does', () => {
    // Asked of the catalogue, these go badly wrong: 'mars' matches the star Marsic by its
    // first four letters, 'sun' matches the Sunflower Galaxy, and 'jupiter' matches nothing
    // at all, so 'where is Jupiter tonight' answered 'not in the catalogue'
    // (docs/sky.md section 17.18).
    expect(findBody('Jupiter')).toBe('Jupiter')
    expect(findBody('mars')).toBe('Mars')
    expect(findBody(' SUN ')).toBe('Sun')
    expect(findBody('moon')).toBe('Moon')
    expect(findBody('M31')).toBeNull()
    expect(findBody('')).toBeNull()
    // What the catalogue would have answered instead, had it been asked first.
    expect(findObject(data, 'mars')?.name).toBe('Marsic')
    expect(findObject(data, 'sun')?.name).toBe('M63')
    expect(findObject(data, 'jupiter')).toBeNull()
  })
})

it('answers at a pole, where the dark window is weeks long, without taking a second', () => {
  // The South Pole is on the picker's list, and midwinter there is one 41-day night. The
  // search used to ask the ephemeris for the sidereal time once per (object, step) -
  // 3.4 million calls for 5,943 instants - and froze the pane for 0.8 s (section 17.21).
  const pole: Place = { lat: -89.99, lon: -24.8, heightM: 2835 }
  // Counted, not timed: the fault was 3.4 million calls for 5,943 instants, and a clock
  // reading says as much about the machine as about the code (section 17.22).
  let asked = 0
  const counted = {
    ...sky,
    siderealDegrees: (at: Date) => {
      asked += 1
      return sky.siderealDegrees(at)
    },
  }
  const { window, found } = planTargets(counted, data, new Date('2027-06-21T12:00:00Z'), pole, {
    ...DEFAULT_QUERY,
    minAlt: 20,
  })
  expect((window.to.getTime() - window.from.getTime()) / 86_400_000).toBeGreaterThan(20)
  expect(found.length).toBeGreaterThan(0)
  // At the pole a fixed object's altitude is its declination and does not move, so the
  // answers are the southern circumpolar sky whatever the step.
  for (const one of found) expect(one.alt).toBeGreaterThan(20)
  // One reading of the clock per step, and the walk is capped: never per (object, step).
  expect(asked).toBeLessThanOrEqual(700)
})

describe('a query for stars', () => {
  it('answers with stars, rather than nothing at all', () => {
    // `star` was offered as a kind, accepted by the clamp, and never passed to anything:
    // "what stars can I see tonight" answered "nothing", with nothing in `ignored` to say
    // why. That is the failure `ignored` exists to prevent (docs/sky.md section 10.5).
    const { found } = planTargets(sky, data, AT, TOKYO, {
      ...DEFAULT_QUERY,
      kinds: ['star'],
      minAlt: 20,
    })
    expect(found.length).toBeGreaterThan(0)
    for (const one of found) {
      expect(one.what.startsWith('star')).toBe(true)
      expect(one.alt).toBeGreaterThanOrEqual(20)
      // The query's own magnitude, not a cap of the search's: a star list cut at four
      // while the reading line said twelve was a search that did not match what it said
      // (docs/sky.md section 17.18).
      expect(one.magnitude ?? 99).toBeLessThanOrEqual(DEFAULT_QUERY.maxMag)
    }
    // Named stars, not catalogue numbers: Capella and Aldebaran are up over Tokyo tonight.
    expect(found.some((one) => /^[A-Z]/.test(one.name))).toBe(true)
  })

  it('cuts the stars where the query says, not where the search feels like', () => {
    const bright = planTargets(sky, data, AT, TOKYO, {
      ...DEFAULT_QUERY,
      kinds: ['star'],
      minAlt: 20,
      maxMag: 1,
    })
    const faint = planTargets(sky, data, AT, TOKYO, {
      ...DEFAULT_QUERY,
      kinds: ['star'],
      minAlt: 20,
      maxMag: 5,
    })
    for (const one of bright.found) expect(one.magnitude ?? 99).toBeLessThanOrEqual(1)
    // Magnitude five reaches stars magnitude one never does.
    expect(faint.found.some((one) => (one.magnitude ?? 0) > 1)).toBe(true)
  })

  it('keeps the kinds apart', () => {
    const stars = planTargets(sky, data, AT, TOKYO, {
      ...DEFAULT_QUERY,
      kinds: ['star'],
      minAlt: 20,
    })
    const clusters = planTargets(sky, data, AT, TOKYO, {
      ...DEFAULT_QUERY,
      kinds: ['cluster'],
      minAlt: 20,
    })
    expect(clusters.found.every((one) => !one.what.startsWith('star'))).toBe(true)
    expect(stars.found.every((one) => one.what.startsWith('star'))).toBe(true)
  })
})
