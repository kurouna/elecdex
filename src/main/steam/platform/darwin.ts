import path from 'node:path'
import type { Candidate, PlatformDeps, SteamPlatform } from './types.js'
import { runGameUrl } from './types.js'

/** macOS: settings' folder, then Steam's own place. Games start through the OS, as on Windows. */
export const darwinPlatform: SteamPlatform = {
  async candidates(deps: PlatformDeps): Promise<Candidate[]> {
    const found: Candidate[] = []
    if (deps.manualRoot !== null)
      found.push({ root: deps.manualRoot, variant: 'manual', from: 'settings' })
    found.push({
      root: path.posix.join(deps.home, 'Library', 'Application Support', 'Steam'),
      variant: 'mac',
      from: 'default',
    })
    return found
  },
  variantOf: () => 'mac',
  artDirs: () => [],
  installKind: (_execPath, _env, packaged) => (packaged ? 'app' : 'development'),
  deniedHint: 'macOS: allow elecdex in Privacy & Security → Files and Folders',
  pathsIgnoreCase: true,
  launchesByProtocol: true,
  launch: (appid) => ({ kind: 'external', url: runGameUrl(appid) }),
}
