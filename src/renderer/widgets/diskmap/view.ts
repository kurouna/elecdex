import {
  ageText,
  counted,
  countText,
  dayText,
  durationText,
  formatBytes,
  scanEstimate,
} from '@shared/diskmap/format'
import {
  type ActiveScan,
  type DiskMapBoard,
  type DiskRoot,
  type DiskView,
  type FileType,
  isAtPath,
  type Outcome,
  type TypeTotals,
  type ViewNode,
} from '@shared/diskmap/model'

/**
 * What the DISK MAP pane says and offers in each state (docs/diskmap.md §5.3), apart from the
 * drawing: pure, so every state is tested at every size.
 */

export type ColorMode = 'type' | 'age' | 'growth'
export type SizeMode = 'disk' | 'apparent'

export interface PaneChoices {
  rootId: string | null
  /** Names from the root to the folder opened (§3.6). */
  at: string[]
  color: ColorMode
  size: SizeMode
}

export function readDiskMapPane(state: Record<string, unknown> | undefined): PaneChoices {
  const s = state ?? {}
  return {
    rootId: typeof s.rootId === 'string' && s.rootId.length <= 64 ? s.rootId : null,
    at: isAtPath(s.at) ? [...s.at] : [],
    color: s.color === 'age' || s.color === 'growth' ? s.color : 'type',
    size: s.size === 'apparent' ? 'apparent' : 'disk',
  }
}

export type Shape = 'wide' | 'narrow' | 'small'

/** Small near the least size (the bars alone), narrow under 44 rem (map over the side). */
export function shapeOf(width: number, height: number, rem: number): Shape {
  if (width === 0) return 'wide'
  if (width < 20 * rem || height < 12 * rem) return 'small'
  return width < 44 * rem ? 'narrow' : 'wide'
}

export type Does = 'scan' | 'pick'

export interface Notice {
  title: string
  line?: string
  button: { label: string; does: Does } | null
}

export interface Action {
  label: string
  does: Does
  disabled: boolean
  /** Why it cannot be pressed, said where it is seen (never a tooltip of its own). */
  reason?: string
}

export interface Situation {
  root: DiskRoot | null
  view: DiskView | null
  board: DiskMapBoard | null
  now: number
  /** The roots are still being read: no root yet is not a missing one. */
  loading: boolean
}

export interface Status {
  /** What stands in the map's place, with its button; null with a map to show. */
  notice: Notice | null
  /** The header's one button: SCAN, RESCAN, RETRY. */
  action: Action
  subtitle: string
  /** This root is being scanned. */
  scanning: boolean
  /** Past a week: RESCAN is lit. */
  stale: boolean
}

const WEEK = 7 * 86_400_000

/** How far the scan is, never 100 before it is done; null where 100% is not known. */
export function percentOf(active: ActiveScan): number | null {
  if (active.base === null || active.base <= 0) return null
  return Math.min(99, Math.floor((active.bytes / active.base) * 100))
}

function clock(at: number): string {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function whenScanned(view: DiskView, now: number): string {
  if (
    now - view.scannedAt < 86_400_000 &&
    new Date(now).getDate() === new Date(view.scannedAt).getDate()
  )
    return `SCANNED TODAY ${clock(view.scannedAt)} · ${durationText(view.scanMs)}`
  return `LAST SCAN ${dayText(view.scannedAt)} · ${ageText(now, view.scannedAt)}`
}

function scanningText(active: ActiveScan): string {
  const percent = percentOf(active)
  const head =
    percent === null
      ? `SCANNING · ${countText(active.files)} FILES · ${formatBytes(active.bytes)}`
      : `SCANNING ${percent}%`
  return active.paused ? `${head} · PAUSED` : head
}

const freeText = (root: DiskRoot, view: DiskView | null): string | null => {
  const free = view?.volume?.free ?? root.free
  return free === null ? null : `${formatBytes(free)} FREE`
}

/** A notice standing in the map's place: before any scan, or when the root cannot be read. */
function blockedNotice(
  root: DiskRoot,
  outcome: Outcome | null,
  busy: ActiveScan | null,
): Notice | null {
  if (outcome?.kind === 'denied')
    return {
      title: 'ACCESS DENIED',
      line: `${root.label} CANNOT BE READ`,
      button: { label: 'PICK ANOTHER ROOT', does: 'pick' },
    }
  if (outcome?.kind === 'not-found' && !outcome.partial)
    return {
      title: 'FOLDER NOT FOUND',
      line: `${root.label} IS NOT THERE`,
      button: { label: 'PICK ANOTHER ROOT', does: 'pick' },
    }
  if (outcome?.kind === 'failed')
    return { title: 'SCAN FAILED', button: busy ? null : { label: 'RETRY', does: 'scan' } }
  const used = root.total !== null && root.free !== null ? root.total - root.free : null
  const cost =
    root.kind === 'drive' && used !== null
      ? `${root.label} · ${formatBytes(used)} USED · ${scanEstimate(used)}, ONE CPU CORE`
      : `${root.label} · ONE CPU CORE, IN THE BACKGROUND`
  if (busy)
    return {
      title: 'NOT SCANNED YET',
      line: `${busy.label} SCANNING IN ANOTHER PANE`,
      button: null,
    }
  return {
    title: 'NOT SCANNED YET',
    line: cost,
    button: { label: `SCAN ${root.label}`, does: 'scan' },
  }
}

function subtitleOf(
  root: DiskRoot,
  s: Situation,
  outcome: Outcome | null,
  mine: ActiveScan | null,
  other: ActiveScan | null,
): string {
  if (mine) return `${root.label} · ${scanningText(mine)}`
  if (outcome?.kind === 'denied' && s.view === null) return `${root.label} · ACCESS DENIED`
  if (s.view === null) {
    const total = root.total === null ? '' : ` OF ${formatBytes(root.total)}`
    const free = freeText(root, null)
    return free === null ? root.label : `${root.label} · ${free}${total}`
  }
  const parts = [root.label]
  if (outcome?.kind === 'failed') parts.push('SCAN FAILED', `SHOWING ${dayText(s.view.scannedAt)}`)
  else {
    const free = freeText(root, s.view)
    if (free !== null && other === null) parts.push(free)
    parts.push(whenScanned(s.view, s.now))
  }
  if (other) parts.push(`${other.label} SCANNING IN ANOTHER PANE`)
  return parts.join(' · ')
}

const LOADING: Status = {
  notice: { title: '…', button: null },
  action: { label: 'SCAN', does: 'scan', disabled: true },
  subtitle: '',
  scanning: false,
  stale: false,
}

const NO_ROOT: Status = {
  notice: {
    title: 'NO ROOT',
    line: 'THIS DRIVE OR FOLDER IS NOT KNOWN HERE',
    button: { label: 'PICK A FOLDER', does: 'pick' },
  },
  action: { label: 'SCAN', does: 'scan', disabled: true },
  subtitle: '',
  scanning: false,
  stale: false,
}

/** The header's button: what the state asks for, and none while a scan runs. */
function actionOf(
  s: Situation,
  outcome: Outcome | null,
  notice: Notice | null,
  mine: ActiveScan | null,
  other: ActiveScan | null,
): Action {
  if (mine) return { label: 'SCANNING…', does: 'scan', disabled: true }
  if (notice?.button?.does === 'pick') return { label: 'PICK ROOT', does: 'pick', disabled: false }
  // A failed scan is RETRY with or without a last tree, as the notice says.
  let label = 'RESCAN'
  if (outcome?.kind === 'failed') label = 'RETRY'
  else if (s.view === null) label = 'SCAN'
  if (other)
    return {
      label,
      does: 'scan',
      disabled: true,
      reason: `SCANNING ${other.label} IN ANOTHER PANE`,
    }
  return { label, does: 'scan', disabled: false }
}

export function statusOf(s: Situation): Status {
  const root = s.root
  if (root === null) return s.loading ? LOADING : NO_ROOT
  const active = s.board?.active ?? null
  const mine = active?.rootId === root.id ? active : null
  const other = active !== null && mine === null ? active : null
  const outcome = s.board?.outcomes[root.id] ?? null
  const notice = s.view === null && mine === null ? blockedNotice(root, outcome, other) : null
  return {
    notice:
      mine && s.view === null
        ? { title: 'SCANNING', line: scanningText(mine), button: null }
        : notice,
    action: actionOf(s, outcome, notice, mine, other),
    subtitle: subtitleOf(root, s, outcome, mine, other),
    scanning: mine !== null,
    stale: s.view !== null && s.now - s.view.scannedAt > WEEK,
  }
}

/**
 * The header in the small shape, beside the pane's own title (§5.2): the free space, or how far
 * the scan is - the root and its size are on the pane's own line.
 */
export function smallSubtitle(
  status: Status,
  root: DiskRoot | null,
  view: DiskView | null,
  board: DiskMapBoard | null,
): string {
  const active = board?.active ?? null
  if (root !== null && active !== null && active.rootId === root.id) {
    const percent = percentOf(active)
    return percent === null ? 'SCANNING' : `SCANNING ${percent}%`
  }
  if (root === null) return status.subtitle
  if (status.notice !== null) return status.notice.title
  return freeText(root, view) ?? root.label
}

/** A node's last two names under the folder opened, as the side's lists show them. */
export function relName(at: readonly string[], opened: readonly string[]): string {
  const rel = at.slice(opened.length)
  return rel.slice(-2).join('\\') || (at.at(-1) ?? '')
}

/** Far more apparent than on disk: online-only cloud files (§5.1), drawn hatched. */
export function isCloud(node: ViewNode): boolean {
  return node.app - node.disk > 1e9 && node.app > node.disk * 4
}

/** How a node is named on the map and in the side: a rest and a small group have no name. */
export function nodeLabel(node: ViewNode): string {
  if (node.k === 'r') return counted(node.files, 'FILE')
  if (node.k === 's') return `+${node.count ?? 0} SMALL`
  return node.name
}

/** The node at `path` under `root` in the view; null where the view does not reach. */
export function findNode(root: ViewNode, path: readonly string[]): ViewNode | null {
  let node: ViewNode = root
  for (const name of path) {
    const next = node.kids?.find((kid) => kid.k !== 'r' && kid.k !== 's' && kid.name === name)
    if (next === undefined) return null
    node = next
  }
  return node
}

/** BY TYPE: each kind's size and share, largest first. */
export function typeRows(
  types: TypeTotals,
  size: SizeMode,
): { type: FileType; bytes: number; share: number }[] {
  const rows = (Object.entries(types) as [FileType, [number, number]][])
    .map(([type, [disk, app]]) => ({ type, bytes: size === 'disk' ? disk : app }))
    .filter((r) => r.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes)
  const total = rows.reduce((s, r) => s + r.bytes, 0)
  return rows.map((r) => ({ ...r, share: total > 0 ? r.bytes / total : 0 }))
}

/** The file manager by its name on each system. */
export function revealLabel(platform: string): string {
  if (platform === 'win32') return 'SHOW IN EXPLORER'
  if (platform === 'darwin') return 'SHOW IN FINDER'
  return 'SHOW IN FOLDER'
}

/**
 * Where a row of the side lists goes on the map: selected where the view reaches it, else the
 * folder it is in is opened and it is selected there (the mock's reveal).
 */
export function revealIn(
  root: ViewNode,
  at: readonly string[],
  path: readonly string[],
): { at: string[]; selected: string[] } {
  if (path.length > 0 && findNode(root, path) !== null) return { at: [...at], selected: [...path] }
  return { at: [...at, ...path.slice(0, -1)], selected: path.slice(-1) }
}

/**
 * GROWTH can be told only against a last whole scan, and not while a scan fills the map
 * (§3.5): before then the button cannot be pressed.
 */
export function growthReady(view: DiskView | null): boolean {
  return view !== null && view.previousAt !== null && !view.live
}

/** The colours drawn: a GROWTH kept in the pane's state is TYPE while it cannot be told. */
export function colorShown(choice: ColorMode, view: DiskView | null): ColorMode {
  return choice === 'growth' && !growthReady(view) ? 'type' : choice
}
