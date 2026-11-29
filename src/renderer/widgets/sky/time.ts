/**
 * Reading and writing times for the strip along the bottom. Pure, so the two things that
 * are easy to get wrong - a date typed for somewhere else, and a clock that rounds to sixty
 * - can be tested rather than noticed on screen.
 */

/** How far a zone is from this machine's own clock at an instant, in milliseconds. */
function shiftTo(zone: string, instant: number): number {
  const date = new Date(instant)
  const there = new Date(date.toLocaleString('en-US', { timeZone: zone }))
  const here = new Date(date.toLocaleString('en-US'))
  return here.getTime() - there.getTime()
}

/**
 * The instant a typed local date and time names in `zone`, or null when it is not a date.
 *
 * The shift between the two zones is taken at the instant being aimed at, not at the typed
 * wall clock read on this machine: on the four days a year a zone's clocks change those are
 * different shifts, and the chart landed an hour out for most of the typed hours of the day
 * (measured: 15 of the 24 hours of 2027-03-14 for New York, from a machine in Tokyo). Two
 * turns settle it; a time inside a spring-forward gap does not exist and comes out an hour
 * later, which is all anyone can do with it.
 */
export function instantForLocal(typed: string, zone: string): number | null {
  const parsed = Date.parse(typed.trim().replace(' ', 'T'))
  if (!Number.isFinite(parsed)) return null
  let instant = parsed + shiftTo(zone, parsed)
  instant = parsed + shiftTo(zone, instant)
  return instant
}

/**
 * Degrees of sidereal time as a clock reads them. Carried: rounding the minutes on their
 * own printed 23h60m, for about thirty seconds in every sidereal hour.
 */
export function siderealClock(degrees: number): string {
  const minutes = Math.round((((degrees % 360) + 360) % 360) * 4) % 1440
  const h = String(Math.floor(minutes / 60)).padStart(2, '0')
  const m = String(minutes % 60).padStart(2, '0')
  return `${h}h${m}m`
}
