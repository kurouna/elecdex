import { describe, expect, it } from 'vitest'
import { applySettingsPatch, SettingsSchema } from '../../src/shared/settings'

/**
 * settings.json's `network.pingHost` (issue #47): the internet echo's host, for places where
 * 1.1.1.1 does not answer. What is not usable reads as the default, never as a broken file.
 */

const base = () => SettingsSchema.parse({})

describe('network settings', () => {
  it('echo 1.1.1.1 when nothing is set', () => {
    expect(base().network).toEqual({ pingHost: '1.1.1.1' })
  })

  it('read the host settings.json names', () => {
    expect(SettingsSchema.parse({ network: { pingHost: '223.5.5.5' } }).network.pingHost).toBe(
      '223.5.5.5',
    )
  })

  it.each([
    ['a name', { pingHost: 'dns.alidns.com' }],
    ['a number', { pingHost: 5 }],
    ['a padded address', { pingHost: ' 1.1.1.1' }],
    ['null', { pingHost: null }],
  ])('read %s as the default', (_what, network) => {
    expect(SettingsSchema.parse({ network }).network.pingHost).toBe('1.1.1.1')
  })

  // A broken `network` must not cost the whole file: every other setting would fall back too.
  it.each([5, null, 'x', []])('keep the rest of the file when `network` is %j', (network) => {
    const read = SettingsSchema.safeParse({ theme: 'amber', network })
    expect(read.success).toBe(true)
    expect(read.data?.theme).toBe('amber')
    expect(read.data?.network).toEqual({ pingHost: '1.1.1.1' })
  })

  it('take a patch from the settings dialog', () => {
    const next = applySettingsPatch(base(), { network: { pingHost: '119.29.29.29' } })
    expect(next?.network.pingHost).toBe('119.29.29.29')
    expect(next?.theme).toBe(base().theme)
  })

  // A patch is what someone just typed: refused, so the host set before stays, rather than
  // quietly put back to the default.
  it.each(['example.com', '1.1.1', 5])('refuse a patch to %j', (pingHost) => {
    const current = applySettingsPatch(base(), { network: { pingHost: '223.5.5.5' } })
    if (current === null) throw new Error('the first patch was refused')
    expect(applySettingsPatch(current, { network: { pingHost } })).toBeNull()
  })
})
