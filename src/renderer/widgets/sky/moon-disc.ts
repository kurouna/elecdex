/**
 * The Moon's phase, drawn once and used everywhere: on the chart, and later in the side
 * panel and the detail card. One function, so the three never disagree about which side is
 * lit.
 *
 * The lit part is bounded by a half-ellipse: the terminator is a circle seen edge-on, and
 * its width across the disc is how much of the disc is lit. The disc is drawn with the lit
 * side towards +x and then turned by `tilt`, which is the screen angle towards the Sun - so
 * there is no waxing or waning to get wrong, and the southern hemisphere's upside-down
 * crescent comes out of the same arithmetic as the northern one.
 */

export interface MoonDisc {
  x: number
  y: number
  /** Radius in CSS pixels. */
  r: number
  /** The lit fraction of the disc, 0 (new) to 1 (full). */
  lit: number
  /** Radians, clockwise on the screen: the direction of the Sun from the Moon. */
  tilt: number
  bright: string
  dark: string
}

/** Draws the Moon as it stands: the right fraction lit, on the side the Sun is. */
export function drawMoonDisc(ctx: CanvasRenderingContext2D, disc: MoonDisc): void {
  const { x, y, r, lit, tilt, bright, dark } = disc
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(tilt)

  // The whole disc first: the unlit part is not nothing - on a dark chart it is the earth-lit
  // disc, on a printed one the outline of a circle.
  ctx.fillStyle = dark
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()

  const f = Math.min(1, Math.max(0, lit))
  if (f > 0.004) {
    // How far the terminator stands from the middle: out towards the lit limb for a
    // crescent, back past the middle for a gibbous Moon.
    const k = (2 * f - 1) * r
    ctx.fillStyle = bright
    ctx.beginPath()
    // Down the lit limb, from the top of the disc to the bottom.
    ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false)
    // And back up the terminator: round the far side when gibbous, round the near side when
    // a crescent.
    if (k >= 0) ctx.ellipse(0, 0, k, r, 0, Math.PI / 2, (3 * Math.PI) / 2, false)
    else ctx.ellipse(0, 0, -k, r, 0, Math.PI / 2, -Math.PI / 2, true)
    ctx.closePath()
    ctx.fill()
  }

  ctx.globalAlpha = 0.45
  ctx.strokeStyle = bright
  ctx.lineWidth = Math.max(0.5, r * 0.08)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}
