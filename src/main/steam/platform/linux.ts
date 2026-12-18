import path from 'node:path'
import type { SteamVariant } from '@shared/steam/types'
import type { Candidate, LaunchPlan, PlatformDeps, SteamPlatform } from './types.js'
import { runGameUrl } from './types.js'

/**
 * Linux, where Steam comes three ways (§4.1): a distribution's package ("native", which keeps its
 * files in ~/.local/share/Steam), Flatpak, or snap. Which one a root is, is read from where its
 * real path lies, since ~/.steam/steam is usually a link to the native root. A game starts by a
 * fixed command for its Steam, the program looked up on PATH and then at fixed places (§11.2).
 */
const FLATPAK_APP = 'com.valvesoftware.Steam'

const p = path.posix

function dataHome(deps: PlatformDeps): string {
  const xdg = deps.env.XDG_DATA_HOME
  // The spec ignores a relative XDG_DATA_HOME.
  return xdg && p.isAbsolute(xdg) ? xdg : p.join(deps.home, '.local', 'share')
}

/**
 * The data folders a native Steam may be in: XDG_DATA_HOME's, and the usual one too when it differs,
 * since XDG_DATA_HOME may have been set (or changed) after Steam was installed.
 */
function dataHomes(deps: PlatformDeps): string[] {
  const usual = p.join(deps.home, '.local', 'share')
  const xdg = dataHome(deps)
  return xdg === usual ? [usual] : [xdg, usual]
}

const flatpakHome = (deps: PlatformDeps) => p.join(deps.home, '.var', 'app', FLATPAK_APP)
const snapHome = (deps: PlatformDeps) => p.join(deps.home, 'snap', 'steam')

const inside = (dir: string, file: string) => file === dir || file.startsWith(`${dir}/`)

/** Whether a real path lies under a folder of the home, by the home as written or its real path. */
const underHome = (deps: PlatformDeps, folder: (d: PlatformDeps) => string, real: string) =>
  inside(folder(deps), real) ||
  (deps.realHome !== undefined && inside(folder({ ...deps, home: deps.realHome }), real))

/** The fixed places each program may be when it is not on PATH (Debian keeps steam in /usr/games). */
export const PROGRAM_FALLBACKS: Readonly<Record<string, readonly string[]>> = {
  steam: ['/usr/games/steam', '/usr/bin/steam'],
  flatpak: ['/usr/bin/flatpak'],
  snap: ['/usr/bin/snap'],
}

function spawnPlan(argv: [string, ...string[]]): LaunchPlan {
  return { kind: 'spawn', argv, fallbacks: PROGRAM_FALLBACKS[argv[0]] ?? [] }
}

export const linuxPlatform: SteamPlatform = {
  async candidates(deps: PlatformDeps): Promise<Candidate[]> {
    const found: Candidate[] = []
    if (deps.manualRoot !== null)
      found.push({ root: deps.manualRoot, variant: 'manual', from: 'settings' })
    found.push(
      { root: p.join(deps.home, '.steam', 'steam'), variant: 'native', from: 'default' },
      { root: p.join(deps.home, '.steam', 'root'), variant: 'native', from: 'default' },
      // Debian's steam-installer keeps its root here; ~/.steam/steam is a link to it, if unbroken.
      {
        root: p.join(deps.home, '.steam', 'debian-installation'),
        variant: 'native',
        from: 'default',
      },
      ...dataHomes(deps).map(
        (home): Candidate => ({ root: p.join(home, 'Steam'), variant: 'native', from: 'default' }),
      ),
      {
        root: p.join(flatpakHome(deps), '.local', 'share', 'Steam'),
        variant: 'flatpak',
        from: 'flatpak',
      },
      // An older Flatpak's (unverified, §12 item 4).
      { root: p.join(flatpakHome(deps), 'data', 'Steam'), variant: 'flatpak', from: 'flatpak' },
      {
        root: p.join(snapHome(deps), 'common', '.local', 'share', 'Steam'),
        variant: 'snap',
        from: 'snap',
      },
    )
    return found
  },
  variantOf(realRoot, _from, deps): SteamVariant {
    if (underHome(deps, flatpakHome, realRoot)) return 'flatpak'
    if (underHome(deps, snapHome, realRoot)) return 'snap'
    return 'native'
  },
  artDirs(_realRoot, variant, deps): string[] {
    // Where Steam puts steam_icon_<appid>.png when it makes a desktop shortcut (unverified, §6.1).
    if (variant === 'flatpak') {
      return [
        p.join(flatpakHome(deps), 'data', 'icons', 'hicolor'),
        p.join(flatpakHome(deps), '.local', 'share', 'icons', 'hicolor'),
      ]
    }
    if (variant === 'snap')
      return [p.join(snapHome(deps), 'common', '.local', 'share', 'icons', 'hicolor')]
    return dataHomes(deps).map((home) => p.join(home, 'icons', 'hicolor'))
  },
  installKind(execPath, env, packaged): string {
    if (!packaged) return 'development'
    if (env.APPIMAGE) return 'AppImage'
    // The .deb installs under /opt (electron-builder's default); anything else is a guess.
    return execPath.startsWith('/opt/') ? 'deb package' : 'packaged'
  },
  deniedHint: null,
  pathsIgnoreCase: false,
  launchesByProtocol: false,
  launch(appid, variant): LaunchPlan {
    const url = runGameUrl(appid)
    if (variant === 'flatpak') return spawnPlan(['flatpak', 'run', FLATPAK_APP, url])
    if (variant === 'snap') return spawnPlan(['snap', 'run', 'steam', url])
    return spawnPlan(['steam', url])
  },
}
