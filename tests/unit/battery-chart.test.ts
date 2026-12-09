import { describe, expect, it } from 'vitest'
import { drawTrend } from '../../src/renderer/widgets/battery/chart-draw'
import type { ChartColors } from '../../src/renderer/widgets/common/chart-types'

/**
 * The BATTERY pane's trend lines drawn into a context that only records what is written where
 * (found in the sixth review: the label placement was tested, its drawing never).
 */
function recorder() {
  const texts: { text: string; y: number; baseline: string; align: string }[] = []
  const ctx = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    measureText: (t: string) => ({ width: t.length * 6 }),
    setLineDash: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
    fillText(text: string, _x: number, y: number) {
      texts.push({ text, y, baseline: this.textBaseline, align: this.textAlign })
    },
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts }
}

const colors: ChartColors = {
  accent: '#fff',
  strong: '#fff',
  dim: '#888',
  faint: '#444',
  muted: '#888',
  danger: '#f00',
  font: 'mono',
  fontPx: 10,
}
const box = { width: 200, height: 41.6 }
const DAY = 86_400_000
const line = (values: number[]) => values.map((v, i) => ({ at: i * 30 * DAY, v }))
const pct = (v: number) => `${Math.round(v)}%`

describe('drawTrend', () => {
  it('keeps a flat wear line’s highest and lowest a line apart under the design', () => {
    const { ctx, texts } = recorder()
    drawTrend(ctx, box, colors, {
      points: line([88, 87, 86]),
      format: pct,
      reference: { v: 100, label: 'DESIGN' },
      startLabel: 'JUN',
    })
    const hi = texts.find((t) => t.text === '88%')
    const lo = texts.find((t) => t.text === '86%')
    expect(hi && lo && lo.y - hi.y).toBeGreaterThanOrEqual(colors.fontPx)
  })

  it('writes a line that does not move once', () => {
    const { ctx, texts } = recorder()
    drawTrend(ctx, box, colors, {
      points: line([100, 100, 100]),
      format: pct,
      reference: { v: 100, label: 'DESIGN' },
      startLabel: 'JUN',
    })
    expect(texts.filter((t) => t.text === '100%')).toHaveLength(1)
  })

  it('writes DESIGN over its line where under it would meet NOW', () => {
    const { ctx, texts } = recorder()
    drawTrend(ctx, box, colors, {
      points: line([105, 104, 103]),
      format: pct,
      reference: { v: 100, label: 'DESIGN' },
      startLabel: 'JUN',
    })
    const design = texts.find((t) => t.text === 'DESIGN')
    expect(design?.baseline).toBe('bottom')
    expect(design?.y ?? 99).toBeLessThanOrEqual(box.height - 1 - colors.fontPx)
  })
})
