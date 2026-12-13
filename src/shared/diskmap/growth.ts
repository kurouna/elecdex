import type { DirNode, GrowthRow, TreeNode } from './model.js'
import { findAt } from './tree.js'

/**
 * What grew since the last full scan (docs/diskmap.md §3.5): the current tree against
 * `previous`, by the same names. Nothing is stored; it is worked out again whenever asked, so a
 * RESCAN HERE that changed part of the tree is counted from the same base.
 */

const MB = 1e6

/** clamp(root on disk x 1%, 1 MB, 300 MB): 300 MB on a drive, 30 MB on a 3 GB folder. */
export function growthThreshold(rootDisk: number): number {
  return Math.min(300 * MB, Math.max(1 * MB, rootDisk * 0.01))
}

/**
 * How much a node grew, by its names from the root and its size now. A node the last scan had
 * is the difference. One it had not is new - all of it grew - only where its nearest ancestor
 * the last scan had was kept whole (nothing cut from it to fit the cache); otherwise it may have
 * been there, too small to keep, and null says it cannot be told.
 */
export function grewLookup(
  previous: DirNode | null,
): (at: readonly string[], disk: number) => number | null {
  // Each folder's kids by name, made once: a folder of 20,000 kids (WinSxS) is asked about each
  // of them, and a search along the list each time was 20,000² steps on main.
  const named = new WeakMap<DirNode, Map<string, TreeNode>>()
  const kidsOf = (dir: DirNode): Map<string, TreeNode> => {
    let map = named.get(dir)
    if (map === undefined) {
      map = new Map(dir.kids.map((kid) => [kid.name, kid]))
      named.set(dir, map)
    }
    return map
  }
  return (at, disk) => {
    if (previous === null) return null
    let node: TreeNode = previous
    for (const name of at) {
      if (node.k !== 'd') return null
      const next: TreeNode | undefined = kidsOf(node).get(name)
      if (next === undefined) return (node.rest?.cut ?? 0) === 0 ? disk : null
      node = next
    }
    return disk - node.disk
  }
}

/**
 * GREW SINCE: the folders under `at` that grew by the threshold or more and hold no folder that
 * did - the deepest, never every ancestor of them - most first. `at` and the rows are from the
 * root.
 */
export function grownFolders(
  current: DirNode,
  previous: DirNode | null,
  at: readonly string[],
  limit: number,
): GrowthRow[] {
  if (previous === null) return []
  const top = findAt(current, at)
  if (top === null || top.k !== 'd') return []
  const threshold = growthThreshold(current.disk)
  const grew = grewLookup(previous)
  const rows: GrowthRow[] = []
  /** Whether a folder at or under `dir` grew past the threshold. */
  const walk = (dir: DirNode, path: string[]): boolean => {
    let below = false
    for (const kid of dir.kids) {
      if (kid.k === 'd' && walk(kid, [...path, kid.name])) below = true
    }
    if (below) return true
    const by = grew(path, dir.disk)
    if (by === null || by < threshold) return false
    rows.push({ at: path, grew: by })
    return true
  }
  for (const kid of top.kids) if (kid.k === 'd') walk(kid, [...at, kid.name])
  return rows.sort((a, b) => b.grew - a.grew).slice(0, limit)
}
