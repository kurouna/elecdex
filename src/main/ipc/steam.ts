import { execFile, spawn } from 'node:child_process'
import { promises as fsp, realpath } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { CH } from '@shared/channels'
import { SteamLookSchema, steamAppid } from '@shared/steam/schemas'
import type {
  SteamDiagnostics,
  SteamLaunchResult,
  SteamPickResult,
  SteamRootProblem,
} from '@shared/steam/types'
import { app, BrowserWindow, dialog, shell } from 'electron'
import type { SteamFs } from '../steam/fs.js'
import { runLaunch } from '../steam/launch.js'
import { libraryVdfs } from '../steam/locate.js'
import { currentSteamPlatform } from '../steam/platform/index.js'
import type { LaunchPlan } from '../steam/platform/types.js'
import { readRegistryValue } from '../steam/platform/windows-registry.js'
import { redact } from '../steam/redact.js'
import { SteamService } from '../steam/service.js'
import {
  countingFs,
  STUB_HOME,
  stubLaunch,
  stubPlatform,
  stubPrograms,
  stubProtocolApp,
} from '../steam/stub.js'
import { watchListFiles } from '../steam/watch.js'
import type { SettingsHandle } from './settings.js'
import { PageSubscribers, registerTable } from './table.js'

/**
 * The STEAM pane's IPC (docs/steam.md §11.3): the board a page subscribes to while a pane is seen,
 * a picture or a launch by a game's appid, the diagnostics, and the install folder chosen in the
 * OS's own dialog. Electron and node come in here; src/main/steam is free of them.
 *
 * Nothing here writes to Steam's files or goes online. A launch is `steam://rungameid/<appid>`
 * built here from a checked number, handed to the OS or to Steam's fixed command; the page gives
 * only the id.
 */

const realNative = promisify(realpath.native)

const realFs: SteamFs = {
  readFile: (file) => fsp.readFile(file),
  stat: async (file) => {
    const stat = await fsp.stat(file)
    return {
      isFile: stat.isFile(),
      isDirectory: stat.isDirectory(),
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      mode: stat.mode,
    }
  },
  // The native call gives a Windows path its real case (§4.2: `c:/program files (x86)/steam`).
  realpath: (file) => realNative(file),
  readdir: (dir) => fsp.readdir(dir),
}

/** reg.exe by its full path, so no other reg on the PATH answers; its bytes, or null for none. */
function runReg(args: readonly string[]): Promise<Buffer | null> {
  const reg = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe')
  return new Promise((resolve) => {
    execFile(
      reg,
      [...args],
      { encoding: 'buffer', windowsHide: true, timeout: 5000 },
      (error, stdout) => resolve(error ? null : stdout),
    )
  })
}

function installKind(): string {
  return currentSteamPlatform().platform.installKind(process.execPath, process.env, app.isPackaged)
}

export function registerSteamIpc(settings: SettingsHandle): { dispose: () => void } {
  const stubbed = (process.env.ELECDEX_STEAM_STUB ?? '') !== ''
  const current = currentSteamPlatform()
  const home = stubbed ? STUB_HOME : os.homedir()
  const user = stubbed ? 'tester' : safeUserName()
  const platform = stubbed ? stubPlatform(current.platform.pathsIgnoreCase) : current.platform
  const protocolApp = stubbed
    ? stubProtocolApp
    : (url: string) => app.getApplicationNameForProtocol(url)

  const subscribers = new PageSubscribers((anyone) => service.setSubscribed(anyone))
  const service = new SteamService({
    platform,
    fs: stubbed ? countingFs(realFs) : realFs,
    home,
    user,
    env: stubbed ? {} : process.env,
    root: () => settings.current().steam.root,
    registry:
      !stubbed && current.usesRegistry
        ? (key, value) => readRegistryValue(runReg, key, value)
        : undefined,
    publish: (board) => subscribers.send(CH.steam.update, board),
    watch: (dir, onChange, onError) => watchListFiles(dir, onChange, onError),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout),
    about: {
      version: app.getVersion(),
      platform: current.name,
      install: stubbed ? 'test stub' : installKind(),
    },
    protocolApp,
    programs: stubbed ? stubPrograms : { env: process.env, stat: realFs.stat },
  })
  settings.onChange(() => service.settingsChanged())

  const launch = (plan: LaunchPlan): Promise<SteamLaunchResult> =>
    stubbed
      ? stubLaunch(plan)
      : runLaunch(plan, {
          env: process.env,
          home,
          stat: realFs.stat,
          spawn: (program, args, cwd) =>
            spawn(program, [...args], {
              cwd,
              detached: true,
              stdio: 'ignore',
              windowsHide: false,
            }),
          openExternal: (url) => shell.openExternal(url),
          protocolApp,
          setTimer: (fn, ms) => setTimeout(fn, ms),
          clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout),
        })

  const show = (folder: string) =>
    redact(folder, { home, user, ignoreCase: platform.pathsIgnoreCase })

  const unregister = registerTable({
    on: {
      [CH.steam.subscribe]: (event) => {
        event.sender.send(CH.steam.update, service.boardForNewPage())
        subscribers.add(event.sender)
      },
      [CH.steam.unsubscribe]: (event) => subscribers.drop(event.sender),
    },
    handle: {
      // Pictures, a launch and the diagnostics only for a page that shows the board: none of them
      // reads Steam's files for a page that does not (§5.4).
      [CH.steam.art]: (event, id, look) => {
        if (!subscribers.has(event.sender)) return null
        const appid = steamAppid(id)
        const parsed = SteamLookSchema.safeParse(look)
        return appid === null || !parsed.success ? null : service.art(appid, parsed.data)
      },
      [CH.steam.launch]: async (event, id): Promise<SteamLaunchResult> => {
        if (!subscribers.has(event.sender)) return { ok: false, error: 'not shown' }
        const appid = steamAppid(id)
        if (appid === null) return { ok: false, error: 'invalid id' }
        const plan = await service.planFor(appid)
        if (plan === null) return { ok: false, error: 'not in the steam library' }
        return launch(plan)
      },
      // `full`: for ⓘ and COPY, which ask which app takes steam:// on every system.
      [CH.steam.diagnostics]: (event, full): Promise<SteamDiagnostics> | null =>
        subscribers.has(event.sender) ? service.diagnostics(full === true) : null,
      // Diagnostics: `['board']` while some page is subscribed (§5.4).
      [CH.steam.watching]: () => (subscribers.size > 0 ? ['board'] : []),
      [CH.steam.pickRoot]: async (event): Promise<SteamPickResult> => {
        const owner = BrowserWindow.fromWebContents(event.sender)
        const options: Electron.OpenDialogOptions = {
          title: 'Steam’s folder',
          properties: ['openDirectory'],
          buttonLabel: 'Use',
        }
        const picked = owner
          ? await dialog.showOpenDialog(owner, options)
          : await dialog.showOpenDialog(options)
        const chosen = picked.canceled ? undefined : picked.filePaths[0]
        if (chosen === undefined) return null
        let real: string
        try {
          real = await realFs.realpath(chosen)
        } catch {
          return { problem: 'no Steam library here' }
        }
        if ((await libraryVdfs(realFs, real)).length === 0)
          return { problem: 'no Steam library here' }
        const written = settings.write((now) => ({ ...now, steam: { ...now.steam, root: real } }))
        return written === null ? { problem: 'cannot save it' } : { root: show(real) }
      },
      [CH.steam.lookAgain]: async (event): Promise<void> => {
        if (subscribers.has(event.sender)) await service.lookAgain()
      },
      [CH.steam.clearRoot]: (): SteamRootProblem | null =>
        settings.write((now) => ({ ...now, steam: { ...now.steam, root: '' } })) === null
          ? 'cannot save it'
          : null,
    },
  })

  return {
    dispose: () => {
      service.dispose()
      unregister()
    },
  }
}

/** The OS's name for the user, or '' when it cannot be told. */
function safeUserName(): string {
  try {
    return os.userInfo().username
  } catch {
    return ''
  }
}
