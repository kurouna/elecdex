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

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/**
 * Keeps the room already taken, in a grid of buckets. Walking every box for every name is
 * quadratic in the number of names, and a dense field of stars has hundreds.
 */
export class LabelRoom {
  private readonly cell = 64
  private readonly taken = new Map<number, Box[]>()

  private readonly width: number
  private readonly height: number

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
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

  private free(box: Box): boolean {
    // Off the edge is not free: a name cut in half reads as a different word.
    if (box.x0 < 2 || box.y0 < 2 || box.x1 > this.width - 2 || box.y1 > this.height - 2) {
      return false
    }
    for (const key of this.keysOf(box)) {
      for (const other of this.taken.get(key) ?? []) {
        if (box.x0 < other.x1 && box.x1 > other.x0 && box.y0 < other.y1 && box.y1 > other.y0) {
          return false
        }
      }
    }
    return true
  }

  private hold(box: Box): void {
    for (const key of this.keysOf(box)) {
      const list = this.taken.get(key)
      if (list === undefined) this.taken.set(key, [box])
      else list.push(box)
    }
  }

  /**
   * Finds room for one name and takes it, or answers null. Right, then left, then above,
   * then below: with only the right tried, the three stars of Orion's belt and any close
   * pair of planets lose their names together, and four tries cost nothing.
   */
  place(
    ctx: CanvasRenderingContext2D,
    request: LabelRequest,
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
      if (!this.free(box)) continue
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
