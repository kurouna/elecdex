import * as Astronomy from 'astronomy-engine'
import { describe, expect, it } from 'vitest'
import { curveKey, sampleDay } from '../../src/renderer/widgets/sky/altitude-curve.js'
import type { Place } from '../../src/renderer/widgets/sky/ephemeris.js'
import { wrap } from '../../src/renderer/widgets/sky/ephemeris.js'
import { makeFrame } from '../../src/renderer/widgets/sky/frame.js'

/**
 * The little picture under a detail card (docs/sky.md section 8): a day of altitudes, and
 * the key the pane keeps the one it has sampled under.
 */

const sky = wrap(Astronomy)
const TOKYO: Place = { lat: 35.6895, lon: 139.6917, heightM: 40 }
const SYDNEY: Place = { lat: -33.8688, lon: 151.2093, heightM: 58 }
const AT = new Date('2026-11-29T12:00:00Z')
/** Sirius, J2000. */
const SIRIUS = { kind: 'fixed', ra: 101.287155, dec: -16.716116 } as const

describe('what a sampled day is kept under', () => {
  it('counts the place and the air, not only the thing chosen', () => {
    const base = curveKey('star:0', TOKYO, true)
    expect(curveKey('star:0', TOKYO, true)).toBe(base)
    // Each of these left the old curve on the screen under new figures (section 17.23).
    expect(curveKey('star:1', TOKYO, true)).not.toBe(base)
    expect(curveKey('star:0', SYDNEY, true)).not.toBe(base)
    expect(curveKey('star:0', { ...TOKYO, heightM: 3000 }, true)).not.toBe(base)
    expect(curveKey('star:0', TOKYO, false)).not.toBe(base)
  })
})

describe('a day of altitudes', () => {
  it('runs from an hour before the moment, for a day', () => {
    const frame = makeFrame(sky, AT, TOKYO, true)
    const curve = sampleDay(frame, sky, SIRIUS, TOKYO)
    expect(curve).toHaveLength(97)
    expect(curve[0]?.at).toBe(AT.getTime() - 3_600_000)
    expect(curve[96]?.at).toBe(AT.getTime() - 3_600_000 + 24 * 3_600_000)
    // The Sun is sampled alongside, which is what shades the night behind the curve.
    expect(Math.min(...curve.map((one) => one.sun))).toBeLessThan(-18)
    expect(Math.max(...curve.map((one) => one.sun))).toBeGreaterThan(20)
  })

  it('agrees with the frame about where a fixed object is', () => {
    // The closed form is the whole reason the curve is cheap: a star's altitude follows its
    // hour angle. It has to come out where the one door would put it.
    const frame = makeFrame(sky, AT, TOKYO, true)
    const curve = sampleDay(frame, sky, SIRIUS, TOKYO)
    let worst = 0
    for (const sample of curve) {
      const there = makeFrame(sky, new Date(sample.at), TOKYO, true)
      worst = Math.max(worst, Math.abs(there.fromJ2000(SIRIUS.ra, SIRIUS.dec).alt - sample.alt))
    }
    expect(worst).toBeLessThan(0.2)
  })

  it('is a different curve from a different place, which is why the key counts it', () => {
    const north = sampleDay(makeFrame(sky, AT, TOKYO, true), sky, SIRIUS, TOKYO)
    const south = sampleDay(makeFrame(sky, AT, SYDNEY, true), sky, SIRIUS, SYDNEY)
    const high = (curve: typeof north) => Math.max(...curve.map((one) => one.alt))
    // Sirius passes 37 degrees up over Tokyo and nearly overhead over Sydney.
    expect(high(north)).toBeGreaterThan(30)
    expect(high(north)).toBeLessThan(45)
    expect(high(south)).toBeGreaterThan(70)
  })

  it('puts the air on a star too, so one curve is not half apparent and half geometric', () => {
    // The body branch asks the ephemeris with `frame.refract`; the closed form for a fixed
    // object worked in pure geometry, so with REFRACTION on a star's curve sat up to half a
    // degree below the ALT the card beside it printed (docs/sky.md section 17.23).
    const apparent = sampleDay(makeFrame(sky, AT, TOKYO, true), sky, SIRIUS, TOKYO)
    const geometric = sampleDay(makeFrame(sky, AT, TOKYO, false), sky, SIRIUS, TOKYO)
    let worst = 0
    for (const [i, sample] of apparent.entries()) {
      const lift = sample.alt - (geometric[i]?.alt ?? 0)
      // The air only ever lifts, and only ever by a little. Above the horizon the most is
      // 0.57 degrees; under it the formula is held at a floor and reaches 0.75, which is the
      // same arithmetic the one door does (frame.ts) and is below the ground shading anyway.
      expect(lift, `${i}`).toBeGreaterThan(-1e-9)
      expect(lift, `${i}`).toBeLessThan(sample.alt < 0 ? 0.8 : 0.58)
      if (sample.alt > 0) worst = Math.max(worst, lift)
    }
    // Just over the horizon it is a third of a degree and more, which is the whole point.
    expect(worst).toBeGreaterThan(0.3)
  })

  it('asks the ephemeris for the Moon at every step, which moves against the stars', () => {
    const frame = makeFrame(sky, AT, TOKYO, true)
    const curve = sampleDay(frame, sky, { kind: 'body', name: 'Moon' }, TOKYO)
    let worst = 0
    for (const sample of curve) {
      const asked = sky.place('Moon', new Date(sample.at), TOKYO, true)
      worst = Math.max(worst, Math.abs(asked.alt - sample.alt))
    }
    expect(worst).toBeLessThan(0.001)
  })
})
