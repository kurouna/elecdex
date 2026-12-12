import { describe, expect, it } from 'vitest'
import { settingsSections } from '../../src/renderer/settings-sections.js'

/**
 * The settings dialog's sections, which the action palette offers too. The order is the one
 * SettingsDialog.svelte had before the list moved out of it.
 */

describe('settingsSections', () => {
  // The window section is there on every machine, with or without anything to run in the
  // background: the display elecdex opens on is chosen there (issue #48).
  it('lists the sections in the dialog’s order', () => {
    expect(settingsSections().map((s) => s.id)).toEqual([
      'general',
      'window',
      'keyboard',
      'alerts',
      'ai',
      'plugins',
      'updates',
    ])
  })

  it('labels each section by its id', () => {
    for (const section of settingsSections()) {
      expect(section.label).toBe(section.id)
    }
  })
})
