import { describe, expect, it } from 'vitest'
import { momentIn, numberIn } from '../../src/renderer/widgets/sky/pane-state.js'

/**
 * Reading the pane's saved choices back off the disk. `layout.json` may have been written
 * by another version or edited by hand, and a clamp alone is not a check: `typeof NaN` is
 * `'number'` and `Math.max(12, NaN)` is `NaN` (docs/sky.md section 17.23).
 */

describe('a number from pane state', () => {
  it('takes one inside the range, and holds one outside it', () => {
    expect(numberIn(5, 3.5, 6.5, 6.5)).toBe(5)
    expect(numberIn(9, 3.5, 6.5, 6.5)).toBe(6.5)
    expect(numberIn(0, 3.5, 6.5, 6.5)).toBe(3.5)
  })

  it('refuses anything that is not a finite number', () => {
    // Each of these reached `frameOf().scale` as the field of view, where every `project`
    // then answered {NaN, NaN} - `outside()` is false for NaN, so nothing was even dropped -
    // and the pane drew an empty chart with no fault to show for it.
    expect(numberIn(Number.NaN, 12, 140, 60)).toBe(60)
    expect(numberIn(Number.POSITIVE_INFINITY, 12, 140, 60)).toBe(60)
    expect(numberIn(Number.NEGATIVE_INFINITY, 12, 140, 60)).toBe(60)
    expect(numberIn('60', 12, 140, 60)).toBe(60)
    expect(numberIn(null, 12, 140, 60)).toBe(60)
    expect(numberIn(undefined, 12, 140, 60)).toBe(60)
    expect(numberIn(true, 12, 140, 60)).toBe(60)
  })
})

describe('a moment from pane state', () => {
  it('takes a time and refuses one that is not a number', () => {
    expect(momentIn(1_795_000_000_000)).toBe(1_795_000_000_000)
    expect(momentIn(0)).toBe(0)
    // `new Date(NaN)` goes straight into the ephemeris.
    expect(momentIn(Number.NaN)).toBeNull()
    expect(momentIn(Number.POSITIVE_INFINITY)).toBeNull()
    expect(momentIn('2026-11-29')).toBeNull()
    expect(momentIn(undefined)).toBeNull()
  })
})
