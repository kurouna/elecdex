import type { SteamLaunchResult } from '@shared/steam/types'
import type { LaunchPlan } from './platform/types.js'
import { type ProgramDeps, resolveProgram } from './programs.js'

/**
 * Carrying out a launch plan (docs/steam.md §11.2). Electron and node:child_process come in
 * `deps`, so every way it can fail is unit-tested.
 *
 * - `external`: only when some app takes `steam://` - else the OS would ask which app to use,
 *   which after Steam was uninstalled is no app at all.
 * - `spawn`: the program found as programs.ts finds it, started without a shell, detached, and
 *   given up on by elecdex (`unref`). A missing program (ENOENT), or one that ends with an error
 *   within FAIL_WINDOW_MS (`flatpak run` of an app not installed ends with 1), is a failure; past
 *   that it counts as started, and how it ends later is not looked at. Ended by a signal within
 *   the window is a failure too: whatever ended it, the game did not start.
 */
export const FAIL_WINDOW_MS = 1500

/** What launch needs of a child process. */
export interface LaunchChild {
  once(event: 'spawn', listener: () => void): unknown
  once(event: 'exit', listener: (code: number | null, signal: string | null) => void): unknown
  /** `on`, not `once`: an error after the first, unheard, would be thrown from the child. */
  on(event: 'error', listener: (error: Error) => void): unknown
  unref(): void
}

export interface LaunchDeps extends ProgramDeps {
  /** The folder a program is started in: never elecdex's own working folder, which may be gone. */
  home: string
  spawn: (program: string, args: readonly string[], cwd: string) => LaunchChild
  openExternal: (url: string) => Promise<void>
  /** The app the OS gives a protocol to ('' for none): Electron's getApplicationNameForProtocol. */
  protocolApp: (url: string) => string
  setTimer: (fn: () => void, ms: number) => { unref?: () => void }
  clearTimer: (timer: unknown) => void
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

async function external(url: string, deps: LaunchDeps): Promise<SteamLaunchResult> {
  if (deps.protocolApp('steam://') === '') return { ok: false, error: 'no app handles steam://' }
  try {
    await deps.openExternal(url)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}

function watch(child: LaunchChild, name: string, deps: LaunchDeps): Promise<SteamLaunchResult> {
  return new Promise((resolve) => {
    let settled = false
    let timer: unknown = null
    const settle = (result: SteamLaunchResult): void => {
      if (settled) return
      settled = true
      if (timer !== null) deps.clearTimer(timer)
      resolve(result)
    }
    child.on('error', (error) => settle({ ok: false, error: `${name}: ${message(error)}` }))
    child.once('spawn', () => {
      const armed = deps.setTimer(() => settle({ ok: true }), FAIL_WINDOW_MS)
      // The wait never holds elecdex open.
      armed.unref?.()
      timer = armed
    })
    child.once('exit', (code, signal) =>
      settle(
        code === 0
          ? { ok: true }
          : { ok: false, error: `${name} ended with ${code ?? signal ?? 'no code'}` },
      ),
    )
  })
}

export async function runLaunch(plan: LaunchPlan, deps: LaunchDeps): Promise<SteamLaunchResult> {
  if (plan.kind === 'external') return external(plan.url, deps)
  const [name, ...args] = plan.argv
  const program = await resolveProgram(name, plan.fallbacks, deps)
  if (program === null) return { ok: false, error: `${name}: command not found` }
  let child: LaunchChild
  try {
    child = deps.spawn(program.path, args, deps.home)
  } catch (error) {
    return { ok: false, error: `${name}: ${message(error)}` }
  }
  child.unref()
  return watch(child, name, deps)
}
