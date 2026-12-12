import { describe, expect, it } from 'vitest'
import { echoFollowingHost, pingHostFrom } from '../../src/services/metrics/ping-host.js'
import { DEFAULT_ECHO_HOST, isEchoHost } from '../../src/shared/echo-host.js'

/**
 * The internet echo's host: `network.pingHost` from settings.json (issue #47), 1.1.1.1 when it is
 * absent or not usable, and in the tests a loopback address `ELECDEX_PING_HOST` names, so that no
 * echo leaves the machine during a run (found by the e2e no-external contract, 2026-10-23).
 */
describe('isEchoHost', () => {
  it.each([
    '1.1.1.1',
    '223.5.5.5',
    '119.29.29.29',
    '8.8.8.8',
    '192.168.1.1',
    '10.0.0.1',
    '127.0.0.2',
    '223.255.255.255',
    '1.0.0.0',
  ])('takes %s', (value) => {
    expect(isEchoHost(value)).toBe(true)
  })

  it.each([
    // Not IPv4: names need a lookup that can fail apart from the line, and the Windows route
    // to the host (ethernet/windows.ts) reads only IPv4.
    'dns.alidns.com',
    'localhost',
    '::1',
    '2400:3200::1',
    // Not a host an echo can go to.
    '0.0.0.0',
    '0.1.2.3',
    '224.0.0.1',
    '239.255.255.250',
    '240.0.0.1',
    '255.255.255.255',
    // Not written the one way: a leading zero is octal to ping and to .NET.
    '010.0.0.1',
    '1.1.1.01',
    '1.1.1',
    '1.1.1.1.1',
    '1.1.1.256',
    ' 1.1.1.1',
    '1.1.1.1 ',
    '1.1.1.1\n',
    '',
    // What would reach the PowerShell script or ping's arguments.
    "1.1.1.1'; Remove-Item",
    '-f',
    '1.1.1.1 -f',
  ])('refuses %j', (value) => {
    expect(isEchoHost(value)).toBe(false)
  })

  it.each([undefined, null, 1, {}, ['1.1.1.1']])('refuses %j, which is not text', (value) => {
    expect(isEchoHost(value)).toBe(false)
  })
})

describe('pingHostFrom', () => {
  it('is 1.1.1.1 when nothing is set', () => {
    expect(pingHostFrom(undefined)).toBe('1.1.1.1')
    expect(pingHostFrom(undefined, undefined)).toBe('1.1.1.1')
    expect(DEFAULT_ECHO_HOST).toBe('1.1.1.1')
  })

  it('takes the host settings.json names', () => {
    expect(pingHostFrom(undefined, '223.5.5.5')).toBe('223.5.5.5')
  })

  it.each(['example.com', '0.0.0.0', "1.1.1.1'; x", 5])(
    'echoes the default for a setting of %j, rather than stopping the collector',
    (value) => {
      expect(pingHostFrom(undefined, value)).toBe('1.1.1.1')
    },
  )

  it.each(['127.0.0.1', '127.1.2.3', '::1'])('takes the loopback address %s', (host) => {
    expect(pingHostFrom(host)).toBe(host)
  })

  it.each([
    '8.8.8.8',
    'example.com',
    'localhost',
    '127.0.0.256',
    '127.0.0',
    '',
    "127.0.0.1'; Remove-Item",
    '::2',
  ])('ignores %j in the variable and echoes the setting or the default', (value) => {
    expect(pingHostFrom(value)).toBe('1.1.1.1')
    expect(pingHostFrom(value, '223.5.5.5')).toBe('223.5.5.5')
  })

  // The tests' variable keeps every echo on this machine whatever a spec writes in settings.json:
  // a setting is taken then only if it is loopback too.
  it('keeps the tests on loopback: the variable wins over a setting that leaves the machine', () => {
    expect(pingHostFrom('127.0.0.1', '223.5.5.5')).toBe('127.0.0.1')
    expect(pingHostFrom('127.0.0.1', 'nonsense')).toBe('127.0.0.1')
    expect(pingHostFrom('127.0.0.1', '127.0.0.2')).toBe('127.0.0.2')
  })
})

/**
 * An echo to a host that was changed while the echo was on its way is the old host's: it is sent
 * again to the new one rather than come back as the reading (Linux and macOS, where the network
 * status pane's echo waits for its answer). Found in review: the old host's sample reached the
 * panes just after the broker had dropped the one it kept.
 */
describe('echoFollowingHost', () => {
  it('echoes the host there is now', async () => {
    const asked: string[] = []
    const got = await echoFollowingHost(
      () => '1.1.1.1',
      async (host) => {
        asked.push(host)
        return 9
      },
    )
    expect(got).toEqual({ host: '1.1.1.1', result: 9 })
    expect(asked).toEqual(['1.1.1.1'])
  })

  it('echoes again, to the new host, when the host changed on the way', async () => {
    let host = '1.1.1.1'
    const asked: string[] = []
    const got = await echoFollowingHost(
      () => host,
      async (to) => {
        asked.push(to)
        if (to === '1.1.1.1') host = '223.5.5.5'
        return to === '1.1.1.1' ? null : 12
      },
    )
    expect(asked).toEqual(['1.1.1.1', '223.5.5.5'])
    expect(got).toEqual({ host: '223.5.5.5', result: 12 })
  })
})
