import type { SteamLaunchResult } from '@shared/steam/types'
import { linuxPlatform } from './platform/linux.js'
import type { LaunchPlan, SteamPlatform } from './platform/types.js'
import type { ProgramDeps } from './programs.js'

/**
 * The STEAM pane under test (`ELECDEX_STEAM_STUB`, .claude/rules/tests.md): never this machine's
 * Steam, registry or home, and nothing started. With the variable set, Steam is looked for only
 * in a made-up root a spec names through `globalThis.__elecdexSteam.root` (none by default: no
 * Steam), and in settings' `steam.root`. Every root is the native Linux Steam's, whatever the
 * system, so a spec sees the same on all three; a launch is only noted in
 * `globalThis.__elecdexSteam.launches`, failing with `fail` when a spec sets it.
 */
export interface SteamStubState {
  root?: string
  /** The app said to take steam://; '' for none. */
  protocol?: string
  /** A launch's error, when set. */
  fail?: string
  launches?: LaunchPlan[]
}

export const stubState = (): SteamStubState => {
  const g = globalThis as { __elecdexSteam?: SteamStubState }
  g.__elecdexSteam ??= {}
  return g.__elecdexSteam
}

/** A home that is not there, so nothing of the machine's is ever found. */
export const STUB_HOME = '/nonexistent/elecdex-steam-stub'

export function stubPlatform(pathsIgnoreCase: boolean): SteamPlatform {
  return {
    async candidates(deps) {
      const root = stubState().root
      return [
        ...(deps.manualRoot === null
          ? []
          : [{ root: deps.manualRoot, variant: 'manual' as const, from: 'settings' }]),
        ...(root ? [{ root, variant: 'native' as const, from: 'stub' }] : []),
      ]
    },
    variantOf: () => 'native',
    artDirs: () => [],
    installKind: () => 'test stub',
    deniedHint: null,
    pathsIgnoreCase,
    launch: (appid, variant) => linuxPlatform.launch(appid, variant),
  }
}

/** Where the stub says each program is: steam at its Debian place, nothing else. */
export const stubPrograms: ProgramDeps = {
  env: { PATH: '' },
  stat: async (file) => {
    if (file !== '/usr/games/steam') throw Object.assign(new Error('absent'), { code: 'ENOENT' })
    return { isFile: true, isDirectory: false, size: 1, mtimeMs: 0, mode: 0o755 }
  },
}

export function stubLaunch(plan: LaunchPlan): SteamLaunchResult {
  const state = stubState()
  state.launches = [...(state.launches ?? []), plan]
  return state.fail ? { ok: false, error: state.fail } : { ok: true }
}

export const stubProtocolApp = (): string => stubState().protocol ?? 'Steam (stub)'
