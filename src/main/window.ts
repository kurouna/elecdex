import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { WindowState } from '@shared/api'
import { isWayland } from '@shared/background'
import { CH } from '@shared/channels'
import { chooseDisplay, placeWindow, windowPlan } from '@shared/display'
import { BrowserWindow, screen, shell } from 'electron'
import { serveApp } from './app-protocol.js'
import { appPage } from './app-scheme.js'

const PRELOAD = fileURLToPath(new URL('../preload/index.cjs', import.meta.url))

/**
 * An icon from resources/icons, generated from build/icon.svg. Found by walking
 * up from the bundle, since out/main sits two levels below resources/ in
 * development and inside app.asar when packaged.
 */
export function resourceIcon(file: string): string | undefined {
  let dir = path.dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 5; i++) {
    const candidate = path.join(dir, 'resources', 'icons', file)
    if (existsSync(candidate)) return candidate
    dir = path.dirname(dir)
  }
  return undefined
}

/**
 * The window and taskbar icon. Packaged builds also carry the icon in the
 * executable; this matters for development runs and Linux.
 */
const windowIcon = (): string | undefined => resourceIcon('icon.png')

/** Height of the page-drawn title bar, matched by the native controls overlay. */
export const TITLE_BAR_HEIGHT = 30

const windowStates = new WeakMap<BrowserWindow, () => WindowState>()

/** What the page is told about its window (sent again on every change). */
export const windowStateOf = (win: BrowserWindow | null): WindowState => {
  const state = win ? windowStates.get(win) : undefined
  return state ? state() : { fullscreen: win?.isFullScreen() ?? false, hidden: false }
}

export interface CreateWindowOptions {
  /**
   * The display asked for, counted from the left from 1 (shared/display.ts): `--monitor=N` for
   * this launch, then settings.json's `window.display`; the primary display when neither is there.
   */
  wanted: { cli: number | null; setting: number | null }
  fullscreen: boolean
  devtools: boolean
  /** False to keep the window hidden once loaded: started at sign-in in the background. */
  show: boolean
}

export function createMainWindow(opts: CreateWindowOptions): BrowserWindow {
  const primary = screen.getPrimaryDisplay()
  // Under Wayland the compositor places every window, wherever it was asked to go.
  const display = isWayland(process.env)
    ? primary
    : chooseDisplay(screen.getAllDisplays(), primary, opts.wanted)
  const plan = windowPlan(display, primary, {
    fullscreen: opts.fullscreen,
    shown: opts.show,
    platform: process.platform,
  })
  const icon = windowIcon()

  const win = new BrowserWindow({
    title: 'elecdex',
    ...plan.create,
    show: false,
    backgroundColor: '#000000',
    ...(icon ? { icon } : {}),
    autoHideMenuBar: true,
    // The OS title bar cannot be themed, so the page draws its own (hidden in
    // fullscreen) and the native window controls sit over it in the theme's
    // colours: Window Controls Overlay on Windows and Linux, the traffic lights
    // on macOS. The frame is kept, so resizing and snapping work as usual.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 12, y: 8 } }
      : {
          titleBarOverlay: { color: '#05080d', symbolColor: '#8fe3ea', height: TITLE_BAR_HEIGHT },
        }),
    fullscreen: plan.fullscreen === 'made',
    webPreferences: {
      preload: PRELOAD,
      // The whole point of the rewrite: the renderer is a plain web page.
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      // Monitoring widgets must keep ticking when the window is not focused.
      backgroundThrottling: false,
      devTools: opts.devtools,
      spellcheck: false,
      // Interface sounds play from the first frame - the boot log - before any
      // user gesture could have unlocked audio.
      autoplayPolicy: 'no-user-gesture-required',
    },
  })

  // Made small inside another display, it is on that display now: sized there, at its own
  // scale, then made fullscreen there - before it is shown, or as it is shown where a hidden
  // window would come up on the screen (shared/display.ts).
  placeWindow(win, plan)

  if (opts.show) win.once('ready-to-show', () => win.show())

  // The page hides its title bar in fullscreen. enter/leave-full-screen do not
  // fire on Windows for a window with a hidden title bar, so every resize also
  // checks, and only a change is sent. The page also stops drawing while the
  // window is put away (notification area) or minimised: Electron does not
  // report that to a page with backgroundThrottling off.
  let putAway = !opts.show
  let sentState: string | null = null
  const current = (): WindowState => ({
    fullscreen: win.isFullScreen(),
    hidden: putAway || win.isMinimized(),
  })
  windowStates.set(win, current)
  const sendWindowState = (): void => {
    if (win.webContents.isDestroyed()) return
    const state = current()
    const key = JSON.stringify(state)
    if (key === sentState) return
    sentState = key
    win.webContents.send(CH.system.windowStateChanged, state)
  }
  win.on('enter-full-screen', sendWindowState)
  win.on('leave-full-screen', sendWindowState)
  win.on('resize', sendWindowState)
  win.on('minimize', sendWindowState)
  win.on('restore', sendWindowState)
  win.on('show', () => {
    putAway = false
    // A window put away from the notification area was minimised first, and
    // Windows brings it back from the taskbar without restoring it: visible and
    // still minimised, it takes no click or key, and `current` below would call
    // it hidden for as long as that lasted, so the page would stop drawing too.
    // Every way back - the tray, the shortcut, the taskbar, the task switcher -
    // passes here, so the state is put right here rather than at each of them.
    if (win.isMinimized()) win.restore()
    sendWindowState()
  })
  win.on('hide', () => {
    putAway = true
    sendWindowState()
  })
  win.webContents.on('did-start-navigation', () => {
    sentState = null
  })

  // Electron grants every permission request by default. elecdex needs none but
  // the clipboard, so everything else - location above all, which on Windows
  // raises a system prompt - is refused without asking the user.
  const allowed = new Set(['clipboard-read', 'clipboard-sanitized-write'])
  const session = win.webContents.session
  session.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(allowed.has(permission))
  })
  session.setPermissionCheckHandler((_contents, permission) => allowed.has(permission))

  // Nothing in this app should ever open a second window or navigate away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void openExternalIfSafe(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })

  const devServerUrl = process.env.ELECTRON_RENDERER_URL
  if (devServerUrl) {
    void win.loadURL(devServerUrl)
  } else {
    // From app://, never file://: as a file:// document the page's CSP 'self' was the whole
    // disk, for the page and for every plugin's worker (issue 29).
    serveApp(win.webContents.session)
    void win.loadURL(appPage('index.html'))
  }

  return win
}

/** Opens only http/https links externally; anything else is dropped. */
export async function openExternalIfSafe(rawUrl: string): Promise<void> {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return
  await shell.openExternal(parsed.toString())
}

/** Applies theme colours to the native title bar controls, where the platform has an overlay. */
export function setTitleBarColors(
  win: BrowserWindow,
  colors: { background: string; symbols: string },
): void {
  if (process.platform === 'darwin') return
  try {
    win.setTitleBarOverlay({
      color: colors.background,
      symbolColor: colors.symbols,
      height: TITLE_BAR_HEIGHT,
    })
  } catch {
    // A window created without an overlay (none today) has nothing to paint.
  }
}
