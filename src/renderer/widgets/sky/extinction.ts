/**
 * How bright a star looks by the time it reaches the eye, and how big it is then drawn. Pure.
 *
 * Two things dim it: the air it came through, and the sky it is seen against. Neither is a
 * measurement - the coefficient is a drawing constant for a clear night, and the daylight
 * limit is what the naked eye keeps. The air mass the card prints is the real one
 * (astro.ts), not the capped figure used here.
 */

/**
 * Magnitudes lost per air mass on a clear night at sea level. A measured value runs from
 * about 0.15 at an observatory to 0.4 in haze; this is the middle of that, and the pane says
 * it is a constant for drawing (docs/sky.md section 4.5).
 */
export const EXTINCTION_K = 0.22

/**
 * The most the air is allowed to take, in magnitudes. At the horizon the air mass is about
 * 38, which would be 8.4 magnitudes: Sirius would go out while Venus beside it stayed, which
 * is the opposite of what the eye sees.
 */
const MAX_EXTINCTION = 2

/** What the air takes from a magnitude: nothing at the zenith, by k * (X - 1). */
export function extinction(airmass: number): number {
  if (!Number.isFinite(airmass)) return MAX_EXTINCTION
  return Math.min(MAX_EXTINCTION, Math.max(0, EXTINCTION_K * (airmass - 1)))
}

/**
 * The faintest magnitude the sky itself leaves, by the Sun's altitude. In daylight only
 * things brighter than magnitude -4 survive (the Sun, the Moon, Venus at its best); through
 * twilight the limit falls to the catalogue's own.
 */
export function skyLimit(sunAltitude: number, catalogueLimit: number): number {
  if (sunAltitude <= -18) return catalogueLimit
  if (sunAltitude >= 0) return -4
  // From the end of astronomical twilight to sunset, in a straight line: no model claims
  // better, and the chart only has to fade the stars in rather than count them.
  const t = -sunAltitude / 18
  return -4 + (catalogueLimit + 4) * t
}

/** A star's magnitude as the chart shows it: its own, plus what the air took. */
export const seenMagnitude = (magnitude: number, airmass: number): number =>
  magnitude + extinction(airmass)

/**
 * The radius a star is drawn at, in CSS pixels, from the magnitude it is seen at.
 *
 * Not linear in magnitude: that way the fourth to sixth magnitudes clump into one size and
 * Sirius is barely larger than its neighbours. Following the flux instead makes the first and
 * second magnitudes the frame of the picture and the rest fine sand - which is both what the
 * sky looks like and what makes the constellations findable. Capped at both ends, or a zoomed
 * Sirius becomes a ball wider than the Moon.
 */
export function starRadius(seen: number, limit: number, zoom: number): number {
  const over = Math.min(7, Math.max(0, limit + 0.5 - seen))
  const r = (10 ** (0.12 * over) - 1) * 0.62 * zoom
  return Math.max(0.45, Math.min(6.5 * zoom, r))
}
