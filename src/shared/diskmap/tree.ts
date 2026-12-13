import { hintsIn } from './hints.js'
import {
  type DirNode,
  type FileNode,
  type FileRow,
  type RestNode,
  type TreeNode,
  type TypeTotals,
  VIEW_SMALL_SHARE,
  type ViewBody,
  type ViewNode,
  weight,
} from './model.js'

/**
 * The tree's own operations (docs/diskmap.md §3.4, §3.5), pure, for the worker that holds the
 * whole tree and for main that holds the cache: both answer a view and take RESCAN HERE's part
 * the same way.
 */

/** The node at `at` (names from `root`), or null. */
export function findAt(root: DirNode, at: readonly string[]): TreeNode | null {
  let node: TreeNode = root
  for (const name of at) {
    if (node.k !== 'd') return null
    const next: TreeNode | undefined = node.kids.find((kid) => kid.name === name)
    if (next === undefined) return null
    node = next
  }
  return node
}

function addTypes(into: TypeTotals, from: TypeTotals, sign: 1 | -1): void {
  for (const [type, pair] of Object.entries(from) as [keyof TypeTotals, [number, number]][]) {
    const at = into[type] ?? [0, 0]
    const next: [number, number] = [at[0] + sign * pair[0], at[1] + sign * pair[1]]
    if (next[0] <= 0 && next[1] <= 0) delete into[type]
    else into[type] = next
  }
}

const newest = (dir: DirNode): number =>
  Math.max(dir.rest?.mtime ?? 0, ...dir.kids.map((kid) => kid.mtime), 0)

/**
 * Puts `fresh` in place of the folder at `at`, and puts every ancestor's totals, counts, types
 * and age right. False when `at` is not a folder below the root (the root itself is replaced
 * whole, never spliced).
 */
export function spliceAt(root: DirNode, at: readonly string[], fresh: DirNode): boolean {
  if (at.length === 0) return false
  const chain: DirNode[] = [root]
  for (const name of at.slice(0, -1)) {
    const next = (chain.at(-1) as DirNode).kids.find((kid) => kid.name === name)
    if (next === undefined || next.k !== 'd') return false
    chain.push(next)
  }
  const parent = chain.at(-1) as DirNode
  const index = parent.kids.findIndex((kid) => kid.name === at.at(-1))
  const old = parent.kids[index]
  if (old === undefined || old.k !== 'd') return false
  const replaced: DirNode = { ...fresh, name: old.name }
  parent.kids[index] = replaced
  for (const dir of chain.reverse()) {
    dir.disk += replaced.disk - old.disk
    dir.app += replaced.app - old.app
    dir.files += replaced.files - old.files
    dir.dirs += replaced.dirs - old.dirs
    dir.denied += replaced.denied - old.denied
    addTypes(dir.types, old.types, -1)
    addTypes(dir.types, replaced.types, 1)
    dir.mtime = newest(dir)
  }
  return true
}

export function countNodes(root: DirNode): number {
  let n = 0
  const walk = (dir: DirNode): void => {
    for (const kid of dir.kids) {
      n += 1
      if (kid.k === 'd') walk(kid)
    }
  }
  walk(root)
  return n
}

/** A max-heap on weight, small and plain: `trimTree` pops 50,000 nodes from it. */
class Heap<T extends { disk: number; app: number }> {
  readonly #items: T[] = []
  get size(): number {
    return this.#items.length
  }
  push(item: T): void {
    const a = this.#items
    a.push(item)
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (weight(a[p] as T) >= weight(item)) break
      a[i] = a[p] as T
      i = p
    }
    a[i] = item
  }
  pop(): T | undefined {
    const a = this.#items
    const top = a[0]
    const last = a.pop()
    if (a.length === 0 || last === undefined) return top
    let i = 0
    for (;;) {
      const l = 2 * i + 1
      if (l >= a.length) break
      const r = l + 1
      const c = r < a.length && weight(a[r] as T) > weight(a[l] as T) ? r : l
      if (weight(a[c] as T) <= weight(last)) break
      a[i] = a[c] as T
      i = c
    }
    a[i] = last
    return top
  }
}

function foldInto(rest: RestNode, node: TreeNode): void {
  rest.disk += node.disk
  rest.app += node.app
  rest.mtime = Math.max(rest.mtime, node.mtime)
  rest.cut += 1
  if (node.k === 'd') {
    rest.files += node.files
    rest.dirs += 1 + node.dirs
  } else {
    rest.files += 1
  }
}

/**
 * A copy of the tree keeping the `max` largest nodes, a node only with its parent; what is
 * dropped is added to its parent's rest, so every total stays as it was (§3.5).
 */
export function trimTree(root: DirNode, max: number): DirNode {
  const kept = new Set<TreeNode>()
  const heap = new Heap<TreeNode>()
  for (const kid of root.kids) heap.push(kid)
  while (kept.size < max && heap.size > 0) {
    const node = heap.pop() as TreeNode
    kept.add(node)
    if (node.k === 'd') for (const kid of node.kids) heap.push(kid)
  }
  const copy = (dir: DirNode): DirNode => {
    const rest: RestNode | null = dir.rest === null ? null : { ...dir.rest }
    let folded = rest
    const kids: TreeNode[] = []
    for (const kid of dir.kids) {
      if (kept.has(kid)) {
        kids.push(kid.k === 'd' ? copy(kid) : { ...kid })
        continue
      }
      folded ??= { disk: 0, app: 0, files: 0, dirs: 0, mtime: 0, type: 'other', cut: 0 }
      foldInto(folded, kid)
    }
    return { ...dir, types: { ...dir.types }, kids, rest: folded }
  }
  return copy(root)
}

const viewOfRest = (rest: RestNode): ViewNode => ({
  k: 'r',
  name: '',
  disk: rest.disk,
  app: rest.app,
  files: rest.files,
  dirs: rest.dirs,
  mtime: rest.mtime,
  type: rest.type,
  grew: null,
})

/** What grew since the last full scan, for a node at `at` from the root. */
export type GrewOf = (at: readonly string[], disk: number) => number | null

function viewOfFile(node: FileNode, grew: number | null): ViewNode {
  return {
    k: 'f',
    name: node.name,
    disk: node.disk,
    app: node.app,
    files: 1,
    dirs: 0,
    mtime: node.mtime,
    type: node.type,
    grew,
  }
}

function viewOfDir(node: DirNode, grew: number | null): ViewNode {
  return {
    k: 'd',
    name: node.name,
    disk: node.disk,
    app: node.app,
    files: node.files,
    dirs: node.dirs,
    mtime: node.mtime,
    type: null,
    grew,
    ...(node.locked ? { locked: true as const } : {}),
    ...(node.links ? { links: node.links } : {}),
  }
}

/** Nodes too small to send one by one, as one group. */
function smallGroup(small: readonly TreeNode[]): ViewNode {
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
    count: small.length,
  }
  for (const kid of small) {
    group.disk += kid.disk
    group.app += kid.app
    group.mtime = Math.max(group.mtime, kid.mtime)
    group.files += kid.k === 'd' ? kid.files : 1
    group.dirs += kid.k === 'd' ? 1 + kid.dirs : 0
  }
  return group
}

/**
 * The folder at `at` with what is under it, `depth` levels down (§3.4). What is under 0.2% of
 * that folder is lumped into one small group per parent: the map has no room for it.
 */
export function viewOf(
  root: DirNode,
  at: readonly string[],
  depth: number,
  grewOf: GrewOf = () => null,
): ViewNode | null {
  const top = findAt(root, at)
  if (top === null) return null
  const floor = weight(top) * VIEW_SMALL_SHARE
  const build = (node: TreeNode, path: string[], left: number): ViewNode => {
    if (node.k === 'f') return viewOfFile(node, grewOf(path, node.disk))
    const out = viewOfDir(node, grewOf(path, node.disk))
    if (left === 0) {
      if (node.kids.length > 0 || node.rest !== null) out.more = true
      return out
    }
    const big = node.kids.filter((kid) => weight(kid) >= floor)
    const small = node.kids.filter((kid) => weight(kid) < floor)
    // One small node is shown as itself: a group of one says less than its name.
    const shown = (small.length === 1 ? node.kids : big).map((kid) =>
      build(kid, [...path, kid.name], left - 1),
    )
    if (node.rest !== null && weight(node.rest) > 0) shown.push(viewOfRest(node.rest))
    if (small.length > 1) shown.push(smallGroup(small))
    out.kids = shown.sort((a, b) => weight(b) - weight(a))
    return out
  }
  return build(top, [...at], depth)
}

/** The file nodes under `dir`, the `n` largest on disk and the `n` largest apparent together. */
export function largestFiles(dir: DirNode, n: number): FileRow[] {
  const all: FileRow[] = []
  const walk = (node: DirNode, path: string[]): void => {
    for (const kid of node.kids) {
      if (kid.k === 'd') walk(kid, [...path, kid.name])
      else
        all.push({
          at: [...path, kid.name],
          disk: kid.disk,
          app: kid.app,
          mtime: kid.mtime,
          type: kid.type,
        })
    }
  }
  walk(dir, [])
  const byDisk = [...all].sort((a, b) => b.disk - a.disk).slice(0, n)
  const byApp = [...all].sort((a, b) => b.app - a.app).slice(0, n)
  return [...new Set([...byDisk, ...byApp])]
}

/** How many rows a list of the side carries. */
export const SIDE_ROWS = 8

/**
 * What a tree answers about the folder at `at` (§3.4): the view, the largest files, the hints and
 * the types. `base` is where the root lies on its volume, for the hints.
 */
export function describeAt(
  root: DirNode,
  at: readonly string[],
  depth: number,
  base: readonly string[],
  now: number,
  grewOf?: GrewOf,
): ViewBody | null {
  const top = findAt(root, at)
  if (top === null) return null
  const node = viewOf(root, at, depth, grewOf) as ViewNode
  if (top.k === 'f')
    return { node, largest: [], hints: [], types: { [top.type]: [top.disk, top.app] } }
  return {
    node,
    largest: largestFiles(top, SIDE_ROWS),
    hints: hintsIn(top, [...base, ...at], [], now, SIDE_ROWS),
    types: { ...top.types },
  }
}
