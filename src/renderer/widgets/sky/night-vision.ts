/**
 * NIGHT VISION: the pane through a luminance-to-red filter, so a chart read in the field
 * does not undo an hour of dark adaptation (docs/sky.md section 5.8).
 *
 * Red carries about a fifth of what the eye reads as brightness, so throwing away the other
 * two channels throws away most of the contrast with it: pure red on black cannot pass 5.3:1
 * however bright it is made. What is left has to be spent well, which is why the numbers are
 * here rather than written into the filter by hand - a unit test reads them and holds the
 * text and the quiet text above what can be read (docs/sky.md section 17.26).
 *
 * The matrix mixes the luminance into red, with a trace of green and blue so the edges of
 * the type are not a hard single-channel line; on a light theme it INVERTS first, since a
 * printed chart taken through the plain matrix is a sheet of bright red, which is the one
 * thing night vision exists to avoid. A straight line then stretches what came out:
 *
 * - dark: a gain, which leaves black black - the sky must stay black or the stars have
 *   nothing to stand on - and clips the bright end, which is red anyway;
 * - light: a steeper gain with the paper subtracted, so the paper goes to black rather
 *   than to the dark red a plain gain leaves it at (the paper is not pure white).
 */

/** Rec. 709 luminance, the weights the matrix mixes red from. */
const LUMA = [0.213, 0.715, 0.072] as const
/** The trace of green and blue kept under the red, as it is AFTER the line below. */
const TRACE_G = 0.065
const TRACE_B = 0.014

const row = (scale: number, offset = 0): string =>
  `${LUMA.map((w) => (w * scale).toFixed(3)).join(' ')} 0 ${offset.toFixed(3)}`

/** Luminance into red: the matrix for a dark theme, and the inverting one for a light theme. */
export const NV_MATRIX_DARK = `${row(1)}  ${row(TRACE_G)}  ${row(TRACE_B)}  0 0 0 1 0`
export const NV_MATRIX_LIGHT = `${row(-1, 1)}  ${row(-TRACE_G, TRACE_G)}  ${row(-TRACE_B, TRACE_B)}  0 0 0 1 0`

/** The straight line after the matrix (feComponentTransfer, type="linear"). */
export const NV_SLOPE_DARK = 1.4
export const NV_SLOPE_LIGHT = 1.6
export const NV_INTERCEPT_LIGHT = -0.1

/** A colour as night vision leaves it, each channel 0..1: what the filter does, in numbers. */
export function throughNightVision(
  rgb: readonly [number, number, number],
  light: boolean,
): [number, number, number] {
  const [r, g, b] = rgb
  const luma = LUMA[0] * r + LUMA[1] * g + LUMA[2] * b
  const mixed = light ? 1 - luma : luma
  const slope = light ? NV_SLOPE_LIGHT : NV_SLOPE_DARK
  const intercept = light ? NV_INTERCEPT_LIGHT : 0
  const line = (value: number) => Math.min(1, Math.max(0, value * slope + intercept))
  return [line(mixed), line(mixed * TRACE_G), line(mixed * TRACE_B)]
}
