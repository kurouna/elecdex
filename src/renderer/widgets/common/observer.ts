import type { CityRow } from '@shared/weather-places'

/**
 * The place a pane works from, and the clock there: shared by ORBIT (whose passes are for an
 * observer) and SKY (whose whole chart is).
 *
 * It lived in widgets/orbit/clocks.ts until SKY needed the same thing. The two panes keep
 * their own choice - a pane's observer is its own pane state, never another pane's (user
 * decision 2026-09-23) - but they pick it the same way, from the same bundled city list, and
 * **neither ever asks for a location**.
 */

export interface Observer {
  name: string
  country: string
  lat: number
  lon: number
  timeZone: string
  /**
   * Metres above sea level. Only SKY sets it (it moves the origin of the Moon's parallax);
   * ORBIT leaves it out and the default is sea level.
   */
  heightM?: number
}

/** A city from the bundled list as an observer. */
export const observerOf = (row: CityRow): Observer => ({
  name: row[0],
  country: row[2],
  lat: row[3],
  lon: row[4],
  timeZone: row[5],
})

/**
 * Where to work from before the user says: the largest city in this machine's time zone (the
 * list is by population), so no one is asked for a location and no other pane is consulted.
 */
export function defaultObserver(cities: readonly CityRow[], timeZone: string): Observer {
  const here =
    cities.find((row) => row[5] === timeZone) ?? cities.find((row) => row[0] === 'London')
  return here
    ? observerOf(here)
    : { name: 'Greenwich', country: 'GB', lat: 51.48, lon: 0, timeZone: 'Europe/London' }
}

/** The ground a typed height is allowed to be on: the Dead Sea to above any observatory. */
export const MIN_HEIGHT_M = -430
export const MAX_HEIGHT_M = 9000

/** An observer from pane state, or null when it is not one. */
export function readObserver(value: unknown): Observer | null {
  if (typeof value !== 'object' || value === null) return null
  const o = value as Record<string, unknown>
  if (typeof o.name !== 'string' || typeof o.timeZone !== 'string') return null
  if (typeof o.lat !== 'number' || typeof o.lon !== 'number') return null
  // Finite first: `Math.abs(NaN) > 90` is false, so a hand-edited or half-written layout
  // carrying NaN passed every range check and then turned the whole chart into nothing.
  if (!Number.isFinite(o.lat) || !Number.isFinite(o.lon)) return null
  if (Math.abs(o.lat) > 90 || Math.abs(o.lon) > 180) return null
  // A layout can come from another machine or a hand edit: a zone this one does not know is no observer.
  if (!knownZone(o.timeZone)) return null
  const height =
    typeof o.heightM === 'number' && o.heightM >= MIN_HEIGHT_M && o.heightM <= MAX_HEIGHT_M
      ? { heightM: o.heightM }
      : {}
  return {
    name: o.name.slice(0, 60),
    country: typeof o.country === 'string' ? o.country.slice(0, 2) : '',
    lat: o.lat,
    lon: o.lon,
    timeZone: o.timeZone,
    ...height,
  }
}

/** Cities whose name starts with, then contains, what was typed: a short list to pick from. */
export function findCities(cities: readonly CityRow[], query: string, limit = 12): CityRow[] {
  const q = query.trim().toLowerCase()
  if (q === '') return cities.slice(0, limit)
  const starts = cities.filter((row) => row[0].toLowerCase().startsWith(q))
  const contains = cities.filter(
    (row) => !row[0].toLowerCase().startsWith(q) && row[0].toLowerCase().includes(q),
  )
  return [...starts, ...contains].slice(0, limit)
}

/** A clock's face in a zone: `09:42` and the offset as `UTC+9`. */
export function clockFace(at: Date, timeZone: string): { time: string; offset: string } {
  const parts = formatter(timeZone, true).formatToParts(at)
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return {
    time: `${part('hour')}:${part('minute')}`,
    offset: part('timeZoneName').replace('GMT', 'UTC') || 'UTC',
  }
}

/** Whether this machine's Intl knows the zone. */
export function knownZone(timeZone: string): boolean {
  try {
    formatter(timeZone, false)
    return true
  } catch {
    return false
  }
}

/** Hours and minutes in a zone, 24-hour. */
export const hourMinute = (timeZone: string): Intl.DateTimeFormat => formatter(timeZone, false)

/**
 * The clocks ask once a second for ten zones: a formatter is made once for each zone and
 * kept, rather than made again each time.
 */
const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timeZone: string, offset: boolean): Intl.DateTimeFormat {
  const key = `${timeZone}|${offset}`
  let made = formatters.get(key)
  if (made === undefined) {
    made = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      ...(offset ? { timeZoneName: 'shortOffset' as const } : {}),
    })
    formatters.set(key, made)
  }
  return made
}
