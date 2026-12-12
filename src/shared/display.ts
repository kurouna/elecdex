/**
 * Which display elecdex opens on (issue #48). Pure, so every case is tested without a second
 * screen: main hands in what `screen` says.
 *
 * Displays are counted from the left, from 1 (from the top where two share a left edge), never in
 * the order the system lists them: that order is not promised, changes with docking, and is not
 * Windows' own numbering either. Counted from the left, the number is where the screen stands on
 * the desk, the same in the settings dialog, settings.json and `--monitor=N`.
 *
 * Only at launch: a window is never moved to another display while it runs. Windows does not
 * report going in and out of fullscreen for a window with a hidden title bar (window.ts), and a
 * fullscreen window's bounds come back when it leaves fullscreen.
 */

export interface DisplayRect {
  x: number
  y: number
  width: number
  height: number
}

/** The part of Electron's `Display` used here, in device-independent pixels. */
export interface DisplayLike {
  id: number
  label: string
  bounds: DisplayRect
  workArea: DisplayRect
  scaleFactor: number
}

/** The most displays a number may name: settings.json and the switch are checked against it. */
export const MAX_DISPLAY_NUMBER = 16

/** The displays from the left, then from the top. */
export function orderDisplays<T extends { bounds: DisplayRect }>(displays: readonly T[]): T[] {
  return [...displays].sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
}

const SWITCH = /^--monitor=([1-9]\d*)$/

/**
 * `--monitor=N`: the display to open on for this launch, counted from the left from 1; null when
 * none is given or what is given is not such a number. Only `--monitor=N`, never `--monitor N` (a
 * value after a space could be anything), and never `--display`, which Chromium reads as the X
 * server on Linux. The last one given wins.
 */
export function monitorFromArgv(argv: readonly string[]): number | null {
  let wanted: number | null = null
  for (const arg of argv) {
    const match = SWITCH.exec(arg)
    if (match === null) continue
    const n = Number(match[1])
    // Past what any display could be, it is passed over like 0 or a word: it never drops one before.
    if (n <= MAX_DISPLAY_NUMBER) wanted = n
  }
  return wanted
}

/**
 * The display to open on: the one `--monitor=N` names, else the one settings.json's
 * `window.display` names, else the primary display. A number with no display there (a laptop shut
 * and docked) passes to the next; the setting itself is kept, and works again when it is back.
 */
export function chooseDisplay<T extends { bounds: DisplayRect }>(
  displays: readonly T[],
  primary: T,
  wanted: { cli: number | null; setting: number | null },
): T {
  const ordered = orderDisplays(displays)
  const at = (n: number | null): T | undefined => (n === null ? undefined : ordered[n - 1])
  return at(wanted.cli) ?? at(wanted.setting) ?? primary
}

/** A display as the settings dialog offers it. */
export interface DisplayChoice {
  /** Counted from the left, from 1: what `window.display` and `--monitor=N` take. */
  number: number
  label: string
  /** In the display's own pixels. */
  width: number
  height: number
  scale: number
  primary: boolean
}

export function displayChoices(
  displays: readonly DisplayLike[],
  primaryId: number,
): DisplayChoice[] {
  return orderDisplays(displays).map((d, i) => ({
    number: i + 1,
    label: d.label.trim() === '' ? `display ${i + 1}` : d.label,
    width: Math.round(d.bounds.width * d.scaleFactor),
    height: Math.round(d.bounds.height * d.scaleFactor),
    scale: d.scaleFactor,
    primary: d.id === primaryId,
  }))
}

/** The displays the settings dialog offers, and whether this machine lets elecdex choose at all. */
export interface DisplayList {
  displays: DisplayChoice[]
  /**
   * False under Wayland, where the compositor places every window and an app cannot: the dialog
   * says so instead of offering a choice, and main opens where the compositor puts it.
   */
  placeable: boolean
}

/** How the window is made, where it is put, and when it goes fullscreen. */
export interface WindowPlan {
  create: DisplayRect
  /** The bounds it is given once made, before it is shown: null when it is made where it stays. */
  bounds: DisplayRect | null
  /**
   * When it goes fullscreen: as it is made ('made', BrowserWindow's own option), once it is put
   * on its display ('placed', still before it is shown), when it is first shown ('shown'), or
   * not at all (null, `--windowed`).
   */
  fullscreen: 'made' | 'placed' | 'shown' | null
}

/**
 * On the primary display the window is made as it always was: the display's bounds, fullscreen
 * unless `--windowed`. On another display, Windows sizes a window made with that display's bounds
 * at the primary display's scale, so where the scales differ it can reach across onto the next
 * screen: it is made a quarter of the display's work area, in its middle - on that display
 * whatever the scale - then given the display's bounds there, then made fullscreen. On macOS,
 * where fullscreen is a Space of its own and asking for it before the window is shown is untried,
 * it is made fullscreen where it is made, as before.
 *
 * A window started hidden (in the background at sign-in) must stay hidden. On Windows a hidden
 * window made fullscreen does (measured, Electron 45). On Linux Electron shows a hidden window it
 * is asked to make fullscreen, so there it goes fullscreen when it is first shown.
 */
export function windowPlan(
  display: DisplayLike,
  primary: DisplayLike,
  how: { fullscreen: boolean; shown: boolean; platform: string },
): WindowPlan {
  const late = how.platform === 'linux' && !how.shown
  const when = (now: 'made' | 'placed'): WindowPlan['fullscreen'] =>
    !how.fullscreen ? null : late ? 'shown' : now
  if (display.id === primary.id || how.platform === 'darwin')
    return { create: display.bounds, fullscreen: when('made'), bounds: null }
  const area = display.workArea
  const width = Math.max(1, Math.floor(area.width / 2))
  const height = Math.max(1, Math.floor(area.height / 2))
  return {
    create: {
      x: area.x + Math.floor((area.width - width) / 2),
      y: area.y + Math.floor((area.height - height) / 2),
      width,
      height,
    },
    fullscreen: when('placed'),
    bounds: display.bounds,
  }
}

/** The part of a BrowserWindow `placeWindow` uses. */
export interface PlaceableWindow {
  setBounds(bounds: DisplayRect): void
  setFullScreen(on: boolean): void
  once(event: 'show', handler: () => void): unknown
}

/** Carries out the rest of a plan on the window just made (its `create` and 'made' are done). */
export function placeWindow(win: PlaceableWindow, plan: WindowPlan): void {
  if (plan.bounds !== null) win.setBounds(plan.bounds)
  if (plan.fullscreen === 'placed') win.setFullScreen(true)
  else if (plan.fullscreen === 'shown') win.once('show', () => win.setFullScreen(true))
}
