import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import type { Place } from '../../src/renderer/widgets/sky/ephemeris.js'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import { darkWindow, localMidnight } from '../../src/renderer/widgets/sky/night.js'
import { clockOrDate, instantForLocal, siderealClock } from '../../src/renderer/widgets/sky/time.js'

/**
 * The two places phase 3 has to get right about time, and the one about the poles. Each of
 * these was wrong when it was written, and each is wrong only on days nobody tries by hand:
 * the four days a year a zone's clocks change, and the weeks a polar night lasts.
 */

const sky = wrap(Astronomy)

/** The wall clock in a zone, as a string, for comparing against what was computed. */
const wall = (at: Date, zone: string): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(at)
    .replace(',', '')

describe("the start of the observer's own day", () => {
  it('is midnight there, even on the days the clocks change', () => {
    const days: [string, string][] = [
      ['America/New_York', '2027-03-14'],
      ['America/New_York', '2027-11-07'],
      ['Europe/London', '2027-03-28'],
      ['Europe/London', '2027-10-31'],
      ['Australia/Sydney', '2027-04-04'],
      ['Australia/Sydney', '2027-10-03'],
      ['Asia/Tokyo', '2027-06-15'],
      ['Asia/Kolkata', '2027-06-15'],
    ]
    for (const [zone, day] of days) {
      // Noon that day, whatever the offset: the middle of the day is never in a gap.
      const noon = new Date(`${day}T12:00:00Z`)
      const at = new Date(noon.getTime() - offsetAt(noon, zone))
      const midnight = localMidnight(at, zone)
      expect(wall(midnight, zone), `${zone} ${day}`).toBe(`${day} 00:00`)
      expect(midnight.getTime()).toBeLessThanOrEqual(at.getTime())
    }
  })

  it('is never more than a day before the moment it is asked about', () => {
    for (const iso of ['2027-03-14T06:30:00Z', '2027-11-07T05:30:00Z', '2027-06-15T23:59:00Z']) {
      const at = new Date(iso)
      for (const zone of ['America/New_York', 'Europe/London', 'Asia/Tokyo']) {
        const midnight = localMidnight(at, zone)
        expect(at.getTime() - midnight.getTime()).toBeGreaterThanOrEqual(0)
        expect(at.getTime() - midnight.getTime()).toBeLessThan(25 * 3_600_000)
      }
    }
  })
})

/** How far a zone is from UTC at an instant, in milliseconds. */
function offsetAt(at: Date, zone: string): number {
  const there = new Date(at.toLocaleString('en-US', { timeZone: zone }))
  const utc = new Date(at.toLocaleString('en-US', { timeZone: 'UTC' }))
  return there.getTime() - utc.getTime()
}

describe('a night that lasts for weeks', () => {
  /** The South Pole, which the picker offers. */
  const POLE: Place = { lat: -89.99, lon: -24.8, heightM: 2835 }

  it('is not reported as six hours', () => {
    // Midwinter at the pole: the Sun stays below -18 degrees for weeks on end, and a
    // search that gives up after a day used to leave an invented six-hour window.
    const at = new Date('2027-06-21T12:00:00Z')
    const dark = darkWindow(sky, at, POLE)
    expect(dark.kind).toBe('dark')
    const days = (dark.to.getTime() - dark.from.getTime()) / 86_400_000
    expect(days).toBeGreaterThan(20)
    // And the sky really is dark the whole way through it.
    for (const part of [0.1, 0.5, 0.9]) {
      const when = new Date(dark.from.getTime() + (dark.to.getTime() - dark.from.getTime()) * part)
      expect(sky.place('Sun', when, POLE, false).alt).toBeLessThan(-18)
    }
    // It ends where the twilight begins, give or take the search's own step.
    expect(sky.place('Sun', dark.to, POLE, false).alt).toBeGreaterThan(-18.2)
  })

  it('still ends at dawn at a latitude where there is one', () => {
    const tokyo: Place = { lat: 35.6895, lon: 139.6917, heightM: 40 }
    const dark = darkWindow(sky, new Date('2026-11-29T08:00:00Z'), tokyo)
    expect((dark.to.getTime() - dark.from.getTime()) / 3_600_000).toBeLessThan(14)
  })
})

describe('a date typed for somewhere else', () => {
  /** What the wall clock reads in a zone at an instant. */
  const reads = (instant: number, zone: string): string =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .format(new Date(instant))
      .replace(',', '')

  it('lands at that wall clock, in that zone', () => {
    for (const zone of ['Asia/Tokyo', 'America/New_York', 'Europe/London', 'Asia/Kolkata']) {
      for (const typed of ['2027-08-12 22:00', '2027-01-03 04:30', '2027-12-25 00:00']) {
        const instant = instantForLocal(typed, zone)
        expect(instant, `${zone} ${typed}`).not.toBeNull()
        expect(reads(instant ?? 0, zone), `${zone} ${typed}`).toBe(typed)
      }
    }
  })

  it('lands there on the days the clocks change too', () => {
    // The shift between the zones is taken at the instant aimed at, not at the typed wall
    // clock read here: taken at the wrong one, most of the hours of these days land an
    // hour out (measured: 15 of 24 for New York on 2027-03-14).
    const days: [string, string][] = [
      ['America/New_York', '2027-03-14'],
      ['America/New_York', '2027-11-07'],
      ['Europe/London', '2027-03-28'],
      ['Europe/London', '2027-10-31'],
    ]
    for (const [zone, day] of days) {
      for (let hour = 0; hour < 24; hour++) {
        const typed = `${day} ${String(hour).padStart(2, '0')}:30`
        const instant = instantForLocal(typed, zone)
        const landed = reads(instant ?? 0, zone)
        // The one hour that does not exist, inside the spring-forward gap, comes out on
        // one side of it or the other - which is all anyone can do with a time that was
        // never on that day's clock.
        const near = [hour - 1, hour + 1]
          .map((h) => `${day} ${String(h).padStart(2, '0')}:30`)
          .includes(landed)
        expect(landed === typed || near, `${zone} ${typed} -> ${landed}`).toBe(true)
      }
    }
  })

  it('reads a date with no time as midnight there, not as UTC', () => {
    // A date-only string is UTC by the language's own rule, so '2027-08-12' used to land at
    // this machine's own offset in every zone - 09:00 from Tokyo (section 17.21).
    for (const zone of ['Asia/Tokyo', 'America/New_York', 'Europe/London', 'Pacific/Auckland']) {
      expect(reads(instantForLocal('2027-08-12', zone) ?? 0, zone), zone).toBe('2027-08-12 00:00')
    }
  })

  it('reads a shorter date the same way: a month, or a year on its own', () => {
    // Deleting characters from the prefilled box leaves these, and they are UTC by the
    // language's rule just as the full date is (section 17.21).
    for (const zone of ['Asia/Tokyo', 'America/New_York', 'Pacific/Auckland']) {
      expect(reads(instantForLocal('2027-08', zone) ?? 0, zone), zone).toBe('2027-08-01 00:00')
      expect(reads(instantForLocal('2027', zone) ?? 0, zone), zone).toBe('2027-01-01 00:00')
    }
  })

  it('says nothing for what is not a date', () => {
    expect(instantForLocal('tomorrow night', 'Asia/Tokyo')).toBeNull()
    expect(instantForLocal('', 'Asia/Tokyo')).toBeNull()
  })
})

describe('a moment shown in an answer', () => {
  it('is the clock on the chart’s own day, and carries the date on any other', () => {
    const zone = 'Asia/Tokyo'
    const now = new Date('2026-11-29T12:00:00Z')
    expect(clockOrDate(new Date('2026-11-29T13:30:00Z'), zone, now)).toBe('22:30')
    // A dark window of weeks, or a target peaking a month out: '21:00' alone would be a
    // time nobody could act on.
    expect(clockOrDate(new Date('2026-12-29T12:00:00Z'), zone, now)).toMatch(/Dec.*21:00|12.*21:00/)
  })
})

describe('the sidereal clock', () => {
  it('never prints sixty minutes', () => {
    for (let i = 0; i < 4000; i++) {
      const degrees = (i * 360) / 4000
      expect(siderealClock(degrees), `${degrees}`).toMatch(/^\d\dh[0-5]\dm$/)
    }
    // The values that used to show it.
    expect(siderealClock(209.99)).toBe('14h00m')
    expect(siderealClock(359.9)).toBe('00h00m')
    expect(siderealClock(14.99)).toBe('01h00m')
    // And one that is simply right.
    expect(siderealClock(180)).toBe('12h00m')
  })
})
