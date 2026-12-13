import type { ViewNode } from './model.js'

/**
 * The squarified treemap (Bruls, Huizing, van Wijk) and the nesting of a view into cells
 * (docs/diskmap.md §5.1, §6). Pure: the page draws what this lays out.
 */

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface Placed extends Box {
  /** The item's index in what was given. */
  index: number
}

/** The worst aspect ratio of a row of areas laid along a side of length `side`. */
function worst(areas: readonly number[], side: number): number {
  let sum = 0
  let max = 0
  let min = Number.POSITIVE_INFINITY
  for (const a of areas) {
    sum += a
    max = Math.max(max, a)
    min = Math.min(min, a)
  }
  const s2 = side * side
  return Math.max((s2 * max) / (sum * sum), (sum * sum) / (s2 * min))
}

/** How many of `values` from `from` go in the next row: as many as keep it nearest square. */
function rowLength(values: readonly number[], from: number, side: number): number {
  const row = [values[from] as number]
  let best = worst(row, side)
  let j = from + 1
  while (j < values.length) {
    row.push(values[j] as number)
    const ratio = worst(row, side)
    if (ratio > best) break
    best = ratio
    j += 1
  }
  return j - from
}

/** Cells for `values`, each with an area in proportion to its value; zeros get none. */
export function squarify(values: readonly number[], box: Box): Placed[] {
  const items = values
    .map((v, index) => ({ v, index }))
    .filter((it) => it.v > 0)
    .sort((a, b) => b.v - a.v)
  const total = items.reduce((s, it) => s + it.v, 0)
  const out: Placed[] = []
  if (total <= 0 || box.w <= 0 || box.h <= 0) return out
  const scale = (box.w * box.h) / total
  const areas = items.map((it) => it.v * scale)
  let { x, y, w, h } = box
  let i = 0
  while (i < items.length) {
    const side = Math.min(w, h)
    const n = rowLength(areas, i, side)
    const row = areas.slice(i, i + n)
    const thick = row.reduce((s, a) => s + a, 0) / side
    let offset = 0
    for (const [k, area] of row.entries()) {
      const length = area / thick
      const index = (items[i + k] as { index: number }).index
      out.push(
        w >= h
          ? { index, x, y: y + offset, w: thick, h: length }
          : { index, x: x + offset, y, w: length, h: thick },
      )
      offset += length
    }
    if (w >= h) {
      x += thick
      w -= thick
    } else {
      y += thick
      h -= thick
    }
    i += n
  }
  return out
}

export interface Cell extends Box {
  node: ViewNode
  /** Names from the view's folder; empty-named nodes (a rest, a small group) end in ''. */
  path: string[]
  depth: number
  /** A folder drawn with its inside: only its frame and header are its own. */
  opened: boolean
}

export interface LayoutOptions {
  size: 'disk' | 'apparent'
  /** The root font size in pixels: the header strip and the room to nest follow the type. */
  rem: number
  /** How deep folders are opened (§5.1: 7). */
  maxDepth?: number
  /** A cell smaller than this square is lumped into `+N small` (§5.1: 14 px). */
  minSide?: number
}

const sizeOf = (node: ViewNode, size: LayoutOptions['size']): number =>
  size === 'disk' ? node.disk : node.app

/** Below this, a folder's inside is not drawn (4rem x 2.6rem). */
const NEST_W = 4
const NEST_H = 2.6
/** The header strip of an opened folder. */
export const HEADER_REM = 1.15
const PAD = 2

/** A folder's kids to draw, largest first: those too small to see lumped into one. */
function cellItems(node: ViewNode, box: Box, opts: LayoutOptions, minArea: number): ViewNode[] {
  const kids = (node.kids ?? [])
    .filter((kid) => sizeOf(kid, opts.size) > 0)
    .sort((a, b) => sizeOf(b, opts.size) - sizeOf(a, opts.size))
  const total = kids.reduce((s, kid) => s + sizeOf(kid, opts.size), 0)
  const keep: ViewNode[] = []
  const small: ViewNode[] = []
  for (const kid of kids) {
    const tooSmall = (sizeOf(kid, opts.size) / total) * box.w * box.h < minArea
    ;(tooSmall && keep.length > 0 ? small : keep).push(kid)
  }
  if (small.length === 1) keep.push(small[0] as ViewNode)
  else if (small.length > 1) keep.push(lump(small))
  return keep
}

/** The cells of `root`'s inside, nested as deep as there is room, in drawing order. */
export function layoutMap(
  root: ViewNode,
  area: { w: number; h: number },
  opts: LayoutOptions,
): Cell[] {
  const maxDepth = opts.maxDepth ?? 7
  const minArea = (opts.minSide ?? 14) ** 2
  const head = HEADER_REM * opts.rem
  const out: Cell[] = []
  const opens = (kid: ViewNode, p: Box, depth: number): boolean =>
    kid.k === 'd' &&
    (kid.kids?.length ?? 0) > 0 &&
    depth + 1 < maxDepth &&
    p.w > NEST_W * opts.rem &&
    p.h > NEST_H * opts.rem
  const place = (node: ViewNode, path: string[], box: Box, depth: number): void => {
    const items = cellItems(node, box, opts, minArea)
    const placed = squarify(
      items.map((it) => sizeOf(it, opts.size)),
      box,
    )
    for (const p of placed) {
      const kid = items[p.index] as ViewNode
      const kidPath = [...path, kid.name]
      const open = opens(kid, p, depth)
      out.push({ node: kid, path: kidPath, x: p.x, y: p.y, w: p.w, h: p.h, depth, opened: open })
      if (open) {
        const inner = { x: p.x + PAD, y: p.y + head, w: p.w - 2 * PAD, h: p.h - head - PAD }
        place(kid, kidPath, inner, depth + 1)
      }
    }
  }
  place(root, [], { x: 0, y: 0, w: area.w, h: area.h }, 0)
  return out
}

function lump(nodes: readonly ViewNode[]): ViewNode {
  const group: ViewNode = {
    k: 's',
    name: '',
    disk: 0,
    app: 0,
    files: 0,
    dirs: 0,
    mtime: 0,
    type: null,
    grew: null,
    count: 0,
  }
  for (const n of nodes) {
    group.disk += n.disk
    group.app += n.app
    group.files += n.files
    group.dirs += n.dirs + (n.k === 'd' ? 1 : 0)
    group.mtime = Math.max(group.mtime, n.mtime)
    group.count = (group.count ?? 0) + (n.k === 's' ? (n.count ?? 1) : 1)
  }
  return group
}

/** The deepest cell under a point; cells come parents first, so the last hit wins. */
export function cellAt(cells: readonly Cell[], x: number, y: number): Cell | null {
  for (let i = cells.length - 1; i >= 0; i -= 1) {
    const c = cells[i] as Cell
    if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) return c
  }
  return null
}
