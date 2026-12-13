import { formatBytes } from '@shared/diskmap/format'
import type { Cell } from '@shared/diskmap/treemap'
import { accent, fillOf, type Palette, sizeOf } from './colors.ts'
import { type ColorMode, isCloud, nodeLabel, type SizeMode } from './view.ts'

/**
 * The map drawn on a plain 2D canvas (docs/diskmap.md §6): only when the view, the size, the
 * modes, the theme, the hover or the selection change - nothing moves, so no frame loop.
 */
export interface DrawInput {
  cells: readonly Cell[]
  width: number
  height: number
  ratio: number
  rem: number
  font: string
  palette: Palette
  mode: ColorMode
  size: SizeMode
  now: number
  hover: Cell | null
  selected: Cell | null
}

/** Cut to fit `width`, with an ellipsis; empty when not even a letter fits. */
function fitText(g: CanvasRenderingContext2D, text: string, width: number): string {
  if (g.measureText(text).width <= width) return text
  let s = text
  while (s.length > 1 && g.measureText(`${s}…`).width > width) s = s.slice(0, -1)
  return s.length > 1 ? `${s}…` : ''
}

function hatch(g: CanvasRenderingContext2D, c: Cell, p: Palette): void {
  g.save()
  g.beginPath()
  g.rect(c.x, c.y, c.w, c.h)
  g.clip()
  g.strokeStyle = accent(p, 0.14)
  g.beginPath()
  for (let i = -c.h; i < c.w; i += 6) {
    g.moveTo(c.x + i, c.y + c.h)
    g.lineTo(c.x + i + c.h, c.y)
  }
  g.stroke()
  g.restore()
}

/** Deeper than the view reaches: say how to see inside rather than leave it looking empty. */
function openHint(g: CanvasRenderingContext2D, c: Cell, d: DrawInput, fs: number): void {
  if (c.w <= 9 * d.rem || c.h <= 3 * d.rem) return
  g.fillStyle = accent(d.palette, 0.45)
  g.textAlign = 'center'
  g.fillText(fitText(g, 'DOUBLE-CLICK TO OPEN', c.w - 8), c.x + c.w / 2, c.y + c.h / 2 - fs / 2)
  g.textAlign = 'left'
}

function nameColor(c: Cell, p: Palette): string {
  if (c.node.pending) return accent(p, 0.35)
  return c.node.k === 'd' ? accent(p, 0.95, p.light ? -8 : 8) : accent(p, 0.85)
}

function label(g: CanvasRenderingContext2D, c: Cell, d: DrawInput, fs: number): void {
  const { rem, palette: p } = d
  if (c.w <= 3.2 * rem || c.h <= 1.1 * rem) return
  const folder = c.node.k === 'd'
  const size = formatBytes(sizeOf(c.node, d.size))
  const tall = c.h > 2.2 * rem
  const name = nodeLabel(c.node)
  // A folder wide enough has its size on the right: the name is cut short of it, never over it.
  const sized = folder && c.w > 9 * rem
  const room = sized ? c.w - 8 - g.measureText(size).width - 6 : c.w - 8
  g.fillStyle = nameColor(c, p)
  g.fillText(fitText(g, folder || tall ? name : `${name}  ${size}`, room), c.x + 4, c.y + 3)
  g.fillStyle = accent(p, 0.6)
  if (!folder && tall) g.fillText(fitText(g, size, c.w - 8), c.x + 4, c.y + 3 + fs * 1.3)
  if (sized) {
    g.textAlign = 'right'
    g.fillText(size, c.x + c.w - 4, c.y + 3)
    g.textAlign = 'left'
  }
  if (folder && !c.opened && c.node.more === true) openHint(g, c, d, fs)
}

function cell(g: CanvasRenderingContext2D, c: Cell, d: DrawInput, fs: number): void {
  const p = d.palette
  g.fillStyle = fillOf(p, {
    node: c.node,
    depth: c.depth,
    opened: c.opened,
    mode: d.mode,
    size: d.size,
    now: d.now,
  })
  g.fillRect(c.x + 0.5, c.y + 0.5, c.w - 1, c.h - 1)
  g.strokeStyle =
    c.node.k === 'd' ? accent(p, Math.max(0.2, 0.55 - c.depth * 0.1)) : accent(p, 0.25)
  g.lineWidth = 1
  if (c.node.pending) g.setLineDash([2, 3])
  g.strokeRect(c.x + 0.5, c.y + 0.5, c.w - 1, c.h - 1)
  g.setLineDash([])
  if (isCloud(c.node)) hatch(g, c, p)
  label(g, c, d, fs)
}

/** The selection's HUD corners (the launcher's and the file browser's word for chosen). */
function corners(g: CanvasRenderingContext2D, c: Cell): void {
  const k = Math.min(10, c.w / 3, c.h / 3)
  const x0 = c.x + 1
  const y0 = c.y + 1
  const x1 = c.x + c.w - 1
  const y1 = c.y + c.h - 1
  g.lineWidth = 2
  g.beginPath()
  for (const [px, py, dx, dy] of [
    [x0, y0, 1, 1],
    [x1, y0, -1, 1],
    [x0, y1, 1, -1],
    [x1, y1, -1, -1],
  ] as const) {
    g.moveTo(px + dx * k, py)
    g.lineTo(px, py)
    g.lineTo(px, py + dy * k)
  }
  g.stroke()
}

export function drawMap(g: CanvasRenderingContext2D, d: DrawInput, strong: string): void {
  g.setTransform(d.ratio, 0, 0, d.ratio, 0, 0)
  g.clearRect(0, 0, d.width, d.height)
  // Names and sizes are read: the reading size, --step--1 (0.75rem), never under it.
  const fs = d.rem * 0.75
  g.font = `${fs}px ${d.font}`
  g.textBaseline = 'top'
  g.textAlign = 'left'
  for (const c of d.cells) cell(g, c, d, fs)
  g.strokeStyle = strong
  if (d.hover !== null && d.hover !== d.selected) {
    g.lineWidth = 1
    g.strokeRect(d.hover.x + 1, d.hover.y + 1, d.hover.w - 2, d.hover.h - 2)
  }
  if (d.selected !== null) corners(g, d.selected)
}
