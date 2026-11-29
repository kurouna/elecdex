import { hourMinute } from '../common/observer.js'
import { localDay } from './night.js'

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
  const text = typed.trim()
  // A date with no time is UTC by the language's own rule, while a date WITH one is local:
  // typing just '2027-08-12' - or '2027-08', or '2027', which is what deleting characters
  // from the box leaves - landed at this machine's offset (09:00 in Tokyo), which is the
  // one thing this function exists to remove (section 17.21).
  const bare = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(text)
  const whole = bare === null ? text : `${bare[1]}-${bare[2] ?? '01'}-${bare[3] ?? '01'}T00:00`
  const parsed = Date.parse(whole.replace(' ', 'T'))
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

/**
 * A moment on the strip or in an answer: the clock alone, or the date with it when it is
 * not the same local day as the chart.
 *
 * Inside the polar circles the dark window can be weeks long and a target can peak a month
 * out, and `21:00` for a moment thirty days away is not a time anybody can act on
 * (docs/sky.md section 17.21).
 */
export function clockOrDate(at: Date, zone: string, reference: Date): string {
  const clock = hourMinute(zone).format(at)
  if (localDay(at, zone) === localDay(reference, zone)) return clock
  return `${dayAndMonth(zone).format(at)} ${clock}`
}

/**
 * One formatter per zone, kept: making an `Intl.DateTimeFormat` costs about 46 us here, and
 * ASK formats six rows ten times a second while time is running (section 17.21). The clocks
 * in `widgets/common/observer.ts` keep theirs for the same reason.
 */
const days = new Map<string, Intl.DateTimeFormat>()

function dayAndMonth(zone: string): Intl.DateTimeFormat {
  let made = days.get(zone)
  if (made === undefined) {
    made = new Intl.DateTimeFormat(undefined, { timeZone: zone, month: 'short', day: 'numeric' })
    days.set(zone, made)
  }
  return made
}
