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

  it('answers differently with refraction switched off, rise and set included', () => {
    // The badge says NO REFRACTION, so every figure under it has to be the geometric one.
    // Measured over Tokyo: sunrise 4.6 minutes later, sunset 4.6 minutes earlier (the
    // refraction and the Sun's own half-degree disc together), transit 0.026 degrees lower.
    const at = new Date('2026-11-29T12:00:00Z')
    const on = panelFacts(sky, at, TOKYO, TOKYO_ZONE, true)
    const off = panelFacts(sky, at, TOKYO, TOKYO_ZONE, false)
    const minutes = (a: Date | null, b: Date | null) =>
      a === null || b === null ? 0 : (b.getTime() - a.getTime()) / 60_000
    expect(minutes(on.sun.rise, off.sun.rise)).toBeGreaterThan(3)
    expect(minutes(on.sun.set, off.sun.set)).toBeLessThan(-3)
    expect(minutes(on.moon.rise, off.moon.rise)).toBeGreaterThan(3)
    expect(on.sun.transit.alt - off.sun.transit.alt).toBeGreaterThan(0.01)
    expect(on.sun.alt).not.toBe(off.sun.alt)
  })

  it("prints tonight's dark window, not the time the panel happened to be opened", () => {
    // Asked at nine in the evening the panel used to say `DARK 21:00-05:00`, because the
    // search that ASK wants - "from now until dawn" - answers from the moment it is given.
    // The row is a fact about the night, so it is asked from local noon, and every figure
    // in the panel is then the same whenever in the day it was asked (section 17.23).
    const evening = panelFacts(sky, new Date('2026-11-29T12:00:00Z'), TOKYO, TOKYO_ZONE)
    // 11:00 the same morning in Tokyo: the same local day, and so the same window.
    const morning = panelFacts(sky, new Date('2026-11-29T02:00:00Z'), TOKYO, TOKYO_ZONE)
    expect(evening.sun.dark.kind).toBe('dark')
    // 21:00 in Tokyo is 12:00 UTC: the window began hours before, in the evening twilight.
    expect(evening.sun.dark.from.getTime()).toBeLessThan(new Date('2026-11-29T12:00:00Z').getTime())
    // Just after the evening's civil twilight, and before midnight.
    expect(evening.sun.dark.from.getTime()).toBeGreaterThan(
      new Date('2026-11-29T08:00:00Z').getTime(),
    )
    expect(evening.sun.dark.to.getTime()).toBeGreaterThan(
      new Date('2026-11-29T19:00:00Z').getTime(),
    )
    // The same day asked at a different hour gives the same window: it is kept for the day.
    expect(morning.sun.dark.from.getTime()).toBe(evening.sun.dark.from.getTime())
    expect(morning.sun.dark.to.getTime()).toBe(evening.sun.dark.to.getTime())
  })

  it('still says a white night has no dark window', () => {
    // Noon does not change the two cases that are not an ordinary night.
    const white = panelFacts(sky, new Date('2026-06-21T12:00:00Z'), REYKJAVIK, 'Atlantic/Reykjavik')
    expect(white.sun.dark.kind).toBe('none')
    const nautical = panelFacts(sky, new Date('2026-06-21T12:00:00Z'), HAMBURG, 'Europe/Berlin')
    expect(nautical.sun.dark.kind).toBe('nautical')
  })

  it('still answers through a polar night', () => {
    const facts = panelFacts(sky, new Date('2026-12-21T12:00:00Z'), SVALBARD, 'Arctic/Longyearbyen')
    expect(facts.sun.rise).toBeNull()
    expect(facts.sun.set).toBeNull()
    expect(facts.sun.alt).toBeLessThan(0)
    expect(facts.sun.dark.kind).toBe('dark')
  })
})

describe('the eclipses', () => {
  const at = new Date('2026-11-30T00:00:00Z')

  it('says when the Moon is under the horizon here, instead of promising a sight', () => {
    // The next partial lunar eclipse after this date is 2028-01-12, and from Tokyo the
    // Moon is 29 degrees below the horizon at its peak: a line that did not say so was
    // naming an event nobody here can watch (docs/sky.md section 9.1).
    const tokyo = sky.nextLunarEclipse(at, TOKYO)
    expect(tokyo.kind).not.toBe('penumbral')
    expect(tokyo.altitude).not.toBeNull()
    expect(tokyo.altitude ?? 0).toBeLessThan(0)
    // The same eclipse from New York, where it is up.
    const newYork = sky.nextLunarEclipse(at, { lat: 40.71, lon: -74.01, heightM: 10 })
    expect(newYork.at.getTime()).toBe(tokyo.at.getTime())
    expect(newYork.altitude ?? 0).toBeGreaterThan(0)
  })

  it('skips the penumbral ones, which nothing can be seen of', () => {
    // Three penumbral eclipses fall between this date and the next partial one.
    const found = sky.nextLunarEclipse(at, TOKYO)
    expect(found.at.getUTCFullYear()).toBe(2028)
    expect(['partial', 'total']).toContain(found.kind)
  })

  it('finds a solar eclipse that reaches this place, with the Sun up', () => {
    const solar = sky.nextSolarEclipse(at, TOKYO)
    expect(solar.at.getTime()).toBeGreaterThan(at.getTime())
    expect(solar.obscuration).toBeGreaterThan(0)
    // A local eclipse is one seen from here, so the Sun is above the horizon at the peak.
    expect(solar.altitude ?? -1).toBeGreaterThan(0)
  })
})
