import type { DirNode, FileNode, TreeNode } from '@shared/diskmap/model'

/** Trees for the DISK MAP tests (docs/diskmap.md §3.4), built as the scan leaves them. */

/** A file node; `app` defaults to `disk`. */
export const file = (name: string, disk: number, mtime = 1, app = disk): FileNode => ({
  k: 'f',
  name,
  disk,
  app,
  mtime,
  type: 'other',
})

/** A folder whose totals are its kids' and its rest's, as the scan leaves them. */
export function dir(
  name: string,
  kids: TreeNode[],
  rest: { disk: number; app?: number; files?: number; mtime?: number } | null = null,
): DirNode {
  const node: DirNode = {
    k: 'd',
    name,
    disk: 0,
    app: 0,
    files: 0,
    dirs: 0,
    mtime: 0,
    denied: 0,
    types: {},
    kids,
    rest:
      rest === null
        ? null
        : {
            disk: rest.disk,
            app: rest.app ?? rest.disk,
            files: rest.files ?? 1,
            dirs: 0,
            mtime: rest.mtime ?? 1,
            type: 'other',
            cut: 0,
          },
  }
  for (const kid of kids) {
    node.disk += kid.disk
    node.app += kid.app
    node.mtime = Math.max(node.mtime, kid.mtime)
    if (kid.k === 'd') {
      node.files += kid.files
      node.dirs += 1 + kid.dirs
      node.denied += kid.denied
      for (const [t, [d, a]] of Object.entries(kid.types)) {
        const at = node.types[t as keyof typeof node.types] ?? [0, 0]
        node.types[t as keyof typeof node.types] = [at[0] + d, at[1] + a]
      }
    } else {
      node.files += 1
      const at = node.types[kid.type] ?? [0, 0]
      node.types[kid.type] = [at[0] + kid.disk, at[1] + kid.app]
    }
  }
  if (node.rest !== null) {
    node.disk += node.rest.disk
    node.app += node.rest.app
    node.files += node.rest.files
    node.mtime = Math.max(node.mtime, node.rest.mtime)
    const at = node.types.other ?? [0, 0]
    node.types.other = [at[0] + node.rest.disk, at[1] + node.rest.app]
  }
  return node
}
