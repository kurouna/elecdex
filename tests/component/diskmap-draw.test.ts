import type { ViewNode } from '@shared/diskmap/model'
import type { Cell } from '@shared/diskmap/treemap'
import { describe, expect, it } from 'vitest'
import { drawMap } from '../../src/renderer/widgets/diskmap/draw'

/**
 * The map's words on the canvas (docs/diskmap.md §5.4), against a context that records what is
 * written where: every letter is 6 px wide.
 */

const CHAR = 6
interface Written {
  text: string
  left: number
  right: number
  y: number
}

function recorder() {
  const written: Written[] = []
  const g = {
    textAlign: 'left' as CanvasTextAlign,
    measureText: (text: string) => ({ width: text.length * CHAR }),
    fillText(text: string, x: number, y: number) {
      const width = text.length * CHAR
      if (this.textAlign === 'right') written.push({ text, left: x - width, right: x, y })
      else if (this.textAlign === 'center')
        written.push({ text, left: x - width / 2, right: x + width / 2, y })
      else written.push({ text, left: x, right: x + width, y })
    },
  }
  const noop = () => undefined
  for (const name of [
    'setTransform',
    'clearRect',
    'fillRect',
    'strokeRect',
    'setLineDash',
    'save',
    'restore',
    'beginPath',
    'rect',
    'clip',
    'moveTo',
    'lineTo',
    'stroke',
  ])
    (g as unknown as Record<string, unknown>)[name] = noop
  return { g: g as unknown as CanvasRenderingContext2D, written }
}

const folder = (name: string, disk: number): ViewNode => ({
  k: 'd',
  name,
  disk,
  app: disk,
  files: 1,
  dirs: 0,
  mtime: 0,
  type: null,
  grew: null,
  kids: [],
})

const draw = (cell: Cell) => {
  const { g, written } = recorder()
  drawMap(
    g,
    {
      cells: [cell],
      width: 800,
      height: 600,
      ratio: 1,
      rem: 16,
      font: 'mono',
      palette: { h: 183, s: 22, l: 74, warn: 45, light: false, mono: false },
      mode: 'type',
      size: 'disk',
      now: 0,
      hover: null,
      selected: null,
    },
    '#fff',
  )
  return written
}

describe('drawMap', () => {
  it('cuts a long folder name short of its size on the right, never over it', () => {
    const name = 'a-folder-with-a-very-long-name-indeed'
    const cell: Cell = {
      x: 0,
      y: 0,
      w: 200,
      h: 80,
      node: folder(name, 38.2e9),
      path: [name],
      depth: 0,
      opened: true,
    }
    const written = draw(cell)
    const size = written.find((w) => w.text === '38.2 GB')
    const label = written.find((w) => w.text.startsWith('a-folder'))
    expect(size).toBeDefined()
    expect(label?.text.endsWith('…')).toBe(true)
    expect((label as Written).right).toBeLessThanOrEqual((size as Written).left - 4)
  })

  it('writes a short folder name whole beside its size', () => {
    const cell: Cell = {
      x: 0,
      y: 0,
      w: 200,
      h: 80,
      node: folder('Users', 76e9),
      path: ['Users'],
      depth: 0,
      opened: true,
    }
    const texts = draw(cell).map((w) => w.text)
    expect(texts).toContain('Users')
    expect(texts).toContain('76.0 GB')
  })
})
