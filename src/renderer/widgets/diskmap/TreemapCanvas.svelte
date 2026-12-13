<script lang="ts">
import { ageText, counted, formatBytes, signedBytes } from '@shared/diskmap/format'
import type { ViewNode } from '@shared/diskmap/model'
import { type Cell, cellAt, layoutMap } from '@shared/diskmap/treemap'
import { onDestroy } from 'svelte'
import { type CanvasSize, observeCanvas } from '../../lib/canvas.ts'
import { HoverRest } from '../../lib/hover-card.ts'
import { appearance } from '../../stores/appearance.svelte.ts'
import HoverCard from '../common/HoverCard.svelte'
import { paletteFrom, sizeOf } from './colors.ts'
import { drawMap } from './draw.ts'
import { type ColorMode, isCloud, nodeLabel, type SizeMode } from './view.ts'

/**
 * The treemap (docs/diskmap.md §5.1, §6): squarified cells on one 2D canvas, drawn again only
 * when what it shows changes. A click selects, a double click or Enter goes in, a right click or
 * Backspace goes up.
 */
interface Props {
  node: ViewNode
  mode: ColorMode
  size: SizeMode
  now: number
  /** The selected node's names from the folder shown; null when nothing is. */
  selected: string[] | null
  onselect: (path: string[] | null) => void
  onopen: (path: string[]) => void
  onup: () => void
}

const { node, mode, size, now, selected, onselect, onopen, onup }: Props = $props()

let canvas = $state<HTMLCanvasElement | null>(null)
let area = $state.raw<CanvasSize | null>(null)
let rem = $state(16)
let hover = $state.raw<Cell | null>(null)
let tip = $state.raw<{ cell: Cell; x: number; y: number } | null>(null)

const rest = new HoverRest<Cell>(() => {
  tip = null
})
onDestroy(() => rest.dispose())

$effect(() => {
  if (canvas === null) return
  return observeCanvas(canvas, (next) => {
    // The rem is read with each size: the type size setting changes both (battery's way).
    rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    area = next
  })
})

const keyOf = (path: readonly string[]): string => path.join('\u0000')

const cells = $derived(
  area === null || area.width === 0
    ? []
    : layoutMap(node, { w: area.width, h: area.height }, { size, rem }),
)
const byPath = $derived(new Map(cells.map((c) => [keyOf(c.path), c])))
const selectedCell = $derived(selected === null ? null : (byPath.get(keyOf(selected)) ?? null))

// Hover and selection redraw; they never ask main for the tree again.
$effect(() => {
  void appearance.revision
  if (canvas === null || area === null) return
  const g = canvas.getContext('2d')
  if (g === null) return
  const style = getComputedStyle(canvas)
  const read = (name: string) => style.getPropertyValue(name)
  drawMap(
    g,
    {
      cells,
      width: area.width,
      height: area.height,
      ratio: area.ratio,
      rem,
      font: read('--font-mono') || 'monospace',
      palette: paletteFrom(read, document.documentElement.dataset.mode === 'light'),
      mode,
      size,
      now,
      hover,
      selected: selectedCell,
    },
    read('--accent-strong') || '#fff',
  )
})

function cellOf(event: MouseEvent): Cell | null {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  return cellAt(cells, event.clientX - box.left, event.clientY - box.top)
}

function onmove(event: PointerEvent): void {
  const c = cellOf(event)
  if (c !== hover) hover = c
  if (c === null) {
    rest.leave()
    return
  }
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const at = { cell: c, x: event.clientX - box.left, y: event.clientY - box.top }
  rest.enter(c, () => {
    tip = at
  })
  if (tip !== null && tip.cell === c) tip = at
}

function onleave(): void {
  hover = null
  rest.leave()
}

function onclick(event: MouseEvent): void {
  const c = cellOf(event)
  onselect(c === null || c.node.k === 'r' || c.node.k === 's' ? null : c.path)
}

function ondblclick(event: MouseEvent): void {
  const c = cellOf(event)
  if (c?.node.k === 'd') onopen(c.path)
}

function oncontextmenu(event: MouseEvent): void {
  event.preventDefault()
  onup()
}

function onkeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && selectedCell?.node.k === 'd') {
    event.preventDefault()
    onopen(selectedCell.path)
  } else if (event.key === 'Backspace') {
    event.preventDefault()
    onup()
  }
}

function parentSize(c: Cell): number {
  const parent = c.path.length > 1 ? byPath.get(keyOf(c.path.slice(0, -1)))?.node : node
  return sizeOf(parent ?? node, size)
}

function tipLines(c: Cell): string[] {
  const n = c.node
  const share = (sizeOf(n, size) / Math.max(1, parentSize(c))) * 100
  const lines = [`${formatBytes(sizeOf(n, size))} · ${share.toFixed(1)}% OF ITS FOLDER`]
  if (n.k !== 'f') lines.push(`${counted(n.files, 'FILE')} · ${counted(n.dirs, 'FOLDER')}`)
  else if (n.type !== null) lines.push(n.type.toUpperCase())
  if (n.mtime > 0) lines.push(`CHANGED ${ageText(now, n.mtime)}`)
  if (n.grew !== null && n.grew !== 0) lines.push(`GREW ${signedBytes(n.grew)}`)
  if (n.pending) lines.push('NOT SCANNED YET · THE LAST SCAN’S SIZE')
  if (n.locked) lines.push('ACCESS DENIED')
  if (n.links === 'within') lines.push('HARD LINKS COUNTED WITHIN THIS FOLDER')
  if (isCloud(n)) lines.push(`ONLINE-ONLY · ${formatBytes(n.app)} APPARENT`)
  return lines
}
</script>

<div class="map" data-testid="diskmap-map" data-cells={cells.length}>
  <canvas
    bind:this={canvas}
    tabindex="0"
    aria-label="Disk map: click to select, double-click or Enter to open, right-click or Backspace to go up"
    onpointermove={onmove}
    onpointerleave={onleave}
    {onclick}
    {ondblclick}
    {oncontextmenu}
    {onkeydown}
  ></canvas>
  {#if tip !== null && area !== null}
    <HoverCard
      anchor={{ x: tip.x + 14, top: tip.y, bottom: tip.y + 18 }}
      bounds={{ width: area.width, height: area.height }}
      power={false}
      testid="diskmap-tip"
    >
      <p class="tip-title">{nodeLabel(tip.cell.node)}</p>
      {#each tipLines(tip.cell) as line (line)}<p class="tip-line">{line}</p>{/each}
    </HoverCard>
  {/if}
</div>

<style>
.map {
  position: relative;
  min-height: 0;
  height: 100%;
}
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  cursor: pointer;
}
canvas:focus-visible {
  outline: 1px solid var(--accent-strong);
  outline-offset: -1px;
}
.tip-title {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--step--1);
  color: var(--accent-strong);
}
.tip-line {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--step--1);
  color: var(--text-muted);
}
</style>
