import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import type { Place } from '../../src/renderer/widgets/sky/ephemeris.js'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import {
  darkWindow,
  localMidnight,
  moonName,
  panelFacts,
  upcoming,
} from '../../src/renderer/widgets/sky/night.js'

/**
 * The side panel's arithmetic: the observer's own day, the dark window, and what is coming.
 *
 * The three cases of the dark window each went wrong once before (docs/sky.md 17.7), so
 * each has a test: an ordinary night, a question asked in the small hours, and a summer
 * night far enough north that it never gets dark at all.
 */

const sky = wrap(Astronomy)
const TOKYO: Place = { lat: 35.6895, lon: 139.6917, heightM: 40 }
const TOKYO_ZONE = 'Asia/Tokyo'
const SVALBARD: Place = { lat: 78.22, lon: 15.63, heightM: 10 }
const REYKJAVIK: Place = { lat: 64.15, lon: -21.94, heightM: 10 }
/** Hamburg's midsummer Sun reaches -13 degrees: nautical dark, never astronomical. */
const HAMBURG: Place = { lat: 53.55, lon: 9.99, heightM: 6 }
const SYDNEY: Place = { lat: -33.8688, lon: 151.2093, heightM: 58 }

describe("the observer's own day", () => {
  it('starts at midnight where they are, not where this computer is', () => {
    // 2026-11-29 18:00 UTC is already the 30th in Tokyo: the day began at 15:00 UTC.
    const midnight = localMidnight(new Date('2026-11-29T18:00:00Z'), TOKYO_ZONE)
    expect(midnight.toISOString()).toBe('2026-11-29T15:00:00.000Z')
    // And in Sydney, eleven hours ahead of UTC in November.
    const sydney = localMidnight(new Date('2026-11-29T18:00:00Z'), 'Australia/Sydney')
    expect(sydney.toISOString()).toBe('2026-11-29T13:00:00.000Z')
  })

  it('is the start of the day the moment is in, never later than it', () => {
    for (const iso of ['2026-01-01T00:30:00Z', '2026-06-15T23:59:00Z', '2026-11-29T12:00:00Z']) {
      const at = new Date(iso)
      const midnight = localMidnight(at, TOKYO_ZONE)
      expect(midnight.getTime()).toBeLessThanOrEqual(at.getTime())
      expect(at.getTime() - midnight.getTime()).toBeLessThan(24 * 3_600_000)
    }
  })
})

describe('the dark window', () => {
  it('runs from dusk to dawn on an ordinary night', () => {
    const at = new Date('2026-11-29T08:00:00Z') // 17:00 in Tokyo, the Sun just set
    const dark = darkWindow(sky, at, TOKYO)
    expect(dark.kind).toBe('dark')
    expect(dark.from.getTime()).toBeGreaterThan(at.getTime())
    const hours = (dark.to.getTime() - dark.from.getTime()) / 3_600_000
    expect(hours).toBeGreaterThan(9)
    expect(hours).toBeLessThan(13)
  })

  it('runs from now to dawn when it is already dark', () => {
    // Asked at two in the morning: the answer is the rest of this night, not tomorrow's.
    const at = new Date('2026-11-29T17:00:00Z') // 02:00 in Tokyo
    const dark = darkWindow(sky, at, TOKYO)
    expect(dark.kind).toBe('dark')
    expect(Math.abs(dark.from.getTime() - at.getTime())).toBeLessThan(60_000)
    expect(dark.to.getTime()).toBeGreaterThan(at.getTime())
    expect((dark.to.getTime() - at.getTime()) / 3_600_000).toBeLessThan(6)
  })

  it('says there is no dark sky where the Sun does not go down far enough', () => {
    // Svalbard at midsummer: the Sun does not set at all.
    expect(darkWindow(sky, new Date('2027-06-21T12:00:00Z'), SVALBARD).kind).toBe('none')
    // Reykjavik at midsummer never gets even that far down (-2.4 degrees at its lowest).
    expect(darkWindow(sky, new Date('2027-06-21T22:00:00Z'), REYKJAVIK).kind).toBe('none')
    // Hamburg does reach nautical twilight but not astronomical: the panel offers that
    // window rather than pretending to a dark one.
    expect(darkWindow(sky, new Date('2027-06-21T19:00:00Z'), HAMBURG).kind).toBe('nautical')
    // And in the southern hemisphere's winter the same place has ordinary nights.
    expect(darkWindow(sky, new Date('2027-06-21T08:00:00Z'), SYDNEY).kind).toBe('dark')
  })
})

describe('what the Moon is called', () => {
  it('names each phase as an almanac does', () => {
    expect(moonName(0, 0.2)).toBe('New Moon')
    expect(moonName(90, 7.4)).toBe('First Quarter')
    expect(moonName(180, 14.8)).toBe('Full Moon')
    expect(moonName(270, 22.1)).toBe('Last Quarter')
    expect(moonName(45, 3.5)).toBe('Waxing Crescent')
    expect(moonName(135, 11)).toBe('Waxing Gibbous')
    expect(moonName(225, 18)).toBe('Waning Gibbous')
    expect(moonName(315, 25)).toBe('Waning Crescent')
  })
})

describe('what is coming up', () => {
  const at = new Date('2026-11-29T12:00:00Z')

  it('lists the next few, soonest first, and none of them in the past', () => {
    const events = upcoming(sky, at, TOKYO, 4)
    expect(events).toHaveLength(4)
    for (const [i, event] of events.entries()) {
      expect(event.at.getTime()).toBeGreaterThan(at.getTime())
      if (i > 0) {
        expect(event.at.getTime()).toBeGreaterThanOrEqual(events[i - 1]?.at.getTime() ?? 0)
      }
    }
    // The Moon's quarters are always among them: they come round every week.
    expect(events.some((e) => /Moon|Quarter/.test(e.what))).toBe(true)
  })

  it('leaves out a shower whose radiant never rises where the observer is', () => {
    // The Geminids' radiant is at +32 degrees: nothing to see from the South Pole.
    const pole: Place = { lat: -89.9, lon: 0, heightM: 2800 }
    const here = upcoming(sky, new Date('2026-12-01T00:00:00Z'), TOKYO, 8)
    const there = upcoming(sky, new Date('2026-12-01T00:00:00Z'), pole, 8)
    expect(here.some((e) => e.what.startsWith('Geminids'))).toBe(true)
    expect(there.some((e) => e.what.startsWith('Geminids'))).toBe(false)
  })
})

describe('the panel as a whole', () => {
  it('fills every line for a place on its own day', () => {
    const facts = panelFacts(sky, new Date('2026-11-29T12:00:00Z'), TOKYO, TOKYO_ZONE)
    expect(facts.day).toBe('2026-11-29')
    expect(facts.sun.rise).not.toBeNull()
    expect(facts.sun.set).not.toBeNull()
    expect(facts.sun.transit.alt).toBeGreaterThan(30)
    expect(facts.sun.transit.alt).toBeLessThan(35)
    expect(facts.moon.age).toBeGreaterThanOrEqual(0)
    expect(facts.moon.age).toBeLessThan(29.54)
    expect(facts.planets).toHaveLength(7)
    // Neptune is magnitude 7.8 and the catalogue stops at 6.5: the planets are listed
    // whatever the slider says, which is why they are a list of their own.
    expect(facts.planets.some((p) => p.name === 'Neptune')).toBe(true)
    expect(facts.events.length).toBeGreaterThan(0)
  })

  it('still answers through a polar night', () => {
    const facts = panelFacts(sky, new Date('2026-12-21T12:00:00Z'), SVALBARD, 'Arctic/Longyearbyen')
    expect(facts.sun.rise).toBeNull()
    expect(facts.sun.set).toBeNull()
    expect(facts.sun.alt).toBeLessThan(0)
    expect(facts.sun.dark.kind).toBe('dark')
  })
})
