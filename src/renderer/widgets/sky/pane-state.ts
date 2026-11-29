/**
 * Reading the pane's own saved choices back.
 *
 * `layout.json` comes off the disk, may have been written by another version or edited by
 * hand, and is the one input to this pane that is not the catalogue. A number out of range
 * is held to the range; a number that is not one at all is refused outright - `typeof NaN`
 * is `'number'` and `Math.max(lo, NaN)` is `NaN`, so a clamp alone let NaN through to the
 * field of view, where `frameOf().scale` became NaN, every `project` answered `{NaN, NaN}`,
 * and the pane drew an empty chart with nothing to say about it (docs/sky.md section 17.23).
 */

/** A number from pane state, held inside a range, or the fallback. */
export function numberIn(value: unknown, lo: number, hi: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(hi, Math.max(lo, value))
}

/** A moment from pane state, or null: `new Date(NaN)` reaches the ephemeris. */
export function momentIn(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
