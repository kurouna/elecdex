import { hourMinute } from '../common/observer.js'
import type { SkyData } from './assets.js'
import { airmass, eqToGal, norm360, separation, separationAltAz, wrap180 } from './astro.js'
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
  /** Where it is now, for the second selection's separation. */
  altAz: { alt: number; az: number }
}

const pad = (n: number, width = 2): string => Math.floor(n).toString().padStart(width, '0')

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
  const abs = Math.abs(degrees)
  const d = Math.floor(abs)
  return `${sign}${pad(d)}° ${pad(Math.round((abs - d) * 60))}'`
}

/** An hour angle, in hours and minutes east or west of the meridian. */
export function hourAngleText(degrees: number): string {
  const hours = wrap180(degrees) / 15
  const sign = hours < 0 ? '-' : '+'
  const abs = Math.abs(hours)
  return `${sign}${pad(Math.floor(abs))}h ${pad(Math.round((abs % 1) * 60))}m`
}

const air = (alt: number): string => {
  const x = airmass(alt)
  return Number.isFinite(x) ? x.toFixed(2) : '—'
}

/** The sidereal day in hours of solar time: what a star's hour angle closes at. */
const SIDEREAL_RATE = 15.04106717866

/**
 * When a fixed object next crosses the meridian, and how high it gets there. Worked out
 * from the hour angle rather than searched for: a star's hour angle closes at a constant
 * rate, so the answer is exact and costs nothing.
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
): CardContent | null {
  if (picked.kind === 'star') return starCard(picked.index, frame, eph, data, zone)
  if (picked.kind === 'dso') return dsoCard(picked.index, frame, data, zone)
  return bodyCard(picked.name, frame, eph, zone)
}

/** The Moon's separation and age, which decide whether a night is worth going out in. */
function moonRows(frame: SkyFrame, eph: Ephemeris, alt: number, az: number): CardRow[] {
  const moon = frame.body('Moon')
  const away = separationAltAz({ alt, az }, { alt: moon.alt, az: moon.az })
  const age = (frame.at.getTime() - eph.lastNewMoon(frame.at).getTime()) / 86_400_000
  const lit = frame.illumination('Moon')
  return [
    {
      label: 'MOON',
      value: `${away.toFixed(1)}° away · ${age.toFixed(1)} d · ${Math.round(lit.fraction * 100)}% lit`,
    },
  ]
}

function placeRows(alt: number, az: number): CardRow[] {
  return [
    { label: 'ALT · AZ', value: `${alt.toFixed(2)}° (apparent) · ${az.toFixed(2)}°` },
    { label: 'AIRMASS', value: air(alt) },
  ]
}

function starCard(
  index: number,
  frame: SkyFrame,
  eph: Ephemeris,
  data: SkyData,
  zone: string,
): CardContent | null {
  const stars = data.stars
  if (index < 0 || index >= stars.count) return null
  const deg = 180 / Math.PI
  const ra = (stars.ra[index] ?? 0) * deg
  const dec = (stars.dec[index] ?? 0) * deg
  const name = data.names.find((row) => row.index === index)
  const here = frame.fromVector([
    Math.cos((dec * Math.PI) / 180) * Math.cos((ra * Math.PI) / 180),
    Math.cos((dec * Math.PI) / 180) * Math.sin((ra * Math.PI) / 180),
    Math.sin((dec * Math.PI) / 180),
  ])
  const ofDate = frame.ofDate(ra, dec)
  const gal = eqToGal(ra, dec)
  const transit = nextTransit(frame, ofDate.ra, ofDate.dec)
  const hip = stars.hip[index] ?? 0
  const bayer = name === undefined ? '' : designation(name.bf)
  return {
    title: name?.proper !== undefined && name.proper !== '' ? name.proper : bayer || `HIP ${hip}`,
    subtitle: [bayer, name?.con, hip > 0 ? `HIP ${hip}` : ''].filter((s) => s).join(' · '),
    rows: [
      {
        label: 'MAG · B−V',
        value: `${(stars.mag[index] ?? 0).toFixed(2)} · ${(stars.bv[index] ?? 0).toFixed(2)}`,
      },
      ...placeRows(here.alt, here.az),
      { label: 'EQ (DATE)', value: `${hms(ofDate.ra)} ${dms(ofDate.dec)}` },
      { label: 'EQ (J2000)', value: `${hms(ra)} ${dms(dec)}` },
      { label: 'GAL (l, b)', value: `${gal.l.toFixed(2)}° ${gal.b.toFixed(2)}°` },
      { label: 'HA', value: hourAngleText(frame.lst - ofDate.ra) },
      {
        label: 'TRANSIT',
        value: `${clock(transit.at, zone, frame.at)} · ${transit.alt.toFixed(1)}°`,
      },
      ...moonRows(frame, eph, here.alt, here.az),
    ],
    track: { kind: 'fixed', ra, dec },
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

function dsoCard(index: number, frame: SkyFrame, data: SkyData, zone: string): CardContent | null {
  const dso = data.dsos[index]
  if (dso === undefined) return null
  const here = frame.fromJ2000(dso.ra, dso.dec)
  const ofDate = frame.ofDate(dso.ra, dso.dec)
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
      ...placeRows(here.alt, here.az),
      { label: 'EQ (J2000)', value: `${hms(dso.ra)} ${dms(dso.dec)}` },
      {
        label: 'TRANSIT',
        value: `${clock(transit.at, zone, frame.at)} · ${transit.alt.toFixed(1)}°`,
      },
    ],
    track: { kind: 'fixed', ra: dso.ra, dec: dso.dec },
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
  const transit = nextTransit(frame, place.ra, place.dec)
  const rows: CardRow[] = [
    { label: 'MAG', value: lit.magnitude.toFixed(2) },
    ...placeRows(place.alt, place.az),
    // Topocentric and of date, which for the Moon is a degree away from the geocentric
    // place an almanac prints.
    { label: 'EQ (DATE)', value: `${hms(place.ra)} ${dms(place.dec)}` },
    {
      label: 'TRANSIT',
      value: `${clock(transit.at, zone, frame.at)} · ${transit.alt.toFixed(1)}°`,
    },
  ]
  if (name === 'Moon') {
    const km = place.distanceAu * AU_KM
    const diameter = (Math.atan(3474.8 / km) * 180) / Math.PI
    const age = (frame.at.getTime() - eph.lastNewMoon(frame.at).getTime()) / 86_400_000
    rows.push(
      { label: 'PHASE', value: `${Math.round(lit.fraction * 100)}% lit · ${age.toFixed(1)} d old` },
      {
        label: 'DISTANCE',
        value: `${Math.round(km).toLocaleString()} km · ${(diameter * 60).toFixed(1)}′ across`,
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
        value: `${separationAltAz({ alt: place.alt, az: place.az }, { alt: sun.alt, az: sun.az }).toFixed(1)}° from the Sun`,
      },
    )
  }
  if (name !== 'Moon' && name !== 'Sun') {
    rows.push(...moonRows(frame, eph, place.alt, place.az))
  }
  return {
    title: name.toUpperCase(),
    subtitle: name === 'Sun' || name === 'Moon' ? 'topocentric, of date' : 'planet · topocentric',
    rows,
    track: { kind: 'body', name },
    altAz: { alt: place.alt, az: place.az },
  }
}

/** The angle between two picked things, for the second selection. */
export const apart = (a: { alt: number; az: number }, b: { alt: number; az: number }): number =>
  separationAltAz(a, b)

/** The same on the sky, for a test that wants it from coordinates. */
export const apartEq = separation
