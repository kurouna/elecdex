import { describe, expect, it } from 'vitest'
import {
  NV_MATRIX_DARK,
  NV_MATRIX_LIGHT,
  throughNightVision,
} from '../../src/renderer/widgets/sky/night-vision.js'

/**
 * What night vision leaves to read by (docs/sky.md section 17.26). Red carries about a
 * fifth of what the eye reads as brightness, so pure red on black cannot pass 5.3:1
 * however bright: the little there is has to clear the bar for what the pane shows.
 */

/** WCAG relative luminance of a colour whose channels are 0..1. */
function luminance([r, g, b]: readonly [number, number, number]): number {
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** The WCAG contrast ratio between two colours. */
function contrast(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** The dark theme the pane is usually read in (tokens.css: text, the sky, the pane). */
const TEXT = [0.682, 0.792, 0.796] as const
/** The quiet text while night vision is on: --text-muted held at 78% of the text. */
const QUIET = [0.536, 0.625, 0.632] as const
/** The quiet text as the theme has it the rest of the time: half alpha over the pane. */
const HALF = [0.351, 0.411, 0.424] as const
const BG = [0.0196, 0.0314, 0.051] as const

describe('night vision', () => {
  it('keeps the sky black, so the stars have something to stand on', () => {
    const [r, g, b] = throughNightVision(BG, false)
    expect(r).toBeLessThan(0.05)
    expect(g + b).toBeLessThan(0.01)
  })

  it('leaves the text and the quiet text readable', () => {
    const bg = throughNightVision(BG, false)
    expect(contrast(throughNightVision(TEXT, false), bg)).toBeGreaterThan(4.5)
    expect(contrast(throughNightVision(QUIET, false), bg)).toBeGreaterThan(3)
  })

  it('is why the quiet text is held nearer the bright text: half alpha cannot be read', () => {
    // The pane's own tokens, straight through the filter, are what this guards against.
    const bg = throughNightVision(BG, false)
    expect(contrast(throughNightVision(HALF, false), bg)).toBeLessThan(2.5)
  })

  it('turns everything red, with only a trace of the other two', () => {
    const [r, g, b] = throughNightVision([1, 1, 1], false)
    expect(r).toBeCloseTo(1, 2)
    expect(g).toBeLessThan(0.1)
    expect(b).toBeLessThan(0.03)
  })

  it('sends a printed chart the other way: the paper goes black and the ink red', () => {
    const paper = throughNightVision([1, 1, 1], true)
    const ink = throughNightVision([0.1, 0.1, 0.1], true)
    expect(paper[0]).toBeLessThan(0.02)
    expect(ink[0]).toBeGreaterThan(0.9)
    expect(contrast(ink, paper)).toBeGreaterThan(4.5)
  })

  it('writes a matrix of five columns a row', () => {
    for (const matrix of [NV_MATRIX_DARK, NV_MATRIX_LIGHT]) {
      const numbers = matrix.trim().split(/\s+/).map(Number)
      expect(numbers).toHaveLength(20)
      expect(numbers.every((n) => Number.isFinite(n))).toBe(true)
      // The alpha row is left alone: the pane keeps its own transparency.
      expect(numbers.slice(15)).toEqual([0, 0, 0, 1, 0])
    }
  })
})
