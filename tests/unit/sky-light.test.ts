import { describe, expect, it } from 'vitest'
import { airmass } from '../../src/renderer/widgets/sky/astro.js'
import { blackBodyRgb, starRgb, temperatureOf } from '../../src/renderer/widgets/sky/colour.js'
import {
  EXTINCTION_K,
  extinction,
  seenMagnitude,
  skyLimit,
  starRadius,
} from '../../src/renderer/widgets/sky/extinction.js'

/** What the air and the daylight leave of a star, and the size and colour it is drawn at. */

describe('extinction', () => {
  it('takes nothing at the zenith and a fixed most at the horizon', () => {
    expect(extinction(1)).toBeCloseTo(0, 9)
    expect(extinction(2)).toBeCloseTo(EXTINCTION_K, 9)
    // k * X rather than k * (X - 1) would dim the zenith by a fifth of a magnitude, so a
    // catalogue cut at 6.5 would lose its faintest stars overhead on a clear night.
    expect(seenMagnitude(6.5, airmass(90))).toBeLessThan(6.51)
    // Near the horizon the air mass is nearly forty, which is 8.4 magnitudes uncapped: that
    // would put out Sirius while Venus beside it stayed.
    expect(extinction(airmass(0.5))).toBeLessThanOrEqual(2)
    expect(extinction(Number.POSITIVE_INFINITY)).toBe(2)
  })

  it('grows with the air it came through', () => {
    let last = -1
    for (const alt of [90, 60, 40, 20, 10, 5, 1]) {
      const value = extinction(airmass(alt))
      expect(value).toBeGreaterThanOrEqual(last)
      last = value
    }
  })
})

describe('the daylight limit', () => {
  it('keeps only what the eye keeps', () => {
    // At noon: the Sun, the Moon, and Venus at its best.
    expect(skyLimit(45, 6.5)).toBe(-4)
    expect(skyLimit(0, 6.5)).toBe(-4)
    // Once astronomical twilight is over, the whole catalogue.
    expect(skyLimit(-18, 6.5)).toBe(6.5)
    expect(skyLimit(-40, 6.5)).toBe(6.5)
    // And in between, rising without a step.
    const dusk = skyLimit(-9, 6.5)
    expect(dusk).toBeGreaterThan(-4)
    expect(dusk).toBeLessThan(6.5)
  })
})

describe('the size of a star', () => {
  it('rises with brightness, and makes the first magnitude the frame of the picture', () => {
    const first = starRadius(1, 6.5, 1)
    const sixth = starRadius(6, 6.5, 1)
    expect(first).toBeGreaterThan(sixth * 3)
    let last = 0
    for (const mag of [6.5, 6, 5, 4, 3, 2, 1, 0, -1]) {
      const r = starRadius(mag, 6.5, 1)
      expect(r).toBeGreaterThanOrEqual(last)
      last = r
    }
  })

  it('is capped at both ends', () => {
    // The faintest star still leaves a mark; Sirius zoomed in does not become a ball wider
    // than the Moon beside it.
    expect(starRadius(9, 6.5, 1)).toBe(0.45)
    expect(starRadius(-1.44, 6.5, 3)).toBeLessThanOrEqual(6.5 * 3)
  })
})

describe('the colour of a star', () => {
  it('reads the temperature off the colour index', () => {
    // The Sun, B-V 0.65: about 5,800 K.
    expect(temperatureOf(0.65)).toBeGreaterThan(5500)
    expect(temperatureOf(0.65)).toBeLessThan(6100)
    // Rigel at -0.03 is hot and blue, Betelgeuse at 1.85 is cool and red.
    expect(temperatureOf(-0.03)).toBeGreaterThan(9000)
    expect(temperatureOf(1.85)).toBeLessThan(4000)
  })

  it('turns the temperature into the colour of a black body', () => {
    const hot = blackBodyRgb(20000)
    const cool = blackBodyRgb(3000)
    expect(hot[2]).toBeGreaterThan(hot[0])
    expect(cool[0]).toBeGreaterThan(cool[2])
  })

  it('washes the colour towards white, as the eye does at its limit', () => {
    const red = starRgb(1.85)
    const raw = blackBodyRgb(temperatureOf(1.85))
    expect(red[2]).toBeGreaterThan(raw[2])
    expect(red[0]).toBeGreaterThanOrEqual(red[2])
    for (const channel of starRgb(-0.3)) {
      expect(channel).toBeGreaterThanOrEqual(0)
      expect(channel).toBeLessThanOrEqual(255)
    }
  })
})
