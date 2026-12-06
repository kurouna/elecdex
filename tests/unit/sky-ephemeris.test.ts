import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import {
  altAzOf,
  fromVector,
  gmstDegrees,
  julianDay,
  rotate,
  separation,
  toVector,
  withAberration,
} from '../../src/renderer/widgets/sky/astro.js'
import { type BodyName, type Place, wrap } from '../../src/renderer/widgets/sky/ephemeris.js'

/**
 * The ephemeris against JPL Horizons, which is the thing it approximates.
 *
 * The figures below were read from Horizons by hand and written in as constants: a test never
 * reaches a service (CLAUDE.md), and a number that arrived over the network is not a check on
 * anything. Each was asked for with:
 *
 *   https://ssd.jpl.nasa.gov/api/horizons.api
 *     COMMAND=<body>  CENTER='coord@399'  COORD_TYPE='GEODETIC'
 *     SITE_COORD='<east longitude>,<latitude>,<height in km>'
 *     EPHEM_TYPE='OBSERVER'  QUANTITIES='2,4'  ANG_FORMAT='DEG'  APPARENT='AIRLESS'
 *
 * which is the apparent place of date, with aberration and light time, from the ground - the
 * same thing the pane asks astronomy-engine for. Rise, transit and set came from the same
 * service with STEP_SIZE='1 TVH', which prints them to the minute.
 *
 * What was measured (2026-11-29, astronomy-engine 2.1.19): position within 0.17 arcminutes,
 * altitude and azimuth within 0.003 degrees, transit within 45 seconds, rising and setting
 * within 1.6 minutes. The tolerances here are a little wider than that, so an ephemeris
 * update does not fail the suite over an arcsecond, and far tighter than the arcminute the
 * pane promises (docs/sky.md section 4.6).
 */

const TOKYO: Place = { lat: 35.6895, lon: 139.6917, heightM: 40 }
const LONDON: Place = { lat: 51.5072, lon: -0.1276, heightM: 25 }
const SYDNEY: Place = { lat: -33.8688, lon: 151.2093, heightM: 58 }
const MAUNA_KEA: Place = { lat: 19.8207, lon: -155.4681, heightM: 4205 }

interface Reference {
  body: BodyName
  place: Place
  at: string
  ra: number
  dec: number
  az: number
  alt: number
}

const PLACES: readonly Reference[] = [
  {
    body: 'Sun',
    place: TOKYO,
    at: '2026-03-20T12:00:00Z',
    ra: 359.89345,
    dec: -0.04691,
    az: 302.74804,
    alt: -37.047518,
  },
  {
    body: 'Moon',
    place: TOKYO,
    at: '2026-03-20T12:00:00Z',
    ra: 15.41315,
    dec: 9.86483,
    az: 298.1971,
    alt: -19.135334,
  },
  {
    body: 'Venus',
    place: TOKYO,
    at: '2026-03-20T12:00:00Z',
    ra: 16.41552,
    dec: 6.03783,
    az: 294.485915,
    alt: -21.001312,
  },
  {
    body: 'Jupiter',
    place: LONDON,
    at: '2026-11-29T22:00:00Z',
    ra: 149.24663,
    dec: 13.34821,
    az: 65.700048,
    alt: -1.840097,
  },
  {
    body: 'Saturn',
    place: SYDNEY,
    at: '2027-01-15T11:00:00Z',
    ra: 9.2618,
    dec: 1.38389,
    az: 287.943994,
    alt: 22.398966,
  },
  {
    body: 'Mars',
    place: MAUNA_KEA,
    at: '2026-07-04T08:30:00Z',
    ra: 61.992,
    dec: 20.67897,
    az: 17.390066,
    alt: -47.717893,
  },
]

const sky = wrap(Astronomy)

const minutes = (a: Date, b: Date): number => Math.abs(a.getTime() - b.getTime()) / 60_000

describe('the ephemeris against JPL Horizons', () => {
  it.each(PLACES)('puts $body where Horizons puts it, from $place.lat', (row) => {
    const got = sky.place(row.body, new Date(row.at), row.place, false)
    expect(
      separation({ ra: got.ra, dec: got.dec }, { ra: row.ra, dec: row.dec }) * 60,
    ).toBeLessThan(0.5)
    expect(Math.abs(got.alt - row.alt)).toBeLessThan(0.01)
    expect(Math.abs(got.az - row.az)).toBeLessThan(0.01)
  })

  it('loses the Moon by a degree if the observer is put at the centre of the Earth', () => {
    // The horizontal parallax, two Moon widths: this is the test that fails if the pane ever
    // goes back to geocentric places. The geocentre is `GeoVector` turned to the equinox of
    // date - `Equator` is topocentric whatever observer it is given, so an observer at
    // (0, 0, 0) is the equator off Africa, not the centre (section 17.21).
    const at = new Date('2026-03-20T12:00:00Z')
    const ground = sky.place('Moon', at, TOKYO, false)
    const geo = Astronomy.RotateVector(
      Astronomy.Rotation_EQJ_EQD(at),
      Astronomy.GeoVector(Astronomy.Body.Moon, at, true),
    )
    const centre = Astronomy.EquatorFromVector(geo)
    const apart = separation(
      { ra: ground.ra, dec: ground.dec },
      { ra: centre.ra * 15, dec: centre.dec },
    )
    // Measured: 0.934 degrees from Tokyo at this instant.
    expect(apart).toBeGreaterThan(0.6)
  })

  it('rises and sets within a couple of minutes of Horizons', () => {
    const cases: [BodyName, Place, string, 'rise' | 'set', string][] = [
      ['Sun', TOKYO, '2026-03-19T18:00:00Z', 'rise', '2026-03-19T20:45:00Z'],
      ['Sun', TOKYO, '2026-03-20T03:00:00Z', 'set', '2026-03-20T08:54:00Z'],
      ['Sun', LONDON, '2026-12-21T00:00:00Z', 'rise', '2026-12-21T08:03:00Z'],
      ['Sun', LONDON, '2026-12-21T12:00:00Z', 'set', '2026-12-21T15:55:00Z'],
      ['Moon', SYDNEY, '2027-01-14T18:00:00Z', 'rise', '2027-01-15T01:34:00Z'],
      ['Moon', SYDNEY, '2027-01-15T08:00:00Z', 'set', '2027-01-15T12:54:00Z'],
    ]
    for (const [body, place, from, direction, expected] of cases) {
      const found = sky.riseSet(body, new Date(from), place, direction)
      expect(found, `${body} ${direction}`).not.toBeNull()
      // Horizons prints the minute, and the two use slightly different air at the horizon;
      // two minutes is what the pane promises for a horizon time.
      expect(
        minutes(found ?? new Date(0), new Date(expected)),
        `${body} ${direction}`,
      ).toBeLessThan(2)
    }
  })

  it('transits when Horizons says, at the airless altitude Horizons says', () => {
    const sun = sky.transit('Sun', new Date('2026-03-20T00:00:00Z'), TOKYO, false)
    expect(minutes(sun.at, new Date('2026-03-20T02:49:00Z'))).toBeLessThan(1.5)
    expect(Math.abs(sun.alt - 54.112225)).toBeLessThan(0.02)
    const moon = sky.transit('Moon', new Date('2027-01-15T00:00:00Z'), SYDNEY, false)
    expect(minutes(moon.at, new Date('2027-01-15T07:18:00Z'))).toBeLessThan(1.5)
    expect(Math.abs(moon.alt - 44.23534)).toBeLessThan(0.02)
  })
})

describe('the ephemeris as the pane uses it', () => {
  it('adds the air only when refraction is on', () => {
    const at = new Date('2026-11-29T22:00:00Z')
    const refracted = sky.place('Jupiter', at, LONDON, true)
    const airless = sky.place('Jupiter', at, LONDON, false)
    expect(refracted.geometricAlt).toBeCloseTo(airless.alt, 9)
    // Jupiter is under the horizon there, and the air lifts it by most of a degree - which
    // is the difference between a chart that shows it low in the east and one that does not.
    expect(refracted.alt - airless.alt).toBeGreaterThan(0.3)
    expect(refracted.alt).toBeGreaterThan(airless.alt)
  })

  it('reads the rotation to the equinox of date the right way round', () => {
    const at = new Date('2026-11-29T00:00:00Z')
    const m = sky.equinoxOfDate(at)
    const vector = new Astronomy.Vector(1, 0, 0, Astronomy.MakeTime(at))
    const theirs = Astronomy.RotateVector(Astronomy.Rotation_EQJ_EQD(at), vector)
    const mine = rotate(m, [1, 0, 0])
    // Read column for row, the vernal equinox would come out a degree away rather than the
    // quarter of a degree that a quarter of a century of precession moves it.
    expect(Math.abs(mine[0] - theirs.x)).toBeLessThan(1e-12)
    expect(Math.abs(mine[1] - theirs.y)).toBeLessThan(1e-12)
    expect(Math.abs(mine[2] - theirs.z)).toBeLessThan(1e-12)
  })

  it('has the Earth going round at the speed aberration is made of', () => {
    const v = sky.earthVelocity(new Date('2026-06-21T00:00:00Z'))
    // About 0.0172 AU a day, which over the speed of light is 20.5 arcseconds.
    expect(Math.hypot(v[0], v[1], v[2])).toBeCloseTo(0.0172, 3)
  })

  it('counts the age of the Moon from the last new Moon, not from the elongation', () => {
    const at = new Date('2026-11-29T12:00:00Z')
    const newMoon = sky.lastNewMoon(at)
    expect(newMoon.getTime()).toBeLessThanOrEqual(at.getTime())
    const age = (at.getTime() - newMoon.getTime()) / 86_400_000
    expect(age).toBeGreaterThanOrEqual(0)
    expect(age).toBeLessThan(29.54)
    // A full Moon is near the middle of the month; the elongation turned into days runs up to
    // half a day out, because the Moon is faster at perigee than at apogee.
    const lit = sky.illumination('Moon', at)
    expect(lit.fraction).toBeGreaterThanOrEqual(0)
    expect(lit.fraction).toBeLessThanOrEqual(1)
  })

  it('finds the twilights, going down and coming up', () => {
    const evening = sky.sunAtAltitude(new Date('2026-11-29T06:00:00Z'), TOKYO, -18, 'down')
    const morning = sky.sunAtAltitude(new Date('2026-11-29T12:00:00Z'), TOKYO, -18, 'up')
    expect(evening).not.toBeNull()
    expect(morning).not.toBeNull()
    expect((evening ?? new Date(0)).getTime()).toBeLessThan((morning ?? new Date(0)).getTime())
  })
})

describe('a catalogue star carried all the way to the horizon', () => {
  /**
   * The order of operations in docs/sky.md section 4.1 - aberration while still in J2000,
   * then the rotation to the equinox of date, then apparent sidereal time - exists nowhere
   * else as code. This walks one star through it and compares the answer with the library's
   * own, which is a separate implementation of the same thing.
   */
  it('lands where astronomy-engine puts the same star', () => {
    const at = new Date('2026-11-29T15:00:00Z')
    const star = { ra: 101.287155, dec: -16.716116 }
    // Far enough that the annual parallax (0.003 arcseconds at a thousand light years) is
    // nothing: this is about the frames, not about the distance.
    Astronomy.DefineStar(Astronomy.Body.Star1, star.ra / 15, star.dec, 1000)
    const observer = new Astronomy.Observer(TOKYO.lat, TOKYO.lon, TOKYO.heightM)
    const theirs = Astronomy.Equator(Astronomy.Body.Star1, at, observer, true, true)
    const theirHorizon = Astronomy.Horizon(at, observer, theirs.ra, theirs.dec)

    const velocity = sky.earthVelocity(at)
    const moved = withAberration(toVector(star.ra, star.dec), velocity)
    const ofDate = fromVector(rotate(sky.equinoxOfDate(at), moved))
    expect(separation(ofDate, { ra: theirs.ra * 15, dec: theirs.dec }) * 3600).toBeLessThan(2)

    // Apparent sidereal time with the rotation that carries nutation. Mean sidereal time here
    // would leave the star up to 17 arcseconds from the planets, which reach the horizon
    // through the library's own Horizon.
    const lst = sky.siderealDegrees(at) + TOKYO.lon
    const mine = altAzOf(ofDate.ra, ofDate.dec, lst, TOKYO.lat)
    expect(Math.abs(mine.alt - theirHorizon.altitude) * 3600).toBeLessThan(5)
    expect(Math.abs(mine.az - theirHorizon.azimuth) * 3600).toBeLessThan(10)
  })

  it('would be seconds of arc out with mean sidereal time instead', () => {
    // The pairing is a real choice, not a formality: this is the size of the mistake.
    const at = new Date('2026-11-29T15:00:00Z')
    const apparent = sky.siderealDegrees(at)
    const mean = gmstDegrees(julianDay(at))
    expect(Math.abs(apparent - mean) * 3600).toBeGreaterThan(3)
    expect(Math.abs(apparent - mean) * 3600).toBeLessThan(20)
  })
})

describe('the searches at the edges', () => {
  it('counts the age of the Moon from the new Moon that has just happened', () => {
    // A lunation is 29.27 to 29.83 days, so a search from a fixed step back finds the new
    // Moon before the last one for the first hours of a new Moon - and the pane would say
    // the Moon is 29.7 days old on the night it is new.
    const newMoon = sky.lastNewMoon(new Date('2026-11-20T00:00:00Z'))
    for (const hours of [0.5, 1, 3, 6, 9, 24]) {
      const at = new Date(newMoon.getTime() + hours * 3_600_000)
      const age = (at.getTime() - sky.lastNewMoon(at).getTime()) / 86_400_000
      expect(age, `${hours} h after the new Moon`).toBeLessThan(2)
    }
  })

  it('finds a moonrise whenever it is asked, not only within a day', () => {
    // Successive moonrises are about 24 h 50 m apart: a one-day search called 152 of 4,320
    // start times in a month "the Moon never rises" in Tokyo.
    let missing = 0
    for (
      let t = Date.parse('2026-11-01T00:00:00Z');
      t < Date.parse('2026-12-01T00:00:00Z');
      t += 6 * 3_600_000
    ) {
      if (sky.riseSet('Moon', new Date(t), TOKYO, 'rise') === null) missing++
    }
    expect(missing).toBe(0)
  })

  it('still says nothing rises through a polar night', () => {
    // Longyearbyen in December: the Sun really does not come up, and null means that.
    const svalbard: Place = { lat: 78.22, lon: 15.63, heightM: 10 }
    expect(sky.riseSet('Sun', new Date('2026-12-21T00:00:00Z'), svalbard, 'rise')).toBeNull()
  })

  it('measures the solar longitude on the J2000 ecliptic, as the shower lists do', () => {
    // The of-date longitude is ahead by the precession since J2000 - 0.36 degrees in 2026,
    // which is nine hours of the Sun's motion, longer than a Quadrantid maximum lasts.
    const at = new Date('2026-01-03T21:00:00Z')
    const ofDate = Astronomy.SunPosition(at).elon
    const drift = ((ofDate - sky.solarLongitude(at) + 540) % 360) - 180
    expect(drift).toBeGreaterThan(0.3)
    expect(drift).toBeLessThan(0.45)
    // And it grows by about 50 arcseconds a year, which is what makes the frame matter.
    const later = new Date('2046-01-03T21:00:00Z')
    const then = ((Astronomy.SunPosition(later).elon - sky.solarLongitude(later) + 540) % 360) - 180
    expect(then - drift).toBeGreaterThan(0.2)
  })

  it('answers the transit altitude with and without the air', () => {
    const at = new Date('2026-11-29T00:00:00Z')
    const refracted = sky.transit('Sun', at, TOKYO, true)
    const airless = sky.transit('Sun', at, TOKYO, false)
    expect(refracted.at.getTime()).toBe(airless.at.getTime())
    // The library's own hour-angle search always refracts; the pane's switch has to reach
    // this figure too, or the card contradicts the chart.
    expect(refracted.alt - airless.alt).toBeGreaterThan(0.005)
    expect(refracted.alt - airless.alt).toBeLessThan(0.05)
  })
})

describe('which constellation a place is in', () => {
  const sky = wrap(Astronomy)

  it('answers with the IAU abbreviation the catalogue uses', () => {
    // The 1930 boundaries, which is what the catalogue's own `con` field holds: a star
    // without a name is told its constellation this way, so the two must agree in form.
    expect(sky.constellation(101.287155, -16.716116)).toBe('CMa')
    expect(sky.constellation(79.172328, 45.997991)).toBe('Aur')
    // Both poles, where the boundaries converge: the catalogue has stars there.
    expect(sky.constellation(0, 89.9)).toBe('UMi')
    expect(sky.constellation(0, -89.9)).toBe('Oct')
  })

  it('takes right ascension in degrees, as everything else here does', () => {
    // The library's own call wants hours. Handing it degrees puts every answer in the
    // wrong constellation, and the only thing that catches it is a star near 0h.
    // One hour of right ascension on the equator: Cetus. Read as an hour count instead,
    // fifteen of them land in Virgo - so either mistake shows here.
    expect(sky.constellation(15, 0)).toBe('Cet')
    expect(sky.constellation(225, 0)).toBe('Vir')
    expect(sky.constellation(0, 0)).toBe('Psc')
  })
})
