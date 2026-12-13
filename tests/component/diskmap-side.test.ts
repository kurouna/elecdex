import type { DiskView, ViewNode } from '@shared/diskmap/model'
import { render } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DiskSide from '../../src/renderer/widgets/diskmap/DiskSide.svelte'

/** DISK MAP's side card (docs/diskmap.md §5.1): what it says of the node it shows. */

const dir = (over: Partial<ViewNode> = {}): ViewNode => ({
  k: 'd',
  name: 'demo',
  disk: 5e9,
  app: 5e9,
  files: 3,
  dirs: 1,
  mtime: 0,
  type: null,
  grew: null,
  kids: [],
  ...over,
})

const file: ViewNode = (() => {
  const { kids: _kids, ...rest } = dir()
  return { ...rest, k: 'f', name: 'big.iso', type: 'disk image' }
})()

const view = (node: ViewNode): DiskView => ({
  node,
  largest: [],
  hints: [],
  types: {},
  rootId: 'c',
  at: ['Users'],
  rootDisk: 100e9,
  rootApp: 100e9,
  rootDenied: 0,
  rootTop: [],
  growth: [],
  scannedAt: 0,
  scanMs: 1,
  previousAt: null,
  volume: null,
  live: false,
})

const side = (node: ViewNode, selected: string[] | null, rescanBlocked: string | null) =>
  render(DiskSide, {
    props: {
      view: view(selected === null ? node : dir({ kids: [node] })),
      selected,
      node,
      parent: selected === null ? null : dir(),
      rootLabel: 'C:',
      size: 'disk',
      now: 0,
      palette: { h: 183, s: 22, l: 74, warn: 45, light: false, mono: false },
      rows: 5,
      rescanBlocked,
      copied: false,
      onreveal: () => {},
      onopen: () => {},
      onshow: () => {},
      oncopy: () => {},
      onrescan: () => {},
    },
  })

beforeEach(() => vi.stubGlobal('elecdex', { system: { platform: 'win32' } }))
afterEach(() => vi.unstubAllGlobals())

describe('DiskSide', () => {
  it('says hard links were counted only within a folder scanned alone', () => {
    const card = side(dir({ links: 'within' }), null, null).getByTestId('diskmap-selected')
    expect(card.textContent).toContain('HARD LINKS')
    expect(card.textContent).toContain('COUNTED WITHIN THIS FOLDER')
  })

  it("says a node the scan under way has not reached shows the last scan's size", () => {
    const pending = side(dir({ pending: true }), null, null)
    expect(pending.getByTestId('diskmap-selected').textContent).toContain('NOT SCANNED YET')
    pending.unmount()
    const done = side(dir(), null, null)
    expect(done.getByTestId('diskmap-selected').textContent).not.toContain('NOT SCANNED YET')
  })

  it('says nothing of hard links for a folder of a whole scan', () => {
    const card = side(dir(), null, null).getByTestId('diskmap-selected')
    expect(card.textContent).not.toContain('HARD LINKS')
  })

  it('gives the reason RESCAN HERE cannot be pressed only where the button is', () => {
    const blocked = 'A SCAN IS RUNNING'
    const onFolder = side(dir(), null, blocked)
    expect(onFolder.getByTestId('diskmap-rescan-here').hasAttribute('disabled')).toBe(true)
    expect(onFolder.getByTestId('diskmap-selected').textContent).toContain(blocked)
    onFolder.unmount()
    const onFile = side(file, ['big.iso'], blocked)
    expect(onFile.queryByTestId('diskmap-rescan-here')).toBeNull()
    expect(onFile.getByTestId('diskmap-selected').textContent).not.toContain(blocked)
  })
})
