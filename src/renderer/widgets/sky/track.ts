import type { BodyName, Ephemeris, Place } from './ephemeris.js'
import { localDay } from './night.js'

/**
 * The path a planet walks against the stars over three months, which is the one picture that
 * shows a station and a retrograde loop (docs/sky.md section 8).
 *
 * The samples are kept as equatorial places and drawn through the chart's own frame, the way
 * a printed atlas plots a path: that is what makes the loop stand still against the stars
 * while the whole sky turns under it. They are the places OF DATE at each sample, and the
 * current frame carries them - precession over 45 days is six arcseconds, a thousandth of
 * what a pixel of this chart is worth, and taking each sample back to J2000 first would cost
 * a rotation matrix per sample for nothing.
 */

export interface PlanetTrack {
  name: BodyName
  /** Equatorial, degrees, in order: the dotted line. */
  path: readonly { ra: number; dec: number }[]
  /** Every fifteenth day, with the date the observer's own clock calls it. */
  marks: readonly { ra: number; dec: number; label: string }[]
}

const DAY = 86_400_000

/** How far either way the track runs, how often it is sampled, and how often it is dated. */
export const TRACK_DAYS = 45
const STEP_DAYS = 3
const MARK_DAYS = 15

/**
 * Thirty-one places, three days apart. Three days is a tenth of a degree of Mars at its
 * fastest, so the line is smooth; a daily walk would be ninety calls to the ephemeris for a
 * line nobody could tell apart from this one.
 */
export function planetTrack(
  eph: Ephemeris,
  name: BodyName,
  at: Date,
  place: Place,
  zone: string,
): PlanetTrack {
  const path: { ra: number; dec: number }[] = []
  const marks: { ra: number; dec: number; label: string }[] = []
  for (let day = -TRACK_DAYS; day <= TRACK_DAYS; day += STEP_DAYS) {
    const when = new Date(at.getTime() + day * DAY)
    // Without refraction: this is a place among the stars, not a place over the horizon, and
    // the chart's frame puts the air back on when it draws it.
    const where = eph.place(name, when, place, false)
    path.push({ ra: where.ra, dec: where.dec })
    // The month and the day, which is what a date on a chart is for. The year would say the
    // same thing three months running and take the room of two names.
    //
    // Not the middle one: that is where the planet itself is drawn, with its name and the
    // ring round what is chosen, and the date is on the strip at the foot of the pane. Its
    // label landed on the ring every time (docs/sky.md section 17.23).
    if (day % MARK_DAYS === 0 && day !== 0) {
      marks.push({ ra: where.ra, dec: where.dec, label: localDay(when, zone).slice(5) })
    }
  }
  return { name, path, marks }
}
