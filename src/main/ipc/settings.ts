import {
  existsSync,
  type FSWatcher,
  mkdirSync,
  readdirSync,
  readFileSync,
  unwatchFile,
  watch,
  watchFile,
} from 'node:fs'
import path from 'node:path'
import type { ThemeCatalog } from '@shared/api'
import { CH } from '@shared/channels'
import {
  applySettingsPatch,
  defaultSettings,
  type Settings,
  SettingsSchema,
} from '@shared/settings'
import {
  BUILTIN_THEMES,
  mergeThemes,
  type Theme,
  type ThemeProblem,
  ThemeSchema,
} from '@shared/theme'
import { app, shell } from 'electron'
import { appWindows } from '../app-windows.js'
import { JsonStore } from '../store/json-store.js'
import { registerTable } from './table.js'

/**
 * Settings and themes.
 *
 * Both are files the user may edit by hand while the app runs - settings.json,
 * and theme files in the themes/ folder - so both are watched and every change
 * is pushed to every window. A half-saved edit that does not parse is ignored
 * until the next save rather than quarantined, because an editor writing the
 * file is not a corrupt file. A file that is invalid at startup stays in place
 * too (the defaults apply until it is fixed), and a change from the UI first
 * copies a broken file to settings.json.bak, so a hand edit is never lost.
 */

/** Editors write in bursts: a truncate, a write, a rename. Settle before reading. */
const RELOAD_DEBOUNCE_MS = 150

/**
 * settings.json is also checked by modification time this often. fs.watch misses
 * events on some Windows setups (seen on CI runners); one stat a second is the
 * cost of never missing a hand edit.
 */
const SETTINGS_POLL_MS = 1000

/** A file caught mid-write is read again this many times before giving up until the next change. */
const UNREADABLE_RETRIES = 3
const UNREADABLE_RETRY_MS = 400

export interface SettingsHandle {
  dispose: () => void
  /** The settings in effect now. */
  current: () => Settings
  /** Called after every change, from the UI or a hand edit. */
  onChange: (handler: (settings: Settings) => void) => void
  /** Absolute path of settings.json. */
  file: string
  /**
   * Main's own change, past `applySettingsPatch` (which keeps the page from setting it): the STEAM
   * pane's `steam.root`, chosen in the OS's folder dialog (docs/steam.md §4.4). Checked against
   * the schema, then saved and sent as a page's patch is. Null when the result is not valid or
   * could not be saved (the file unreadable since it was loaded, the disk refusing it): nothing
   * changes then, in memory or on disk.
   */
  write: (next: (current: Settings) => Settings) => Settings | null
}

export function registerSettingsIpc(): SettingsHandle {
  const userData = app.getPath('userData')
  const settingsFile = path.join(userData, 'settings.json')
  const themesDir = path.join(userData, 'themes')

  const store = new JsonStore<Settings>({
    file: settingsFile,
    schema: SettingsSchema,
    makeDefault: defaultSettings,
    // A broken settings.json stays where the user left it; see JsonStore.
    keepInvalid: true,
    // Read again by itself after a failed read (held open at start): the file it then has is
    // taken in as a refused write's is.
    readAgain: (read) => take(read),
  })
  let settings = store.read()
  let catalog = loadThemes(themesDir)

  const listeners = new Set<(settings: Settings) => void>()
  const notify = (): void => {
    for (const listener of listeners) {
      // One module's fault leaves the others told, and the change made: it is said, not thrown.
      try {
        listener(settings)
      } catch (error) {
        console.error('[elecdex] a settings listener failed', error)
      }
    }
  }

  const broadcast = (channel: string, payload: unknown): void => {
    for (const win of appWindows()) {
      if (!win.webContents.isDestroyed()) win.webContents.send(channel, payload)
    }
  }

  /** A change made here, from the page or from main: saved, sent to every window, and told. */
  const commit = (next: Settings): void => {
    // Saved first: a refused write (the file could not be read when it was loaded) leaves what is
    // held, and shown, as it was. Read again then, the file is taken in place of the default.
    store.writeHeld(next, take)
    announce(next)
  }

  /** Held, sent to the windows and told to main's modules: what follows a save. */
  const announce = (next: Settings): void => {
    settings = next
    broadcast(CH.settings.changed, settings)
    notify()
  }

  let retry: NodeJS.Timeout | undefined
  /** The file, read again after a failed read, kept in place of the default. */
  const take = (read: Settings): void => {
    settings = read
    broadcast(CH.settings.changed, settings)
    notify()
  }

  const reloadSettings = (attempt = 0): void => {
    clearTimeout(retry)
    const next = readSettingsQuietly(settingsFile)
    if (next === null) {
      // Half-written, or locked for a moment by the editor or a virus scanner.
      if (attempt < UNREADABLE_RETRIES) {
        retry = setTimeout(() => reloadSettings(attempt + 1), UNREADABLE_RETRY_MS)
      }
      return
    }
    if (JSON.stringify(next) === JSON.stringify(settings)) return
    settings = next
    // The store reads it too: a read that failed before (the file held open at start) is
    // settled by this one, and the next change, made from the file, is saved.
    store.invalidate()
    store.read()
    broadcast(CH.settings.changed, settings)
    notify()
  }

  const reloadThemes = (): void => {
    const next = loadThemes(themesDir)
    if (JSON.stringify(next) === JSON.stringify(catalog)) return
    catalog = next
    broadcast(CH.themes.changed, catalog)
  }

  const watchers: FSWatcher[] = []
  const timers = new Map<string, NodeJS.Timeout>()
  const debounced = (key: string, fn: () => void) => () => {
    const pending = timers.get(key)
    if (pending) clearTimeout(pending)
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key)
        fn()
      }, RELOAD_DEBOUNCE_MS),
    )
  }

  try {
    mkdirSync(themesDir, { recursive: true })
    // Watch the folder, not the file: editors that save by renaming a temp file
    // over the original would leave a file watcher attached to a deleted inode.
    watchers.push(
      watch(userData, { persistent: false }, (_event, name) => {
        if (name === 'settings.json') debounced('settings', () => reloadSettings())()
      }),
      watch(themesDir, { persistent: false }, debounced('themes', reloadThemes)),
    )
    watchFile(settingsFile, { persistent: false, interval: SETTINGS_POLL_MS }, (now, before) => {
      if (now.mtimeMs !== before.mtimeMs) debounced('settings', () => reloadSettings())()
    })
  } catch (error) {
    console.warn('[elecdex] settings will not reload live:', error)
  }

  const unregister = registerTable({
    handle: {
      [CH.settings.get]: () => settings,

      [CH.settings.patch]: (_event, raw: unknown): Settings => {
        const next = applySettingsPatch(settings, raw)
        if (next !== null) commit(next)
        return settings
      },

      [CH.themes.list]: (): ThemeCatalog => catalog,
      [CH.themes.reveal]: () => shell.showItemInFolder(themesDir),
      // Opens settings.json in the user's editor, for things the UI does not edit yet.
      [CH.settings.openFile]: async () => {
        if (!existsSync(settingsFile)) store.write(settings)
        const error = await shell.openPath(settingsFile)
        return error === '' ? null : error
      },
    },
  })

  return {
    current: () => settings,
    onChange: (handler) => {
      listeners.add(handler)
    },
    file: settingsFile,
    write: (change) => {
      const parsed = SettingsSchema.safeParse(change(settings))
      if (!parsed.success) return null
      try {
        store.writeHeld(parsed.data, take)
      } catch {
        // Saved before held: a refused save leaves the settings as they were.
        return null
      }
      announce(parsed.data)
      return settings
    },
    dispose: () => {
      for (const watcher of watchers) watcher.close()
      unwatchFile(settingsFile)
      clearTimeout(retry)
      for (const timer of timers.values()) clearTimeout(timer)
      store.dispose()
      unregister()
    },
  }
}

function readSettingsQuietly(file: string): Settings | null {
  try {
    const parsed = SettingsSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** Built-in themes plus every valid *.json in the themes folder. */
export function loadThemes(dir: string): ThemeCatalog {
  const user: Theme[] = []
  const problems: ThemeProblem[] = []
  let files: string[] = []
  try {
    files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.json'))
  } catch {
    // No folder yet: built-ins only.
  }
  for (const file of files.sort()) {
    try {
      const parsed = ThemeSchema.safeParse(JSON.parse(readFileSync(path.join(dir, file), 'utf8')))
      if (parsed.success) {
        user.push(parsed.data)
      } else {
        problems.push({
          file,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        })
      }
    } catch (error) {
      problems.push({ file, message: error instanceof Error ? error.message : String(error) })
    }
  }
  return { themes: mergeThemes(BUILTIN_THEMES, user), problems }
}
