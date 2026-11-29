import type { EclipseEvent, Ephemeris, Place } from './ephemeris.js'
import { nextShowers, radiantRises, type ShowerPeak } from './showers.js'

/**
 * What the side panel reads: the Sun's day, the Moon's, the planets' heights, and the
 * events coming up. Everything here is for one place on one of its own local days.
 *
 * It is the expensive part of the pane - every line is a search through the ephemeris - so
 * it is worked out once for (place, local day) and kept until one of those changes, never
 * once a minute (docs/sky.md section 13).
 */

const DAY = 86_400_000

/**
 * Midnight at the start of the observer's own day, not this computer's. London and Sydney
 * are a day apart for some hours, and a panel that counts from the machine's midnight tells
 * half the world about yesterday.
 */
export function localMidnight(at: Date, zone: string): Date {
  // Subtracting the hours shown on the clock is only the elapsed time when no transition
  // lies between: on the days the clocks go forward or back it is an hour out, and the
  // Moon's rise and set - 24 h 50 m apart - then come from the wrong day. So the start of
  // the day is searched for instead: guess, see what time that instant reads, and correct.
  let guess = at.getTime() - minutesIntoDay(at, zone) * 60_000
  for (let turn = 0; turn < 3; turn++) {
    const into = minutesIntoDay(new Date(guess), zone)
    if (into === 0) return new Date(guess)
    // Past midnight: step back. Before it (the clock went back an hour): step forward.
    const next = guess - (into > 720 ? into - 1440 : into) * 60_000
    if (next === guess) break
    guess = next
  }
  return new Date(guess)
}

/** Minutes from the local midnight to this instant, as the clock there reads it. */
function minutesIntoDay(at: Date, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    // Midnight is written 24:00 in some locales, which would parse as the next day.
    hourCycle: 'h23',
  }).formatToParts(at)
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? '0')
  return get('hour') * 60 + get('minute') + get('second') / 60
}

/** The local date, as the panel labels its day. */
export const localDay = (at: Date, zone: string): string =>
  at.toLocaleDateString('en-CA', { timeZone: zone })

export interface DarkWindow {
  from: Date
  to: Date
  /**
   * 'dark' while the Sun is more than 18 degrees down, 'nautical' on a night that never
   * gets that far, and 'none' when it does not even get 12 degrees down - a white night,
   * which the panel says plainly rather than offering a window that is not there.
   */
  kind: 'dark' | 'nautical' | 'none'
}

/**
 * Tonight's dark sky: when it starts and when it ends.
 *
 * Three cases, each of which was wrong once (docs/sky.md section 17.7): it is already dark
 * (the window runs from `at` to dawn, not from tomorrow evening); the Sun never gets 18
 * degrees down, so the window is the nautical one; and the Sun does not even get 12 down,
 * so there is no window and the panel says so.
 *
 * The first case is what the ASK search wants - "from now until dawn" - and not what the
 * panel's DARK row wants, which is the whole of tonight: `panelFacts` therefore asks from
 * local noon, where the Sun is up and the answer is the evening's own dusk (section 17.23).
 */
export function darkWindow(eph: Ephemeris, at: Date, place: Place): DarkWindow {
  const sunNow = eph.place('Sun', at, place, false).alt
  // Where the Sun stays down for weeks - the poles, and the picker ships the South Pole -
  // the search has to be allowed to run past one day, or a 41-day night is reported as six
  // hours and everything that rises later is dropped from the plan.
  const end = (from: Date, altitude: number): Date =>
    eph.sunAtAltitude(from, place, altitude, 'up', 200) ??
    new Date(from.getTime() + 180 * 86_400_000)
  if (sunNow < -18) return { from: at, to: end(at, -18), kind: 'dark' }
  const dusk = eph.sunAtAltitude(at, place, -18, 'down')
  if (dusk !== null) return { from: dusk, to: end(dusk, -18), kind: 'dark' }
  if (sunNow < -12) return { from: at, to: end(at, -12), kind: 'nautical' }
  const nautical = eph.sunAtAltitude(at, place, -12, 'down')
  if (nautical !== null) return { from: nautical, to: end(nautical, -12), kind: 'nautical' }
  return { from: at, to: at, kind: 'none' }
}

export interface SunDay {
  rise: Date | null
  set: Date | null
  transit: { at: Date; alt: number }
  /** The end of civil twilight in the evening, and the start of it in the morning. */
  civilEnd: Date | null
  dark: DarkWindow
  /** Where the Sun is now. */
  alt: number
}

export interface MoonNow {
  rise: Date | null
  set: Date | null
  alt: number
  /** The lit fraction, 0 to 1. */
  lit: number
  /** Days since the last new Moon. */
  age: number
  /** 0 at new, 180 at full: which way round the phase is. */
  phaseAngle: number
  /** The name the phase goes by. */
  called: string
}

export interface PlanetNow {
  name: string
  alt: number
  az: number
  magnitude: number
}

export interface SkyEvent {
  at: Date
  what: string
  /** A note under it: the Moon's age at a shower, or that an eclipse is below the horizon. */
  note: string
}

export interface PanelFacts {
  day: string
  sun: SunDay
  moon: MoonNow
  planets: PlanetNow[]
  events: SkyEvent[]
  /** The next eclipse of each kind, which can be years away and has a line of its own. */
  lunarEclipse: EclipseEvent | null
  solarEclipse: EclipseEvent | null
}

const QUARTER_NAMES = ['New Moon', 'First Quarter', 'Full Moon', 'Last Quarter']

/** What the Moon is called at this phase, as an almanac names it. */
export function moonName(phaseAngle: number, age: number): string {
  if (age < 1.2 || phaseAngle < 12) return 'New Moon'
  if (Math.abs(phaseAngle - 180) < 12) return 'Full Moon'
  if (Math.abs(phaseAngle - 90) < 8) return 'First Quarter'
  if (Math.abs(phaseAngle - 270) < 8) return 'Last Quarter'
  if (phaseAngle < 90) return 'Waxing Crescent'
  if (phaseAngle < 180) return 'Waxing Gibbous'
  if (phaseAngle < 270) return 'Waning Gibbous'
  return 'Waning Crescent'
}

const PLANET_ORDER = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'] as const

/**
 * Everything the side panel shows, for a moment and a place. Call it once a day, not once a
 * frame: it runs a dozen searches through the ephemeris.
 */
export function panelFacts(
  eph: Ephemeris,
  at: Date,
  place: Place,
  zone: string,
  refract = true,
): PanelFacts {
  const midnight = localMidnight(at, zone)
  // The panel's DARK row is TONIGHT's window - the evening it begins and the morning it
  // ends - so it is asked from local noon, not from this moment. Asked from the moment, the
  // same `darkWindow` the ASK search wants ("from now until dawn") printed `DARK 21:00-05:00`
  // at nine in the evening, and the figures are kept for the whole local day, so that 21:00
  // then stayed on the row however far the slider moved (docs/sky.md section 17.23).
  const noon = new Date(midnight.getTime() + 12 * 3_600_000)
  const sunRise = eph.riseSet('Sun', midnight, place, 'rise', refract)
  const sunSet = eph.riseSet('Sun', midnight, place, 'set', refract)
  const lit = eph.illumination('Moon', at)
  const age = (at.getTime() - eph.lastNewMoon(at).getTime()) / DAY
  const phaseAngle = eph.moonPhaseAngle(at)
  return {
    day: localDay(at, zone),
    sun: {
      rise: sunRise,
      set: sunSet,
      transit: eph.transit('Sun', midnight, place, refract),
      // From the start of the day, not from this moment: asked in the evening, the next
      // downward crossing is tomorrow's, printed under today's rise and set.
      civilEnd: eph.sunAtAltitude(midnight, place, -6, 'down'),
      dark: darkWindow(eph, noon, place),
      alt: eph.place('Sun', at, place, refract).alt,
    },
    moon: {
      rise: eph.riseSet('Moon', midnight, place, 'rise', refract),
      set: eph.riseSet('Moon', midnight, place, 'set', refract),
      alt: eph.place('Moon', at, place, refract).alt,
      lit: lit.fraction,
      age,
      phaseAngle,
      called: moonName(phaseAngle, age),
    },
    planets: PLANET_ORDER.map((name) => {
      const where = eph.place(name, at, place, refract)
      return {
        name,
        alt: where.alt,
        az: where.az,
        magnitude: eph.illumination(name, at).magnitude,
      }
    }),
    events: upcoming(eph, at, place),
    lunarEclipse: null,
    solarEclipse: null,
  }
}

/** The four events coming up soonest: the Moon's quarters and the meteor showers. */
export function upcoming(eph: Ephemeris, at: Date, place: Place, count = 4): SkyEvent[] {
  const events: SkyEvent[] = []
  let quarter = eph.nextQuarter(at)
  for (let i = 0; i < 4; i++) {
    events.push({
      at: quarter.at,
      what: QUARTER_NAMES[quarter.quarter] ?? 'Moon',
      note: '',
    })
    quarter = eph.nextQuarter(new Date(quarter.at.getTime() + 60_000))
  }
  // Ten, so that dropping the ones whose radiant never rises here cannot leave the list
  // short: the filter has to come before the cut, not after it.
  const showers: ShowerPeak[] = nextShowers(at, (when) => eph.solarLongitude(when), 10)
  for (const shower of showers) {
    // A radiant that never rises here is not an event here, however famous it is elsewhere.
    if (!radiantRises(shower.radiantDec, place.lat)) continue
    const moonThen = eph.illumination('Moon', shower.at)
    events.push({
      at: shower.at,
      what: `${shower.name} · ZHR ${shower.zhr}`,
      // A shower under a bright Moon is worth knowing about before going out.
      note: moonThen.fraction > 0.6 ? `moonlight, ${Math.round(moonThen.fraction * 100)}% lit` : '',
    })
  }
  return events.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, count)
}

/**
 * The eclipses, which are asked for apart from the rest: the solar one walks the whole
 * Earth's track and is the slowest thing the pane does, so the panel fills it in after the
 * first frame is on the screen.
 */
export function eclipses(
  eph: Ephemeris,
  at: Date,
  place: Place,
): { lunar: EclipseEvent; solar: EclipseEvent } {
  return { lunar: eph.nextLunarEclipse(at, place), solar: eph.nextSolarEclipse(at, place) }
}
