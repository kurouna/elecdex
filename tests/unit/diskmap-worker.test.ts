import type { DirNode } from '@shared/diskmap/model'
import type { FromWorker } from '@shared/diskmap/protocol'
import { findAt } from '@shared/diskmap/tree'
import { describe, expect, it } from 'vitest'
import { memDir, memFile, memLink, memoryFs } from '../../src/services/diskmap/memory-fs'
import { WorkerCore } from '../../src/services/diskmap/worker-core'

const MB = 1e6

function rig(trees: Record<string, ReturnType<typeof memDir>>) {
  const sent: FromWorker[] = []
  const core = new WorkerCore({
    fsFor: (root) => memoryFs(trees[root] as ReturnType<typeof memDir>, root),
    post: (m) => sent.push(m),
    now: () => 0,
  })
  const settle = async () => {
    for (let i = 0; i < 200; i += 1) await new Promise((r) => setImmediate(r))
  }
  return { core, sent, settle }
}

const c = () =>
  memDir({
    Users: memDir({
      demo: memDir({ big: memFile(40 * MB), lab: memDir({ ckpt: memFile(20 * MB) }) }),
    }),
    Windows: memDir({ sys: memFile(30 * MB) }),
  })

describe('WorkerCore', () => {
  it('scans a root whole, answers the cache its cut tree, and keeps the whole for views', async () => {
    const { core, sent, settle } = rig({ 'C:\\': c() })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: null })
    await settle()
    const done = sent.find((m) => m.t === 'done')
    expect(done).toMatchObject({ t: 'done', rootId: 'c', at: null, whole: true })
    core.handle({ t: 'view', nonce: 1, rootId: 'c', at: ['Users'], depth: 2, base: [], now: 0 })
    const view = sent.find((m) => m.t === 'view')
    expect(view?.t === 'view' && view.body?.node.name).toBe('Users')
    expect(view?.t === 'view' && view.body?.largest.map((r) => r.at.join('/'))).toContain(
      'demo/big',
    )
  })

  it('answers no view for a root it does not hold', async () => {
    const { core, sent } = rig({})
    core.handle({ t: 'view', nonce: 3, rootId: 'x', at: [], depth: 2, base: [], now: 0 })
    expect(sent).toEqual([{ t: 'view', nonce: 3, body: null, live: false }])
  })

  it('puts RESCAN HERE into the tree it holds, and sends the root whole', async () => {
    const tree = c()
    const { core, sent, settle } = rig({ 'C:\\': tree })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: null })
    await settle()
    // The checkpoint was deleted in the meantime.
    const demo = (tree.kids.Users as ReturnType<typeof memDir>).kids.demo as ReturnType<
      typeof memDir
    >
    delete demo.kids.lab
    sent.length = 0
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: ['Users', 'demo'] })
    await settle()
    const done = sent.find((m) => m.t === 'done')
    if (done?.t !== 'done') throw new Error('no answer')
    expect(done.whole).toBe(true)
    expect(done.at).toEqual(['Users', 'demo'])
    expect(findAt(done.tree, ['Users', 'demo', 'lab'])).toBeNull()
    expect((findAt(done.tree, ['Users']) as DirNode).app).toBe(done.tree.app - 30 * MB)
    expect((findAt(done.tree, ['Users', 'demo']) as DirNode).links).toBe('within')
  })

  it('scans only the part for a root it does not hold, and sends the part alone', async () => {
    const { core, sent, settle } = rig({ 'C:\\': c() })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: ['Users', 'demo'] })
    await settle()
    const done = sent.find((m) => m.t === 'done')
    if (done?.t !== 'done') throw new Error('no answer')
    expect(done.whole).toBe(false)
    expect(done.tree.name).toBe('demo')
    expect(done.tree.app).toBe(60 * MB)
  })

  it('stops: says so, and keeps the tree it held as it was', async () => {
    const { core, sent, settle } = rig({ 'C:\\': c() })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: null })
    await settle()
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: ['Users'] })
    core.handle({ t: 'stop' })
    await settle()
    expect(sent.at(-1)).toEqual({ t: 'ended', rootId: 'c', at: ['Users'], reason: 'stopped' })
    core.handle({ t: 'has', nonce: 9, rootId: 'c', at: ['Users', 'demo', 'lab'], folder: true })
    expect(sent.at(-1)).toEqual({ t: 'has', nonce: 9, found: true })
  })

  it('answers the view of a scan under way from what is done so far', async () => {
    const { core, sent, settle } = rig({ 'C:\\': c() })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: null })
    core.handle({ t: 'pause' })
    await settle()
    core.handle({ t: 'view', nonce: 2, rootId: 'c', at: [], depth: 2, base: [], now: 0 })
    const view = sent.find((m) => m.t === 'view')
    expect(view?.t === 'view' && view.live).toBe(true)
    core.handle({ t: 'resume' })
    await settle()
    expect(sent.some((m) => m.t === 'done')).toBe(true)
  })

  it('never scans a folder reached through a link, nor tells the page where it reads by a path', async () => {
    const tree = memDir({
      Users: memDir({ demo: memDir({ big: memFile(40 * MB) }) }),
      link: memLink(),
    })
    const { core, sent, settle } = rig({ 'C:\\': tree })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: ['link', 'x'] })
    await settle()
    expect(sent.at(-1)).toEqual({ t: 'ended', rootId: 'c', at: ['link', 'x'], reason: 'not-found' })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: ['Users', 'demo', 'big'] })
    await settle()
    expect(sent.at(-1)).toMatchObject({ t: 'ended', reason: 'not-found' })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: ['Users'] })
    await settle()
    const places = sent.flatMap((m) => (m.t === 'progress' ? [m.progress.current] : []))
    expect(places.length).toBeGreaterThan(0)
    for (const place of places) {
      expect(place).not.toContain('C:')
      expect(place.startsWith('Users')).toBe(true)
    }
  })

  it('answers a folder the whole rescan has not reached from the tree it held', async () => {
    const { core, sent, settle } = rig({ 'C:\\': c() })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: null })
    await settle()
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: null })
    core.handle({ t: 'pause' })
    core.handle({ t: 'view', nonce: 4, rootId: 'c', at: ['Windows'], depth: 2, base: [], now: 0 })
    const view = sent.findLast((m) => m.t === 'view')
    expect(view?.t === 'view' && view.body?.node.name).toBe('Windows')
    expect(view?.t === 'view' && view.live).toBe(false)
    core.handle({ t: 'stop' })
    await settle()
  })

  it('answers whether a folder is in the tree it holds', async () => {
    const { core, sent, settle } = rig({ 'C:\\': c() })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: null })
    await settle()
    core.handle({ t: 'has', nonce: 5, rootId: 'c', at: ['Users'], folder: true })
    expect(sent.at(-1)).toEqual({ t: 'has', nonce: 5, found: true })
    core.handle({ t: 'has', nonce: 6, rootId: 'c', at: ['Windows', 'sys'], folder: true })
    expect(sent.at(-1)).toEqual({ t: 'has', nonce: 6, found: false })
    core.handle({ t: 'has', nonce: 7, rootId: 'c', at: ['Windows', 'sys'], folder: false })
    expect(sent.at(-1)).toEqual({ t: 'has', nonce: 7, found: true })
  })

  it('fails a scan its file system throws on, and keeps the tree it held', async () => {
    const sent: FromWorker[] = []
    let broken = false
    const good = memoryFs(c(), 'C:\\')
    const core = new WorkerCore({
      fsFor: () =>
        broken
          ? {
              ...good,
              lstat: () => {
                throw new TypeError('boom')
              },
            }
          : good,
      post: (m) => sent.push(m),
      now: () => 0,
    })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: null })
    for (let i = 0; i < 200; i += 1) await new Promise((r) => setImmediate(r))
    broken = true
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: ['Users'] })
    for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r))
    expect(sent.at(-1)).toEqual({ t: 'ended', rootId: 'c', at: ['Users'], reason: 'failed' })
    core.handle({ t: 'has', nonce: 8, rootId: 'c', at: ['Users', 'demo'], folder: true })
    expect(sent.at(-1)).toEqual({ t: 'has', nonce: 8, found: true })
  })

  it('says denied and not-found for a root it cannot read', async () => {
    const { core, sent, settle } = rig({ 'C:\\': memDir({}, { denied: true }) })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: null })
    await settle()
    expect(sent.at(-1)).toMatchObject({ t: 'ended', reason: 'denied' })
    core.handle({ t: 'scan', rootId: 'c', path: 'C:\\', at: ['nowhere'] })
    await settle()
    expect(sent.at(-1)).toMatchObject({ t: 'ended', reason: 'not-found' })
  })
})
