/**
 * The STEAM pane as the page sees it (docs/steam.md §11): games by id (the appid, Steam's public
 * number), and nothing it could hand back as a path or a command. Main keeps the catalog that
 * says where each game is and how it starts.
 */

/** Which Steam a game was found in: the OS's, or on Linux how Steam was installed. */
export type SteamVariant = 'windows' | 'mac' | 'native' | 'flatpak' | 'snap'

/** The tiles' pictures (settings.json `steam.look`): A, B or C of docs/steam.md §7.3. */
export type SteamLook = 'icon' | 'cover' | 'logo'
export const STEAM_LOOKS: readonly SteamLook[] = ['icon', 'cover', 'logo']

/** A game's picture as sent to the page (§6.3). */
export interface SteamArt {
  /** A data URL. */
  src: string
  /** The game's logo, its title drawn: the tile shows no name under it (§7.3). */
  logo: boolean
}

/** A look, if `value` is one: what a select hands over is a string, never trusted as a look. */
export function readLook(value: unknown): SteamLook | null {
  return STEAM_LOOKS.find((look) => look === value) ?? null
}

export interface SteamGame {
  /** The appid, as a string: what the page asks to start and to draw. */
  id: string
  name: string
  /** Installed, with an update waiting, running or paused: Steam updates it before it starts. */
  updating: boolean
  /** Unix seconds; 0 for never. */
  lastPlayed: number
  /** Bytes. */
  sizeOnDisk: number
  /** The library it is in, for the card: the home shown as `~`. */
  library: string
  variant: SteamVariant
}

export interface SteamBoard {
  /**
   * A number that goes up with every board sent, also the one sent back to a new subscription
   * (unlike DOCKER's): each is a moment to ask again for pictures that were not there (§6.3).
   */
  rev: number
  state: 'scanning' | 'ok' | 'missing'
  games: SteamGame[]
  /** Libraries found (the footer's count). */
  libraries: number
  /** Manifests left out: tools, soundtracks, unfinished installs, broken, too big, duplicates. */
  hidden: number
}

export type SteamLaunchResult = { ok: true } | { ok: false; error: string }

/** What `steam.pickRoot` did: chose (the home as `~`), found no Steam there, or was cancelled (null). */
export type SteamPickResult = { root: string } | { problem: SteamRootProblem } | null

/** Why a folder was not taken: no Steam in it, or settings.json could not be saved. */
export type SteamRootProblem = 'no Steam library here' | 'cannot save it'

/** Why manifests were left out, counted for the diagnostics. */
export interface SteamHidden {
  tools: number
  /** Soundtracks, which Steam installs under steamapps/music/ and lists as apps. */
  soundtracks: number
  installing: number
  broken: number
  tooBig: number
  duplicate: number
}

/**
 * What main found, for the diagnostics (§8): every path already with the home as `~` and the
 * user's name as `<user>` (main/steam/redact.ts), and no game's name. The page only formats it
 * (shared/steam/diagnostics.ts).
 */
export interface SteamDiagnostics {
  version: string
  platform: string
  /** How elecdex was installed: 'deb package', 'AppImage', 'installer', 'development' … */
  install: string
  /** The programs a launch runs (Linux), each with where it was found. */
  runs: { program: string; path: string | null; via: 'PATH' | 'fixed path' | null }[]
  /**
   * The app the OS gives `steam://` to; null for none. Left out when not asked: on Linux, where
   * launches do not use it and asking may wait on xdg-mime, only for ⓘ and COPY (§11.2).
   */
  protocol?: string | null
  /** Settings' `steam.root`, or null. */
  setting: string | null
  candidates: { root: string; from: string; variant: string; result: string; real: string | null }[]
  libraries: { path: string; variant: string; games: number; state: string }[]
  watching: string[]
  vdf: {
    format: 'new' | 'old' | 'mixed' | 'none'
    /** libraryfolders.vdf files not read, each by why: 'too big', 'broken', 'unreadable'. */
    skipped: string[]
    manifests: number
    withLastPlayed: number
  }
  shown: number
  hidden: SteamHidden
  art: { flat: number; folders: number; hashFolders: number; found: number; none: number }
  /** A note on the registry (Windows): 'undecodable' when its answer could not be read. */
  registry: string | null
}
