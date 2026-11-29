import { SunPosition } from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import {
  nextAtSolarLongitude,
  nextShowers,
  radiantRises,
  SHOWERS,
} from '../../src/renderer/widgets/sky/showers.js'

/**
 * The meteor showers, which are kept as the Sun's longitude rather than as dates: the Earth
 * meets a stream at a place in its orbit, and the calendar slides against that place.
 */

const solarLongitude = (at: Date): number => SunPosition(at).elon

describe('the next maximum', () => {
  it('lands on the day the shower is known for, in any year', () => {
    // The Geminids peak at solar longitude 262.2, which is 13 or 14 December - the date
    // moves with the leap cycle, which is why the table does not hold dates.
    for (const year of [2026, 2027, 2028, 2029]) {
      const at = nextAtSolarLongitude(262.2, new Date(`${year}-11-01T00:00:00Z`), solarLongitude)
      expect(at.getUTCFullYear()).toBe(year)
      expect(at.getUTCMonth()).toBe(11)
      expect(at.getUTCDate()).toBeGreaterThanOrEqual(13)
      expect(at.getUTCDate()).toBeLessThanOrEqual(14)
    }
  })

  it('finds the longitude it was asked for, to the minute', () => {
    for (const target of [0, 45.5, 140, 283.15]) {
      const at = nextAtSolarLongitude(target, new Date('2026-11-29T00:00:00Z'), solarLongitude)
      const got = solarLongitude(at)
      expect(Math.min(Math.abs(got - target), 360 - Math.abs(got - target))).toBeLessThan(0.01)
    }
  })

  it('goes round to next year when the maximum has just passed', () => {
    // Asked on 20 December, the Geminids are behind us: the answer is next December, not
    // yesterday.
    const at = nextAtSolarLongitude(262.2, new Date('2026-12-20T00:00:00Z'), solarLongitude)
    expect(at.getUTCFullYear()).toBe(2027)
  })
})

describe('the list the pane shows', () => {
  it('gives the soonest showers, in order, each at its own maximum', () => {
    const from = new Date('2026-07-01T00:00:00Z')
    const next = nextShowers(from, solarLongitude, 4)
    expect(next).toHaveLength(4)
    // Early July: the Delta Aquariids and the Capricornids, then the Perseids.
    expect(next[0]?.name).toBe('S. Delta Aquariids')
    expect(next[2]?.name).toBe('Perseids')
    for (let i = 1; i < next.length; i++) {
      expect((next[i]?.at.getTime() ?? 0) >= (next[i - 1]?.at.getTime() ?? 0)).toBe(true)
    }
    for (const shower of next) expect(shower.at.getTime()).toBeGreaterThan(from.getTime())
  })

  it('keeps a plausible table', () => {
    for (const shower of SHOWERS) {
      expect(shower.solarLongitude).toBeGreaterThanOrEqual(0)
      expect(shower.solarLongitude).toBeLessThan(360)
      expect(shower.radiantDec).toBeGreaterThanOrEqual(-90)
      expect(shower.radiantDec).toBeLessThanOrEqual(90)
      expect(shower.zhr).toBeGreaterThan(0)
    }
  })
})

describe('whether a radiant ever rises', () => {
  it('drops the showers that never come up where the observer is', () => {
    // The Perseids, radiant at +58, never rise in Sydney - and a line about them there would
    // be a promise the sky does not keep.
    expect(radiantRises(58.1, -33.8688)).toBe(false)
    expect(radiantRises(58.1, 35.6895)).toBe(true)
    // The Delta Aquariids, radiant at -16, rise everywhere people live.
    expect(radiantRises(-16.4, 51.5072)).toBe(true)
    expect(radiantRises(-16.4, 78)).toBe(false)
  })
})
