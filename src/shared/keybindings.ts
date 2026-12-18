/**
 * App-wide keyboard shortcuts: the actions, their default chords, and the
 * user's overrides from settings.json.
 *
 * A chord is written as modifiers plus a KeyboardEvent.code - "Ctrl+Shift+KeyA",
 * "F11" - so it names a physical key and means the same on every keyboard
 * layout. "Ctrl" matches Ctrl or Cmd, as the shortcuts always have, so one
 * setting works on macOS too.
 *
 * Shortcuts are taken before the focused terminal sees the key, so a chord must
 * never be something a shell needs typed: every chord has Ctrl, Alt or Cmd, or
 * is a function key.
 */

export const KEYBINDING_ACTIONS = [
  { id: 'pane.add', label: 'Add a pane', chord: 'Ctrl+Shift+KeyA' },
  { id: 'pane.splitRight', label: 'Split right', chord: 'Ctrl+Shift+KeyE' },
  { id: 'pane.splitDown', label: 'Split down', chord: 'Ctrl+Shift+KeyO' },
  { id: 'pane.newTab', label: 'New tab', chord: 'Ctrl+Shift+KeyT' },
  { id: 'pane.close', label: 'Close pane', chord: 'Ctrl+Shift+KeyW' },
  { id: 'pane.zoom', label: 'Bring the pane forward', chord: 'Ctrl+Shift+KeyZ' },
  { id: 'focus.next', label: 'Focus next pane', chord: 'Ctrl+Shift+BracketRight' },
  { id: 'focus.previous', label: 'Focus previous pane', chord: 'Ctrl+Shift+BracketLeft' },
  // By where the panes are (shared/layout-direction.ts); with nothing that way the key goes to
  // the pane, where a shell selects by word (user decision 2026-10-29).
  { id: 'focus.left', label: 'Focus the pane to the left', chord: 'Ctrl+Shift+ArrowLeft' },
  { id: 'focus.right', label: 'Focus the pane to the right', chord: 'Ctrl+Shift+ArrowRight' },
  { id: 'focus.up', label: 'Focus the pane above', chord: 'Ctrl+Shift+ArrowUp' },
  { id: 'focus.down', label: 'Focus the pane below', chord: 'Ctrl+Shift+ArrowDown' },
  { id: 'layout.reset', label: 'Reset layout', chord: 'Ctrl+Shift+Backspace' },
  { id: 'layout.saved', label: 'Saved layouts', chord: 'Ctrl+Shift+KeyG' },
  // The first ten saved arrangements, the tenth on 0, by position in the list - which is why the
  // dialog can reorder them. An action whose slot is empty leaves the keys to the
  // focused pane.
  { id: 'layout.saved1', label: 'Apply the 1st saved layout', chord: 'Ctrl+Shift+Digit1' },
  { id: 'layout.saved2', label: 'Apply the 2nd saved layout', chord: 'Ctrl+Shift+Digit2' },
  { id: 'layout.saved3', label: 'Apply the 3rd saved layout', chord: 'Ctrl+Shift+Digit3' },
  { id: 'layout.saved4', label: 'Apply the 4th saved layout', chord: 'Ctrl+Shift+Digit4' },
  { id: 'layout.saved5', label: 'Apply the 5th saved layout', chord: 'Ctrl+Shift+Digit5' },
  { id: 'layout.saved6', label: 'Apply the 6th saved layout', chord: 'Ctrl+Shift+Digit6' },
  { id: 'layout.saved7', label: 'Apply the 7th saved layout', chord: 'Ctrl+Shift+Digit7' },
  { id: 'layout.saved8', label: 'Apply the 8th saved layout', chord: 'Ctrl+Shift+Digit8' },
  { id: 'layout.saved9', label: 'Apply the 9th saved layout', chord: 'Ctrl+Shift+Digit9' },
  // One per preset (shared/layout-presets.ts), by its id rather than its place, so
  // a key the user moved stays on the same preset when presets are added. Each
  // goes to the layout made from the preset, or adds one, as the dialog's card does.
  { id: 'layout.preset.standard', label: 'Go to the standard preset', chord: 'Ctrl+Shift+F1' },
  { id: 'layout.preset.network', label: 'Go to the network preset', chord: 'Ctrl+Shift+F2' },
  { id: 'layout.preset.earth', label: 'Go to the earth preset', chord: 'Ctrl+Shift+F3' },
  { id: 'layout.preset.dev', label: 'Go to the dev preset', chord: 'Ctrl+Shift+F4' },
  { id: 'layout.preset.media', label: 'Go to the media preset', chord: 'Ctrl+Shift+F5' },
  { id: 'layout.preset.desk', label: 'Go to the desk preset', chord: 'Ctrl+Shift+F6' },
  { id: 'layout.preset.ai', label: 'Go to the ai preset', chord: 'Ctrl+Shift+F7' },
  { id: 'layout.preset.cockpit', label: 'Go to the cockpit preset', chord: 'Ctrl+Shift+F8' },
  { id: 'layout.preset.retro', label: 'Go to the retro preset', chord: 'Ctrl+Shift+F9' },
  { id: 'layout.preset.cloud', label: 'Go to the cloud preset', chord: 'Ctrl+Shift+F10' },
  { id: 'layout.preset.blank', label: 'Go to the blank preset', chord: 'Ctrl+Shift+F11' },
  { id: 'launcher.focus', label: 'Search the launcher', chord: 'Ctrl+Shift+KeyL' },
  { id: 'steam.focus', label: 'Search the Steam library', chord: 'Ctrl+Shift+KeyJ' },
  // IBus on a Linux desktop may keep Ctrl+Shift+U for typing a character by its
  // code, so there the key can be taken before elecdex sees it: rebind it.
  { id: 'utility.focus', label: 'Open the utility pane', chord: 'Ctrl+Shift+KeyU' },
  {
    id: 'translate.focus',
    label: 'Translate the clipboard',
    chord: 'Ctrl+Shift+KeyY',
  },
  { id: 'shell.focus', label: 'Focus the shell', chord: 'Ctrl+Shift+KeyS' },
  { id: 'shell.find', label: 'Search the shell', chord: 'Ctrl+Shift+KeyF' },
  { id: 'shell.clear', label: "Clear the shell's scrollback", chord: 'Ctrl+Shift+KeyK' },
  {
    id: 'shell.fontBigger',
    label: 'Larger type in this pane or the shells',
    chord: 'Ctrl+Shift+Equal',
  },
  {
    id: 'shell.fontSmaller',
    label: 'Smaller type in this pane or the shells',
    chord: 'Ctrl+Shift+Minus',
  },
  // As a browser's tabs (user decision 2026-10-29): the arrows are the panes' own.
  { id: 'tab.next', label: 'Next tab', chord: 'Ctrl+Tab' },
  { id: 'tab.previous', label: 'Previous tab', chord: 'Ctrl+Shift+Tab' },
  { id: 'shell.next', label: 'Next shell pane', chord: 'Ctrl+Alt+Shift+ArrowRight' },
  { id: 'shell.previous', label: 'Previous shell pane', chord: 'Ctrl+Alt+Shift+ArrowLeft' },
  { id: 'settings.open', label: 'Open settings', chord: 'Ctrl+Shift+Period' },
  // Every action, layout, preset, theme, pane and settings section, found by typing
  // (docs/palette.md). Not a row of its own list.
  { id: 'palette.open', label: 'Find an action', chord: 'Ctrl+Shift+KeyP' },
  { id: 'window.fullscreen', label: 'Toggle fullscreen', chord: 'F11' },
  {
    id: 'window.minimize',
    label: 'Minimize window',
    chord: 'Ctrl+Shift+KeyM',
    // macOS will not minimise a fullscreen window; its own controls do the rest.
    platforms: ['win32', 'linux'],
  },
  { id: 'app.quit', label: 'Quit', chord: 'Ctrl+Shift+KeyQ' },
  {
    id: 'window.toggle',
    label: 'Show or hide elecdex',
    chord: 'Ctrl+Alt+Shift+KeyE',
    // Every desktop platform can hold one - except a Wayland session, which
    // keeps system-wide shortcuts to itself; main finds that out at runtime
    // (backgroundCapabilities) and says so rather than offering a dead switch.
    platforms: ['win32', 'darwin', 'linux'],
    // Registered with the OS by main, and only when the window option turns it on
    // (settings.window.globalShortcut): it works from every app, so it is never
    // taken without the user choosing it.
    scope: 'global',
  },
] as const

export type KeybindingAction = (typeof KEYBINDING_ACTIONS)[number]['id']

/** Whether an action exists on this platform. Most do everywhere. */
export function availableOn(action: KeybindingAction, platform: NodeJS.Platform): boolean {
  const definition = KEYBINDING_ACTIONS.find((a) => a.id === action)
  if (definition === undefined) return false
  return (
    !('platforms' in definition) || (definition.platforms as readonly string[]).includes(platform)
  )
}

/** Whether an action is a system-wide shortcut, handled by main rather than the page. */
export function isGlobal(action: KeybindingAction): boolean {
  const definition = KEYBINDING_ACTIONS.find((a) => a.id === action)
  return definition !== undefined && 'scope' in definition && definition.scope === 'global'
}

/** Per action: a chord, or null to leave the action without a shortcut. */
export type KeybindingOverrides = Partial<Record<KeybindingAction, string | null>>

const MODIFIERS = ['Ctrl', 'Alt', 'Shift'] as const
const FUNCTION_KEY = /^F([1-9]|1[0-9]|2[0-4])$/
const MODIFIER_CODES = new Set([
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'CapsLock',
])

/** Parses "Ctrl+Shift+KeyA" into its parts; null if it is not a usable chord. */
export function parseChord(
  chord: string,
): { ctrl: boolean; alt: boolean; shift: boolean; code: string } | null {
  const parts = chord.split('+')
  const code = parts.pop()
  if (!code || !/^[A-Za-z][A-Za-z0-9]*$/.test(code) || MODIFIER_CODES.has(code)) return null
  const mods = new Set(parts)
  if (mods.size !== parts.length) return null
  for (const mod of mods) if (!(MODIFIERS as readonly string[]).includes(mod)) return null
  const ctrl = mods.has('Ctrl')
  const alt = mods.has('Alt')
  // A shell needs every plain and Shift-ed key; only these are safe to take.
  if (!ctrl && !alt && !FUNCTION_KEY.test(code)) return null
  return { ctrl, alt, shift: mods.has('Shift'), code }
}

export const isValidChord = (chord: string): boolean => parseChord(chord) !== null

/** The chord a key event makes, in canonical order; null for a lone modifier or an unusable chord. */
export function chordFromEvent(event: {
  code: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}): string | null {
  if (MODIFIER_CODES.has(event.code) || event.code === '') return null
  const parts: string[] = []
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  parts.push(event.code)
  const chord = parts.join('+')
  return isValidChord(chord) ? chord : null
}

/** Puts modifiers in canonical order, so "Shift+Ctrl+KeyA" and "Ctrl+Shift+KeyA" compare equal. */
export function normalizeChord(chord: string): string | null {
  const parsed = parseChord(chord)
  if (!parsed) return null
  return [
    parsed.ctrl ? 'Ctrl' : null,
    parsed.alt ? 'Alt' : null,
    parsed.shift ? 'Shift' : null,
    parsed.code,
  ]
    .filter(Boolean)
    .join('+')
}

/** "Ctrl+Shift+KeyA" -> "Ctrl+Shift+A", "BracketRight" -> "]", for display. */
/**
 * A chord as the user reads it. A key is named as `labels` says this keyboard prints it, where
 * it is one of the marks whose place differs between layouts: a Japanese keyboard's Equal key
 * prints "^", its BracketLeft "@" (found in review: "Ctrl+Shift+=" was the key that makes the type
 * smaller there). Without labels, a US keyboard's.
 */
export function formatChord(chord: string, labels: Readonly<Record<string, string>> = {}): string {
  const KEY_NAMES: Record<string, string> = {
    BracketLeft: '[',
    BracketRight: ']',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
  }
  return chord
    .split('+')
    .map((part) => {
      const named = KEY_NAMES[part]
      if (named === undefined) return part.replace(/^Key/, '').replace(/^Digit/, '')
      const printed = labels[part]
      return printed !== undefined && printed.length === 1 ? printed : named
    })
    .join('+')
}

/**
 * The chord in effect for each action: the user's override where valid, else the
 * default - and none for an action this platform does not have, so its chord is
 * neither taken from the shell nor reported as a clash.
 */
export function effectiveBindings(
  overrides: KeybindingOverrides,
  platform: NodeJS.Platform,
): Record<KeybindingAction, string | null> {
  const result = {} as Record<KeybindingAction, string | null>
  for (const action of KEYBINDING_ACTIONS) {
    const override = overrides[action.id]
    if (!availableOn(action.id, platform) || override === null) result[action.id] = null
    else if (typeof override === 'string')
      result[action.id] = normalizeChord(override) ?? action.chord
    else result[action.id] = action.chord
  }
  return result
}

/**
 * Chord -> action, for the page's own shortcuts. Where two actions share a chord
 * the first in the list keeps it; `conflicts` reports the pairs so the settings
 * UI can say so. System-wide actions are left out: main takes their keys before
 * the page could see them.
 */
/**
 * The chord an action is on now, as a button's tooltip names it: the user's
 * binding, formatted; null when it is unbound or not on this platform. A tooltip
 * that names the default chord sends someone who rebound it to the wrong keys.
 */
export function actionChord(
  action: KeybindingAction,
  overrides: KeybindingOverrides,
  platform: NodeJS.Platform,
  labels: Readonly<Record<string, string>> = {},
): string | null {
  const chord = effectiveBindings(overrides, platform)[action]
  return chord === null ? null : formatChord(chord, labels)
}

/** A button's words with its chord after them in brackets, or the words alone. */
export const withChord = (text: string, chord: string | null): string =>
  chord === null ? text : `${text} (${chord})`

export function keymap(
  overrides: KeybindingOverrides,
  platform: NodeJS.Platform,
): Map<string, KeybindingAction> {
  const map = new Map<string, KeybindingAction>()
  for (const [action, chord] of Object.entries(effectiveBindings(overrides, platform))) {
    if (isGlobal(action as KeybindingAction)) continue
    if (chord !== null && !map.has(chord)) map.set(chord, action as KeybindingAction)
  }
  return map
}

export interface ConflictOptions {
  /**
   * A system-wide action is registered with the OS right now, which hands it its
   * keys before the page ever sees them.
   */
  globalActive: boolean
}

/**
 * Actions whose chord another action already uses, with the action that has it.
 *
 * A system-wide action is the exception to first-in-the-list-keeps-it: while it
 * is registered the OS gives it the keys, so an app action sharing them is the
 * one that stops working and is reported as the clash. While it is not
 * registered it holds nothing and takes part in no clash at all.
 */
export function conflicts(
  overrides: KeybindingOverrides,
  platform: NodeJS.Platform,
  options: ConflictOptions = { globalActive: false },
): Partial<Record<KeybindingAction, KeybindingAction>> {
  const bindings = Object.entries(effectiveBindings(overrides, platform)) as Array<
    [KeybindingAction, string | null]
  >
  const app = bindings.filter(([action]) => !isGlobal(action))
  const ordered = options.globalActive
    ? [...bindings.filter(([action]) => isGlobal(action)), ...app]
    : app
  const owner = new Map<string, KeybindingAction>()
  const result: Partial<Record<KeybindingAction, KeybindingAction>> = {}
  for (const [action, chord] of ordered) {
    if (chord === null) continue
    const first = owner.get(chord)
    if (first) result[action] = first
    else owner.set(chord, action)
  }
  return result
}

/** The overrides after setting one action's chord; a chord equal to the default is dropped. */
export function withBinding(
  overrides: KeybindingOverrides,
  action: KeybindingAction,
  chord: string | null | undefined,
): KeybindingOverrides {
  const next: KeybindingOverrides = { ...overrides }
  const fallback = KEYBINDING_ACTIONS.find((a) => a.id === action)?.chord
  if (chord === undefined || chord === fallback) delete next[action]
  else next[action] = chord
  return next
}
