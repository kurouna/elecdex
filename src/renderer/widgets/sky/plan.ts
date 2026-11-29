import type { SkyData } from './assets.js'
import { airmass, separation } from './astro.js'
import type { Ephemeris, Place } from './ephemeris.js'
import { darkWindow } from './night.js'

/**
 * "What is worth looking at tonight?", answered by walking the dark window.
 *
 * This is the whole of the question-answering: the fields above it and, later, the words
 * typed into ASK both come down to one of these queries, and every number in the answer is
 * worked out here from the catalogue and the ephemeris. A model may read the words; it
 * never supplies a position (docs/sky.md section 10.5).
 *
 * Pure: the ephemeris and the catalogue come in, nothing is cached, and the same query on
 * the same night gives the same list.
 */

export type TargetKind = 'galaxy' | 'cluster' | 'nebula' | 'planet' | 'star' | 'any'

export interface Query {
  kinds: TargetKind[]
  /** The faintest thing worth listing. */
  maxMag: number
  /** How high it has to get while the sky is dark. */
  minAlt: number
  /** How far from the Moon it has to stay, in degrees. */
  moonSep: number
  /** Conditions that were asked for and are not in this schema: said, never ignored silently. */
  ignored: string[]
}

export const DEFAULT_QUERY: Query = {
  kinds: ['any'],
  maxMag: 9,
  minAlt: 30,
  moonSep: 0,
  ignored: [],
}

/** Holds a query inside what the pane can actually search for (docs/sky.md section 10.5). */
export function clampQuery(query: Partial<Query>): Query {
  const kinds = (query.kinds ?? DEFAULT_QUERY.kinds).filter((kind): kind is TargetKind =>
    ['galaxy', 'cluster', 'nebula', 'planet', 'star', 'any'].includes(kind),
  )
  return {
    kinds: kinds.length > 0 ? kinds : ['any'],
    maxMag: Math.max(-2, Math.min(12, query.maxMag ?? DEFAULT_QUERY.maxMag)),
    minAlt: Math.max(0, Math.min(89, query.minAlt ?? DEFAULT_QUERY.minAlt)),
    moonSep: Math.max(0, Math.min(180, query.moonSep ?? DEFAULT_QUERY.moonSep)),
    ignored: (query.ignored ?? []).slice(0, 6).map((what) => String(what).slice(0, 60)),
  }
}

export interface Candidate {
  name: string
  what: string
  /** J2000, degrees. */
  ra: number
  dec: number
  magnitude: number | null
  /** When it is highest while the sky is dark, and how high. */
  best: Date
  alt: number
  airmass: number
  /** How far the Moon is from it AT THAT MOMENT, not now. */
  moon: number
}

const KIND_OF: Record<string, TargetKind> = {
  g: 'galaxy',
  s: 'galaxy',
  s0: 'galaxy',
  sd: 'galaxy',
  i: 'galaxy',
  e: 'galaxy',
  gg: 'galaxy',
  oc: 'cluster',
  gc: 'cluster',
  // The three Messier entries that are an asterism, a double star and a star cloud: not
  // nebulae, and a nebula query should not turn them up.
  pos: 'star',
  pn: 'nebula',
  dn: 'nebula',
  bn: 'nebula',
  en: 'nebula',
  rn: 'nebula',
  sfr: 'nebula',
  snr: 'nebula',
}

const wants = (query: Query, kind: TargetKind): boolean =>
  query.kinds.includes('any') || query.kinds.includes(kind)

/**
 * The best six, highest first.
 *
 * Walked in ten-minute steps through the dark window rather than asked at this instant:
 * what matters is how high a thing gets while it is dark, which for something rising now
 * is hours away. The Moon's distance is measured at that moment too - judged at the time
 * the question was asked it is six or seven degrees out for a target that peaks after
 * midnight (docs/sky.md section 17.7).
 */
export function planTargets(
  eph: Ephemeris,
  data: SkyData,
  at: Date,
  place: Place,
  query: Query,
  count = 6,
): { window: ReturnType<typeof darkWindow>; found: Candidate[] } {
  const window = darkWindow(eph, at, place)
  if (window.kind === 'none') return { window, found: [] }

  const steps: Date[] = []
  const span = window.to.getTime() - window.from.getTime()
  for (let t = 0; t <= span; t += 10 * 60_000) steps.push(new Date(window.from.getTime() + t))
  if (steps.length === 0) steps.push(window.from)

  const found: Candidate[] = []
  const consider = (
    name: string,
    what: string,
    kind: TargetKind,
    ra: number,
    dec: number,
    magnitude: number | null,
  ): void => {
    if (!wants(query, kind)) return
    if (magnitude !== null && magnitude > query.maxMag) return
    let best: { at: Date; alt: number } | null = null
    for (const step of steps) {
      // A fixed object's altitude follows the sidereal time; the frame is built per step
      // only for the few bodies, so this is the catalogue's cheap path.
      const alt = altitudeAt(eph, ra, dec, step, place)
      if (best === null || alt > best.alt) best = { at: step, alt }
    }
    if (best === null || best.alt < query.minAlt) return
    const moonThen = eph.place('Moon', best.at, place, false)
    const away = separation({ ra, dec }, { ra: moonThen.ra, dec: moonThen.dec })
    if (away < query.moonSep) return
    found.push({
      name,
      what,
      ra,
      dec,
      magnitude,
      best: best.at,
      alt: best.alt,
      airmass: airmass(best.alt),
      moon: away,
    })
  }

  for (const dso of data.dsos) {
    consider(
      dso.name,
      dso.common || (KIND_OF[dso.type] ?? dso.type),
      KIND_OF[dso.type] ?? 'nebula',
      dso.ra,
      dso.dec,
      dso.mag,
    )
  }
  if (wants(query, 'star')) {
    // The named stars, which is what anyone means by "what stars can I see": nine thousand
    // points walked over a night would be minutes of work for an answer nobody asked for.
    for (const named of data.names) {
      if (named.proper === '') continue
      const magnitude = data.stars.mag[named.index] ?? 9
      if (magnitude > Math.min(query.maxMag, 4)) continue
      const deg = 180 / Math.PI
      consider(
        named.proper,
        named.con === '' ? 'star' : `star · ${named.con}`,
        'star',
        (data.stars.ra[named.index] ?? 0) * deg,
        (data.stars.dec[named.index] ?? 0) * deg,
        magnitude,
      )
    }
  }
  if (wants(query, 'planet')) {
    for (const planet of [
      'Mercury',
      'Venus',
      'Mars',
      'Jupiter',
      'Saturn',
      'Uranus',
      'Neptune',
    ] as const) {
      const where = eph.place(planet, at, place, false)
      consider(
        planet,
        'planet',
        'planet',
        where.ra,
        where.dec,
        eph.illumination(planet, at).magnitude,
      )
    }
  }

  found.sort((a, b) => b.alt - a.alt)
  return { window, found: found.slice(0, count) }
}

const RAD = Math.PI / 180

/**
 * How high a fixed position is at a moment, without building a whole frame for it.
 *
 * The catalogue's J2000 right ascension against apparent sidereal time: a third of a
 * degree of hour angle in 2026, where the chart itself is careful to a few arcseconds.
 * That is deliberate here - this walks a hundred objects over sixty steps to sort them by
 * how high they get, and a third of a degree changes no answer. Anything that PRINTS one
 * of these altitudes should put the chosen object through frame.ts instead.
 */
function altitudeAt(eph: Ephemeris, ra: number, dec: number, at: Date, place: Place): number {
  const lst = eph.siderealDegrees(at) + place.lon
  const h = (lst - ra) * RAD
  const d = dec * RAD
  const lat = place.lat * RAD
  return (
    (Math.asin(
      Math.min(
        1,
        Math.max(-1, Math.sin(d) * Math.sin(lat) + Math.cos(d) * Math.cos(lat) * Math.cos(h)),
      ),
    ) *
      180) /
    Math.PI
  )
}

export interface FoundObject {
  kind: 'star' | 'dso'
  index: number
  name: string
}

/**
 * What FIND answers: a proper name, a Bayer or Flamsteed designation, a Messier number (or
 * the few NGC and Collinder designations the bundled list carries), or a Hipparcos number. Low in the dusk, Mercury and a seventh-magnitude planet
 * are not findable by hand, and nor is M13 among nine thousand points.
 */
export function findObject(data: SkyData, query: string): FoundObject | null {
  const text = query.trim().toLowerCase()
  if (text === '') return null
  const tight = text.replace(/\s+/g, '')

  for (const [index, dso] of data.dsos.entries()) {
    const name = dso.name.toLowerCase().replace(/\s+/g, '')
    if (name === tight || dso.common.toLowerCase() === text) {
      return { kind: 'dso', index, name: dso.name }
    }
  }
  const hip = /^hip\s*(\d+)$/.exec(text)
  if (hip !== null) {
    const number = Number(hip[1])
    for (let i = 0; i < data.stars.count; i++) {
      if (data.stars.hip[i] === number) return { kind: 'star', index: i, name: `HIP ${number}` }
    }
  }
  for (const star of data.names) {
    if (star.proper.toLowerCase() === text) {
      return { kind: 'star', index: star.index, name: star.proper }
    }
  }
  // Then anything that starts with it, brightest first - the names are in that order.
  for (const star of data.names) {
    if (star.proper !== '' && star.proper.toLowerCase().startsWith(text)) {
      return { kind: 'star', index: star.index, name: star.proper }
    }
  }
  for (const star of data.names) {
    if (star.bf.toLowerCase().replace(/\s+/g, '') === tight) {
      return { kind: 'star', index: star.index, name: star.bf }
    }
  }
  for (const [index, dso] of data.dsos.entries()) {
    if (dso.common !== '' && dso.common.toLowerCase().includes(text)) {
      return { kind: 'dso', index, name: dso.name }
    }
  }
  return null
}
