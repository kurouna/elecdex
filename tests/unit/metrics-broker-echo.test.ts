import { EventEmitter } from 'node:events'
import { CH } from '@shared/channels'
import { type Settings, SettingsSchema } from '@shared/settings'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * settings.json's `network.pingHost` (issue #47) reaches the collector as a message, before what
 * to read and again on every change. The collector is never restarted for it: a restart would
 * lose every reading it holds.
 */

class FakeCollector extends EventEmitter {
  postMessage = vi.fn()
  kill = vi.fn()
}

const forks = vi.hoisted(() => ({ made: [] as unknown[] }))

const { ipcMain, bus } = await vi.hoisted(async () =>
  (await import('./support/electron-ipc')).fakeIpcMain(),
)

vi.mock('electron', () => ({
  ipcMain,
  utilityProcess: {
    fork: () => {
      const child = new FakeCollector()
      forks.made.push(child)
      return child
    },
  },
}))

const { registerMetricsIpc } = await import('../../src/main/metrics/broker.js')

const page = () => ({ isDestroyed: () => false, send: vi.fn(), on: () => {}, once: () => {} })

const last = (): FakeCollector => forks.made.at(-1) as FakeCollector
const told = (child: FakeCollector) => child.postMessage.mock.calls.map((c) => c[0])

/** A settings handle whose file can be changed under it. */
function fakeSettings(pingHost: string) {
  let current: Settings = SettingsSchema.parse({ network: { pingHost } })
  const handlers: ((s: Settings) => void)[] = []
  return {
    current: () => current,
    onChange: (handler: (s: Settings) => void) => {
      handlers.push(handler)
    },
    change: (patch: Partial<Settings>) => {
      current = { ...current, ...patch }
      for (const handler of handlers) handler(current)
    },
  }
}

let ipc: { dispose: () => void }

beforeEach(() => {
  vi.useFakeTimers()
  forks.made.length = 0
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  ipc.dispose()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the internet echo host', () => {
  it('is told to a new collector before what to read', () => {
    ipc = registerMetricsIpc(fakeSettings('223.5.5.5'))
    bus.emit(CH.metrics.subscribe, { sender: page() }, 'net.ping')
    expect(told(last())).toEqual([
      { t: 'echoHost', host: '223.5.5.5' },
      { t: 'active', ids: ['net.ping'] },
    ])
  })

  it('goes to the running collector when it changes, and only then', () => {
    const settings = fakeSettings('1.1.1.1')
    ipc = registerMetricsIpc(settings)
    bus.emit(CH.metrics.subscribe, { sender: page() }, 'net.ping')
    last().postMessage.mockClear()

    settings.change({ theme: 'amber' })
    expect(told(last())).toEqual([])

    settings.change({ network: { pingHost: '119.29.29.29' } })
    expect(told(last())).toEqual([{ t: 'echoHost', host: '119.29.29.29' }])
    expect(forks.made).toHaveLength(1)
    expect(last().kill).not.toHaveBeenCalled()
  })

  // The last echo was to the old host: a pane opened now waits for one to the new host rather
  // than show the old one's time, or its run of losses, under the new name.
  it('drops the echoes kept for the old host, and nothing else', () => {
    const settings = fakeSettings('1.1.1.1')
    ipc = registerMetricsIpc(settings)
    bus.emit(CH.metrics.subscribe, { sender: page() }, 'net.ping')
    bus.emit(CH.metrics.subscribe, { sender: page() }, 'cpu.load')
    for (const id of ['net.ping', 'net.wifi', 'net.ethernet', 'cpu.load'])
      last().emit('message', { t: 'sample', id, at: 1, data: { id } })

    settings.change({ network: { pingHost: '119.29.29.29' } })
    const later = page()
    for (const id of ['net.ping', 'net.wifi', 'net.ethernet', 'cpu.load'])
      bus.emit(CH.metrics.subscribe, { sender: later }, id)
    const sent = later.send.mock.calls.map((c) => (c[1] as { id: string }).id)
    expect(sent).toEqual(['cpu.load'])
  })

  it('is told again to a collector started after one was lost', () => {
    const settings = fakeSettings('1.1.1.1')
    ipc = registerMetricsIpc(settings)
    bus.emit(CH.metrics.subscribe, { sender: page() }, 'net.ping')
    settings.change({ network: { pingHost: '223.5.5.5' } })
    last().emit('exit', 1)
    vi.advanceTimersByTime(1000)
    expect(forks.made).toHaveLength(2)
    expect(told(last())[0]).toEqual({ t: 'echoHost', host: '223.5.5.5' })
  })
})
