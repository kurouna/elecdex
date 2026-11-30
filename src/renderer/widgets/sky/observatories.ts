import { MAX_HEIGHT_M, MIN_HEIGHT_M, type Observer } from '../common/observer.js'

/**
 * A few of the places astronomy is actually done from. An observatory is not a city, and
 * the bundled city list has none of them (docs/sky.md section 10.1).
 *
 * Ten is enough to be useful without becoming a directory: the big optical sites, the
 * millimetre arrays, Japan's own three, and the South Pole, which is the one place on Earth
 * where the sky does not rise or set at all.
 */
export const OBSERVATORIES: readonly Observer[] = [
  {
    name: 'Mauna Kea',
    country: 'US',
    lat: 19.8207,
    lon: -155.4681,
    heightM: 4205,
    timeZone: 'Pacific/Honolulu',
  },
  {
    name: 'Paranal',
    country: 'CL',
    lat: -24.6275,
    lon: -70.4044,
    heightM: 2635,
    timeZone: 'America/Santiago',
  },
  {
    name: 'ALMA (Chajnantor)',
    country: 'CL',
    lat: -23.0292,
    lon: -67.7551,
    heightM: 5058,
    timeZone: 'America/Santiago',
  },
  {
    name: 'Roque de los Muchachos',
    country: 'ES',
    lat: 28.7544,
    lon: -17.8847,
    heightM: 2396,
    timeZone: 'Atlantic/Canary',
  },
  {
    name: 'Okayama',
    country: 'JP',
    lat: 34.5771,
    lon: 133.594,
    heightM: 372,
    timeZone: 'Asia/Tokyo',
  },
  {
    name: 'Nobeyama',
    country: 'JP',
    lat: 35.9417,
    lon: 138.4761,
    heightM: 1350,
    timeZone: 'Asia/Tokyo',
  },
  {
    name: 'Kiso',
    country: 'JP',
    lat: 35.7975,
    lon: 137.6267,
    heightM: 1130,
    timeZone: 'Asia/Tokyo',
  },
  {
    name: 'Siding Spring Observatory',
    country: 'AU',
    lat: -31.2733,
    lon: 149.0644,
    heightM: 1165,
    timeZone: 'Australia/Sydney',
  },
  {
    name: 'Sutherland (SAAO)',
    country: 'ZA',
    lat: -32.3794,
    lon: 20.8109,
    heightM: 1798,
    timeZone: 'Africa/Johannesburg',
  },
  {
    name: 'South Pole',
    country: 'AQ',
    // Held to the same bound as a typed one: at the pole itself the azimuth has no meaning
    // and the chart has nothing to turn on.
    lat: -89.99,
    lon: -24.8,
    heightM: 2835,
    timeZone: 'Antarctica/South_Pole',
  },
]

/** The bounds a typed coordinate is held to (docs/sky.md section 17.7). */
export const LIMITS = {
  /** Not 90: at the pole the azimuth has no meaning and the chart has nothing to turn on. */
  lat: 89.99,
  lon: 180,
  // The ground, from the one the panes share: ORBIT holds a typed height to the same two
  // numbers, and two copies of a bound drift apart.
  minHeight: MIN_HEIGHT_M,
  maxHeight: MAX_HEIGHT_M,
}

/** A typed number, held inside what the sky allows; NaN keeps what was there. */
export function clampCoordinate(
  kind: 'lat' | 'lon' | 'height',
  value: number,
  fallback: number,
): number {
  if (!Number.isFinite(value)) return fallback
  if (kind === 'lat') return Math.max(-LIMITS.lat, Math.min(LIMITS.lat, value))
  if (kind === 'lon') return Math.max(-LIMITS.lon, Math.min(LIMITS.lon, value))
  return Math.max(LIMITS.minHeight, Math.min(LIMITS.maxHeight, value))
}
