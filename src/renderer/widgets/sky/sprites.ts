import { starRgb } from './colour.js'
import type { Palette } from './palette.js'

/**
 * Stars are stamped from sprites, not drawn one at a time.
 *
 * A bright star is a disc with a halo, and a halo is a radial gradient: making nine thousand
 * of those a frame is what a 16 ms budget cannot afford (docs/sky.md section 5.1). The
 * sprites are cut by colour and by size, drawn once onto small offscreen canvases, and
 * stamped. They are thrown away when the theme changes - and, on a light theme, when the sky
 * behind them changes enough to see, since there the bright stars carry a ring in the sky's
 * own colour.
 */

/** Colour indexes are rounded to this before a sprite is made: 2.5 hundredths of a magnitude. */
const BV_STEP = 20
/** Radii are rounded to a quarter of a pixel. */
const RADIUS_STEP = 4

export class StarSprites {
  /**
   * Keyed by colour and then by size, both whole numbers: a single string key would be a
   * string built for every one of the nine thousand stars of a frame, which is the kind of
   * allocation the sprites are here to avoid.
   */
  private readonly cache = new Map<number, Map<number, HTMLCanvasElement>>()
  private era = ''

  /**
   * Throws the sprites away when they would be drawn wrong: another theme, another pixel
   * ratio, or - on a light theme, where a bright star carries a ring in the paper's own
   * colour - another shade of sky. The shade is the whole percent `skyPaint` rounds to, so a
   * time lapse re-cuts the sprites a few times instead of on every frame.
   */
  keep(palette: Palette, shade: number, ratio: number): void {
    const era = `${palette.light ? `L${shade}` : 'D'}|${palette.hue}|${palette.coloured}|${ratio}`
    if (era === this.era) return
    this.era = era
    this.cache.clear()
  }

  /** The sprite for a star, its centre at the middle of the canvas. */
  get(
    palette: Palette,
    skyFill: string,
    bv: number,
    radius: number,
    ratio: number,
  ): HTMLCanvasElement {
    const bvKey = Math.round(bv * BV_STEP)
    const rKey = Math.round(radius * RADIUS_STEP)
    let byRadius = this.cache.get(bvKey)
    if (byRadius === undefined) {
      byRadius = new Map()
      this.cache.set(bvKey, byRadius)
    }
    const found = byRadius.get(rKey)
    if (found !== undefined) return found
    const made = draw(palette, skyFill, bvKey / BV_STEP, rKey / RADIUS_STEP, ratio)
    byRadius.set(rKey, made)
    return made
  }

  /** How many sprites are cut: a test watches that the cache does not run away. */
  get size(): number {
    let n = 0
    for (const byRadius of this.cache.values()) n += byRadius.size
    return n
  }
}

/** Half the width of a sprite in CSS pixels, for a star of that radius. */
export const spriteReach = (radius: number): number => Math.ceil(radius * 3.2 + 3)

function draw(
  palette: Palette,
  skyFill: string,
  bv: number,
  radius: number,
  ratio: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(spriteReach(radius) * 2 * ratio))
  canvas.height = canvas.width
  const ctx = canvas.getContext('2d')
  if (ctx === null) return canvas
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  // The middle of the backing store, which the rounding above may have moved off the reach
  // the radius asked for; the drawing stamps the sprite by its own size, so the two agree.
  const reach = canvas.width / ratio / 2
  const [r, g, b] = starRgb(bv)

  if (palette.light) {
    // A printed chart: a solid dot, and for the brighter stars a ring of the paper's own
    // colour around it, so two stars close together stay two stars.
    if (radius > 1.6) {
      ctx.fillStyle = skyFill
      ctx.beginPath()
      ctx.arc(reach, reach, radius + 1.1, 0, Math.PI * 2)
      ctx.fill()
    }
    const f = 0.22
    ctx.fillStyle = `rgb(${Math.round(r * f)},${Math.round(g * f * 0.95)},${Math.round(b * f * 0.9)})`
    ctx.beginPath()
    ctx.arc(reach, reach, radius, 0, Math.PI * 2)
    ctx.fill()
    return canvas
  }

  // On a dark sky a star is a disc with the light that spills round it, which is what makes
  // the bright ones read as bright rather than merely large.
  if (radius > 1) {
    const halo = ctx.createRadialGradient(reach, reach, radius * 0.6, reach, reach, radius * 3)
    halo.addColorStop(0, `rgba(${r},${g},${b},0.35)`)
    halo.addColorStop(0.45, `rgba(${r},${g},${b},0.1)`)
    halo.addColorStop(1, 'transparent')
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(reach, reach, radius * 3, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = `rgb(${r},${g},${b})`
  ctx.beginPath()
  ctx.arc(reach, reach, radius, 0, Math.PI * 2)
  ctx.fill()
  // The spikes of a first-magnitude star, which no photograph of the sky is without.
  if (radius > 2.6) {
    const arm = radius * 3.1
    ctx.strokeStyle = `rgba(${r},${g},${b},0.33)`
    ctx.lineWidth = Math.max(0.6, radius * 0.22)
    ctx.beginPath()
    ctx.moveTo(reach - arm, reach)
    ctx.lineTo(reach + arm, reach)
    ctx.moveTo(reach, reach - arm)
    ctx.lineTo(reach, reach + arm)
    ctx.stroke()
  }
  return canvas
}
