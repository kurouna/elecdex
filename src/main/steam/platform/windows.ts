import path from 'node:path'
import type { Candidate, PlatformDeps, SteamPlatform } from './types.js'
import { runGameUrl } from './types.js'

/**
 * Windows: settings' folder, then where the registry says Steam is (the user's own key, then the
 * machine's), then the default folder. Games start through the OS: `steam://` goes to whichever
 * Steam registered for it (§11.2), never to a steam.exe found in a path read from the registry.
 */
export const HKCU_STEAM = 'HKCU\\Software\\Valve\\Steam'
export const HKLM_STEAM = 'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam'

export const windowsPlatform: SteamPlatform = {
  async candidates(deps: PlatformDeps): Promise<Candidate[]> {
    const found: Candidate[] = []
    if (deps.manualRoot !== null)
      found.push({ root: deps.manualRoot, variant: 'manual', from: 'settings' })
    const [user, machine] = await Promise.all([
      deps.registry?.(HKCU_STEAM, 'SteamPath') ?? null,
      deps.registry?.(HKLM_STEAM, 'InstallPath') ?? null,
    ])
    // The registry may hold `c:/program files (x86)/steam`: normalised here, its real case comes
    // back with realpath (locate.ts).
    if (user)
      found.push({ root: path.win32.normalize(user), variant: 'windows', from: 'registry HKCU' })
    if (machine)
      found.push({ root: path.win32.normalize(machine), variant: 'windows', from: 'registry HKLM' })
    const programFiles = deps.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
    found.push({
      root: path.win32.join(programFiles, 'Steam'),
      variant: 'windows',
      from: 'default',
    })
    return found
  },
  variantOf: () => 'windows',
  artDirs: () => [],
  installKind: (_execPath, _env, packaged) => (packaged ? 'installer' : 'development'),
  deniedHint: null,
  pathsIgnoreCase: true,
  launchesByProtocol: true,
  launch: (appid) => ({ kind: 'external', url: runGameUrl(appid) }),
}
