import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The internet echo's host changed while a reading was on its way (issue #47, Linux and macOS).
 * The Wi-Fi and Ethernet readers took the host as their reading began and pinged it once the
 * adapters had been read: a change in between started the long-lived ping to the old host again
 * and sent the old host's echo out under the new setting, until the next reading switched back.
 */

const pings = vi.hoisted(() => ({ reads: [] as string[] }))
const links = vi.hoisted(() => ({ release: () => {}, pending: null as Promise<void> | null }))

/** The adapters are read only when the test lets them be. */
function readLater<T>(value: T): () => Promise<T> {
  return () => {
    links.pending = new Promise<void>((resolve) => {
      links.release = resolve
    })
    return links.pending.then(() => value)
  }
}

vi.mock('../../src/services/metrics/wifi/ping-stream.js', () => ({
  PingStream: class {
    read(host: string) {
      pings.reads.push(host)
      return 5
    }
    peek() {
      return undefined
    }
    end() {}
  },
  gatewayEchoes: () => [],
  endAllPings: () => {},
}))
vi.mock('../../src/services/metrics/wifi/linux.js', () => ({
  LinuxWifiReader: class {
    read = readLater([])
  },
}))
vi.mock('../../src/services/metrics/wifi/darwin.js', () => ({
  DarwinWifiReader: class {
    read = readLater([])
  },
}))
vi.mock('../../src/services/metrics/ethernet/linux.js', () => ({
  LinuxEtherReader: class {
    read = readLater([])
  },
}))
vi.mock('../../src/services/metrics/ethernet/darwin.js', () => ({
  DarwinEtherReader: class {
    read = readLater([])
  },
}))

const { readWifi } = await import('../../src/services/metrics/wifi/index.js')
const { readEthernet } = await import('../../src/services/metrics/ethernet/index.js')

beforeEach(() => {
  pings.reads.length = 0
})

describe.each([
  ['Wi-Fi', readWifi],
  ['Ethernet', readEthernet],
] as const)('the %s reader, when the host changes while the adapters are read', (_pane, read) => {
  it('echoes the new host, and never the old one again', async () => {
    let host = '1.1.1.1'
    const reading = read(null, () => host)
    await vi.waitFor(() => expect(links.pending).not.toBeNull())
    host = '223.5.5.5'
    links.release()
    const net = await reading
    expect(pings.reads).toEqual(['223.5.5.5'])
    expect(net.probe?.host).toBe('223.5.5.5')
    links.pending = null
  })
})
