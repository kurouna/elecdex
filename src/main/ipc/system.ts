import os from 'node:os'
import type { AppInfo, HostFacts } from '@shared/api'
import { HIDDEN_SWITCH, isWayland } from '@shared/background'
import { CH } from '@shared/channels'
import { type DisplayList, displayChoices } from '@shared/display'
import { titleBarColors } from '@shared/title-bar'
import { app, BrowserWindow, screen } from 'electron'
import { appWindows } from '../app-windows.js'
import { APP_VERSION } from '../build-info.js'
import { machineFacts } from '../machine-facts.js'
import { unreadableFiles } from '../store/unreadable-files.js'
import { openExternalIfSafe, setTitleBarColors, windowStateOf } from '../window.js'
import { registerTable } from './table.js'

/**
 * `--no-intro` skips the boot sequence; the end-to-end tests launch with it. So
 * does a start in the background, which nobody would be watching.
 */
const wantsIntro = !process.argv.includes('--no-intro') && !process.argv.includes(HIDDEN_SWITCH)

/**
 * A demo recording (scripts/elec-full-demo.mjs) names a made-up user and machine, so the boot
 * sequence's welcome does not show whose computer it was filmed on.
 */
const DEMO_USER = process.env.ELECDEX_DEMO_USER || null
const DEMO_HOST = process.env.ELECDEX_DEMO_HOST || null

function hostFacts(): HostFacts {
  let user: string | null = DEMO_USER
  if (user === null)
    try {
      user = os.userInfo().username || null
    } catch {
      // No passwd entry for this uid, e.g. in some containers.
    }
  const cpus = os.cpus()
  return {
    user,
    home: os.homedir(),
    hostname: DEMO_HOST ?? os.hostname(),
    osRelease: `${os.type()} ${os.release()}`,
    cpuModel: cpus[0]?.model.trim() ?? 'unknown',
    cpuThreads: cpus.length,
    totalMemory: os.totalmem(),
  }
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

export function registerSystemIpc(): void {
  // Every window is told, as settings are: the list is short and changes seldom.
  unreadableFiles.onChange((files) => {
    for (const win of appWindows()) {
      if (!win.webContents.isDestroyed())
        win.webContents.send(CH.system.unreadableFilesChanged, files)
    }
  })
  registerTable({
    handle: {
      [CH.system.unreadableFiles]: (): string[] => unreadableFiles.list(),
      [CH.system.info]: (): AppInfo => {
        return {
          name: app.getName(),
          version: APP_VERSION,
          platform: process.platform,
          arch: process.arch,
          isPackaged: app.isPackaged,
          versions: {
            electron: process.versions.electron,
            chrome: process.versions.chrome,
            node: process.versions.node,
            v8: process.versions.v8,
          },
          intro: wantsIntro,
          host: hostFacts(),
        }
      },
      [CH.system.machine]: () => machineFacts(),
      [CH.system.displays]: (): DisplayList => ({
        displays: displayChoices(screen.getAllDisplays(), screen.getPrimaryDisplay().id),
        placeable: !isWayland(process.env),
      }),
      [CH.system.openExternal]: async (_event, rawUrl: unknown) => {
        const url = asString(rawUrl)
        if (url === null) return
        await openExternalIfSafe(url)
      },
      [CH.system.windowState]: (event) =>
        windowStateOf(BrowserWindow.fromWebContents(event.sender)),
    },
    on: {
      [CH.system.toggleDevTools]: (event) => {
        event.sender.toggleDevTools()
      },
      [CH.system.toggleFullscreen]: (event) => {
        const win = BrowserWindow.fromWebContents(event.sender)
        win?.setFullScreen(!win.isFullScreen())
      },
      // The window is frameless in fullscreen, so the app must offer its own way out.
      [CH.system.quit]: () => {
        app.quit()
      },
      // The fullscreen corner's close button. It goes through the window's own close,
      // so what closing means - quit, or wait in the notification area - is decided
      // in one place (main/background).
      [CH.system.closeWindow]: (event) => {
        BrowserWindow.fromWebContents(event.sender)?.close()
      },
      // Fullscreen has no title bar, so no native minimise button (WindowCorner, and
      // the window.minimize shortcut). Not on macOS, which refuses to minimise a
      // fullscreen window.
      [CH.system.minimize]: (event) => {
        if (process.platform === 'darwin') return
        BrowserWindow.fromWebContents(event.sender)?.minimize()
      },
      [CH.system.setTitleBarColors]: (event, raw: unknown) => {
        const colors = titleBarColors(raw)
        const win = BrowserWindow.fromWebContents(event.sender)
        if (colors === null || !win) return
        setTitleBarColors(win, colors)
      },
      [CH.system.setFullscreen]: (event, on: unknown) => {
        if (typeof on !== 'boolean') return
        BrowserWindow.fromWebContents(event.sender)?.setFullScreen(on)
      },
    },
  })
}
