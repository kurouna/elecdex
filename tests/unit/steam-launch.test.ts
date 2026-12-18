import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { FAIL_WINDOW_MS, type LaunchDeps, runLaunch } from '../../src/main/steam/launch.js'
import type { LaunchPlan } from '../../src/main/steam/platform/types.js'
import { resolveProgram } from '../../src/main/steam/programs.js'

/** Carrying out a launch (docs/steam.md §11.2), with a made-up child process and clock. */

const fileAt = (paths: string[]) => async (file: string) => {
  if (!paths.includes(file)) throw Object.assign(new Error('absent'), { code: 'ENOENT' })
  return { isFile: true, isDirectory: false, size: 1, mtimeMs: 0, mode: 0o755 }
}

describe('resolveProgram', () => {
  it('looks on PATH first, then at the fixed places, and never in a relative PATH entry', async () => {
    const stat = fileAt(['/usr/local/bin/steam', '/usr/games/steam', 'bin/steam'])
    expect(
      await resolveProgram('steam', ['/usr/games/steam'], {
        env: { PATH: 'bin:/usr/local/bin' },
        stat,
      }),
    ).toEqual({
      path: '/usr/local/bin/steam',
      via: 'PATH',
    })
    expect(
      await resolveProgram('steam', ['/usr/games/steam'], { env: { PATH: '/usr/bin' }, stat }),
    ).toEqual({
      path: '/usr/games/steam',
      via: 'fixed path',
    })
    expect(await resolveProgram('flatpak', ['/usr/bin/flatpak'], { env: {}, stat })).toBeNull()
  })

  it('takes no file without an execute bit', async () => {
    const stat = async () => ({
      isFile: true,
      isDirectory: false,
      size: 1,
      mtimeMs: 0,
      mode: 0o644,
    })
    expect(await resolveProgram('steam', [], { env: { PATH: '/usr/bin' }, stat })).toBeNull()
  })
})

function harness(over: Partial<LaunchDeps> = {}) {
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() })
  const timers: (() => void)[] = []
  const unrefTimer = vi.fn()
  const deps: LaunchDeps = {
    env: { PATH: '/usr/bin' },
    home: '/home/ada',
    stat: fileAt(['/usr/bin/steam']),
    spawn: vi.fn(() => child),
    openExternal: vi.fn(async () => {}),
    protocolApp: () => 'Steam',
    setTimer: (fn) => {
      timers.push(fn)
      return { unref: unrefTimer }
    },
    clearTimer: () => {},
    ...over,
  }
  return { child, timers, deps, unrefTimer }
}

const SPAWN: LaunchPlan = { kind: 'spawn', argv: ['steam', 'steam://rungameid/10'], fallbacks: [] }

describe('runLaunch', () => {
  it('hands steam:// to the OS when an app takes it, and refuses when none does', async () => {
    const h = harness()
    expect(await runLaunch({ kind: 'external', url: 'steam://rungameid/10' }, h.deps)).toEqual({
      ok: true,
    })
    expect(h.deps.openExternal).toHaveBeenCalledWith('steam://rungameid/10')
    const none = harness({ protocolApp: () => '' })
    expect(await runLaunch({ kind: 'external', url: 'steam://rungameid/10' }, none.deps)).toEqual({
      ok: false,
      error: 'no app handles steam://',
    })
    expect(none.deps.openExternal).not.toHaveBeenCalled()
  })

  it('says why the OS refused steam://, and a program that could not be started at all', async () => {
    const refused = harness({
      openExternal: vi.fn(async () => Promise.reject(new Error('the user cancelled'))),
    })
    expect(
      await runLaunch({ kind: 'external', url: 'steam://rungameid/10' }, refused.deps),
    ).toEqual({ ok: false, error: 'the user cancelled' })
    const thrown = harness({
      spawn: vi.fn(() => {
        throw new Error('spawn EACCES')
      }),
    })
    expect(await runLaunch(SPAWN, thrown.deps)).toEqual({
      ok: false,
      error: 'steam: spawn EACCES',
    })
  })

  it('says a program found nowhere is not found, before starting anything', async () => {
    const h = harness({ stat: fileAt([]) })
    expect(await runLaunch(SPAWN, h.deps)).toEqual({ ok: false, error: 'steam: command not found' })
    expect(h.deps.spawn).not.toHaveBeenCalled()
  })

  it('starts the program found at a fixed place when PATH lacks it, and lets it go', async () => {
    const h = harness({ env: { PATH: '/nowhere' }, stat: fileAt(['/usr/games/steam']) })
    const result = runLaunch({ ...SPAWN, fallbacks: ['/usr/games/steam'] }, h.deps)
    await vi.waitFor(() =>
      // In the home folder: elecdex's own working folder may be gone, which fails the spawn.
      expect(h.deps.spawn).toHaveBeenCalledWith(
        '/usr/games/steam',
        ['steam://rungameid/10'],
        '/home/ada',
      ),
    )
    expect(h.child.unref).toHaveBeenCalled()
    h.child.emit('spawn')
    h.child.emit('exit', 0)
    expect(await result).toEqual({ ok: true })
  })

  it('fails on ENOENT, and on an error exit within the window', async () => {
    const a = harness()
    const first = runLaunch(SPAWN, a.deps)
    await vi.waitFor(() => expect(a.deps.spawn).toHaveBeenCalled())
    a.child.emit('error', new Error('spawn steam ENOENT'))
    expect(await first).toEqual({ ok: false, error: 'steam: spawn steam ENOENT' })

    const b = harness()
    const second = runLaunch(SPAWN, b.deps)
    await vi.waitFor(() => expect(b.deps.spawn).toHaveBeenCalled())
    b.child.emit('spawn')
    b.child.emit('exit', 1)
    expect(await second).toEqual({ ok: false, error: 'steam ended with 1' })

    const c = harness()
    const third = runLaunch(SPAWN, c.deps)
    await vi.waitFor(() => expect(c.deps.spawn).toHaveBeenCalled())
    c.child.emit('spawn')
    c.child.emit('exit', null, 'SIGKILL')
    expect(await third).toEqual({ ok: false, error: 'steam ended with SIGKILL' })
  })

  it('hears an error after it settled, so none is thrown from the child', async () => {
    const h = harness()
    const result = runLaunch(SPAWN, h.deps)
    await vi.waitFor(() => expect(h.deps.spawn).toHaveBeenCalled())
    h.child.emit('spawn')
    h.timers[0]?.()
    expect(await result).toEqual({ ok: true })
    expect(() => h.child.emit('error', new Error('late'))).not.toThrow()
  })

  it('counts as started past the window, and looks no more at how it ends; the wait holds nothing open', async () => {
    const h = harness()
    const result = runLaunch(SPAWN, h.deps)
    await vi.waitFor(() => expect(h.deps.spawn).toHaveBeenCalled())
    h.child.emit('spawn')
    expect(h.unrefTimer).toHaveBeenCalled()
    h.timers[0]?.()
    expect(await result).toEqual({ ok: true })
    h.child.emit('exit', 1)
    expect(FAIL_WINDOW_MS).toBe(1500)
  })
})
