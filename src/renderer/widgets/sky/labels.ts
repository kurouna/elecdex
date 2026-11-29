/**
 * Where the names go. Pure apart from measuring the text, which only a canvas can do.
 *
 * docs/sky.md section 5.3: the first name placed wins the room, the order is the Sun, the
 * Moon and the planets, then the named stars brightest first, then the deep-sky objects,
 * then the constellations. A name that will not fit is not drawn - a chart with names on top
 * of each other is worse than one with fewer names.
 */

export interface LabelRequest {
  text: string
  /** The thing being named, in CSS pixels. */
  x: number
  y: number
  /** How far the name is held off it. */
  away: number
  font: string
  colour: string
}

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

const overlap = (a: Box, b: Box): boolean =>
  a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0

/**
 * Keeps the room already taken, in a grid of buckets. Walking every box for every name is
 * quadratic in the number of names, and a dense field of stars has hundreds.
 */
export class LabelRoom {
  private readonly cell = 64
  private readonly taken = new Map<number, Box[]>()

  private readonly width: number
  private readonly height: number
  private readonly disc: { cx: number; cy: number; r: number } | null

  /**
   * `disc` is ALL SKY's horizon circle. Without it the canvas rectangle was the only edge,
   * so a name for a star near the rim was written outside the chart, on the surround and
   * over the compass letters - Altair hanging off the circle and CANIS MINOR across the E
   * (docs/sky.md section 17.23).
   */
  constructor(
    width: number,
    height: number,
    disc: { cx: number; cy: number; r: number } | null = null,
  ) {
    this.width = width
    this.height = height
    this.disc = disc
  }

  private keysOf(box: Box): number[] {
    const keys: number[] = []
    const columns = Math.ceil(this.width / this.cell) + 1
    for (let gx = Math.floor(box.x0 / this.cell); gx <= Math.floor(box.x1 / this.cell); gx++) {
      for (let gy = Math.floor(box.y0 / this.cell); gy <= Math.floor(box.y1 / this.cell); gy++) {
        keys.push(gy * columns + gx)
      }
    }
    return keys
  }

  private free(box: Box, avoid: readonly Box[]): boolean {
    // Off the edge is not free: a name cut in half reads as a different word.
    if (box.x0 < 2 || box.y0 < 2 || box.x1 > this.width - 2 || box.y1 > this.height - 2) {
      return false
    }
    // Inside the chart, not merely inside the canvas: the far corner of the box decides, so
    // no part of the name leaves the circle.
    if (this.disc !== null) {
      const { cx, cy, r } = this.disc
      const dx = Math.max(Math.abs(box.x0 - cx), Math.abs(box.x1 - cx))
      const dy = Math.max(Math.abs(box.y0 - cy), Math.abs(box.y1 - cy))
      if (Math.hypot(dx, dy) > r) return false
    }
    for (const other of avoid) {
      if (overlap(box, other)) return false
    }
    for (const key of this.keysOf(box)) {
      for (const other of this.taken.get(key) ?? []) {
        if (overlap(box, other)) return false
      }
    }
    return true
  }

  private hold(box: Box): void {
    // Clipped to the canvas first. The buckets are a grid over the canvas and a key is
    // `gy * columns + gx`, so a box off the left edge has a negative `gx` and lands on the
    // key of the rightmost column one row up - a compass letter outside a VIEW would then
    // block a name at the other edge (docs/sky.md section 17.23).
    const x0 = Math.max(0, box.x0)
    const y0 = Math.max(0, box.y0)
    const x1 = Math.min(this.width, box.x1)
    const y1 = Math.min(this.height, box.y1)
    if (x1 <= x0 || y1 <= y0) return
    for (const key of this.keysOf({ x0, y0, x1, y1 })) {
      const list = this.taken.get(key)
      if (list === undefined) this.taken.set(key, [box])
      else list.push(box)
    }
  }

  /**
   * Finds room for one name and takes it, or answers null. Right, then left, then above,
   * then below: with only the right tried, the three stars of Orion's belt and any close
   * pair of planets lose their names together, and four tries cost nothing.
   *
   * `avoid` is for THIS name alone - room that is not free for it and is free for every
   * other name. Held in the room instead, the ring round a chosen star took away all four
   * of that star's own tries and its name disappeared while it was chosen (section 17.23).
   */
  place(
    ctx: CanvasRenderingContext2D,
    request: LabelRequest,
    avoid: readonly Box[] = [],
  ): { x: number; y: number; align: CanvasTextAlign; baseline: CanvasTextBaseline } | null {
    ctx.font = request.font
    const width = ctx.measureText(request.text).width
    const metrics = ctx.measureText('Hxg')
    const height = (metrics.actualBoundingBoxAscent || 8) + (metrics.actualBoundingBoxDescent || 3)
    const { x, y, away } = request
    const tries: {
      box: Box
      at: { x: number; y: number; align: CanvasTextAlign; baseline: CanvasTextBaseline }
    }[] = [
      {
        box: { x0: x + away, y0: y - height / 2, x1: x + away + width, y1: y + height / 2 },
        at: { x: x + away, y, align: 'left', baseline: 'middle' },
      },
      {
        box: { x0: x - away - width, y0: y - height / 2, x1: x - away, y1: y + height / 2 },
        at: { x: x - away, y, align: 'right', baseline: 'middle' },
      },
      {
        box: { x0: x - width / 2, y0: y - away - height, x1: x + width / 2, y1: y - away },
        at: { x, y: y - away, align: 'center', baseline: 'bottom' },
      },
      {
        box: { x0: x - width / 2, y0: y + away, x1: x + width / 2, y1: y + away + height },
        at: { x, y: y + away, align: 'center', baseline: 'top' },
      },
    ]
    for (const { box, at } of tries) {
      if (!this.free(box, avoid)) continue
      this.hold(box)
      return at
    }
    return null
  }

  /** Keeps a piece of the canvas for something that is not a name (a badge, the credit). */
  reserve(box: Box): void {
    this.hold(box)
  }
}
