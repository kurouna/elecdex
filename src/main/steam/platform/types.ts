import type { SteamVariant } from '@shared/steam/types'

/**
 * What differs between the systems, behind one interface (docs/steam.md §3.2): where Steam may
 * be, which Steam a folder is, where else its pictures may be, and how a game starts. Each system's
 * file builds its paths with `path.win32` or `path.posix` named, so all three are unit-tested on
 * any system; only platform/index.ts asks which system it runs on.
 */

/** A candidate's origin: `manual` for settings' `steam.root`, which `variantOf` resolves. */
export type Variant = SteamVariant | 'manual'

export interface Candidate {
  /** In the system's own notation, as found. */
  root: string
  variant: Variant
  /** For the diagnostics: 'settings', 'registry HKCU', 'default', 'flatpak' … */
  from: string
}

export type LaunchPlan =
  /** Handed to the OS (`shell.openExternal`), which gives it to the Steam registered for it. */
  | { kind: 'external'; url: string }
  /** Run without a shell; `argv[0]` from PATH, else the first of `fallbacks` that is there. */
  | { kind: 'spawn'; argv: [string, ...string[]]; fallbacks: readonly string[] }

export interface PlatformDeps {
  home: string
  /**
   * The home's real path, when it differs (a /home that is a link): a root's real path lies under
   * this one, not under `home`.
   */
  realHome?: string
  env: Readonly<Record<string, string | undefined>>
  /** A registry value (Windows only), or null when there is none. */
  registry?: (key: string, value: string) => Promise<string | null>
  /** settings.json's `steam.root`; null when empty. */
  manualRoot: string | null
}

export interface SteamPlatform {
  /** The candidates, in the order they are tried. Whether each is there is locate.ts's. */
  candidates(deps: PlatformDeps): Promise<Candidate[]>
  /** Which Steam a real root is: never 'manual' (a manual root becomes one of the others here). */
  variantOf(realRoot: string, from: Variant, deps: PlatformDeps): SteamVariant
  /** Where else than librarycache a game's picture may be (Linux's hicolor), for a root and its Steam. */
  artDirs(realRoot: string, variant: SteamVariant, deps: PlatformDeps): string[]
  /** What to do about a library the system would not let elecdex read, for the diagnostics. */
  readonly deniedHint: string | null
  /** Whether paths are compared without case (Windows, macOS). */
  readonly pathsIgnoreCase: boolean
  /**
   * Whether a launch goes through the app the OS gives `steam://` (Windows, macOS): there the
   * diagnostics always say which it is; elsewhere only when asked in full (§11.2).
   */
  readonly launchesByProtocol: boolean
  /** How elecdex itself was installed, for the diagnostics (§8.1; how to tell a .deb is unverified). */
  installKind(execPath: string, env: PlatformDeps['env'], packaged: boolean): string
  /** How a game starts, from its checked appid and its Steam. Pure. */
  launch(appid: number, variant: SteamVariant): LaunchPlan
}

/** The one URL a game is started by: built from a checked number only, never from what came in. */
export function runGameUrl(appid: number): string {
  if (!Number.isSafeInteger(appid) || appid <= 0) throw new Error('not an appid')
  return `steam://rungameid/${appid}`
}
