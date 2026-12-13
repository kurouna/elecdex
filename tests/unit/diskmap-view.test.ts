import type { ActiveScan, DiskMapBoard, DiskRoot, DiskView, ViewNode } from '@shared/diskmap/model'
import { describe, expect, it } from 'vitest'
import {
  colorShown,
  findNode,
  growthReady,
  isCloud,
  percentOf,
  readDiskMapPane,
  relName,
  revealIn,
  revealLabel,
  type Situation,
  shapeOf,
  smallSubtitle,
  statusOf,
  typeRows,
} from '../../src/renderer/widgets/diskmap/view'

const GB = 1e9
const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 13, 5, 2)

const C: DiskRoot = {
  id: 'c',
  label: 'C:',
  kind: 'drive',
  total: 298 * GB,
  free: 14 * GB,
  scannedAt: null,
}
const DIR: DiskRoot = {
  id: 'f',
  label: 'C:\\work',
  kind: 'folder',
  total: 298 * GB,
  free: 14 * GB,
  scannedAt: null,
}

const node: ViewNode = {
  k: 'd',
  name: 'C:\\',
  disk: 249 * GB,
  app: 260 * GB,
  files: 5,
  dirs: 2,
  mtime: NOW,
  type: null,
  grew: null,
  kids: [],
}

const view = (over: Partial<DiskView> = {}): DiskView => ({
  node,
  largest: [],
  hints: [],
  types: {},
  rootId: 'c',
  at: [],
  rootDisk: 249 * GB,
  rootApp: 260 * GB,
  rootDenied: 0,
  rootTop: [],
  growth: [],
  scannedAt: NOW - 3_600_000,
  scanMs: 72_000,
  previousAt: null,
  volume: { total: 298 * GB, free: 14 * GB },
  live: false,
  ...over,
})

const active = (over: Partial<ActiveScan> = {}): ActiveScan => ({
  rootId: 'c',
  label: 'C:',
  at: null,
  paused: false,
  files: 41_200,
  bytes: 112 * GB,
  current: 'C:\\Users',
  doneTop: 1,
  base: 249 * GB,
  startedAt: NOW,
  ...over,
})

const board = (over: Partial<DiskMapBoard> = {}): DiskMapBoard => ({
  active: null,
  outcomes: {},
  revision: 0,
  ...over,
})

const at = (s: Partial<Situation>): Situation => ({
  root: C,
  view: null,
  board: board(),
  now: NOW,
  loading: false,
  ...s,
})

describe('readDiskMapPane', () => {
  it('reads the defaults, and keeps only what is valid', () => {
    expect(readDiskMapPane(undefined)).toEqual({
      rootId: null,
      at: [],
      color: 'type',
      size: 'disk',
    })
    expect(
      readDiskMapPane({ rootId: 'abc', at: ['Users', '..'], color: 'growth', size: 'apparent' }),
    ).toEqual({
      rootId: 'abc',
      at: [],
      color: 'growth',
      size: 'apparent',
    })
    expect(readDiskMapPane({ at: ['Users', 'demo'], color: 'pink' }).at).toEqual(['Users', 'demo'])
  })
})

describe('shapeOf', () => {
  it('is small near the least size, narrow under 44 rem, wide past it', () => {
    expect(shapeOf(250, 150, 16)).toBe('small')
    expect(shapeOf(420, 640, 16)).toBe('narrow')
    expect(shapeOf(1100, 540, 16)).toBe('wide')
  })
})

describe('statusOf', () => {
  it('never scanned, a drive: a notice with SCAN, the time it takes and one core', () => {
    const s = statusOf(at({}))
    expect(s.notice?.title).toBe('NOT SCANNED YET')
    expect(s.notice?.line).toContain('ABOUT A MINUTE, ONE CPU CORE')
    expect(s.notice?.button).toEqual({ label: 'SCAN C:', does: 'scan' })
    expect(s.action).toMatchObject({ label: 'SCAN', does: 'scan', disabled: false })
    expect(s.subtitle).toBe('C: · 14.0 GB FREE OF 298 GB')
  })

  it('never scanned, a folder: no estimate, its size is not known', () => {
    const s = statusOf(at({ root: DIR }))
    expect(s.notice?.line).not.toContain('MINUTE')
  })

  it('scanned: the subtitle has when, how long, and what is free', () => {
    const s = statusOf(at({ view: view() }))
    expect(s.notice).toBeNull()
    expect(s.subtitle).toMatch(/^C: · 14\.0 GB FREE · SCANNED TODAY \d\d:\d\d · 72 S$/)
    expect(s.action).toMatchObject({ label: 'RESCAN', disabled: false })
    expect(s.stale).toBe(false)
  })

  it('a scan from days ago says how many, and past a week asks for a rescan', () => {
    const s = statusOf(at({ view: view({ scannedAt: NOW - 8 * DAY }) }))
    expect(s.subtitle).toContain('LAST SCAN')
    expect(s.subtitle).toContain('8 DAYS AGO')
    expect(s.stale).toBe(true)
  })

  it('scanning this root: the percentage, and no second press', () => {
    const s = statusOf(at({ board: board({ active: active() }) }))
    expect(s.subtitle).toBe('C: · SCANNING 44%')
    expect(s.scanning).toBe(true)
    expect(s.action).toMatchObject({ label: 'SCANNING…', disabled: true })
    expect(s.notice?.button ?? null).toBeNull()
  })

  it('scanning a folder never scanned: counts, no percentage', () => {
    const s = statusOf(
      at({ root: DIR, board: board({ active: active({ rootId: 'f', base: null }) }) }),
    )
    expect(s.subtitle).toBe('C:\\work · SCANNING · 41,200 FILES · 112 GB')
  })

  it('never shows 100% before it is done', () => {
    expect(percentOf(active({ bytes: 300 * GB }))).toBe(99)
  })

  it('another root being scanned: no SCAN here, and why', () => {
    const s = statusOf(
      at({ view: view(), board: board({ active: active({ rootId: 'd', label: 'D:' }) }) }),
    )
    expect(s.action.disabled).toBe(true)
    expect(s.action.reason).toBe('SCANNING D: IN ANOTHER PANE')
    expect(s.subtitle).toContain('D: SCANNING IN ANOTHER PANE')
    const fresh = statusOf(at({ board: board({ active: active({ rootId: 'd', label: 'D:' }) }) }))
    expect(fresh.notice?.button).toBeNull()
    expect(fresh.notice?.line).toContain('D: SCANNING IN ANOTHER PANE')
  })

  it('failed with a last scan: the map stays, RETRY in the header', () => {
    const outcomes = { c: { kind: 'failed' as const, at: NOW, revision: 2, partial: false } }
    const s = statusOf(at({ view: view(), board: board({ outcomes }) }))
    expect(s.notice).toBeNull()
    expect(s.subtitle).toContain('SCAN FAILED')
    expect(s.action).toMatchObject({ label: 'RETRY', does: 'scan' })
  })

  it('failed with nothing: the notice and RETRY', () => {
    const outcomes = { c: { kind: 'failed' as const, at: NOW, revision: 2, partial: false } }
    const s = statusOf(at({ board: board({ outcomes }) }))
    expect(s.notice).toMatchObject({
      title: 'SCAN FAILED',
      button: { label: 'RETRY', does: 'scan' },
    })
    // The header (and the small shape's) says the same as the notice.
    expect(s.action).toMatchObject({ label: 'RETRY', does: 'scan', disabled: false })
  })

  it('while the roots are still being read: no word of a missing root, nothing to press', () => {
    const s = statusOf(at({ root: null, loading: true }))
    expect(s.notice?.title).toBe('…')
    expect(s.notice?.button).toBeNull()
    expect(s.notice?.line ?? '').not.toContain('NOT KNOWN')
    expect(s.action.disabled).toBe(true)
    expect(statusOf(at({ root: null })).notice?.title).toBe('NO ROOT')
  })

  it('the root cannot be read, or is gone: the reason, and pick another', () => {
    const denied = statusOf(
      at({
        board: board({ outcomes: { c: { kind: 'denied', at: NOW, revision: 1, partial: false } } }),
      }),
    )
    expect(denied.notice).toMatchObject({ title: 'ACCESS DENIED', button: { does: 'pick' } })
    expect(denied.subtitle).toBe('C: · ACCESS DENIED')
    const gone = statusOf(
      at({
        root: DIR,
        board: board({
          outcomes: { f: { kind: 'not-found', at: NOW, revision: 1, partial: false } },
        }),
      }),
    )
    expect(gone.notice).toMatchObject({ title: 'FOLDER NOT FOUND', button: { does: 'pick' } })
  })

  it('a pane whose root this machine does not know asks for one', () => {
    const s = statusOf(at({ root: null }))
    expect(s.notice).toMatchObject({ title: 'NO ROOT', button: { does: 'pick' } })
  })
})

describe('the side', () => {
  it('names a node by its last two names under the folder opened', () => {
    expect(relName(['Users', 'demo', 'AppData', 'Local'], ['Users'])).toBe('AppData\\Local')
    expect(relName(['Users'], [])).toBe('Users')
  })

  it('takes a folder of online-only files for cloud: far more apparent than on disk', () => {
    expect(isCloud({ ...node, disk: 0.2 * GB, app: 29 * GB })).toBe(true)
    expect(isCloud({ ...node, disk: 10 * GB, app: 11 * GB })).toBe(false)
  })
})

describe('finding and revealing', () => {
  const tree: ViewNode = {
    ...node,
    kids: [
      { ...node, name: 'Users', kids: [{ ...node, name: 'demo', kids: [] }] },
      { ...node, k: 's', name: '', count: 3 },
    ],
  }

  it('finds a folder by its names, never a small group', () => {
    expect(findNode(tree, ['Users', 'demo'])?.name).toBe('demo')
    expect(findNode(tree, [''])).toBeNull()
    expect(findNode(tree, ['Windows'])).toBeNull()
  })

  it('selects a row the view reaches, and opens the folder of one it does not', () => {
    expect(revealIn(tree, ['x'], ['Users', 'demo'])).toEqual({
      at: ['x'],
      selected: ['Users', 'demo'],
    })
    expect(revealIn(tree, ['x'], ['Users', 'demo', 'deep', 'f.bin'])).toEqual({
      at: ['x', 'Users', 'demo', 'deep'],
      selected: ['f.bin'],
    })
  })

  it('names the file manager of each system', () => {
    expect(revealLabel('win32')).toBe('SHOW IN EXPLORER')
    expect(revealLabel('darwin')).toBe('SHOW IN FINDER')
    expect(revealLabel('linux')).toBe('SHOW IN FOLDER')
  })

  it('BY TYPE follows the size chosen, largest first, with shares', () => {
    const rows = typeRows({ video: [10, 30], code: [20, 10] }, 'disk')
    expect(rows.map((r) => r.type)).toEqual(['code', 'video'])
    expect(rows[0]?.share).toBeCloseTo(2 / 3)
    expect(typeRows({ video: [10, 30], code: [20, 10] }, 'apparent')[0]?.type).toBe('video')
  })
})

describe('smallSubtitle', () => {
  it('says only what the small header has no room for: free space, how far, or the notice', () => {
    const scannedView = view()
    expect(smallSubtitle(statusOf(at({ view: scannedView })), C, scannedView, board())).toBe(
      '14.0 GB FREE',
    )
    const b = board({ active: active() })
    expect(smallSubtitle(statusOf(at({ board: b })), C, null, b)).toBe('SCANNING 44%')
    expect(smallSubtitle(statusOf(at({})), C, null, board())).toBe('NOT SCANNED YET')
  })
})

describe('GROWTH', () => {
  it('cannot be chosen before a second whole scan, nor while a scan fills the map', () => {
    expect(growthReady(null)).toBe(false)
    expect(growthReady(view())).toBe(false)
    expect(growthReady(view({ previousAt: NOW - DAY }))).toBe(true)
    expect(growthReady(view({ previousAt: NOW - DAY, live: true }))).toBe(false)
  })

  it('is drawn as TYPE when it cannot be told, though the pane keeps the choice', () => {
    expect(colorShown('growth', view())).toBe('type')
    expect(colorShown('growth', view({ previousAt: NOW - DAY, live: true }))).toBe('type')
    expect(colorShown('growth', view({ previousAt: NOW - DAY }))).toBe('growth')
    expect(colorShown('age', view())).toBe('age')
  })
})
