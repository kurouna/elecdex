/**
 * The settings dialog's sections, in its order: the dialog draws them, and the action palette
 * offers each as a row that opens the dialog there (docs/palette.md Q4).
 */

export type SettingsSection =
  | 'general'
  | 'window'
  | 'keyboard'
  | 'alerts'
  | 'ai'
  | 'plugins'
  | 'updates'

export function settingsSections(): Array<{ id: SettingsSection; label: string }> {
  return [
    { id: 'general', label: 'general' },
    // On every machine: the display elecdex opens on is chosen there. What it
    // offers for running in the background differs by platform, and on Linux by
    // the desktop (SettingsDialog.svelte asks `backgroundOffered`).
    { id: 'window', label: 'window' },
    { id: 'keyboard', label: 'keyboard' },
    { id: 'alerts', label: 'alerts' },
    { id: 'ai', label: 'ai' },
    { id: 'plugins', label: 'plugins' },
    { id: 'updates', label: 'updates' },
  ]
}
