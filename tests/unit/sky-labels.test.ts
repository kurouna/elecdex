import { describe, expect, it } from 'vitest'
import { LabelRoom } from '../../src/renderer/widgets/sky/labels.js'

/**
 * Where the names go. The room is the only thing between a chart with names and a chart
 * with a smear, so it is tested without a canvas: the context is a stand-in that measures
 * six pixels a character, which is all `place` asks of it.
 */

const ctx = {
  font: '',
  measureText: (text: string) => ({
    width: text.length * 6,
    actualBoundingBoxAscent: 8,
    actualBoundingBoxDescent: 3,
  }),
} as unknown as CanvasRenderingContext2D

const ask = (room: LabelRoom, text: string, x: number, y: number, away = 5) =>
  room.place(ctx, { text, x, y, away, font: '12px test', colour: '#fff' })

/** The four corners of a placed name, built the way `place` builds its box. */
function corners(
  at: { x: number; y: number; align: CanvasTextAlign; baseline: CanvasTextBaseline },
  text: string,
): [number, number][] {
  const width = text.length * 6
  const left = at.align === 'left' ? 0 : at.align === 'right' ? -width : -width / 2
  const top = at.baseline === 'middle' ? -5.5 : at.baseline === 'bottom' ? -11 : 0
  const x0 = at.x + left
  const y0 = at.y + top
  return [
    [x0, y0],
    [x0 + width, y0],
    [x0, y0 + 11],
    [x0 + width, y0 + 11],
  ]
}

describe('the room for a name', () => {
  it('puts the first name to the right of its star', () => {
    const room = new LabelRoom(400, 300)
    const at = ask(room, 'Sirius', 100, 100)
    expect(at).not.toBeNull()
    expect(at?.align).toBe('left')
    expect(at?.x).toBe(105)
    expect(at?.y).toBe(100)
  })

  it('goes left, then above, then below when the right is taken', () => {
    const room = new LabelRoom(400, 300)
    // Held off far enough that the four boxes do not touch each other (a name held 5 px
    // from an 11 px line overlaps the one beside it, and is rightly refused).
    const away = 12
    expect(ask(room, 'aaaaaaaa', 200, 150, away)?.align).toBe('left')
    // The same place again: the right is held, so the next name goes to the left of it.
    expect(ask(room, 'bbbbbbbb', 200, 150, away)?.align).toBe('right')
    expect(ask(room, 'cccccccc', 200, 150, away)?.baseline).toBe('bottom')
    expect(ask(room, 'dddddddd', 200, 150, away)?.baseline).toBe('top')
    // All four tried and all four taken: the name is not drawn at all, which is the rule.
    expect(ask(room, 'eeeeeeee', 200, 150, away)).toBeNull()
  })

  it('refuses a name that would be cut by the edge', () => {
    const room = new LabelRoom(100, 100)
    // A long name near the right edge fits neither right nor left, and the canvas is too
    // short for it above or below.
    expect(ask(room, 'a very long name indeed', 95, 50)).toBeNull()
    expect(ask(room, 'ok', 50, 50)).not.toBeNull()
  })

  it('keeps off a piece of the canvas that was reserved', () => {
    const room = new LabelRoom(400, 300)
    // What the credit does: the sources' line is drawn first and its box held, so no name
    // can be laid over the attribution the catalogue's licence asks for.
    room.reserve({ x0: 0, y0: 280, x1: 260, y1: 300 })
    // Inside the reserved box there is nowhere to the right, to the left or below; above is
    // the only way out, and a name that cannot get there is not drawn.
    const at = ask(room, 'name', 100, 290)
    expect(at === null || at.baseline === 'bottom').toBe(true)
    // Well clear of it, the usual first choice is free again.
    expect(ask(room, 'name', 300, 100)?.align).toBe('left')
  })

  it('lets two names stand when they are far apart', () => {
    const room = new LabelRoom(400, 300)
    expect(ask(room, 'Vega', 50, 50)).not.toBeNull()
    expect(ask(room, 'Altair', 300, 250)).not.toBeNull()
  })

  it('keeps one name off a piece of room without taking it from every other name', () => {
    // The ring round what is chosen. Held in the room it took all four of the chosen
    // star's own tries - the star kept the ring and lost its name for as long as the
    // pointer rested on it (docs/sky.md section 17.23). Given to one name, it moves that
    // name and nothing else.
    const room = new LabelRoom(400, 300)
    const ring = { x0: 100 - 14, y0: 100 - 14, x1: 100 + 14, y1: 100 + 14 }
    // A date beside the chosen thing: right, left, above and below all meet the ring, so it
    // is not drawn there - and the room is still free, so the star's own name takes it.
    expect(
      room.place(ctx, { text: '12-14', x: 100, y: 100, away: 6, font: 'f', colour: '#fff' }, [
        ring,
      ]),
    ).toBeNull()
    expect(ask(room, 'Vega', 100, 100, 8)?.align).toBe('left')
    // And a name that is not the one the room is being kept from is placed as usual.
    expect(ask(room, 'Deneb', 300, 200)?.align).toBe('left')
  })

  it('holds a reserved box that hangs off the canvas without blocking the far edge', () => {
    // The buckets are a grid and the key is `gy * columns + gx`, so a negative `gx` lands on
    // the rightmost column of the row above. The compass letters of a VIEW are the first
    // boxes that can be off the canvas (section 17.23).
    const room = new LabelRoom(400, 300)
    room.reserve({ x0: -90, y0: 100, x1: -60, y1: 112 })
    expect(ask(room, 'Altair', 300, 100)?.align).toBe('left')
    expect(ask(room, 'Vega', 50, 100)?.align).toBe('left')
  })

  it('keeps a name inside ALL SKY, where the chart is a circle and not the canvas', () => {
    // The canvas rectangle was the only edge, so a star near the rim had its name written
    // on the surround outside the horizon circle - Altair hanging off the edge of the
    // chart, and CANIS MINOR across the E (docs/sky.md section 17.23).
    // A canvas wider than the chart, which is what ALL SKY is: there is room outside the
    // circle, and nothing but this stopped a name being written there.
    const disc = { cx: 250, cy: 250, r: 180 }
    const inside = new LabelRoom(500, 500, disc)
    const plain = new LabelRoom(500, 500)
    // A star at the western rim: the first try, to its right, leaves the circle, so with
    // the chart's own edge known the name is turned inwards.
    expect(ask(plain, 'Altair', 430, 250)?.align).toBe('left')
    expect(ask(inside, 'Altair', 430, 250)?.align).toBe('right')
    // At the top of the circle, where right, left and above are all outside it, the name
    // goes below - inwards again.
    expect(ask(plain, 'Vega', 250, 70)?.align).toBe('left')
    const high = ask(inside, 'Vega', 250, 70)
    expect(high?.align).toBe('center')
    expect(high?.baseline).toBe('top')
    // Well inside, both rooms place it the usual way.
    expect(ask(inside, 'Deneb', 250, 200)?.align).toBe('left')
    // And wherever it is placed, the whole of it is within the circle.
    for (const [x, y] of [
      [430, 250],
      [250, 70],
      [80, 110],
      [390, 380],
      [250, 250],
    ] as const) {
      const at = ask(new LabelRoom(500, 500, disc), 'Rigel', x, y)
      if (at === null) continue
      for (const [cx, cy] of corners(at, 'Rigel')) {
        expect(Math.hypot(cx - disc.cx, cy - disc.cy), `${x},${y}`).toBeLessThanOrEqual(disc.r)
      }
    }
  })
})
