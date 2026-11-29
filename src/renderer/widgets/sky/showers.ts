/**
 * The major meteor showers, and when the next maximum of each falls. Pure: the Sun's
 * longitude is passed in, so this file holds no ephemeris and no clock.
 *
 * A maximum is kept as the Sun's ecliptic longitude, not as a date. The Earth meets a stream
 * at a place in its orbit, and the calendar slides against that place by about a day over a
 * leap cycle - a table of dates is wrong in three years out of four, and a table of
 * longitudes is right for ever.
 */

export interface Shower {
  name: string
  /** The Sun's apparent ecliptic longitude at the maximum, degrees (IMO's working list). */
  solarLongitude: number
  /** Zenithal hourly rate at the maximum, in a dark sky with the radiant overhead. */
  zhr: number
  /** The radiant, J2000: a shower whose radiant never rises is not worth a line. */
  radiantRa: number
  radiantDec: number
}

export const SHOWERS: readonly Shower[] = [
  { name: 'Quadrantids', solarLongitude: 283.15, zhr: 110, radiantRa: 230.0, radiantDec: 49.5 },
  { name: 'Lyrids', solarLongitude: 32.32, zhr: 18, radiantRa: 271.0, radiantDec: 33.3 },
  { name: 'Eta Aquariids', solarLongitude: 45.5, zhr: 50, radiantRa: 338.0, radiantDec: -1.0 },
  {
    name: 'S. Delta Aquariids',
    solarLongitude: 125.0,
    zhr: 25,
    radiantRa: 340.0,
    radiantDec: -16.4,
  },
  {
    name: 'Alpha Capricornids',
    solarLongitude: 127.0,
    zhr: 5,
    radiantRa: 307.0,
    radiantDec: -10.0,
  },
  { name: 'Perseids', solarLongitude: 140.0, zhr: 100, radiantRa: 48.2, radiantDec: 58.1 },
  { name: 'Orionids', solarLongitude: 208.0, zhr: 20, radiantRa: 95.2, radiantDec: 15.8 },
  { name: 'S. Taurids', solarLongitude: 223.0, zhr: 5, radiantRa: 52.0, radiantDec: 15.0 },
  { name: 'N. Taurids', solarLongitude: 230.0, zhr: 5, radiantRa: 58.0, radiantDec: 22.0 },
  { name: 'Leonids', solarLongitude: 235.27, zhr: 15, radiantRa: 154.2, radiantDec: 21.6 },
  { name: 'Geminids', solarLongitude: 262.2, zhr: 150, radiantRa: 112.0, radiantDec: 32.3 },
  { name: 'Ursids', solarLongitude: 270.7, zhr: 10, radiantRa: 217.0, radiantDec: 75.3 },
]

export interface ShowerPeak extends Shower {
  at: Date
}

const DAY = 86_400_000

/** How far `longitude` still is from `target`, going forward: 0..360. */
const ahead = (longitude: number, target: number): number =>
  (((target - longitude) % 360) + 360) % 360

/**
 * When the Sun next reaches a longitude, found from the longitude itself rather than from a
 * calendar: a day's step to bracket it (the Sun moves about 0.986 degrees a day, so a
 * crossing cannot hide inside one), then a dozen halvings, which is under a minute.
 */
export function nextAtSolarLongitude(
  target: number,
  from: Date,
  solarLongitude: (at: Date) => number,
): Date {
  const away = (ms: number): number => ahead(solarLongitude(new Date(ms)), target)
  const start = from.getTime()
  // A whole year and a little: every longitude comes round once inside it.
  const end = start + 370 * DAY
  let low = start
  let before = away(low)
  if (before === 0) return new Date(low)
  let high = start
  for (let t = start + DAY; t <= end; t += DAY) {
    const now = away(t)
    // The distance to go shrinks by about a degree a day and jumps back to 360 on passing it:
    // a rise is the crossing, inside this one day.
    if (now > before) {
      low = t - DAY
      high = t
      break
    }
    before = now
    low = t
  }
  if (high === start) return new Date(end)
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2
    if (away(mid) > away(low)) high = mid
    else low = mid
  }
  return new Date((low + high) / 2)
}

/** The showers whose maximum comes next, soonest first. */
export function nextShowers(
  from: Date,
  solarLongitude: (at: Date) => number,
  count = 4,
): ShowerPeak[] {
  const now = solarLongitude(from)
  return SHOWERS.map((shower) => ({ shower, away: ahead(now, shower.solarLongitude) }))
    .sort((a, b) => a.away - b.away)
    .slice(0, count)
    .map(({ shower }) => ({
      ...shower,
      at: nextAtSolarLongitude(shower.solarLongitude, from, solarLongitude),
    }))
}

/**
 * Whether a radiant ever rises at a latitude. The highest a declination ever gets is
 * 90 - |latitude - dec| degrees, so more than 90 degrees between the two means it never comes
 * up: a shower that stays below the horizon all night is not an event there, however famous
 * it is elsewhere (the Perseids in Sydney).
 */
export const radiantRises = (dec: number, latitude: number): boolean =>
  Math.abs(latitude - dec) < 90
