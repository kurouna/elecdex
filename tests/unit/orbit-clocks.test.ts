import { describe, expect, it } from 'vitest'
import {
  clockFace,
  hourMinute,
  MAX_HEIGHT_M,
  MIN_HEIGHT_M,
  readObserver,
} from '../../src/renderer/widgets/common/observer.js'
import { rgbOf } from '../../src/renderer/widgets/orbit/colour.js'
import { clampCoordinate, LIMITS } from '../../src/renderer/widgets/sky/observatories.js'

/**
 * The clocks and the observer ORBIT and SKY share (widgets/common/observer.ts), and
 * the colour it reads back from the theme for the day side's glow.
 */

const TOKYO = { name: 'Tokyo', country: 'JP', lat: 35.68, lon: 139.69, timeZone: 'Asia/Tokyo' }

describe('the orbit clocks', () => {
  it('tells the hour in a zone, and its offset', () => {
    const at = new Date(Date.UTC(2026, 8, 23, 3, 4, 0))
    expect(clockFace(at, 'Asia/Tokyo')).toEqual({ time: '12:04', offset: 'UTC+9' })
    expect(clockFace(at, 'Asia/Kolkata')).toEqual({ time: '08:34', offset: 'UTC+5:30' })
    expect(hourMinute('Europe/London').format(at)).toBe('04:04')
  })

  it('takes an observer from pane state only with a zone this machine knows', () => {
    expect(readObserver(TOKYO)).toEqual(TOKYO)
    // A layout from elsewhere, or a hand edit: an unknown zone would throw on every tick.
    expect(readObserver({ ...TOKYO, timeZone: 'Mars/Olympus_Mons' })).toBeNull()
    expect(readObserver({ ...TOKYO, lat: 91 })).toBeNull()
    expect(readObserver('Tokyo')).toBeNull()
    // `Math.abs(NaN) > 90` is false, so the range checks let a broken number straight
    // through and both panes then drew nothing at all.
    expect(readObserver({ ...TOKYO, lat: Number.NaN })).toBeNull()
    expect(readObserver({ ...TOKYO, lon: Number.NaN })).toBeNull()
    expect(readObserver({ ...TOKYO, lon: Number.POSITIVE_INFINITY })).toBeNull()
    // A broken height is dropped and the rest kept, as it always was.
    expect(readObserver({ ...TOKYO, heightM: Number.NaN })).toEqual(TOKYO)
  })

  it('holds a typed height to the same ground in both panes', () => {
    // SKY's own picker had the two numbers written out a second time; one bound in two
    // places is one bound until somebody changes the other (docs/sky.md section 17.27).
    expect(LIMITS.minHeight).toBe(MIN_HEIGHT_M)
    expect(LIMITS.maxHeight).toBe(MAX_HEIGHT_M)
    expect(clampCoordinate('height', -10_000, 0)).toBe(MIN_HEIGHT_M)
    expect(clampCoordinate('height', 100_000, 0)).toBe(MAX_HEIGHT_M)
    // The Dead Sea to above any observatory, and no further.
    expect(MIN_HEIGHT_M).toBeLessThan(0)
    expect(MAX_HEIGHT_M).toBeGreaterThan(5640)
  })
})

describe('reading a theme colour back', () => {
  it('reads rgb() in 0-255, and what color-mix() computes to, color(srgb) in 0-1, alike', () => {
    expect(rgbOf('rgb(51, 204, 255)')).toEqual([51, 204, 255])
    expect(rgbOf('rgba(51, 204, 255, 0.5)')).toEqual([51, 204, 255])
    // What Chromium answers for color-mix(in srgb, var(--accent) 100%, transparent).
    const [r, g, b] = rgbOf('color(srgb 0.2 0.8 1)')
    expect([r, g, b].map(Math.round)).toEqual([51, 204, 255])
    expect(rgbOf('color(srgb 0.2 0.8 1 / 0.6)').map(Math.round)).toEqual([51, 204, 255])
  })
})
