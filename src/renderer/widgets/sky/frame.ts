import {
  type AltAz,
  altAzOfVector,
  compose,
  fromVector,
  horizonMatrix,
  type Mat3,
  norm360,
  type RaDec,
  refraction,
  rotate,
  toVector,
  type Vec3,
} from './astro.js'
import type { BodyName, BodyPlace, Ephemeris, Illumination, Place } from './ephemeris.js'

/**
 * One frame of the sky: the single door everything the chart draws goes through.
 *
 * docs/sky.md section 4.1 asks for one coordinate system on the chart - stars, deep-sky
 * objects, constellation figures, the Milky Way, the ecliptic, the galactic equator, the
 * grids, the Sun, the Moon and the planets all in the same place at the same moment. The way
 * to keep that promise is to have one place where a J2000 position becomes a direction over
 * the observer, and to make everything use it. The mock drew the planets a Moon's width away
 * from the stars for exactly as long as it had two doors.
 *
 * It is also where the chart's speed comes from. The whole turn - aberration, the equinox of
 * date with its nutation, the sidereal time, the latitude - is one 3x3 matrix and one added
 * vector, built once a frame; a star then costs nine multiplications and two inverse
 * trigonometric calls instead of a dozen sines.
 */

/** The speed of light in astronomical units a day. */
const C_AU_PER_DAY = 173.1446326846693

export interface SkyFrame {
  at: Date
  place: Place
  /** Whether the altitudes carry the air. */
  refract: boolean
  /** Apparent local sidereal time, degrees. */
  lst: number
  /** A J2000 unit vector (a catalogue star, carried by its proper motion) to the horizon. */
  fromVector(v: Vec3): AltAz
  /** A J2000 right ascension and declination in degrees to the horizon. */
  fromJ2000(ra: number, dec: number): AltAz
  /**
   * The same for a position that is already of date: the equatorial grid, the ecliptic and
   * the equinox are drawn in the frame the chart itself is in, not carried from J2000.
   */
  fromOfDate(ra: number, dec: number): AltAz
  /** The apparent equatorial place of date, which the detail cards print beside the J2000 one. */
  ofDate(ra: number, dec: number): RaDec
  /** The Sun, Moon or a planet: already topocentric and of date, from the ephemeris. */
  body(name: BodyName): BodyPlace
  /** How much of it is lit, how bright it is, and how far Saturn's ring is open. */
  illumination(name: BodyName): Illumination
  /**
   * The whole turn as one matrix, and the aberration already turned with it, for the loop
   * over the catalogue: nine thousand stars a frame cannot each allocate a result.
   */
  matrix: Mat3
  aberration: Vec3
}

/**
 * Builds the frame for a moment. `eph` is the loaded ephemeris: the rotation to the equinox
 * of date and the Earth's velocity come from it, so the stars sit in the frame the planets
 * are already in.
 */
/**
 * What a frame is made of, as one string: the moment, the place and the air. A frame costs
 * about five milliseconds of ephemeris, so the page keeps the last one and reuses it while
 * this is unchanged - and it must name EVERY argument of `makeFrame`, or a drag gets the
 * figures of another moment, another observer or another atmosphere.
 *
 * It lives here rather than where it is used because it was written out twice in the page,
 * and two copies of a key are two chances to leave one of them behind.
 */
export function frameKey(at: Date, place: Place, refract: boolean): string {
  return `${at.getTime()}|${place.lat}|${place.lon}|${place.heightM}|${refract}`
}

export function makeFrame(eph: Ephemeris, at: Date, place: Place, refract: boolean): SkyFrame {
  const toDate: Mat3 = eph.equinoxOfDate(at)
  // Folded into 0..360: an hour angle only cares about the difference, but the strip prints
  // it as a time of day, and 478 degrees reads as 31h53m.
  const lst = norm360(eph.siderealDegrees(at) + place.lon)
  // Apparent sidereal time with a rotation that carries nutation: the pair has to match, or
  // the stars sit up to 17 arcseconds from the planets (astro.ts, gmstDegrees).
  const toHorizon = horizonMatrix(lst, place.lat)
  const whole = compose(toHorizon, toDate)
  const velocity = eph.earthVelocity(at)
  const shift: Vec3 = [
    velocity[0] / C_AU_PER_DAY,
    velocity[1] / C_AU_PER_DAY,
    velocity[2] / C_AU_PER_DAY,
  ]
  // Aberration is a shift of the J2000 vector, and the turn that follows is linear, so the
  // shift can be turned once here instead of once a star.
  const aberrated = rotate(whole, shift)
  const aberratedOfDate = rotate(toDate, shift)

  const place3 = (v: Vec3): AltAz => {
    const [x, y, z] = rotate(whole, v)
    const seen = altAzOfVector([x + aberrated[0], y + aberrated[1], z + aberrated[2]])
    return refract ? { alt: seen.alt + refraction(seen.alt), az: seen.az } : seen
  }

  const bodies = new Map<BodyName, BodyPlace>()
  const lit = new Map<BodyName, Illumination>()

  return {
    at,
    place,
    refract,
    lst,
    fromVector: place3,
    matrix: whole,
    aberration: aberrated,
    fromJ2000: (ra, dec) => place3(toVector(ra, dec)),
    fromOfDate(ra, dec) {
      const seen = altAzOfVector(rotate(toHorizon, toVector(ra, dec)))
      return refract ? { alt: seen.alt + refraction(seen.alt), az: seen.az } : seen
    },
    ofDate(ra, dec) {
      const [x, y, z] = rotate(toDate, toVector(ra, dec))
      return fromVector([x + aberratedOfDate[0], y + aberratedOfDate[1], z + aberratedOfDate[2]])
    },
    body(name) {
      // Asked for more than once a frame (the Sun paints the sky and stands in it), and each
      // answer is a run through the ephemeris.
      let found = bodies.get(name)
      if (found === undefined) {
        found = eph.place(name, at, place, refract)
        bodies.set(name, found)
      }
      return found
    },
    illumination(name) {
      // Asked for by the drawing, the label and the card in one frame; each answer is a run
      // through the ephemeris.
      let found = lit.get(name)
      if (found === undefined) {
        found = eph.illumination(name, at)
        lit.set(name, found)
      }
      return found
    },
  }
}
