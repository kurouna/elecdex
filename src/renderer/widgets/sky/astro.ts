/**
 * The SKY pane's astronomy, pure and in plain numbers: sidereal time, the turn from the
 * equator to the horizon and back, proper motion, aberration, refraction, air mass and the
 * galactic frame. Nothing here reaches for a clock, a canvas or a service.
 *
 * Angles are degrees and right ascension is degrees too, not hours: one unit for everything
 * the chart measures, with the hours left to the places that print them. The ephemeris of the
 * Sun, Moon and planets is astronomy-engine's (ephemeris.ts); this file is what the catalogue
 * needs, and the inverses the pointer and the picking need.
 */

const RAD = Math.PI / 180
const DEG = 180 / Math.PI

/** A direction on the unit sphere, in the frame whoever made it was working in. */
export type Vec3 = readonly [number, number, number]
/** A rotation, as three rows of three. */
export type Mat3 = readonly [Vec3, Vec3, Vec3]

/** Degrees folded into 0..360. */
export const norm360 = (deg: number): number => ((deg % 360) + 360) % 360

/** Degrees folded into -180..180: the shorter way round, for differences. */
export const wrap180 = (deg: number): number => norm360(deg + 180) - 180

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value))

/** The Julian day of a moment (UTC; the ephemeris carries the step to TT itself). */
export const julianDay = (at: Date): number => at.getTime() / 86_400_000 + 2440587.5

/**
 * Greenwich MEAN sidereal time in degrees (IAU 1982, as the Astronomical Almanac prints it).
 *
 * Apparent sidereal time differs from it by the equation of the equinoxes - up to about a
 * second of time, which is **17 arcseconds** of hour angle, as large as the aberration the
 * chart goes to the trouble of putting in. So the two frames must be paired:
 *
 * - `gmstDegrees` with `precessionMatrix` (mean equinox, no nutation in either), or
 * - the ephemeris's `siderealDegrees` with its `equinoxOfDate` (apparent, nutation in both).
 *
 * Mixing them leaves the stars up to 17 arcseconds from the planets, which reach the horizon
 * through the library's own `Horizon` and apparent sidereal time. The pane uses the second
 * pair (docs/sky.md section 4.3).
 */
export function gmstDegrees(jd: number): number {
  const d = jd - 2451545.0
  const t = d / 36525
  return norm360(280.46061837 + 360.98564736629 * d + 0.000387933 * t * t - (t * t * t) / 38710000)
}

/** Local sidereal time in degrees: east longitude counts up. */
export const lstDegrees = (jd: number, lonDeg: number): number => norm360(gmstDegrees(jd) + lonDeg)

/** The hour angle of a right ascension, in degrees west of the meridian, folded to -180..180. */
export const hourAngle = (lst: number, raDeg: number): number => wrap180(lst - raDeg)

export interface AltAz {
  /** Degrees above the horizon. */
  alt: number
  /** Degrees east of north. */
  az: number
}

/** Where a right ascension and declination of date stand over the observer, geometrically. */
export function altAzOf(raDeg: number, decDeg: number, lst: number, latDeg: number): AltAz {
  const h = hourAngle(lst, raDeg) * RAD
  const dec = decDeg * RAD
  const lat = latDeg * RAD
  const sd = Math.sin(dec)
  const cd = Math.cos(dec)
  const sp = Math.sin(lat)
  const cp = Math.cos(lat)
  const ch = Math.cos(h)
  return {
    alt: Math.asin(clamp(sd * sp + cd * cp * ch, -1, 1)) * DEG,
    az: norm360(Math.atan2(-cd * Math.sin(h), sd * cp - cd * sp * ch) * DEG),
  }
}

export interface RaDec {
  /** Degrees. */
  ra: number
  /** Degrees. */
  dec: number
}

/** The way back: a direction over the observer to a right ascension and declination of date. */
export function raDecOf(alt: number, az: number, lst: number, latDeg: number): RaDec {
  const a = alt * RAD
  const z = az * RAD
  const lat = latDeg * RAD
  const dec = Math.asin(
    clamp(Math.sin(a) * Math.sin(lat) + Math.cos(a) * Math.cos(lat) * Math.cos(z), -1, 1),
  )
  const h =
    Math.atan2(
      -Math.sin(z) * Math.cos(a),
      Math.sin(a) * Math.cos(lat) - Math.cos(a) * Math.sin(lat) * Math.cos(z),
    ) * DEG
  return { ra: norm360(lst - h), dec: dec * DEG }
}

/**
 * What the air adds to a TRUE altitude, in degrees (Saemundsson, 10 C and 1010 hPa).
 *
 * The direction matters: Bennett's better-known formula takes the APPARENT altitude, and
 * using it here would put the horizon 5.5 arcminutes wrong - a fifth of the Sun's width, and
 * the definition of sunrise. Below the horizon the curve is continued rather than cut, so a
 * body does not jump as it rises.
 */
export function refraction(trueAlt: number): number {
  if (trueAlt > 89.9) return 0
  const h = Math.max(trueAlt, -1.9)
  // Within a tenth of a degree of the zenith the bracket passes 90 and the tangent turns
  // negative: the air never pushes a body down, so the floor is zero.
  return Math.max(0, 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * RAD) / 60)
}

/**
 * The inverse: an apparent altitude back to the true one (Bennett). From the horizon upwards
 * the pair closes to a thousandth of a degree, which the same formula used backwards does not
 * (minutes of arc, exactly where it matters). Below the horizon the two formulas are held at
 * different floors (-1.9 true, -1.5 apparent) and the round trip is out by up to 0.02 degrees
 * at the -0.5 the chart draws to: too small to see, and there is nothing to be exact about
 * under a horizon neither formula was fitted below.
 */
export function unrefract(apparentAlt: number): number {
  if (apparentAlt > 89.9) return apparentAlt
  const h = Math.max(apparentAlt, -1.5)
  return apparentAlt - 1 / Math.tan((h + 7.31 / (h + 4.4)) * RAD) / 60
}

/**
 * How much air the light came through, by apparent altitude (Kasten and Young 1989). One at
 * the zenith, about 38 at the horizon; below the horizon there is no answer, so it is
 * infinite rather than a number that would quietly be used.
 */
export function airmass(apparentAlt: number): number {
  if (apparentAlt <= 0) return Number.POSITIVE_INFINITY
  return 1 / (Math.sin(apparentAlt * RAD) + 0.50572 * (apparentAlt + 6.07995) ** -1.6364)
}

/** The angle between two places on the sky, in degrees, by the spherical law of cosines. */
export function separation(a: RaDec, b: RaDec): number {
  const d =
    Math.sin(a.dec * RAD) * Math.sin(b.dec * RAD) +
    Math.cos(a.dec * RAD) * Math.cos(b.dec * RAD) * Math.cos((a.ra - b.ra) * RAD)
  return Math.acos(clamp(d, -1, 1)) * DEG
}

/** The same between two directions over the observer. */
export const separationAltAz = (a: AltAz, b: AltAz): number =>
  separation({ ra: a.az, dec: a.alt }, { ra: b.az, dec: b.alt })

// The galactic pole and the galactic longitude of the north celestial pole, J2000 (IAU 1958,
// as the Hipparcos catalogue's introduction gives them).
const GAL_POLE_RA = 192.85948
const GAL_POLE_DEC = 27.12825
const GAL_NCP = 122.93192

export interface Galactic {
  /** Galactic longitude, degrees. */
  l: number
  /** Galactic latitude, degrees. */
  b: number
}

/** Equatorial J2000 to galactic: radio and galactic astronomy read positions in (l, b). */
export function eqToGal(raDeg: number, decDeg: number): Galactic {
  const dec = decDeg * RAD
  const dRa = (raDeg - GAL_POLE_RA) * RAD
  const pole = GAL_POLE_DEC * RAD
  const b = Math.asin(
    clamp(Math.sin(dec) * Math.sin(pole) + Math.cos(dec) * Math.cos(pole) * Math.cos(dRa), -1, 1),
  )
  const l =
    GAL_NCP -
    Math.atan2(
      Math.cos(dec) * Math.sin(dRa),
      Math.sin(dec) * Math.cos(pole) - Math.cos(dec) * Math.sin(pole) * Math.cos(dRa),
    ) *
      DEG
  return { l: norm360(l), b: b * DEG }
}

export interface Ecliptic {
  /** Ecliptic longitude, degrees, counted from the equinox along the Sun's road. */
  lambda: number
  /** Ecliptic latitude, degrees. */
  beta: number
}

/**
 * The obliquity of the ecliptic at a date, in degrees (IAU 1976, enough for a line and for a
 * card: it is right to a tenth of an arcsecond over the centuries this pane draws).
 */
export function obliquity(at: Date): number {
  const t = (at.getTime() / 86_400_000 + 2440587.5 - 2451545.0) / 36525
  return 23.439291 - 0.0130042 * t - 1.64e-7 * t * t
}

/**
 * Equatorial to ecliptic, with the tilt passed in rather than taken from a date: the two
 * frames differ by the obliquity alone, and the caller is the one that knows WHICH equator
 * it holds. Of date for the chart and the cards, so that the figures agree with the ecliptic
 * line drawn through them; the J2000 obliquity for anything on the J2000 equator.
 *
 * Longitude is where a planet's position is published (the almanacs' lambda), and latitude is
 * how far off the ecliptic it is - under a degree for every planet but Mercury and Venus.
 */
export function eqToEcl(raDeg: number, decDeg: number, obliquityDeg: number): Ecliptic {
  const ra = raDeg * RAD
  const dec = decDeg * RAD
  const e = obliquityDeg * RAD
  const sd = Math.sin(dec)
  const cd = Math.cos(dec)
  const beta = Math.asin(clamp(sd * Math.cos(e) - cd * Math.sin(e) * Math.sin(ra), -1, 1))
  const lambda = Math.atan2(sd * Math.sin(e) + cd * Math.cos(e) * Math.sin(ra), cd * Math.cos(ra))
  return { lambda: norm360(lambda * DEG), beta: beta * DEG }
}

/** Galactic back to equatorial J2000: the galactic equator is drawn from it. */
export function galToEq(l: number, b: number): RaDec {
  const pole = GAL_POLE_DEC * RAD
  const sb = Math.sin(b * RAD)
  const cb = Math.cos(b * RAD)
  const sl = Math.sin((GAL_NCP - l) * RAD)
  const cl = Math.cos((GAL_NCP - l) * RAD)
  const dec = Math.asin(clamp(sb * Math.sin(pole) + cb * Math.cos(pole) * cl, -1, 1))
  const ra = GAL_POLE_RA + Math.atan2(cb * sl, sb * Math.cos(pole) - cb * Math.sin(pole) * cl) * DEG
  return { ra: norm360(ra), dec: dec * DEG }
}

/** A right ascension and declination as a unit vector. */
export function toVector(raDeg: number, decDeg: number): Vec3 {
  const ra = raDeg * RAD
  const dec = decDeg * RAD
  const cd = Math.cos(dec)
  return [cd * Math.cos(ra), cd * Math.sin(ra), Math.sin(dec)]
}

/** And back, normalising on the way (aberration and proper motion both lengthen the vector). */
export function fromVector(v: Vec3): RaDec {
  const [x, y, z] = v
  const r = Math.hypot(x, y, z) || 1
  return { ra: norm360(Math.atan2(y, x) * DEG), dec: Math.asin(clamp(z / r, -1, 1)) * DEG }
}

/** A vector through a rotation. */
export function rotate(m: Mat3, v: Vec3): Vec3 {
  const [r0, r1, r2] = m
  const [x, y, z] = v
  return [
    r0[0] * x + r0[1] * y + r0[2] * z,
    r1[0] * x + r1[1] * y + r1[2] * z,
    r2[0] * x + r2[1] * y + r2[2] * z,
  ]
}

/**
 * Precession from J2000 to the mean equator and equinox of a date (IAU 1976 angles, Meeus
 * 21.2). The pane itself takes the matrix from astronomy-engine, which adds nutation; this
 * one is here so the arithmetic can be tested against a second source, and so a chart still
 * precesses if the ephemeris has not loaded yet. General precession is 50 arcseconds a year,
 * which is 0.36 degrees over a quarter of a century; how far it carries one star depends on
 * where the star is (Sirius moves 0.29 degrees from J2000 to 2026).
 */
export function precessionMatrix(jd: number): Mat3 {
  const t = (jd - 2451545.0) / 36525
  const sec = RAD / 3600
  const zeta = (2306.2181 * t + 0.30188 * t * t + 0.017998 * t * t * t) * sec
  const z = (2306.2181 * t + 1.09468 * t * t + 0.018203 * t * t * t) * sec
  const theta = (2004.3109 * t - 0.42665 * t * t - 0.041833 * t * t * t) * sec
  const cz = Math.cos(zeta)
  const sz = Math.sin(zeta)
  const cZ = Math.cos(z)
  const sZ = Math.sin(z)
  const ct = Math.cos(theta)
  const st = Math.sin(theta)
  return [
    [cz * ct * cZ - sz * sZ, -sz * ct * cZ - cz * sZ, -st * cZ],
    [cz * ct * sZ + sz * cZ, -sz * ct * sZ + cz * cZ, -st * sZ],
    [cz * st, -sz * st, ct],
  ]
}

/** Years from J2000 to a moment: what proper motion is measured in. */
export const yearsFromJ2000 = (jd: number): number => (jd - 2451545.0) / 365.25

const MAS = RAD / 3_600_000

/**
 * A catalogue position carried forward by its proper motion, as a vector.
 *
 * Added in three dimensions rather than to the right ascension: dividing the motion in right
 * ascension by cos(dec) blows up near the poles, where half a dozen of the fastest stars in
 * the catalogue are, and the position is wanted as a vector anyway for the precession that
 * follows. `pmRa` is the Hipparcos quantity, with cos(dec) already in it.
 */
export function withProperMotion(
  raDeg: number,
  decDeg: number,
  pmRaMas: number,
  pmDecMas: number,
  years: number,
): Vec3 {
  const ra = raDeg * RAD
  const dec = decDeg * RAD
  const sa = Math.sin(ra)
  const ca = Math.cos(ra)
  const sd = Math.sin(dec)
  const cd = Math.cos(dec)
  // East and north on the sky at that place: the two directions the motion is given along.
  const east: Vec3 = [-sa, ca, 0]
  const north: Vec3 = [-sd * ca, -sd * sa, cd]
  const a = pmRaMas * MAS * years
  const d = pmDecMas * MAS * years
  const p = toVector(raDeg, decDeg)
  return [
    p[0] + east[0] * a + north[0] * d,
    p[1] + east[1] * a + north[1] * d,
    p[2] + east[2] * a + north[2] * d,
  ]
}

/** The speed of light in astronomical units a day: aberration is the Earth's speed over it. */
const C_AU_PER_DAY = 173.1446326846693

/**
 * Annual aberration, applied while the star is still in J2000: the position plus the Earth's
 * velocity over the speed of light, which is at most 20.5 arcseconds. The ephemeris puts it
 * into the planets' positions, so leaving it out of the stars would mix two frames on one
 * chart and make a separation of 0.01 degrees a fiction.
 *
 * `velocity` is the Earth's barycentric velocity in AU a day, in the same J2000 frame.
 */
export function withAberration(star: Vec3, velocity: Vec3): Vec3 {
  return [
    star[0] + velocity[0] / C_AU_PER_DAY,
    star[1] + velocity[1] / C_AU_PER_DAY,
    star[2] + velocity[2] / C_AU_PER_DAY,
  ]
}

/** Two rotations as one: `b` after `a`. */
export function compose(b: Mat3, a: Mat3): Mat3 {
  const row = (i: 0 | 1 | 2): Vec3 => [
    b[i][0] * a[0][0] + b[i][1] * a[1][0] + b[i][2] * a[2][0],
    b[i][0] * a[0][1] + b[i][1] * a[1][1] + b[i][2] * a[2][1],
    b[i][0] * a[0][2] + b[i][1] * a[1][2] + b[i][2] * a[2][2],
  ]
  return [row(0), row(1), row(2)]
}

/**
 * The rotation from the equator of date to the observer's own frame: east, north, zenith.
 *
 * `altAzOf` does the same thing for one direction with its own trigonometry; this is for the
 * nine thousand stars of a frame, where the sines and cosines of the latitude and the
 * sidereal time should be taken once rather than nine thousand times. A vector through it
 * comes out as [east, north, up], so the altitude is asin(up) and the azimuth atan2(east,
 * north) - and the same matrix, composed with the one to the equinox of date, carries a
 * catalogue position to the horizon in one multiplication.
 */
export function horizonMatrix(lst: number, latDeg: number): Mat3 {
  const s = Math.sin(lst * RAD)
  const c = Math.cos(lst * RAD)
  const sp = Math.sin(latDeg * RAD)
  const cp = Math.cos(latDeg * RAD)
  // Turn by the sidereal time (so x lies on the meridian), then tip by the latitude.
  return [
    [-s, c, 0],
    [-c * sp, -s * sp, cp],
    [c * cp, s * cp, sp],
  ]
}

/** A vector already in the observer's frame, as an altitude and an azimuth. */
export function altAzOfVector(v: Vec3): AltAz {
  const [east, north, up] = v
  const r = Math.hypot(east, north, up) || 1
  return {
    alt: Math.asin(clamp(up / r, -1, 1)) * DEG,
    az: norm360(Math.atan2(east, north) * DEG),
  }
}

/**
 * When a fixed position next rises above the horizon, in minutes from now, or null when it
 * never does from this latitude (and 0 when it is already up).
 *
 * Analytic, from the hour angle at altitude zero: a star's path is a circle about the pole
 * and does not need a search. The answer is the geometric crossing - refraction and the
 * sidereal day's 3m56s of drift are both smaller than the minute this is printed to over
 * the day ahead (docs/sky.md section 6).
 */
export function minutesToRise(
  raDeg: number,
  decDeg: number,
  lstDeg: number,
  latDeg: number,
): number | null {
  const d = decDeg * RAD
  const lat = latDeg * RAD
  const cosH = -Math.tan(d) * Math.tan(lat)
  // Always up, or never: the circle about the pole does not cross the horizon.
  if (cosH < -1) return 0
  if (cosH > 1) return null
  const h = (Math.acos(cosH) * 180) / Math.PI
  // The hour angle now, and the one it rises at (negative: east of the meridian).
  const now = ((((lstDeg - raDeg) % 360) + 540) % 360) - 180
  if (now >= -h && now <= h) return 0
  const away = (((-h - now) % 360) + 360) % 360
  // Degrees of hour angle into minutes of clock: the sky turns 360.9856 degrees a day.
  return (away / 360.9856) * 1440
}

/**
 * A direction `t` of the way from `a` to `b` along the short arc between them (slerp of
 * the two unit vectors). Interpolating the two altitudes and azimuths instead would cut
 * the corner badly near the pole, where every azimuth meets.
 */
export function between(a: AltAz, b: AltAz, t: number): AltAz {
  const vec = ({ alt, az }: AltAz): Vec3 => {
    const c = Math.cos(alt * RAD)
    return [c * Math.sin(az * RAD), c * Math.cos(az * RAD), Math.sin(alt * RAD)]
  }
  const [ax, ay, az0] = vec(a)
  const [bx, by, bz] = vec(b)
  const dot = Math.min(1, Math.max(-1, ax * bx + ay * by + az0 * bz))
  const angle = Math.acos(dot)
  // Two directions all but on top of each other: the arc is a straight line, and the
  // weights below divide by the sine of nothing.
  const [wa, wb] =
    angle < 1e-9
      ? [1 - t, t]
      : [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)]
  const x = ax * wa + bx * wb
  const y = ay * wa + by * wb
  const z = az0 * wa + bz * wb
  const r = Math.hypot(x, y, z) || 1
  return {
    alt: (Math.asin(Math.min(1, Math.max(-1, z / r))) * 180) / Math.PI,
    az: norm360((Math.atan2(x / r, y / r) * 180) / Math.PI),
  }
}

/**
 * Where a line crosses an altitude, as a parameter between `lo` and `hi`: a line that
 * leaves the sky is CUT AT THE HORIZON, not dropped and not drawn under it (docs/sky.md
 * section 5.5). Twelve halvings put the cut within a four-thousandth of the span, which on
 * a two-degree step of the grid is well under a pixel in the narrowest field.
 *
 * `altAt` must be above `floor` at `lo` and below it at `hi`, or the answer is `hi`.
 */
export function crossing(
  altAt: (t: number) => number,
  lo: number,
  hi: number,
  floor: number,
): number {
  if (altAt(lo) < floor || altAt(hi) >= floor) return hi
  let low = lo
  let high = hi
  for (let turn = 0; turn < 12; turn++) {
    const mid = (low + high) / 2
    if (altAt(mid) >= floor) low = mid
    else high = mid
  }
  return low
}
