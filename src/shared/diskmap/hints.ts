import type { DirNode, HintKind, HintRow, TreeNode } from './model.js'

/**
 * USUALLY SAFE TO CLEAR (docs/diskmap.md §4): places known by name and position, never guessed.
 * A label says what the place is and how it is rightly cleared; there is no button to delete.
 * A place matched is not looked into for more.
 */

/** What the scan notes about a folder's contents, for the matches that depend on them. */
export const MARK = {
  /** Holds a file Cargo.toml: its `target` is a build. */
  cargo: 1,
  /** Holds a file CACHEDIR.TAG: it is a cache by its own word. */
  cachedirTag: 2,
  /** Holds a folder ProjectSettings: a Unity project, whose `Library` is rebuilt. */
  unity: 4,
} as const

export const HINT_LABELS: Record<HintKind, string> = {
  deps: 'DEPENDENCIES · REBUILT ON INSTALL',
  'package-cache': 'PACKAGE CACHE · CLEAR WITH ITS TOOL',
  temp: 'TEMP',
  recycle: 'RECYCLE BIN',
  'windows-update': 'WINDOWS UPDATE LEFTOVERS · DISK CLEANUP',
  'crash-dumps': 'CRASH DUMPS',
  'disk-image': 'VIRTUAL DISK · PRUNE INSIDE, THEN COMPACT',
  'old-download': 'DOWNLOAD UNTOUCHED FOR 6 MONTHS',
  'browser-cache': 'BROWSER CACHE · CLEAR IN THE BROWSER',
  cache: 'CACHE · REBUILT WHEN NEEDED',
}

const DAY = 86_400_000
const OLD_DOWNLOAD_DAYS = 180

/** Whether the lower-cased `segs` end with `tail`; `*` takes any one name. */
function endsWith(segs: readonly string[], tail: readonly string[]): boolean {
  if (segs.length < tail.length) return false
  const from = segs.length - tail.length
  return tail.every((want, i) => want === '*' || segs[from + i] === want)
}

/** Whether the lower-cased `segs` are exactly `pattern`; `*` takes any one name. */
const exactly = (segs: readonly string[], pattern: readonly string[]): boolean =>
  segs.length === pattern.length && endsWith(segs, pattern)

const HOME = ['users', 'home']

const inHome = (segs: readonly string[], tail: readonly string[]): boolean =>
  segs.length === tail.length + 2 && HOME.includes(segs[0] as string) && endsWith(segs, tail)

const PACKAGE_CACHES: readonly (readonly string[])[] = [
  ['npm-cache'],
  ['pip', 'cache'],
  ['yarn', 'cache'],
  ['pnpm-store'],
  ['pnpm', 'store'],
  ['.nuget', 'packages'],
  ['nuget', 'v3-cache'],
  ['.gradle', 'caches'],
  ['.m2', 'repository'],
]

const BROWSERS = new Set(['chrome', 'edge', 'firefox', 'brave-browser', 'chromium'])
const BROWSER_CACHES = new Set(['cache', 'cache2', 'code cache'])

const hasMark = (node: DirNode | null, mark: number): boolean => ((node?.marks ?? 0) & mark) !== 0

/** The folder matches, in order: the first that says yes names the hint. */
const FOLDER_RULES: readonly [
  HintKind,
  (s: readonly string[], node: DirNode, parent: DirNode | null) => boolean,
][] = [
  ['deps', (s) => ['node_modules', '.venv', 'venv'].includes(s.at(-1) as string)],
  ['deps', (s, _n, parent) => s.at(-1) === 'target' && hasMark(parent, MARK.cargo)],
  ['deps', (s, _n, parent) => s.at(-1) === 'library' && hasMark(parent, MARK.unity)],
  ['package-cache', (_s, node) => hasMark(node, MARK.cachedirTag)],
  ['package-cache', (s) => PACKAGE_CACHES.some((tail) => endsWith(s, tail))],
  [
    'temp',
    (s) =>
      inHome(s, ['appdata', 'local', 'temp']) ||
      exactly(s, ['windows', 'temp']) ||
      exactly(s, ['tmp']) ||
      exactly(s, ['var', 'tmp']),
  ],
  ['recycle', (s) => exactly(s, ['$recycle.bin'])],
  [
    'windows-update',
    (s) =>
      exactly(s, ['windows', 'softwaredistribution', 'download']) || exactly(s, ['windows.old']),
  ],
  ['crash-dumps', (s) => s.at(-1) === 'crashdumps' || exactly(s, ['windows', 'minidump'])],
  [
    'browser-cache',
    (s) => BROWSER_CACHES.has(s.at(-1) as string) && s.some((seg) => BROWSERS.has(seg)),
  ],
  [
    'cache',
    (s) =>
      inHome(s, ['.cache']) ||
      inHome(s, ['library', 'caches']) ||
      inHome(s, ['library', 'developer', 'xcode', 'deriveddata']),
  ],
]

function folderHint(s: readonly string[], node: DirNode, parent: DirNode | null): HintKind | null {
  return FOLDER_RULES.find(([, test]) => test(s, node, parent))?.[0] ?? null
}

/**
 * The hint for the node at `segs` - its names from the top of its volume - or null. `parent` is
 * the folder it is in, for the matches that look beside it.
 */
export function hintOf(
  segs: readonly string[],
  node: TreeNode,
  parent: DirNode | null,
  now: number,
): HintKind | null {
  const s = segs.map((seg) => seg.toLowerCase())
  const name = s.at(-1)
  if (name === undefined) return null
  const inDownloads = s.length === 4 && HOME.includes(s[0] as string) && s[2] === 'downloads'
  if (inDownloads && node.mtime > 0 && node.mtime < now - OLD_DOWNLOAD_DAYS * DAY)
    return 'old-download'
  if (node.k === 'f')
    return name === 'docker_data.vhdx' || name === 'ext4.vhdx' ? 'disk-image' : null
  return folderHint(s, node, parent)
}

/**
 * The hints under `dir`, largest first. `segs` are `dir`'s names from the top of its volume,
 * `at` its names from where the rows are counted.
 */
export function hintsIn(
  dir: DirNode,
  segs: readonly string[],
  at: readonly string[],
  now: number,
  limit: number,
): HintRow[] {
  const rows: HintRow[] = []
  const walk = (node: DirNode, nodeSegs: string[], nodeAt: string[]): void => {
    for (const kid of node.kids) {
      const kidSegs = [...nodeSegs, kid.name]
      const kidAt = [...nodeAt, kid.name]
      const kind = hintOf(kidSegs, kid, node, now)
      if (kind !== null) rows.push({ at: kidAt, kind, disk: kid.disk, app: kid.app })
      else if (kid.k === 'd') walk(kid, kidSegs, kidAt)
    }
  }
  walk(dir, [...segs], [...at])
  // The top on disk and the top in apparent size, both: APPARENT sorts them again in the page.
  const byDisk = [...rows].sort((a, b) => b.disk - a.disk).slice(0, limit)
  const byApp = [...rows].sort((a, b) => b.app - a.app).slice(0, limit)
  return [...new Set([...byDisk, ...byApp])]
}
