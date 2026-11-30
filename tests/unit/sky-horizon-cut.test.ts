import { describe, expect, it } from 'vitest'
import { between, crossing, separationAltAz } from '../../src/renderer/widgets/sky/astro.js'

/**
 * Cutting a line at the horizon (docs/sky.md section 5.5: a line that crosses it is cut
 * there, not dropped and not drawn under it). The two pure pieces: a direction partway
 * along the arc between two others, and where that arc meets an altitude.
 */

describe('a direction partway along the arc', () => {
  it('gives back the ends, and the middle of a short arc', () => {
    const a = { alt: 10, az: 100 }
    const b = { alt: 30, az: 120 }
    expect(between(a, b, 0).alt).toBeCloseTo(10, 9)
    expect(between(a, b, 0).az).toBeCloseTo(100, 9)
    expect(between(a, b, 1).alt).toBeCloseTo(30, 9)
    expect(between(a, b, 1).az).toBeCloseTo(120, 9)
    // Halfway along the arc is the same distance from each end.
    const mid = between(a, b, 0.5)
    expect(separationAltAz(a, mid)).toBeCloseTo(separationAltAz(mid, b), 9)
  })

  it('goes over the pole rather than round it', () => {
    // Two directions either side of the zenith: the arc between them passes the zenith,
    // where every azimuth meets. Interpolating the numbers would swing 180 degrees of
    // azimuth at 85 degrees up and bend the line into the horizon.
    const mid = between({ alt: 85, az: 0 }, { alt: 85, az: 180 }, 0.5)
    expect(mid.alt).toBeCloseTo(90, 6)
  })

  it('holds two directions on top of each other still', () => {
    const one = { alt: 42, az: 211 }
    expect(between(one, one, 0.5).alt).toBeCloseTo(42, 9)
    expect(between(one, one, 0.5).az).toBeCloseTo(211, 9)
  })
})

describe('where a line meets the horizon', () => {
  const arc = (a: { alt: number; az: number }, b: { alt: number; az: number }) => (t: number) =>
    between(a, b, t).alt

  it('finds the crossing within a four-thousandth of the span', () => {
    const a = { alt: 20, az: 90 }
    const b = { alt: -20, az: 90 }
    const t = crossing(arc(a, b), 0, 1, -0.5)
    expect(between(a, b, t).alt).toBeCloseTo(-0.5, 2)
    expect(t).toBeGreaterThan(0.5)
    expect(t).toBeLessThan(0.52)
  })

  it('works on a walker is own parameter, not only on nought to one', () => {
    // The grid is walked in two-degree steps, and the cut is searched between two of them.
    const altAt = (i: number) => 10 - i * 2
    const t = crossing(altAt, 4, 6, -0.5)
    expect(altAt(t)).toBeCloseTo(-0.5, 3)
    expect(t).toBeGreaterThan(5)
    expect(t).toBeLessThan(5.3)
  })

  it('answers the far end when the line does not cross at all', () => {
    expect(crossing((t) => 30 - t, 0, 1, -0.5)).toBe(1)
    expect(crossing((t) => -30 - t, 0, 1, -0.5)).toBe(1)
  })
})
