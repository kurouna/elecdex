import { hourMinute } from '../common/observer.js'
import type { SkyData } from './assets.js'
import {
  airmass,
  eqToEcl,
  eqToGal,
  fromVector,
  norm360,
  obliquity,
  type RaDec,
  separation,
  type Vec3,
  wrap180,
} from './astro.js'
import { designation } from './catalogue.js'
import type { BodyName, Ephemeris } from './ephemeris.js'
import type { SkyFrame } from './frame.js'
import type { Picked } from './pick.js'

/**
 * What a detail card says.
 *
 * Every number carries the frame it is in - `EQ (DATE)` beside `EQ (J2000)`, `ALT` marked
 * apparent, the Moon and the planets marked topocentric. A figure whose frame is not
 * written down cannot be used for anything, and this pane is meant to be usable
 * (docs/sky.md section 8).
 */

export interface CardRow {
  label: string
  value: string
}

export interface CardContent {
  title: string
  subtitle: string
  rows: CardRow[]
  /** What the altitude curve should follow. */
  track: { kind: 'fixed'; ra: number; dec: number } | { kind: 'body'; name: BodyName }
  /** Where it is now, for the second selection's separation: on the equator of date, so
   * that the angle is not the one refraction made. */
  at: RaDec
  /** And where it stands, for the card's own anchor on the chart. */
  altAz: { alt: number; az: number }
}

const pad = (n: number, width = 2): string => Math.floor(n).toString().padStart(width, '0')

/**
 * The ecliptic row, taken from the place ON THE EQUATOR OF DATE with the obliquity of the
 * same date: the chart draws the ecliptic of date, so a card beside it that gave J2000
 * longitudes would disagree with the line through the object by the 0.37 degrees the two
 * equinoxes are apart in 2026 (the same trap as the frames themselves, docs/sky.md 17.23).
 */
function eclipticRow(at: Date, ofDate: RaDec): CardRow {
  const ecl = eqToEcl(ofDate.ra, ofDate.dec, obliquity(at))
  return { label: 'ECL (DATE)', value: `${ecl.lambda.toFixed(2)}° ${ecl.beta.toFixed(2)}°` }
}

/** Right ascension as an astronomer writes it. */
export function hms(degrees: number): string {
  // Rounded to a tenth of a minute, and carried: truncating wrote 23h 59.5m for a tenth of
  // a degree short of the equinox, where the tenth is 59.6 and the float is 59.5999.
  let tenths = Math.round((norm360(degrees) / 15) * 600)
  if (tenths >= 24 * 600) tenths -= 24 * 600
  const h = Math.floor(tenths / 600)
  const minutes = (tenths - h * 600) / 10
  return `${pad(h)}h ${pad(Math.floor(minutes))}.${Math.round((minutes % 1) * 10)}m`
}

/** Declination, or any angle, in degrees and arcminutes. */
export function dms(degrees: number): string {
  const sign = degrees < 0 ? '-' : '+'
  // Rounded to the arcminute and carried: rounding the minutes alone printed "-16° 60'"
  // for a star a ten-thousandth of a degree short of -17.
  const minutes = Math.round(Math.abs(degrees) * 60)
  return `${sign}${pad(Math.floor(minutes / 60))}° ${pad(minutes % 60)}'`
}

/** An hour angle, in hours and minutes east or west of the meridian. */
export function hourAngleText(degrees: number): string {
  const hours = wrap180(degrees) / 15
  const sign = hours < 0 ? '-' : '+'
  const minutes = Math.round(Math.abs(hours) * 60)
  return `${sign}${pad(Math.floor(minutes / 60))}h ${pad(minutes % 60)}m`
}

const air = (alt: number): string => {
  const x = airmass(alt)
  return Number.isFinite(x) ? x.toFixed(2) : '—'
}

/** Degrees of hour angle a fixed star gains in an hour of solar time. */
const SIDEREAL_RATE = 15.04106717866

/**
 * When a FIXED object next crosses the meridian, and how high it gets there. Worked out
 * from the hour angle rather than searched for: a star's hour angle closes at a constant
 * rate, so the answer is exact and costs nothing.
 *
 * Only for a star or a deep-sky object. The Sun, the Moon and the planets move against the
 * stars, and the same arithmetic puts the Moon's transit up to 70 minutes and 6.4 degrees
 * wrong (measured over a month); those ask the ephemeris, which searches for it.
 */
export function nextTransit(
  frame: SkyFrame,
  raOfDate: number,
  decOfDate: number,
): { at: Date; alt: number } {
  const ha = wrap180(frame.lst - raOfDate)
  const hours = ha <= 0 ? -ha / SIDEREAL_RATE : (360 - ha) / SIDEREAL_RATE
  return {
    at: new Date(frame.at.getTime() + hours * 3_600_000),
    alt: 90 - Math.abs(frame.place.lat - decOfDate),
  }
}

/**
 * A transit's time, with the day marked when it is not today's. An object that has just
 * crossed the meridian transits again in 23 hours, and "01:49" with nothing beside it reads
 * as this morning rather than tomorrow's.
 */
function clock(at: Date, zone: string, from?: Date): string {
  const time = hourMinute(zone).format(at)
  if (from === undefined) return time
  const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: zone })
  return day(at) === day(from) ? time : `${time} +1d`
}

/** The rows for whatever was picked, or null when the pick is no longer on the chart. */
export function cardFor(
  picked: Picked,
  frame: SkyFrame,
  eph: Ephemeris,
  data: SkyData,
  zone: string,
  vectors: Float64Array,
): CardContent | null {
  if (picked.kind === 'star') return starCard(picked.index, frame, eph, data, zone, vectors)
  if (picked.kind === 'dso') return dsoCard(picked.index, frame, eph, data, zone)
  return bodyCard(picked.name, frame, eph, zone)
}

/**
 * The Moon's separation and age, which decide whether a night is worth going out in.
 *
 * Measured on the equator of date, not on the horizon: refraction lifts two things near the
 * horizon by different amounts, and an angle taken from apparent altitudes is up to half a
 * degree out down there - which is exactly where the Moon is when it matters.
 */
function moonRows(frame: SkyFrame, eph: Ephemeris, at: RaDec): CardRow[] {
  const moon = frame.body('Moon')
  const away = separation(at, { ra: moon.ra, dec: moon.dec })
  const age = (frame.at.getTime() - eph.lastNewMoon(frame.at).getTime()) / 86_400_000
  const lit = frame.illumination('Moon')
  return [
    {
      label: 'MOON',
      value: `${away.toFixed(1)}° away · ${age.toFixed(1)} d · ${Math.round(lit.fraction * 100)}% lit`,
    },
  ]
}

function placeRows(frame: SkyFrame, alt: number, az: number): CardRow[] {
  return [
    {
      label: 'ALT · AZ',
      // Said plainly which it is: with the air, or the geometry the REFRACTION switch leaves.
      value: `${alt.toFixed(2)}° ${frame.refract ? '(apparent)' : '(geometric)'} · ${az.toFixed(2)}°`,
    },
    { label: 'AIRMASS', value: air(alt) },
  ]
}

function starCard(
  index: number,
  frame: SkyFrame,
  eph: Ephemeris,
  data: SkyData,
  zone: string,
  vectors: Float64Array,
): CardContent | null {
  const stars = data.stars
  if (index < 0 || index >= stars.count) return null
  const deg = 180 / Math.PI
  const ra = (stars.ra[index] ?? 0) * deg
  const dec = (stars.dec[index] ?? 0) * deg
  const name = data.names.find((row) => row.index === index)
  // The same vector the chart drew it at, with its proper motion run on: building one from
  // the catalogue's epoch-2000 place again would put the card's "of date" up to three
  // arcminutes from where the star is on the screen beside it.
  const moved: Vec3 = [
    vectors[index * 3] ?? 0,
    vectors[index * 3 + 1] ?? 0,
    vectors[index * 3 + 2] ?? 0,
  ]
  const now = fromVector(moved)
  const here = frame.fromVector(moved)
  const ofDate = frame.ofDate(now.ra, now.dec)
  const gal = eqToGal(ra, dec)
  const transit = nextTransit(frame, ofDate.ra, ofDate.dec)
  const hip = stars.hip[index] ?? 0
  const bayer = name === undefined ? '' : designation(name.bf)
  // Fifty of the catalogue's stars carry no HIP number, and thirty-three of those no name or
  // Bayer letter either: the heading used to read "HIP 0", an entry in no catalogue anywhere.
  const number = hip > 0 ? `HIP ${hip}` : ''
  const title = name?.proper !== undefined && name.proper !== '' ? name.proper : bayer || number
  // The constellation comes with the name in the catalogue, so an unnamed star has none;
  // the 1930 boundaries answer from the position, which is what the field itself holds.
  const con = name?.con ?? eph.constellation(ra, dec)
  return {
    title: title === '' ? 'STAR' : title,
    // Never the heading again underneath it: with a HIP number and nothing else, the number
    // was both lines.
    subtitle: [bayer, con, number].filter((s) => s !== '' && s !== title).join(' · '),
    rows: [
      {
        label: 'MAG · B−V',
        value: `${(stars.mag[index] ?? 0).toFixed(2)} · ${(stars.bv[index] ?? 0).toFixed(2)}`,
      },
      ...placeRows(frame, here.alt, here.az),
      { label: 'EQ (DATE)', value: `${hms(ofDate.ra)} ${dms(ofDate.dec)}` },
      { label: 'EQ (J2000)', value: `${hms(ra)} ${dms(dec)}` },
      eclipticRow(frame.at, ofDate),
      { label: 'GAL (l, b)', value: `${gal.l.toFixed(2)}° ${gal.b.toFixed(2)}°` },
      { label: 'HA', value: hourAngleText(frame.lst - ofDate.ra) },
      {
        label: 'TRANSIT',
        value: `${clock(transit.at, zone, frame.at)} · ${transit.alt.toFixed(1)}°`,
      },
      ...moonRows(frame, eph, ofDate),
    ],
    track: { kind: 'fixed', ra: now.ra, dec: now.dec },
    at: ofDate,
    altAz: { alt: here.alt, az: here.az },
  }
}

const DSO_KIND: Record<string, string> = {
  oc: 'open cluster',
  gc: 'globular cluster',
  g: 'galaxy',
  s: 'spiral galaxy',
  s0: 'lenticular galaxy',
  sd: 'dwarf galaxy',
  i: 'irregular galaxy',
  e: 'elliptical galaxy',
  gg: 'galaxy cluster',
  pn: 'planetary nebula',
  dn: 'dark nebula',
  bn: 'bright nebula',
  en: 'emission nebula',
  rn: 'reflection nebula',
  sfr: 'star-forming region',
  snr: 'supernova remnant',
  pos: 'asterism',
}

function dsoCard(
  index: number,
  frame: SkyFrame,
  eph: Ephemeris,
  data: SkyData,
  zone: string,
): CardContent | null {
  const dso = data.dsos[index]
  if (dso === undefined) return null
  const here = frame.fromJ2000(dso.ra, dso.dec)
  const ofDate = frame.ofDate(dso.ra, dso.dec)
  const gal = eqToGal(dso.ra, dso.dec)
  const transit = nextTransit(frame, ofDate.ra, ofDate.dec)
  const size =
    dso.major > 0
      ? `${dso.major.toFixed(dso.major < 10 ? 1 : 0)}′ × ${dso.minor.toFixed(dso.minor < 10 ? 1 : 0)}′`
      : '—'
  return {
    title: dso.name,
    subtitle: [dso.common, DSO_KIND[dso.type] ?? dso.type].filter((s) => s !== '').join(' · '),
    rows: [
      { label: 'MAG', value: dso.mag === null ? '—' : dso.mag.toFixed(1) },
      { label: 'SIZE', value: size },
      ...placeRows(frame, here.alt, here.az),
      // The same rows as a star's, in the same order: the Moon's distance and the hour angle
      // are what a plan for a nebula or a galaxy is made of, and they were the star card's
      // alone (docs/sky.md section 17.23).
      { label: 'EQ (DATE)', value: `${hms(ofDate.ra)} ${dms(ofDate.dec)}` },
      { label: 'EQ (J2000)', value: `${hms(dso.ra)} ${dms(dso.dec)}` },
      eclipticRow(frame.at, ofDate),
      { label: 'GAL (l, b)', value: `${gal.l.toFixed(2)}° ${gal.b.toFixed(2)}°` },
      { label: 'HA', value: hourAngleText(frame.lst - ofDate.ra) },
      {
        label: 'TRANSIT',
        value: `${clock(transit.at, zone, frame.at)} · ${transit.alt.toFixed(1)}°`,
      },
      ...moonRows(frame, eph, ofDate),
    ],
    track: { kind: 'fixed', ra: dso.ra, dec: dso.dec },
    at: ofDate,
    altAz: { alt: here.alt, az: here.az },
  }
}

/** Kilometres in an astronomical unit. */
const AU_KM = 149_597_870.7

function bodyCard(
  name: BodyName,
  frame: SkyFrame,
  eph: Ephemeris,
  zone: string,
): CardContent | null {
  const place = frame.body(name)
  const lit = frame.illumination(name)
  const sun = frame.body('Sun')
  // Searched for, not worked out from the hour angle: a body moves against the stars while
  // it turns with them, and the Moon's transit came out 70 minutes and 6.4 degrees wrong.
  const transit = eph.transit(name, frame.at, frame.place, frame.refract)
  const rows: CardRow[] = [
    { label: 'MAG', value: lit.magnitude.toFixed(2) },
    ...placeRows(frame, place.alt, place.az),
    // Topocentric and of date, which for the Moon is a degree away from the geocentric
    // place an almanac prints.
    { label: 'EQ (DATE)', value: `${hms(place.ra)} ${dms(place.dec)}` },
    // The frame the planets' positions are published in: the Sun's latitude here is zero to
    // the arcsecond, which is the whole of the check on it.
    eclipticRow(frame.at, { ra: place.ra, dec: place.dec }),
    {
      label: 'TRANSIT',
      value: `${clock(transit.at, zone, frame.at)} · ${transit.alt.toFixed(1)}°`,
    },
  ]
  if (name === 'Moon') {
    // The distance an almanac prints is from the centre of the Earth; the chart's own is
    // from the ground, which is up to 6,378 km of the 384,000 less.
    const km = eph.geocentricAu(name, frame.at) * AU_KM
    // Twice the half-angle, as bodies.ts's own radius is: `atan(d / r)` is the angle of a
    // right triangle and not the angle a disc of that diameter subtends. The difference here
    // is four hundredths of an arcsecond, and the form is what can be checked.
    const diameter = (2 * Math.atan(3474.8 / 2 / (place.distanceAu * AU_KM)) * 180) / Math.PI
    const age = (frame.at.getTime() - eph.lastNewMoon(frame.at).getTime()) / 86_400_000
    rows.push(
      { label: 'PHASE', value: `${Math.round(lit.fraction * 100)}% lit · ${age.toFixed(1)} d old` },
      {
        label: 'DISTANCE',
        value: `${Math.round(km).toLocaleString()} km (geocentric) · ${(diameter * 60).toFixed(1)}′ across`,
      },
    )
  } else if (name !== 'Sun') {
    rows.push(
      { label: 'PHASE', value: `${Math.round(lit.fraction * 100)}% lit` },
      {
        label: 'DISTANCE',
        value: `${place.distanceAu.toFixed(3)} au from here`,
      },
      {
        label: 'ELONGATION',
        // On the equator of date: taken from apparent altitudes it is half a degree out
        // near the horizon, which is exactly where Mercury's elongation is read.
        value: `${separation({ ra: place.ra, dec: place.dec }, { ra: sun.ra, dec: sun.dec }).toFixed(1)}° from the Sun`,
      },
    )
  }
  if (name !== 'Moon' && name !== 'Sun') {
    rows.push(...moonRows(frame, eph, { ra: place.ra, dec: place.dec }))
  }
  return {
    title: name.toUpperCase(),
    subtitle: name === 'Sun' || name === 'Moon' ? 'topocentric, of date' : 'planet · topocentric',
    rows,
    track: { kind: 'body', name },
    at: { ra: place.ra, dec: place.dec },
    altAz: { alt: place.alt, az: place.az },
  }
}

/**
 * The angle between two chosen things, on the equator of date. Not on the horizon: the air
 * lifts two things at different altitudes by different amounts, and an angle taken there is
 * up to half a degree out near the ground - far more than the hundredth of a degree the
 * card prints it to (docs/sky.md section 6).
 */
export const apart = (a: RaDec, b: RaDec): number => separation(a, b)
