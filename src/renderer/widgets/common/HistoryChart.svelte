<script lang="ts">
import { type CanvasSize, observeCanvas } from '../../lib/canvas.ts'
import { appearance } from '../../stores/appearance.svelte.ts'
import type { ChartColors, HistoryDraw } from './chart-types.ts'

/**
 * A still chart over hours or weeks (docs/battery.md §6). StreamChart scrolls a
 * minute on the frame loop; over two weeks a pixel is a quarter of an hour and
 * nothing would move, so this one draws only when what it shows changes - the
 * `draw` it is given, its size, or the theme - and not at all while it has no
 * size (a tab behind another).
 */
interface Props {
  draw: HistoryDraw
  testid?: string
}

const { draw, testid = 'history-chart' }: Props = $props()

let canvas = $state<HTMLCanvasElement | null>(null)
let size = $state<CanvasSize>({ width: 0, height: 0, ratio: 1 })

$effect(() => {
  const el = canvas
  if (el === null) return
  return observeCanvas(el, (next) => {
    size = next
  })
})

function readColors(el: HTMLElement): ChartColors {
  const style = getComputedStyle(el)
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    accent: read('--accent', '#aacfd1'),
    strong: read('--accent-strong', '#cfe'),
    dim: read('--accent-dim', 'rgba(170,207,209,0.45)'),
    faint: read('--accent-faint', 'rgba(170,207,209,0.12)'),
    muted: read('--text-muted', 'rgba(170,207,209,0.55)'),
    danger: read('--danger', '#e55'),
    font: read('--font-mono', 'monospace'),
    fontPx: Number.parseFloat(style.fontSize) || 10,
  }
}

$effect(() => {
  void appearance.revision
  const el = canvas
  const { width, height, ratio } = size
  if (el === null || width === 0 || height === 0) return
  const ctx = el.getContext('2d')
  if (ctx === null) return
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  draw(ctx, { width, height }, readColors(el))
})
</script>

<canvas bind:this={canvas} data-testid={testid}></canvas>

<style>
canvas {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  font-family: var(--font-mono);
  font-size: var(--step--2);
}
</style>
