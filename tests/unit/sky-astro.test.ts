import { Rotation_EQJ_EQD } from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import {
  airmass,
  altAzOf,
  altAzOfVector,
  compose,
  eqToEcl,
  eqToGal,
  fromVector,
  galToEq,
  gmstDegrees,
  horizonMatrix,
  hourAngle,
  julianDay,
  lstDegrees,
  minutesToRise,
  obliquity,
  precessionMatrix,
  raDecOf,
  refraction,
  rotate,
  separation,
  toVector,
  unrefract,
  withAberration,
  withProperMotion,
  yearsFromJ2000,
} from '../../src/renderer/widgets/sky/astro.js'

/**
 * The SKY pane's own arithmetic, checked against figures that do not come from it: the
 * definitions (sidereal time at J2000, the pole's altitude), a second implementation
 * (astronomy-engine's precession), and the catalogue's own fast stars.
 */

const TOKYO = { lat: 35.6895, lon: 139.6917 }
const SIRIUS = { ra: 101.287155, dec: -16.716116 }
const BETELGEUSE = { ra: 88.792939, dec: 7.407064 }

describe('sidereal time', () => {
  it('is what the standard epoch is defined to have', () => {
    // J2000 itself: 280.46061837 degrees, the constant term of the series.
    expect(gmstDegrees(2451545.0)).toBeCloseTo(280.46062, 4)
  })

  it('agrees with the worked example in Meeus', () => {
    // Astronomical Algorithms, example 12.a: 1987 April 10 at 0h UT (JD 2446895.5) has a mean
    // sidereal time at Greenwich of 13h 10m 46.3668s, which is 197.693195 degrees.
    expect(gmstDegrees(2446895.5)).toBeCloseTo(197.693195, 5)
  })

  it('turns once a sidereal day, not once a solar day', () => {
    const a = gmstDegrees(2451545.0)
    const b = gmstDegrees(2451546.0)
    // A solar day of turning is 360 degrees plus the 0.9856 the Earth moved along its orbit.
    // Two-sided: a rate of exactly 360 degrees a day would pass a one-sided check.
    expect(Math.abs(((b - a + 720) % 360) - 0.98565)).toBeLessThan(0.0001)
  })

  it('counts east longitude up, and the hour angle west of the meridian', () => {
    const jd = julianDay(new Date('2026-11-29T12:00:00Z'))
    expect(lstDegrees(jd, TOKYO.lon) - gmstDegrees(jd)).toBeCloseTo(TOKYO.lon - 360, 6)
    expect(hourAngle(10, 350)).toBeCloseTo(20, 9)
    expect(hourAngle(350, 10)).toBeCloseTo(-20, 9)
  })
})

describe('the horizon', () => {
  it('puts the celestial pole at the latitude, due north', () => {
    // Polaris is 0.63 degrees from the pole, so the pole itself is what this is measured on.
    const north = altAzOf(0, 90, 123, TOKYO.lat)
    expect(north.alt).toBeCloseTo(TOKYO.lat, 9)
    expect(north.az).toBeCloseTo(0, 9)
    const south = altAzOf(0, -90, 123, -33.8688)
    expect(south.alt).toBeCloseTo(33.8688, 9)
    expect(south.az).toBeCloseTo(180, 9)
  })

  it('puts a star on the meridian at its transit altitude', () => {
    const lst = 200
    const dec = 10
    const onIt = altAzOf(lst, dec, lst, TOKYO.lat)
    expect(onIt.az).toBeCloseTo(180, 6)
    expect(onIt.alt).toBeCloseTo(90 - TOKYO.lat + dec, 6)
  })

  it('puts a star that has not yet transited in the east', () => {
    // Handedness, which the pole and the meridian cannot see: they are symmetric about north
    // and south. A negative hour angle is a star still rising, and that is the east half.
    const lst = 100
    const rising = altAzOf(lst + 30, 10, lst, TOKYO.lat)
    const setting = altAzOf(lst - 30, 10, lst, TOKYO.lat)
    expect(rising.az).toBeGreaterThan(0)
    expect(rising.az).toBeLessThan(180)
    expect(setting.az).toBeGreaterThan(180)
    // And in the southern hemisphere it is still the east, with the star north of the zenith.
    const south = altAzOf(lst + 30, 10, lst, -33.8688)
    expect(south.az).toBeGreaterThan(0)
    expect(south.az).toBeLessThan(180)
  })

  it('comes back from a direction to the coordinates it was made from', () => {
    const lst = 77.5
    for (const ra of [0, 45, 190, 300]) {
      for (const dec of [-80, -20, 0, 35, 88]) {
        const { alt, az } = altAzOf(ra, dec, lst, TOKYO.lat)
        const back = raDecOf(alt, az, lst, TOKYO.lat)
        expect(separation({ ra, dec }, back)).toBeLessThan(1e-9)
      }
    }
  })
})

describe('refraction', () => {
  it('lifts the horizon by about half a degree and the zenith by nothing', () => {
    expect(refraction(0)).toBeCloseTo(0.483, 3)
    expect(refraction(10)).toBeCloseTo(0.0901, 4)
    expect(refraction(90)).toBe(0)
  })

  it('falls all the way down, with no step where a body rises', () => {
    let last = Number.POSITIVE_INFINITY
    for (let alt = -2; alt <= 90; alt += 0.1) {
      const r = refraction(alt)
      expect(r).toBeLessThanOrEqual(last + 1e-9)
      last = r
    }
    // Near the horizon the curve is steep, but it is a curve: the formula used in the wrong
    // direction jumped by 0.8 degrees across this same fifth of a degree.
    expect(Math.abs(refraction(-0.9) - refraction(-1.1))).toBeLessThan(0.05)
  })

  it('closes with its inverse, at the horizon too', () => {
    // Saemundsson takes the true altitude and Bennett the apparent one: the pair is exact.
    // The same formula used backwards leaves five arcminutes here, where sunrise is defined.
    for (const trueAlt of [-0.5, 0, 0.5, 2, 10, 45, 85]) {
      const there = trueAlt + refraction(trueAlt)
      expect(Math.abs(unrefract(there) - trueAlt)).toBeLessThan(0.002)
    }
  })
})

describe('air mass', () => {
  it('is one overhead, two at thirty degrees and tens at the horizon', () => {
    expect(airmass(90)).toBeCloseTo(1, 3)
    expect(Math.abs(airmass(30) - 2)).toBeLessThan(0.01)
    expect(airmass(0.1)).toBeGreaterThan(30)
    expect(airmass(0)).toBe(Number.POSITIVE_INFINITY)
    expect(airmass(-5)).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('separations', () => {
  it('measures the angle between two stars', () => {
    expect(separation(SIRIUS, BETELGEUSE)).toBeCloseTo(27.1045, 3)
    expect(separation(SIRIUS, SIRIUS)).toBeCloseTo(0, 9)
    expect(separation({ ra: 0, dec: 90 }, { ra: 123, dec: -90 })).toBeCloseTo(180, 9)
    // Across the wrap, where a difference in right ascension taken plainly would say 358.
    expect(separation({ ra: 359, dec: 0 }, { ra: 1, dec: 0 })).toBeCloseTo(2, 9)
  })
})

describe('the galactic frame', () => {
  it('puts the galactic centre at the origin', () => {
    // 17h 45.6m, -28 deg 56 min: the direction of Sagittarius A*, which is (0, 0) by definition.
    const centre = eqToGal(266.405, -28.936)
    expect(Math.abs(centre.l)).toBeLessThan(0.001)
    expect(Math.abs(centre.b)).toBeLessThan(0.001)
  })

  it('puts the north galactic pole at ninety degrees, and comes back', () => {
    expect(eqToGal(192.85948, 27.12825).b).toBeCloseTo(90, 6)
    for (const [l, b] of [
      [0, 0],
      [120, 45],
      [270, -60],
      [359, 10],
    ]) {
      const eq = galToEq(l ?? 0, b ?? 0)
      const back = eqToGal(eq.ra, eq.dec)
      expect(separation({ ra: back.l, dec: back.b }, { ra: l ?? 0, dec: b ?? 0 })).toBeLessThan(
        1e-5,
      )
    }
  })
})

describe('the catalogue carried to now', () => {
  it('moves a fast star by the arcminutes its proper motion says', () => {
    const jd = julianDay(new Date('2026-01-01T00:00:00Z'))
    const years = yearsFromJ2000(jd)
    expect(years).toBeCloseTo(26, 2)
    // Groombridge 1830 (HIP 57939), the fastest star in a catalogue cut at magnitude 6.5:
    // 7.06 arcseconds a year, so a quarter of a century is three arcminutes.
    const moved = fromVector(withProperMotion(178.2423, 37.718677, 4004, -5813, years))
    expect(separation({ ra: 178.2423, dec: 37.718677 }, moved) * 60).toBeCloseTo(3.06, 1)
  })

  it('does not blow up at the pole, where dividing by cos(dec) would', () => {
    // A thousand years of a second of arc a year, a tenth of a degree from the pole: the
    // three-dimensional form moves it by the arcminutes asked for, not by a wild number.
    const moved = fromVector(withProperMotion(0, 89.9, 1000, 0, 1000))
    expect(separation({ ra: 0, dec: 89.9 }, moved) * 60).toBeCloseTo(16.7, 0)
  })

  it('precesses as the ephemeris does, to within the nutation it leaves out', () => {
    const at = new Date('2026-11-29T00:00:00Z')
    const jd = julianDay(at)
    const mine = fromVector(rotate(precessionMatrix(jd), toVector(SIRIUS.ra, SIRIUS.dec)))
    // A quarter of a century of precession: 0.28 degrees, a third of the Moon's width.
    expect(separation(SIRIUS, mine)).toBeCloseTo(0.29, 2)
    const rot = Rotation_EQJ_EQD(at).rot
    const column = (i: number): readonly [number, number, number] => [
      rot[0]?.[i] ?? 0,
      rot[1]?.[i] ?? 0,
      rot[2]?.[i] ?? 0,
    ]
    const theirs = fromVector(
      rotate([column(0), column(1), column(2)], toVector(SIRIUS.ra, SIRIUS.dec)),
    )
    // The two differ by the nutation, which is at most 17 arcseconds and is not in the
    // IAU 1976 angles; anything larger would mean the matrix is being read the wrong way round.
    expect(separation(mine, theirs) * 3600).toBeLessThan(20)
  })

  it('bends a star by the twenty arcseconds of the Earth going round', () => {
    const star = toVector(0, 90)
    // The Earth's orbital speed, 0.0172 AU a day, across the line of sight.
    const shifted = withAberration(star, [0.0172, 0, 0])
    expect(separation(fromVector(star), fromVector(shifted)) * 3600).toBeCloseTo(20.5, 0)
    // Along the line of sight it moves nothing: only the across part counts.
    const along = withAberration(star, [0, 0, 0.0172])
    expect(separation(fromVector(star), fromVector(along)) * 3600).toBeCloseTo(0, 5)
  })
})

describe('when something below the horizon comes up', () => {
  // Tokyo, 2026-11-29 21:00 JST, apparent sidereal time of that moment plus the longitude.
  const lst = 388.0826 % 360
  const lat = 35.6895

  it('answers the hour angle, which astronomy-engine agrees with to two minutes', () => {
    // Antares, below the horizon then: the engine's own search says 601.0 minutes, and the
    // difference is the refraction at the skyline that this geometric crossing leaves out
    // (docs/sky.md section 4.6 admits a minute or two there).
    const wait = minutesToRise(247.352, -26.432, lst, lat)
    expect(wait).not.toBeNull()
    expect(Math.abs((wait ?? 0) - 601)).toBeLessThan(3)
  })

  it('says nothing is waited for when it is already up, and never for what never rises', () => {
    // Vega, high over Tokyo at that hour, and a star 80 degrees south, which never clears
    // the horizon from there.
    expect(minutesToRise(279.234, 38.784, lst, lat)).toBe(0)
    expect(minutesToRise(0, -80, lst, lat)).toBeNull()
    // Polaris never sets from Tokyo: it is up now and the answer is 0, not a day away.
    expect(minutesToRise(37.95, 89.26, lst, lat)).toBe(0)
  })

  it('is inside one turn of the sky, whatever the hour angle', () => {
    for (let hour = 0; hour < 24; hour++) {
      const wait = minutesToRise(247.352, -26.432, (hour * 360) / 24, lat)
      expect(wait).not.toBeNull()
      expect(wait ?? 0).toBeGreaterThanOrEqual(0)
      expect(wait ?? 0).toBeLessThan(1437)
    }
  })
})

describe('the whole turn to the horizon as one matrix', () => {
  it('says what the trigonometry says, for any star and any latitude', () => {
    // The chart turns nine thousand stars a frame: the sines of the latitude and the sidereal
    // time are taken once, not nine thousand times. It must give the same answer.
    for (const lat of [-80, -33.87, 0, 35.69, 78.2]) {
      for (const lst of [0, 77.5, 190, 359]) {
        const m = horizonMatrix(lst, lat)
        for (const ra of [0, 45, 190, 300]) {
          for (const dec of [-85, -20, 0, 35, 88]) {
            const one = altAzOf(ra, dec, lst, lat)
            const many = altAzOfVector(rotate(m, toVector(ra, dec)))
            expect(many.alt).toBeCloseTo(one.alt, 9)
            // At the zenith the azimuth is undefined and the two may disagree; everywhere
            // else they must not.
            if (Math.abs(one.alt) < 89.9) expect(many.az).toBeCloseTo(one.az, 7)
          }
        }
      }
    }
  })

  it('composes with the rotation to the equinox of date', () => {
    const lst = 123.4
    const lat = 35.69
    const toDate = precessionMatrix(julianDay(new Date('2026-11-29T00:00:00Z')))
    const whole = compose(horizonMatrix(lst, lat), toDate)
    const star = toVector(101.287155, -16.716116)
    const stepByStep = altAzOfVector(rotate(horizonMatrix(lst, lat), rotate(toDate, star)))
    const inOne = altAzOfVector(rotate(whole, star))
    expect(inOne.alt).toBeCloseTo(stepByStep.alt, 9)
    expect(inOne.az).toBeCloseTo(stepByStep.az, 9)
  })
})

describe('the ecliptic frame', () => {
  // The obliquity of 2000.0, which is what the J2000 ecliptic is tilted by.
  const EPS = 23.4392911

  it('puts the equinox at the origin and the solstice at ninety degrees', () => {
    // The two points where the ecliptic crosses the equator, and the two it is furthest
    // from it: the frame is pinned by them, and nothing else has to be looked up.
    const equinox = eqToEcl(0, 0, EPS)
    expect(Math.abs(equinox.lambda)).toBeLessThan(1e-9)
    expect(Math.abs(equinox.beta)).toBeLessThan(1e-9)
    const solstice = eqToEcl(90, EPS, EPS)
    expect(solstice.lambda).toBeCloseTo(90, 6)
    expect(Math.abs(solstice.beta)).toBeLessThan(1e-6)
    const autumn = eqToEcl(180, 0, EPS)
    expect(autumn.lambda).toBeCloseTo(180, 6)
    expect(Math.abs(autumn.beta)).toBeLessThan(1e-9)
  })

  it('puts the north ecliptic pole at ninety degrees of latitude', () => {
    // 18h, 66 deg 34 min: in Draco, a quarter of a turn from the equator's pole.
    expect(eqToEcl(270, 90 - EPS, EPS).beta).toBeCloseTo(90, 6)
    expect(eqToEcl(90, EPS - 90, EPS).beta).toBeCloseTo(-90, 6)
  })

  it('agrees with the library for a star well off the ecliptic', () => {
    // Regulus, which sits a third of a degree from the ecliptic, and Sirius, which is
    // forty degrees south of it: the signs and the quadrant are what this catches.
    const regulus = eqToEcl(152.0929655, 11.9671946, EPS)
    expect(regulus.lambda).toBeCloseTo(149.84, 1)
    expect(regulus.beta).toBeCloseTo(0.46, 1)
    const sirius = eqToEcl(101.287155, -16.716116, EPS)
    expect(sirius.lambda).toBeCloseTo(104.07, 1)
    expect(sirius.beta).toBeCloseTo(-39.61, 1)
  })

  it('leans the ecliptic over as the obliquity shrinks', () => {
    // The obliquity is one of this frame's two numbers, so it is passed in rather than
    // taken from a date: the chart draws the ecliptic OF DATE, and the card must use the
    // same tilt as the line it is drawn beside.
    expect(obliquity(new Date('2026-11-29T00:00:00Z'))).toBeCloseTo(23.436, 2)
    expect(obliquity(new Date('2126-11-29T00:00:00Z'))).toBeLessThan(
      obliquity(new Date('2026-11-29T00:00:00Z')),
    )
  })
})
