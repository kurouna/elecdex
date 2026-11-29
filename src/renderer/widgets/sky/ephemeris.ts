/**
 * The thin wrapper round astronomy-engine (MIT): the Sun, the Moon and the planets as they
 * stand over the observer, the rotation that carries the catalogue to the equinox of date,
 * and the searches the side panel reads - rising, setting, transit, twilight, the phases of
 * the Moon and the eclipses.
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
  /** Apparent sidereal time at Greenwich, in degrees. */
  siderealDegrees(at: Date): number
  /** The Sun's apparent ecliptic longitude in degrees: the meteor showers are kept in it. */
  solarLongitude(at: Date): number
  /** The next rising or setting after `at`, or null when the body stays up or down. */
  riseSet(body: BodyName, at: Date, place: Place, direction: 'rise' | 'set'): Date | null
  /** The next upper transit after `at`, with the altitude it reaches. */
  transit(body: BodyName, at: Date, place: Place): { at: Date; alt: number }
  /** When the Sun next passes an altitude, going down or up: the three twilights. */
  sunAtAltitude(at: Date, place: Place, altitude: number, direction: 'down' | 'up'): Date | null
  /** The lit fraction of a body's disc, and its magnitude. */
  illumination(
    body: BodyName,
    at: Date,
  ): { fraction: number; magnitude: number; phaseAngle: number }
  /** The moment of the last new Moon at or before `at`: the age is counted from it. */
  lastNewMoon(at: Date): Date
  /** The next quarter of the Moon after `at`. */
  nextQuarter(at: Date): { at: Date; quarter: number }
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

    solarLongitude: (at) => A.SunPosition(at).elon,

    riseSet(body, at, place, direction) {
      const found = A.SearchRiseSet(
        bodyOf(body),
        observerOf(place),
        direction === 'rise' ? 1 : -1,
        at,
        1,
      )
      return found === null ? null : found.date
    },

    transit(body, at, place) {
      const event = A.SearchHourAngle(bodyOf(body), observerOf(place), 0, at)
      return { at: event.time.date, alt: event.hor.altitude }
    },

    sunAtAltitude(at, place, altitude, direction) {
      const found = A.SearchAltitude(
        A.Body.Sun,
        observerOf(place),
        direction === 'down' ? -1 : 1,
        at,
        1,
        altitude,
      )
      return found === null ? null : found.date
    },

    illumination(body, at) {
      const info = A.Illumination(bodyOf(body), at)
      return { fraction: info.phase_fraction, magnitude: info.mag, phaseAngle: info.phase_angle }
    },

    lastNewMoon(at) {
      // Searched backwards from the moment itself: the age of the Moon is the days since the
      // last new Moon, not the elongation turned into days, which runs half a day out because
      // the Moon is faster at perigee than at apogee.
      const start = new Date(at.getTime() - 30 * 86_400_000)
      const found = A.SearchMoonPhase(0, start, 31)
      if (found === null || found.date > at) {
        const earlier = A.SearchMoonPhase(0, new Date(start.getTime() - 30 * 86_400_000), 31)
        return earlier === null ? start : earlier.date
      }
      return found.date
    },

    nextQuarter(at) {
      const quarter = A.SearchMoonQuarter(at)
      return { at: quarter.time.date, quarter: quarter.quarter }
    },
  }
}
