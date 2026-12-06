import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import {
  cardFor,
  dms,
  hms,
  hourAngleText,
  nextTransit,
} from '../../src/renderer/widgets/sky/card.js'
import type { Place } from '../../src/renderer/widgets/sky/ephemeris.js'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import { makeFrame } from '../../src/renderer/widgets/sky/frame.js'

/**
 * What a detail card says, apart from the card: the way the numbers are written, and the
 * transit worked out from the hour angle rather than searched for.
 */

const sky = wrap(Astronomy)
const TOKYO: Place = { lat: 35.6895, lon: 139.6917, heightM: 40 }

describe('the way a card writes a number', () => {
  it('writes right ascension in hours and declination in degrees', () => {
    // Sirius, J2000: 06h 45.1m, -16 deg 43 min.
    expect(hms(101.287155)).toBe('06h 45.1m')
    expect(dms(-16.716116)).toBe("-16° 43'")
    expect(hms(0)).toBe('00h 00.0m')
    expect(hms(359.9)).toBe('23h 59.6m')
    expect(dms(90)).toBe("+90° 00'")
  })

  it('writes an hour angle east or west of the meridian', () => {
    expect(hourAngleText(0)).toBe('+00h 00m')
    // A quarter of a turn west of the meridian: six hours since it transited.
    expect(hourAngleText(90)).toBe('+06h 00m')
    // And east of it: six hours still to go, not eighteen since.
    expect(hourAngleText(270)).toBe('-06h 00m')
    expect(hourAngleText(-15.5)).toBe('-01h 02m')
  })
})

describe('the next transit', () => {
  const frame = makeFrame(sky, new Date('2026-11-29T18:00:00Z'), TOKYO, true)

  it('agrees with the ephemeris for a body it can search for', () => {
    // The Moon, which astronomy-engine can find the hour angle of directly: the card's
    // arithmetic has to land on the same minute.
    const place = frame.body('Moon')
    const mine = nextTransit(frame, place.ra, place.dec)
    const theirs = sky.transit('Moon', frame.at, TOKYO, true)
    expect(Math.abs(mine.at.getTime() - theirs.at.getTime()) / 60_000).toBeLessThan(4)
    expect(Math.abs(mine.alt - theirs.alt)).toBeLessThan(1)
  })

  it('is always ahead, never the one that has just gone', () => {
    for (const ra of [0, 90, 180, 270, 359]) {
      const transit = nextTransit(frame, ra, 20)
      const away = (transit.at.getTime() - frame.at.getTime()) / 3_600_000
      expect(away).toBeGreaterThanOrEqual(0)
      // A star transits once a sidereal day: never more than that away.
      expect(away).toBeLessThan(23.94)
    }
  })

  it('knows how high it gets there', () => {
    // At upper transit the altitude is 90 degrees less the distance from the zenith, which
    // is what the latitude and the declination are apart by.
    expect(nextTransit(frame, 0, TOKYO.lat).alt).toBeCloseTo(90, 6)
    expect(nextTransit(frame, 0, 0).alt).toBeCloseTo(90 - TOKYO.lat, 6)
    expect(nextTransit(frame, 0, -16.75).alt).toBeCloseTo(37.56, 1)
  })
})

describe('a body is asked, not worked out', () => {
  const place = TOKYO

  it('agrees with the ephemeris for the Moon at any hour of the month', () => {
    // The hour-angle arithmetic is only right for something fixed among the stars. The
    // Moon moves 13 degrees a day against them, and using it put the transit up to 70
    // minutes and 6.4 degrees wrong - worst just after one, when the next is a day away.
    let worstTime = 0
    let worstAlt = 0
    for (let hour = 0; hour < 30 * 24; hour += 7) {
      const at = new Date(Date.parse('2026-11-01T00:00:00Z') + hour * 3_600_000)
      const frame = makeFrame(sky, at, place, false)
      const moon = frame.body('Moon')
      const guessed = nextTransit(frame, moon.ra, moon.dec)
      const asked = sky.transit('Moon', at, place, false)
      worstTime = Math.max(worstTime, Math.abs(guessed.at.getTime() - asked.at.getTime()) / 60_000)
      worstAlt = Math.max(worstAlt, Math.abs(guessed.alt - asked.alt))
    }
    // The guess really is that bad: this is why the card asks.
    expect(worstTime).toBeGreaterThan(30)
    expect(worstAlt).toBeGreaterThan(3)
    // And what the ephemeris answers is a transit: the Moon is on the meridian then.
    const at = new Date('2026-11-29T18:00:00Z')
    const found = sky.transit('Moon', at, place, false)
    const there = makeFrame(sky, found.at, place, false)
    const hourAngle = ((there.lst - there.body('Moon').ra + 540) % 360) - 180
    expect(Math.abs(hourAngle)).toBeLessThan(0.05)
  })
})

describe('what each kind of card carries', () => {
  const frame = makeFrame(sky, new Date('2026-11-29T12:00:00Z'), TOKYO, true)
  const data = {
    stars: {
      count: 0,
      ra: new Float32Array(),
      dec: new Float32Array(),
      mag: new Float32Array(),
      bv: new Float32Array(),
      hip: new Int32Array(),
      pmRa: new Float32Array(),
      pmDec: new Float32Array(),
    },
    names: [],
    figures: [],
    constellations: [],
    milkyWay: [],
    // M31, which is the one anyone looks up first.
    dsos: [
      {
        ra: 10.6847,
        dec: 41.269,
        mag: 3.4,
        type: 's',
        major: 190,
        minor: 60,
        name: 'M31',
        common: 'Andromeda Galaxy',
      },
    ],
  } as unknown as Parameters<typeof cardFor>[3]

  it('gives a nebula or a galaxy the same rows as a star', () => {
    // The Moon's distance and the hour angle were the star card's alone, and they are what
    // a plan for a faint extended object is actually made of (docs/sky.md section 17.23).
    const card = cardFor(
      { kind: 'dso', index: 0 },
      frame,
      sky,
      data,
      'Asia/Tokyo',
      new Float64Array(),
    )
    expect(card).not.toBeNull()
    const labels = (card?.rows ?? []).map((row) => row.label)
    for (const label of ['MAG', 'SIZE', 'ALT · AZ', 'AIRMASS', 'EQ (DATE)', 'EQ (J2000)']) {
      expect(labels, label).toContain(label)
    }
    for (const label of ['GAL (l, b)', 'HA', 'TRANSIT', 'MOON']) {
      expect(labels, label).toContain(label)
    }
    // M31 is near the galactic pole: its galactic latitude is about -21 degrees.
    const gal = card?.rows.find((row) => row.label === 'GAL (l, b)')?.value ?? ''
    expect(gal).toMatch(/^12[0-9]\.\d\d° -2[01]\.\d\d°$/)
  })

  it("writes the Moon's diameter as the angle a disc subtends", () => {
    const card = cardFor(
      { kind: 'body', name: 'Moon' },
      frame,
      sky,
      data,
      'Asia/Tokyo',
      new Float64Array(),
    )
    const row = card?.rows.find((one) => one.label === 'DISTANCE')?.value ?? ''
    // Between 29.4 and 33.5 arcminutes, wherever the Moon is in its month, and topocentric
    // here so a little larger than the geocentric figure an almanac prints.
    const minutes = Number(/([\d.]+)′/.exec(row)?.[1] ?? '0')
    expect(minutes).toBeGreaterThan(29)
    expect(minutes).toBeLessThan(34)
  })
})

describe('the angles a card prints', () => {
  it('never writes sixty minutes', () => {
    // Rounding the minutes on their own printed "-16° 60'" and "+00h 60m"; the carry has
    // to go into the degrees or the hours.
    for (let i = 0; i < 2000; i++) {
      const degrees = -90 + (i * 180) / 2000
      expect(dms(degrees), `${degrees}`).not.toContain("60'")
      expect(hourAngleText(degrees), `${degrees}`).not.toContain('60m')
      expect(hms(((degrees + 360) % 360) * 2), `${degrees}`).not.toContain('60.0m')
    }
    expect(dms(-16.9999)).toBe("-17° 00'")
    expect(hourAngleText(14.99)).toBe('+01h 00m')
  })
})

describe('a star the catalogue has no name for', () => {
  const frame = makeFrame(sky, new Date('2026-11-29T12:00:00Z'), TOKYO, true)
  // Capella's place, used for three stars that differ only in what is known about them:
  // the fiftieth of the catalogue's stars carries no HIP number, and thirty-three of those
  // carry no name or Bayer letter either.
  const CAPELLA = { ra: 79.172328, dec: 45.997991 }

  const catalogue = (hip: number) =>
    ({
      stars: {
        count: 1,
        ra: new Float32Array([(CAPELLA.ra * Math.PI) / 180]),
        dec: new Float32Array([(CAPELLA.dec * Math.PI) / 180]),
        mag: new Float32Array([6.21]),
        bv: new Float32Array([0.45]),
        hip: new Int32Array([hip]),
        pmRa: new Float32Array([0]),
        pmDec: new Float32Array([0]),
      },
      names: [],
      figures: [],
      constellations: [],
      milkyWay: [],
      dsos: [],
    }) as unknown as Parameters<typeof cardFor>[3]

  const vectors = new Float64Array([
    Math.cos((CAPELLA.dec * Math.PI) / 180) * Math.cos((CAPELLA.ra * Math.PI) / 180),
    Math.cos((CAPELLA.dec * Math.PI) / 180) * Math.sin((CAPELLA.ra * Math.PI) / 180),
    Math.sin((CAPELLA.dec * Math.PI) / 180),
  ])

  const cardOf = (hip: number) =>
    cardFor({ kind: 'star', index: 0 }, frame, sky, catalogue(hip), 'Asia/Tokyo', vectors)

  it('is never headed "HIP 0"', () => {
    // The fallback used to be the HIP number whatever it was, and a star without one was
    // headed with a catalogue entry that does not exist.
    const card = cardOf(0)
    expect(card?.title).not.toBe('HIP 0')
    expect(card?.subtitle).not.toContain('HIP 0')
  })

  it('says which constellation it is in, worked out from where it is', () => {
    // The constellation comes with the name in the catalogue, and these stars have no
    // name - so it is looked up from the position, by the same 1930 boundaries.
    expect(cardOf(0)?.subtitle).toContain('Aur')
    expect(cardOf(24608)?.subtitle).toContain('Aur')
  })

  it('never says the same thing twice', () => {
    // With a HIP number and nothing else, the number was both the heading and the whole
    // subtitle under it.
    const card = cardOf(24608)
    expect(card?.title).toBe('HIP 24608')
    expect(card?.subtitle.split(' · ')).not.toContain('HIP 24608')
  })
})

describe('the ecliptic on a card', () => {
  const frame = makeFrame(sky, new Date('2026-11-29T12:00:00Z'), TOKYO, true)
  const data = {
    stars: {
      count: 0,
      ra: new Float32Array(),
      dec: new Float32Array(),
      mag: new Float32Array(),
      bv: new Float32Array(),
      hip: new Int32Array(),
      pmRa: new Float32Array(),
      pmDec: new Float32Array(),
    },
    names: [],
    figures: [],
    constellations: [],
    milkyWay: [],
    dsos: [
      {
        ra: 10.6847,
        dec: 41.269,
        mag: 3.4,
        type: 's',
        major: 190,
        minor: 60,
        name: 'M31',
        common: 'Andromeda Galaxy',
      },
    ],
  } as unknown as Parameters<typeof cardFor>[3]

  it('puts the Sun on the ecliptic, where it is by definition', () => {
    // The strongest check there is on the frame: the Sun's ecliptic latitude is zero to
    // within an arcsecond, and the card's own numbers have to show it.
    const card = cardFor(
      { kind: 'body', name: 'Sun' },
      frame,
      sky,
      data,
      'Asia/Tokyo',
      new Float64Array(),
    )
    const row = card?.rows.find((one) => one.label === 'ECL (DATE)')?.value ?? ''
    const beta = Number(/(-?[\d.]+)°\s*$/.exec(row)?.[1] ?? '9')
    expect(Math.abs(beta)).toBeLessThan(0.01)
    // Late November: the Sun is in the last third of the ecliptic's third quarter.
    const lambda = Number(/^([\d.]+)°/.exec(row)?.[1] ?? '0')
    expect(lambda).toBeGreaterThan(240)
    expect(lambda).toBeLessThan(255)
  })

  it('carries the ecliptic for a deep sky object too', () => {
    // M31 is 33 degrees north of the ecliptic: the coordinate systems section 4.7 promises
    // to relate are the horizon, the equator, the ecliptic and the galaxy - all four.
    const card = cardFor(
      { kind: 'dso', index: 0 },
      frame,
      sky,
      data,
      'Asia/Tokyo',
      new Float64Array(),
    )
    const labels = (card?.rows ?? []).map((row) => row.label)
    expect(labels).toContain('ECL (DATE)')
    const row = card?.rows.find((one) => one.label === 'ECL (DATE)')?.value ?? ''
    expect(Number(/(-?[\d.]+)°\s*$/.exec(row)?.[1] ?? '0')).toBeCloseTo(33.3, 0)
  })
})
