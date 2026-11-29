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
})
