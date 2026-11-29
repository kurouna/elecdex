import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import { dms, hms, hourAngleText, nextTransit } from '../../src/renderer/widgets/sky/card.js'
import type { Place } from '../../src/renderer/widgets/sky/ephemeris.js'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import { makeFrame } from '../../src/renderer/widgets/sky/frame.js'

/**
 * What a detail card says, apart from the card: the way the numbers are written, and the
 * transit worked out from the hour angle rather than searched for.
 */

const sky = wrap(Astronomy)
const TOKYO: Place = { lat: 35.6895, lon: 139.6917, heightM: 40 }

describe('the way a card writes a number', () => {
  it('writes right ascension in hours and declination in degrees', () => {
    // Sirius, J2000: 06h 45.1m, -16 deg 43 min.
    expect(hms(101.287155)).toBe('06h 45.1m')
    expect(dms(-16.716116)).toBe("-16° 43'")
    expect(hms(0)).toBe('00h 00.0m')
    expect(hms(359.9)).toBe('23h 59.6m')
    expect(dms(90)).toBe("+90° 00'")
  })

  it('writes an hour angle east or west of the meridian', () => {
    expect(hourAngleText(0)).toBe('+00h 00m')
    // A quarter of a turn west of the meridian: six hours since it transited.
    expect(hourAngleText(90)).toBe('+06h 00m')
    // And east of it: six hours still to go, not eighteen since.
    expect(hourAngleText(270)).toBe('-06h 00m')
    expect(hourAngleText(-15.5)).toBe('-01h 02m')
  })
})

describe('the next transit', () => {
  const frame = makeFrame(sky, new Date('2026-11-29T18:00:00Z'), TOKYO, true)

  it('agrees with the ephemeris for a body it can search for', () => {
    // The Moon, which astronomy-engine can find the hour angle of directly: the card's
    // arithmetic has to land on the same minute.
    const place = frame.body('Moon')
    const mine = nextTransit(frame, place.ra, place.dec)
    const theirs = sky.transit('Moon', frame.at, TOKYO, true)
    expect(Math.abs(mine.at.getTime() - theirs.at.getTime()) / 60_000).toBeLessThan(4)
    expect(Math.abs(mine.alt - theirs.alt)).toBeLessThan(1)
  })

  it('is always ahead, never the one that has just gone', () => {
    for (const ra of [0, 90, 180, 270, 359]) {
      const transit = nextTransit(frame, ra, 20)
      const away = (transit.at.getTime() - frame.at.getTime()) / 3_600_000
      expect(away).toBeGreaterThanOrEqual(0)
      // A star transits once a sidereal day: never more than that away.
      expect(away).toBeLessThan(23.94)
    }
  })

  it('knows how high it gets there', () => {
    // At upper transit the altitude is 90 degrees less the distance from the zenith, which
    // is what the latitude and the declination are apart by.
    expect(nextTransit(frame, 0, TOKYO.lat).alt).toBeCloseTo(90, 6)
    expect(nextTransit(frame, 0, 0).alt).toBeCloseTo(90 - TOKYO.lat, 6)
    expect(nextTransit(frame, 0, -16.75).alt).toBeCloseTo(37.56, 1)
  })
})
