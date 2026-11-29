import type { Query, TargetKind } from '@shared/sky/ask'
import type { SkyData } from './assets.js'
import { airmass, type RaDec, separation } from './astro.js'
import { type BodyName, type Ephemeris, PLANETS, type Place } from './ephemeris.js'
import { makeFrame, type SkyFrame } from './frame.js'
import { darkWindow } from './night.js'

/**
 * "What is worth looking at tonight?", answered by walking the dark window.
 *
 * This is the whole of the question-answering: the fields above it and the words typed into
 * ASK both come down to one of the queries of shared/sky/ask.ts, and every number in the
 * answer is worked out here from the catalogue and the ephemeris. A model may read the
 * words; it never supplies a position (docs/sky.md section 10.5).
 *
 * Pure: the ephemeris and the catalogue come in, nothing is cached, and the same query on
 * the same night gives the same list.
 */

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

/**
 * A candidate's place on the equator of date. A planet's came from the ephemeris and is
 * already there; everything from the catalogue is J2000 and has to be carried, or the Moon
 * is measured against it across two frames - 0.36 degrees in 2026 (docs/sky.md 17.23).
 */
const ofDate = (frame: SkyFrame, kind: TargetKind, ra: number, dec: number): RaDec =>
  kind === 'planet' ? { ra, dec } : frame.ofDate(ra, dec)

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
  options: { count?: number; refract?: boolean } = {},
): { window: ReturnType<typeof darkWindow>; found: Candidate[] } {
  const count = options.count ?? 6
  const window = darkWindow(eph, at, place)
  if (window.kind === 'none') return { window, found: [] }

  // Every step with its local sidereal time, worked out once: the altitude of a fixed
  // position needs nothing else of the clock, and asking the ephemeris per (object, step)
  // meant 3.4 million calls for 5,943 distinct instants at the South Pole (section 17.21).
  const span = window.to.getTime() - window.from.getTime()
  // Ten minutes, unless the window is so long that ten minutes would be thousands of steps.
  // A dark window of weeks happens only inside the polar circles, where a fixed object's
  // altitude hardly moves at all - at the pole itself it does not move - so a coarser walk
  // costs nothing there and keeps the search inside a frame.
  const stepMs = Math.max(10 * 60_000, Math.ceil(span / MAX_STEPS))
  const steps: { at: Date; lst: number }[] = []
  for (let t = 0; t <= span; t += stepMs) {
    const at = new Date(window.from.getTime() + t)
    steps.push({ at, lst: eph.siderealDegrees(at) + place.lon })
  }
  // One frame for the whole search, used for nothing but carrying a J2000 catalogue place
  // into the equator of date, which is the frame the Moon comes back in. Comparing the
  // catalogue's J2000 place with the Moon's of-date one is 0.36 degrees of precession in
  // 2026, and this pane's promise is that two things on one chart are measured in one frame
  // (.claude/rules/sky.md; docs/sky.md section 17.23). The rotation moves by less than a
  // hundredth of a degree across a night, so one frame serves every step.
  const carry = makeFrame(eph, at, place, false)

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
      const alt = altitudeAt(step.lst, ra, dec, place)
      if (best === null || alt > best.alt) best = { at: step.at, alt }
    }
    if (best === null || best.alt < query.minAlt) return
    const moonThen = eph.place('Moon', best.at, place, false)
    const away = separation(ofDate(carry, kind, ra, dec), {
      ra: moonThen.ra,
      dec: moonThen.dec,
    })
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
    // The magnitude is the query's own - a cap of its own here would have searched to four
    // while the reading line said six (docs/sky.md section 17.18).
    for (const named of data.names) {
      if (named.proper === '') continue
      const magnitude = data.stars.mag[named.index] ?? 9
      if (magnitude > query.maxMag) continue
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
    for (const planet of PLANETS) {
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
  // The few that are going to be SHOWN get their altitude from the one door (frame.ts), as
  // every printed number in this pane does: the cheap path above is a third of a degree out
  // in hour angle and knows nothing of refraction, which is fine for sorting a hundred
  // objects and not fine for a figure beside a name (docs/sky.md section 17.18).
  return {
    window,
    found: found.slice(0, count).map((candidate) => {
      const frame = makeFrame(eph, candidate.best, place, options.refract ?? true)
      // A planet is asked for again at that moment: the coordinates above are the ones it
      // had when the question was asked, which is close enough to sort by and not to print.
      const planet = candidate.what === 'planet' ? frame.body(candidate.name as BodyName) : null
      const where = planet ?? frame.fromJ2000(candidate.ra, candidate.dec)
      // The separation printed beside the name goes through the same door, in that moment's
      // own frame. The filter above carries one rotation across the whole window, which is
      // a hundredth of a degree and fine for keeping or dropping a candidate; this is the
      // figure a plan is made from (docs/sky.md section 17.23).
      const moon = frame.body('Moon')
      const seen = planet ?? frame.ofDate(candidate.ra, candidate.dec)
      return {
        ...candidate,
        alt: where.alt,
        airmass: airmass(where.alt),
        moon: separation(seen, { ra: moon.ra, dec: moon.dec }),
      }
    }),
  }
}

const RAD = Math.PI / 180

/**
 * The most instants one search walks. Only a polar night reaches it: at mid-latitudes the
 * dark window is a few hours and the step stays at ten minutes.
 */
const MAX_STEPS = 600

/**
 * How high a fixed position is at a moment whose sidereal time is already known.
 *
 * The catalogue's J2000 right ascension against apparent sidereal time: a third of a
 * degree of hour angle in 2026, where the chart itself is careful to a few arcseconds.
 * That is deliberate here - this walks a hundred objects over sixty steps to sort them by
 * how high they get, and a third of a degree changes no answer. Anything that PRINTS one
 * of these altitudes should put the chosen object through frame.ts instead.
 */
function altitudeAt(lst: number, ra: number, dec: number, place: Place): number {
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
 * The Sun, the Moon or a planet named in words, whatever the case.
 *
 * Looked for BEFORE the catalogue, by both FIND and ASK: among nine thousand stars and a
 * hundred deep-sky objects, "mars" matches the star Marsic by its first four letters and
 * "sun" matches the Sunflower Galaxy, so a person - or a model - asking where Jupiter is
 * used to be sent to something else entirely (docs/sky.md section 17.18).
 */
export function findBody(query: string): BodyName | null {
  const text = query.trim().toLowerCase()
  const bodies: readonly BodyName[] = ['Sun', 'Moon', ...PLANETS]
  return bodies.find((body) => body.toLowerCase() === text) ?? null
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

/**
 * What ASK puts under the composer (docs/sky.md section 10.5).
 *
 * `reading` is first and never empty: the conditions the search actually ran with, in the
 * pane's own words, so a sentence the model misread is seen at once rather than after a
 * night outside. `ignored` is the other half of that promise - what was asked for and could
 * not be used, named.
 */
export interface AskAnswer {
  reading: string
  ignored: string[]
  rows: Candidate[]
  /** The dark window the rows were found in, worded; '' while there is nothing to say. */
  window: string
  /** Why there are no rows, or what the provider said when it failed. */
  note: string
  /** What an object named in the words did to the chart ("M13 · 62° up"). */
  said: string
}
