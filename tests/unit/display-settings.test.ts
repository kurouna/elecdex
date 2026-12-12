import { describe, expect, it } from 'vitest'
import { applySettingsPatch, SettingsSchema } from '../../src/shared/settings'

/**
 * settings.json's `window.display` (issue #48): the display elecdex opens on, counted from the
 * left from 1, or null for the primary display. Read at launch only. A value that is not such a
 * number reads as null, and costs nothing else in the file.
 */

const base = () => SettingsSchema.parse({})

describe('window.display', () => {
  it('is the primary display when nothing is set', () => {
    expect(base().window.display).toBeNull()
  })

  it('reads the display settings.json names', () => {
    expect(SettingsSchema.parse({ window: { display: 2 } }).window.display).toBe(2)
  })

  it.each([0, -1, 1.5, 17, '2', true, {}])('reads %j as the primary display', (display) => {
    expect(SettingsSchema.parse({ window: { display } }).window.display).toBeNull()
  })

  it('keeps every other setting when it is not usable', () => {
    const read = SettingsSchema.safeParse({
      theme: 'amber',
      window: { display: 'second', closeToTray: true },
    })
    expect(read.success).toBe(true)
    expect(read.data?.theme).toBe('amber')
    expect(read.data?.window.closeToTray).toBe(true)
    expect(read.data?.window.display).toBeNull()
  })

  it('takes a patch from the settings dialog, and back to the primary display', () => {
    const second = applySettingsPatch(base(), { window: { display: 2 } })
    expect(second?.window.display).toBe(2)
    expect(second?.window.closeToTray).toBe(false)
    if (second === null) throw new Error('the patch was refused')
    expect(applySettingsPatch(second, { window: { display: null } })?.window.display).toBeNull()
  })

  it.each([0, 1.5, 'x'])(
    'refuses a patch to %j rather than store the primary display',
    (display) => {
      const second = applySettingsPatch(base(), { window: { display: 2 } })
      if (second === null) throw new Error('the patch was refused')
      expect(applySettingsPatch(second, { window: { display } })).toBeNull()
    },
  )
})
