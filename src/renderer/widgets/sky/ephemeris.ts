/**
 * The thin wrapper round astronomy-engine (MIT): the Sun, the Moon and the planets as they
 * stand over the observer, the rotation that carries the catalogue to the equinox of date,
 * and the searches the side panel reads - rising, setting, transit, twilight and the phases
 * of the Moon. The eclipses (docs/sky.md section 9.1) come with the side panel in phase 3.
 *
 * The library is loaded with import() the first time a SKY pane opens (a few hundred
 * kilobytes that no other pane needs, and most sessions never open this one;
 * tests/unit/lazy-imports.test.ts holds it to that). Everything here asks for the APPARENT,
 * TOPOCENTRIC place: of date, with aberration, from the ground rather than from the centre of
 * the Earth. The Moon's horizontal parallax reaches a degree - two Moons - so a chart drawn
 * from geocentric places is visibly wrong.
 */
import type * as Astronomy from 'astronomy-engine'
import type { Mat3, RaDec } from './astro.js'

/** The bodies this pane draws. Pluto is left out: its model is only good from 1700 to 2200. */
export const PLANETS = [
  'Mercury',
  'Venus',
  'Mars',
  'Jupiter',
  'Saturn',
  'Uranus',
  'Neptune',
] as const
export type PlanetName = (typeof PLANETS)[number]
export type BodyName = PlanetName | 'Sun' | 'Moon'

export interface Illumination {
  /** The lit fraction of the disc, 0 to 1. */
  fraction: number
  magnitude: number
  /** The Sun-body-Earth angle, degrees. */
  phaseAngle: number
  /** Saturn's rings, in degrees from edge-on; 0 for everything else. */
  ringTilt: number
}

export interface EclipseEvent {
  at: Date
  /** 'partial' | 'total' | 'annular', as the library classifies it. */
  kind: string
  /** The fraction of the disc covered at the peak, 0 when the library gives none. */
  obscuration: number
  /** How high the body eclipsed is here at the peak - the Moon for a lunar eclipse, the Sun for a solar one. Negative when it is below the horizon, which is half of them (section 9.1). */
  altitude: number | null
}

export interface Place {
  /** Degrees north. */
  lat: number
  /** Degrees east. */
  lon: number
  /** Metres above sea level: it moves the origin of the parallax, nothing else. */
  heightM: number
}

export interface BodyPlace extends RaDec {
  /** Degrees above the horizon, with refraction unless it was turned off. */
  alt: number
  /** Degrees east of north. */
  az: number
  /** The same altitude without the air: what the geometry says. */
  geometricAlt: number
  /** Distance from the observer, astronomical units. */
  distanceAu: number
}

/** What the pane uses of the library, with the awkward parts settled once. */
export interface Ephemeris {
  /** Where a body stands over the observer, apparent and topocentric. */
  place(body: BodyName, at: Date, place: Place, refract: boolean): BodyPlace
  /** The rotation from J2000 to the equator and equinox of date, with nutation. */
  equinoxOfDate(at: Date): Mat3
  /** The Earth's barycentric velocity in AU a day, J2000: the stars' aberration. */
  earthVelocity(at: Date): readonly [number, number, number]
  /**
   * Apparent sidereal time at Greenwich, in degrees.
   *
   * **This is the one to use with `equinoxOfDate`.** That rotation carries nutation, and
   * apparent sidereal time carries the same nutation in the equation of the equinoxes; mean
   * sidereal time (astro.ts's `gmstDegrees`) does not, and pairing it with this rotation
   * leaves the stars up to 17 arcseconds from the planets, which go through the library's own
   * `Horizon`. The other valid pair is `gmstDegrees` with astro.ts's `precessionMatrix`.
   */
  siderealDegrees(at: Date): number
  /**
   * The Sun's ecliptic longitude in degrees, **on the J2000 ecliptic** - which is the frame
   * the meteor showers' maxima are published in (showers.ts).
   */
  solarLongitude(at: Date): number
  /**
   * Which constellation a J2000 place falls in, as the IAU abbreviation the catalogue's own
   * `con` field holds ('CMa', 'Aur'). The boundaries are the 1930 ones, drawn on the equator
   * of 1875, which is what every catalogue means by a constellation.
   */
  constellation(raDeg: number, decDeg: number): string
  /**
   * The next rising or setting within two days of `at`, or null when the body does not do it
   * in that time (a polar day or night; nothing else). Two days, not one: successive
   * moonrises are about 24 h 50 m apart, so a one-day search calls a normal night at a middle
   * latitude a night with no moonrise - measured at 152 of 4,320 start times over a month in
   * Tokyo.
   */
  /**
   * When a body next rises or sets. With refraction (the default) this is the almanac's own
   * event - the upper limb at the refracted horizon; without it, the centre crossing a
   * geometric altitude of zero, which is two or three minutes away from it.
   */
  riseSet(
    body: BodyName,
    at: Date,
    place: Place,
    direction: 'rise' | 'set',
    refract?: boolean,
  ): Date | null
  /** The next upper transit after `at`, with the altitude it reaches. */
  transit(body: BodyName, at: Date, place: Place, refract: boolean): { at: Date; alt: number }
  /**
   * The distance from the centre of the Earth, in astronomical units: what an almanac
   * prints for the Moon, where the place on the ground is 6,378 km of the 384,000.
   */
  geocentricAu(body: BodyName, at: Date): number
  /** When the Sun next passes an altitude, going down or up: the three twilights. */
  sunAtAltitude(
    at: Date,
    place: Place,
    altitude: number,
    direction: 'down' | 'up',
    /** How far ahead to look. A day is enough everywhere but the poles, where the Sun can
     * stay below the horizon for months. */
    days?: number,
  ): Date | null
  /** The lit fraction of a body's disc, its magnitude, and Saturn's ring. */
  illumination(body: BodyName, at: Date): Illumination
  /** The moment of the last new Moon at or before `at`: the age is counted from it. */
  lastNewMoon(at: Date): Date
  /** The next quarter of the Moon after `at`. */
  nextQuarter(at: Date): { at: Date; quarter: number }
  /**
   * The next lunar eclipse after `at`, partial or total, with the Moon's altitude HERE at
   * the peak - an eclipse with the Moon under the horizon is not an event at this place,
   * and the panel says so rather than promising one (docs/sky.md section 9.1). Penumbral
   * ones are left out: the eye sees nothing.
   */
  nextLunarEclipse(at: Date, place: Place): EclipseEvent
  /** The next solar eclipse visible FROM THIS PLACE, which is a far rarer thing. */
  nextSolarEclipse(at: Date, place: Place): EclipseEvent
  /** The Moon's apparent ecliptic longitude less the Sun's, 0 at new and 180 at full. */
  moonPhaseAngle(at: Date): number
}

let loading: Promise<Ephemeris> | null = null

/** The ephemeris, loaded once per page and shared by every SKY pane. */
export function ephemeris(): Promise<Ephemeris> {
  loading ??= import('astronomy-engine').then((library) => wrap(library))
  return loading
}

/** For the tests, which hand in the library they imported themselves. */
export function wrap(A: typeof Astronomy): Ephemeris {
  const observerOf = (place: Place): Astronomy.Observer =>
    new A.Observer(place.lat, place.lon, place.heightM)

  const bodyOf = (name: BodyName): Astronomy.Body => A.Body[name]

  return {
    place(body, at, place, refract) {
      const observer = observerOf(place)
      // ofdate and aberration: the same frame the catalogue is carried into, so that two
      // things on one chart can be measured against each other.
      const eq = A.Equator(bodyOf(body), at, observer, true, true)
      // Left out, the argument means no refraction at all; "normal" is the standard air.
      const plain = A.Horizon(at, observer, eq.ra, eq.dec)
      const horizon = refract ? A.Horizon(at, observer, eq.ra, eq.dec, 'normal') : plain
      return {
        ra: eq.ra * 15,
        dec: eq.dec,
        alt: horizon.altitude,
        az: horizon.azimuth,
        geometricAlt: plain.altitude,
        distanceAu: eq.dist,
      }
    },

    equinoxOfDate(at) {
      const rows = A.Rotation_EQJ_EQD(at).rot
      const row = (i: number): readonly [number, number, number] => {
        // The library's matrix is column-major: rot[j][i] takes component i from component j.
        const c0 = rows[0] ?? []
        const c1 = rows[1] ?? []
        const c2 = rows[2] ?? []
        return [c0[i] ?? 0, c1[i] ?? 0, c2[i] ?? 0]
      }
      return [row(0), row(1), row(2)]
    },

    earthVelocity(at) {
      const state = A.BaryState(A.Body.Earth, at)
      return [state.vx, state.vy, state.vz]
    },

    siderealDegrees: (at) => A.SiderealTime(at) * 15,

    // The library wants hours of right ascension here and degrees everywhere else; this pane
    // speaks degrees throughout (astro.ts), so the conversion belongs on this side of the wall.
    constellation: (raDeg, decDeg) => A.Constellation(raDeg / 15, decDeg).symbol,

    solarLongitude(at) {
      // Not SunPosition().elon: that is the longitude on the equinox OF DATE, and the showers'
      // maxima are published on the J2000 ecliptic. The two are 0.37 degrees apart in 2026 and
      // drift 50 arcseconds a year, which is nine hours of the Sun's motion - longer than a
      // Quadrantid maximum lasts.
      const sun = A.RotateVector(A.Rotation_EQJ_ECL(), A.GeoVector(A.Body.Sun, at, true))
      return ((((Math.atan2(sun.y, sun.x) * 180) / Math.PI) % 360) + 360) % 360
    },

    riseSet(body, at, place, direction, refract = true) {
      const towards = direction === 'rise' ? 1 : -1
      const found = refract
        ? A.SearchRiseSet(bodyOf(body), observerOf(place), towards, at, 2)
        : // The centre through the geometric horizon: no refraction, no allowance for the disc.
          A.SearchAltitude(bodyOf(body), observerOf(place), towards, at, 2, 0)
      return found === null ? null : found.date
    },

    transit(body, at, place, refract) {
      const observer = observerOf(place)
      const event = A.SearchHourAngle(bodyOf(body), observer, 0, at)
      // The library's own horizontal coordinates here always carry refraction; the pane's
      // REFRACTION switch has to reach this figure too, or the card contradicts the chart.
      const eq = A.Equator(bodyOf(body), event.time.date, observer, true, true)
      const horizon = refract
        ? A.Horizon(event.time.date, observer, eq.ra, eq.dec, 'normal')
        : A.Horizon(event.time.date, observer, eq.ra, eq.dec)
      return { at: event.time.date, alt: horizon.altitude }
    },

    geocentricAu(body, at) {
      const v = A.GeoVector(bodyOf(body), at, true)
      return Math.hypot(v.x, v.y, v.z)
    },

    sunAtAltitude(at, place, altitude, direction, days = 1) {
      const found = A.SearchAltitude(
        A.Body.Sun,
        observerOf(place),
        direction === 'down' ? -1 : 1,
        at,
        days,
        altitude,
      )
      return found === null ? null : found.date
    },

    illumination(body, at) {
      const info = A.Illumination(bodyOf(body), at)
      return {
        fraction: info.phase_fraction,
        magnitude: info.mag,
        phaseAngle: info.phase_angle,
        ringTilt: info.ring_tilt ?? 0,
      }
    },

    lastNewMoon(at) {
      // The age of the Moon is the days since the last new Moon, not the elongation turned
      // into days, which runs half a day out because the Moon is faster at perigee than at
      // apogee.
      //
      // Walked forward rather than taken from one search: a lunation is 29.27 to 29.83 days,
      // so the first new Moon after a fixed step back is sometimes the one before the last,
      // and the age then comes out as 29-and-a-bit for the first hours of a new Moon (1.6% of
      // all moments, measured over 2026-2030).
      const start = new Date(at.getTime() - 30.6 * 86_400_000)
      let found = A.SearchMoonPhase(0, start, 31)
      if (found === null) return start
      for (;;) {
        const next = A.SearchMoonPhase(0, new Date(found.date.getTime() + 86_400_000), 31)
        if (next === null || next.date > at) return found.date
        found = next
      }
    },

    nextQuarter(at) {
      const quarter = A.SearchMoonQuarter(at)
      return { at: quarter.time.date, quarter: quarter.quarter }
    },

    nextLunarEclipse(at, place) {
      let found = A.SearchLunarEclipse(at)
      // Penumbral eclipses are not events: nothing is visible. Walk on to the next one.
      for (let i = 0; i < 12 && found.kind === A.EclipseKind.Penumbral; i++) {
        found = A.NextLunarEclipse(found.peak)
      }
      // Where the Moon stands here at the peak: the search is of the whole Earth's
      // eclipses, and half of them happen while the Moon is down at any one place.
      const moon = A.Equator(A.Body.Moon, found.peak, observerOf(place), true, true)
      const horizon = A.Horizon(found.peak, observerOf(place), moon.ra, moon.dec)
      return {
        at: found.peak.date,
        kind: String(found.kind),
        obscuration: found.obscuration,
        altitude: horizon.altitude,
      }
    },

    nextSolarEclipse(at, place) {
      // This walks the whole Earth's eclipse track to find one that reaches here, so it is
      // the most expensive thing the pane asks for: the side panel does it after the first
      // frame, once a day (docs/sky.md section 9.1).
      const found = A.SearchLocalSolarEclipse(at, observerOf(place))
      return {
        at: found.peak.time.date,
        kind: String(found.kind),
        obscuration: found.obscuration,
        altitude: found.peak.altitude,
      }
    },

    moonPhaseAngle: (at) => A.MoonPhase(at),
  }
}
