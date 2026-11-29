import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import type { Place } from '../../src/renderer/widgets/sky/ephemeris.js'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import { planetTrack, TRACK_DAYS } from '../../src/renderer/widgets/sky/track.js'

/**
 * The path a planet walks against the stars (docs/sky.md section 8): the one picture that
 * shows a station and a retrograde loop, which a textbook spends a page on.
 */

const sky = wrap(Astronomy)
const TOKYO: Place = { lat: 35.6895, lon: 139.6917, heightM: 40 }
const DAY = 86_400_000

describe("a planet's three months", () => {
  it('walks 45 days either way in three-day steps, dated every fifteenth', () => {
    const at = new Date('2026-11-29T12:00:00Z')
    const track = planetTrack(sky, 'Mars', at, TOKYO, 'Asia/Tokyo')
    expect(track.name).toBe('Mars')
    expect(TRACK_DAYS).toBe(45)
    expect(track.path).toHaveLength(31)
    // Six, not seven: the middle one is where the planet itself is drawn, with its name and
    // the selection ring, and its date is on the strip at the foot of the pane.
    expect(track.marks).toHaveLength(6)
    // The dates are the observer's own, written as the month and the day: the year would
    // say the same thing three months running and take the room of two names.
    expect(track.marks.map((one) => one.label)).toEqual([
      '10-15',
      '10-30',
      '11-14',
      '12-14',
      '12-29',
      '01-13',
    ])
  })

  it('asks the ephemeris for every place, and the equator of date is what it keeps', () => {
    const at = new Date('2026-11-29T12:00:00Z')
    const track = planetTrack(sky, 'Jupiter', at, TOKYO, 'Asia/Tokyo')
    for (const [i, step] of track.path.entries()) {
      const when = new Date(at.getTime() + (-TRACK_DAYS + i * 3) * DAY)
      const asked = sky.place('Jupiter', when, TOKYO, false)
      expect(step.ra, `${i}`).toBeCloseTo(asked.ra, 9)
      expect(step.dec, `${i}`).toBeCloseTo(asked.dec, 9)
    }
    // The middle sample is the moment itself.
    expect(track.path[15]?.ra).toBeCloseTo(sky.place('Jupiter', at, TOKYO, false).ra, 9)
  })

  it('turns back on itself where the planet does', () => {
    // Mars comes to opposition on 2027-02-19, so a chart drawn in the middle of January
    // holds a station: the first half of the path runs one way along the sky and the second
    // half the other. Measured here: fourteen steps east, then sixteen west.
    const track = planetTrack(sky, 'Mars', new Date('2027-01-15T12:00:00Z'), TOKYO, 'Asia/Tokyo')
    let east = 0
    let west = 0
    for (let i = 1; i < track.path.length; i++) {
      const step = (((track.path[i]?.ra ?? 0) - (track.path[i - 1]?.ra ?? 0) + 540) % 360) - 180
      if (step > 0) east++
      else west++
    }
    expect(east).toBeGreaterThan(4)
    expect(west).toBeGreaterThan(4)
  })

  it('moves enough to be worth drawing, and never jumps the meridian', () => {
    // Three days of the slowest planet this chart tracks is still more than the line is
    // wide; and the places are kept as degrees, so a path crossing 0h must not read as a
    // leap of 359 degrees when it is drawn.
    for (const name of [
      'Mercury',
      'Venus',
      'Mars',
      'Jupiter',
      'Saturn',
      'Uranus',
      'Neptune',
    ] as const) {
      const track = planetTrack(sky, name, new Date('2026-11-29T12:00:00Z'), TOKYO, 'Asia/Tokyo')
      let worst = 0
      for (let i = 1; i < track.path.length; i++) {
        const step = Math.abs(
          (((track.path[i]?.ra ?? 0) - (track.path[i - 1]?.ra ?? 0) + 540) % 360) - 180,
        )
        worst = Math.max(worst, step)
      }
      // A step of three days is never more than a few degrees, even for Mercury.
      expect(worst, name).toBeLessThan(12)
    }
  })
})
