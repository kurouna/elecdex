import path from 'node:path'
import type { SteamHidden } from '@shared/steam/types'
import { errorCode, readText, type SteamFs, statOrNull } from './fs.js'
import type { Install } from './locate.js'
import { steamappsOf } from './locate.js'
import { child, parseVdf, text, type VdfObject } from './vdf.js'

/**
 * The installed games (docs/steam.md §5): each install's libraries from its libraryfolders.vdf
 * files, each library's appmanifest_<appid>.acf files, what is left out (§5.2), and one tile per
 * appid however many Steams have it (§4.3).
 *
 * A library is read again only as far as it changed: its folder listed, each manifest's time and
 * size compared with the last reading, and only a new or changed one read (§5.4). A manifest
 * rewritten only for a download's progress changes nothing a tile shows, so the board stays.
 */

/** Libraries read at most (§5.1). */
export const MAX_LIBRARIES = 64
/** Manifests read at most in one library. */
export const MAX_MANIFESTS = 5000

const MANIFEST = /^appmanifest_(\d{1,10})\.acf$/

/** Steam's own tools, by appid, that carry no toolmanifest.vdf (§5.2). */
const TOOL_APPIDS: ReadonlySet<number> = new Set([
  228980, // Steamworks Common Redistributables
])
/** …and by name, for the ones not caught otherwise. */
const TOOL_NAMES: readonly RegExp[] = [
  /^Proton( |$)/,
  /^Steam Linux Runtime/,
  /^Steamworks Common Redistributables$/,
]

/** StateFlags' bit for a game fully installed. */
const FULLY_INSTALLED = 4
/**
 * StateFlags' bits for an update waiting, running or paused: UpdateRequired 2, UpdateRunning 256,
 * UpdatePaused 512, UpdateStarted 1024, Downloading 1048576. Not the others: a game running (64),
 * being validated (131072) or with files missing (32) has no update to show (§5.2).
 */
const UPDATE_BITS = 2 | 256 | 512 | 1024 | 1048576

/** A manifest read: a game, or why it is left out. */
export type Manifest =
  | {
      kind: 'game'
      appid: number
      name: string
      /** Installed with an update waiting, running or paused (§5.2). */
      updating: boolean
      lastPlayed: number
      hasLastPlayed: boolean
      sizeOnDisk: number
      /** The language it runs in (`UserConfig`), a plain word, for its pictures (§6.1); null for none. */
      language: string | null
    }
  | { kind: 'hidden'; reason: keyof SteamHidden; hasLastPlayed: boolean }

/** The library folders a libraryfolders.vdf names, and which of its two forms it has (§2). */
export function libraryPaths(vdf: VdfObject): { paths: string[]; format: 'new' | 'old' } {
  const top = child(vdf, 'libraryfolders') ?? {}
  const paths: string[] = []
  let format: 'new' | 'old' = 'new'
  for (const [key, value] of Object.entries(top)) {
    // Only the numbered entries are libraries: TimeNextStatsReport and the like are not.
    if (!/^\d+$/.test(key)) continue
    if (typeof value === 'string') {
      format = 'old'
      paths.push(value)
    } else {
      const folder = text(value, 'path')
      if (folder) paths.push(folder)
    }
  }
  return { paths, format }
}

const integer = (value: string | undefined): number | null =>
  value !== undefined && /^\d+$/.test(value.trim()) ? Number(value.trim()) : null

/** Whether `installdir` names one folder under common/, and nothing else. */
const isFolderName = (name: string) =>
  name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name)

/** A game whose first install is not done: no "fully installed" bit, and no depots yet (§5.2). */
function stillInstalling(state: VdfObject, flags: number): boolean {
  if ((flags & FULLY_INSTALLED) !== 0) return false
  const depots = child(state, 'InstalledDepots')
  return depots === undefined || Object.keys(depots).length === 0
}

/**
/**
 * What an app's install folder says about it, asked only for an app that would be shown, with a
 * plain folder name.
 */
export interface InstallFolders {
  /** Whether common/<installdir> has a toolmanifest.vdf. */
  isTool(installdir: string): Promise<boolean>
  /** Whether the app is under music/ and not under common/: a soundtrack. */
  isSoundtrack(installdir: string): Promise<boolean>
}

/** An acf's text read into a game or a reason to leave it out. */
export async function readManifest(
  source: string,
  fileAppid: number,
  folders: InstallFolders,
): Promise<Manifest> {
  const state = child(parseVdf(source) ?? {}, 'AppState')
  const appid = integer(text(state, 'appid'))
  const name = text(state, 'name')?.trim() ?? ''
  const lastPlayed = integer(text(state, 'LastPlayed'))
  const hasLastPlayed = lastPlayed !== null
  // appid 0 is no game: the page could never start it, an id being a positive number.
  if (state === undefined || appid !== fileAppid || appid === null || appid <= 0 || name === '') {
    return { kind: 'hidden', reason: 'broken', hasLastPlayed }
  }
  const flags = integer(text(state, 'StateFlags')) ?? 0
  if (stillInstalling(state, flags)) return { kind: 'hidden', reason: 'installing', hasLastPlayed }
  const installdir = text(state, 'installdir') ?? ''
  if (
    TOOL_APPIDS.has(appid) ||
    TOOL_NAMES.some((pattern) => pattern.test(name)) ||
    (isFolderName(installdir) && (await folders.isTool(installdir)))
  ) {
    return { kind: 'hidden', reason: 'tools', hasLastPlayed }
  }
  // A soundtrack is an app Steam installs under music/ rather than common/: nothing to start.
  if (isFolderName(installdir) && (await folders.isSoundtrack(installdir))) {
    return { kind: 'hidden', reason: 'soundtracks', hasLastPlayed }
  }
  return {
    kind: 'game',
    appid,
    name,
    // Past the first install, a missing "fully installed" bit is an update under way too.
    updating: (flags & FULLY_INSTALLED) === 0 || (flags & UPDATE_BITS) !== 0,
    lastPlayed: lastPlayed ?? 0,
    hasLastPlayed,
    sizeOnDisk: integer(text(state, 'SizeOnDisk')) ?? 0,
    language: languageOf(state),
  }
}

/** The game's language as a plain word, or null: it becomes part of a file name (art.ts). */
function languageOf(state: VdfObject): string | null {
  const language = text(child(state, 'UserConfig'), 'language')?.trim() ?? ''
  return /^[a-z]+$/.test(language) ? language : null
}

export type LibraryStatus = 'ok' | 'missing' | 'unreadable'

/** One library as last read. */
export interface LibraryState {
  /** Its real path (or the path as written, when it is missing). */
  path: string
  /** The install whose libraryfolders.vdf named it first. */
  install: Install
  state: LibraryStatus
  /** Its steamapps folder, the one watched. */
  steamapps: string | null
  /** By the manifest's path. */
  manifests: Map<string, Manifest>
  /** Left out before being read: too big. */
  tooBig: number
}

interface Remembered {
  mtimeMs: number
  size: number
  manifest: Manifest | 'too big'
}

/** Refused by the system (macOS asks before an external drive is read; §14 item 8). */
const denied = (error: unknown) => ['EACCES', 'EPERM'].includes(errorCode(error))

/** A game of the catalog: what the page sees, and where main finds it. */
export interface CatalogGame {
  appid: number
  name: string
  updating: boolean
  lastPlayed: number
  sizeOnDisk: number
  /** The language it runs in, for its pictures; null for none. */
  language: string | null
  /** Its library as the page sees it (home shown as ~). */
  library: string
  /** Its library's real path, which the diagnostics count by. */
  libraryPath: string
  install: Install
}

export interface Catalog {
  games: Map<number, CatalogGame>
  hidden: SteamHidden
  manifests: number
  withLastPlayed: number
}

/**
 * Reads libraries, remembering each manifest by its file's time and size so a reading again
 * reads only what changed.
 */
export class LibraryReader {
  readonly #fs: SteamFs
  /** By the manifest's path. */
  readonly #seen = new Map<string, Remembered>()

  constructor(fs: SteamFs) {
    this.#fs = fs
  }

  /** Forgets every manifest (the roots changed). */
  clear(): void {
    this.#seen.clear()
  }

  /** A library folder's real path, or why there is none. */
  async resolve(folder: string): Promise<ResolvedFolder> {
    try {
      return { real: await this.#fs.realpath(folder) }
    } catch (error) {
      return { state: denied(error) ? 'unreadable' : 'missing' }
    }
  }

  /** Reads a library; `resolved` is its folder's `resolve`, when the caller has it already. */
  async read(folder: string, install: Install, resolved?: ResolvedFolder): Promise<LibraryState> {
    const library: LibraryState = {
      path: folder,
      install,
      state: 'ok',
      steamapps: null,
      manifests: new Map(),
      tooBig: 0,
    }
    const where = resolved ?? (await this.resolve(folder))
    if ('state' in where) {
      library.state = where.state
      return library
    }
    const real = where.real
    library.path = real
    const steamapps = await steamappsOf(this.#fs, real)
    if (steamapps === null) {
      library.state = 'missing'
      return library
    }
    library.steamapps = steamapps
    const names = await this.#list(steamapps)
    if (typeof names === 'string') {
      library.state = names
      return library
    }
    const present = new Set<string>()
    for (const name of names.filter((n) => MANIFEST.test(n)).slice(0, MAX_MANIFESTS)) {
      const file = path.join(steamapps, name)
      present.add(file)
      const read = await this.#manifest(file, Number(MANIFEST.exec(name)?.[1]), steamapps)
      if (read === 'too big') library.tooBig += 1
      else if (read !== null) library.manifests.set(file, read)
    }
    for (const file of this.#seen.keys()) {
      if (path.dirname(file) === steamapps && !present.has(file)) this.#seen.delete(file)
    }
    return library
  }

  /** A steamapps folder's entries, or why there are none to read. */
  async #list(steamapps: string): Promise<string[] | 'missing' | 'unreadable'> {
    try {
      return await this.#fs.readdir(steamapps)
    } catch (error) {
      // Gone between the stat and the listing is missing; anything else is a refusal of some kind.
      return errorCode(error) === 'ENOENT' ? 'missing' : 'unreadable'
    }
  }

  #folders(steamapps: string): InstallFolders {
    const at = (...parts: string[]) => statOrNull(this.#fs, path.join(steamapps, ...parts))
    return {
      isTool: async (installdir) =>
        (await at('common', installdir, 'toolmanifest.vdf'))?.isFile === true,
      // A game may share its folder name with its soundtrack: one with a common/ folder is shown,
      // a stray tile being a smaller mistake than a game gone.
      isSoundtrack: async (installdir) =>
        (await at('music', installdir))?.isDirectory === true &&
        (await at('common', installdir)) === null,
    }
  }

  async #manifest(
    file: string,
    appid: number,
    steamapps: string,
  ): Promise<Manifest | 'too big' | null> {
    const stat = await statOrNull(this.#fs, file)
    if (stat === null) return null
    const before = this.#seen.get(file)
    if (before !== undefined && before.mtimeMs === stat.mtimeMs && before.size === stat.size) {
      return before.manifest
    }
    const read = await readText(this.#fs, file)
    // Held by Steam as it was read (EBUSY on Windows): the last reading stays, as the game has not
    // gone, and is read again with the next change, its time and size not taken.
    if (read === null) return before?.manifest ?? null
    const manifest =
      read === 'too big'
        ? 'too big'
        : await readManifest(read.text, appid, this.#folders(steamapps))
    this.#seen.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, manifest })
    return manifest
  }
}

/** A library folder's real path, or why it has none. */
export type ResolvedFolder = { real: string } | { state: 'missing' | 'unreadable' }

/** How a libraryfolders.vdf was read: its form, or why it was not (§5.1, for the diagnostics). */
export type VdfForm = 'new' | 'old' | 'too big' | 'broken' | 'unreadable'

/** The libraries an install's vdf files name (the root itself first), and how each file read. */
export async function librariesOf(
  fs: SteamFs,
  install: Install,
): Promise<{ paths: string[]; formats: VdfForm[] }> {
  const paths = [install.root]
  const formats: VdfForm[] = []
  for (const file of install.vdfs) {
    const read = await readText(fs, file)
    if (read === null || read === 'too big') {
      formats.push(read ?? 'unreadable')
      continue
    }
    const vdf = parseVdf(read.text)
    if (vdf === null) {
      formats.push('broken')
      continue
    }
    const named = libraryPaths(vdf)
    formats.push(named.format)
    paths.push(...named.paths)
  }
  return { paths, formats }
}

/**
 * One tile per appid: the copy last played, the earlier install on a tie (§4.3). The others count
 * as duplicates.
 */
export function catalogOf(
  libraries: readonly LibraryState[],
  show: (folder: string) => string,
): Catalog {
  const catalog: Catalog = {
    games: new Map(),
    hidden: { tools: 0, soundtracks: 0, installing: 0, broken: 0, tooBig: 0, duplicate: 0 },
    manifests: 0,
    withLastPlayed: 0,
  }
  for (const library of libraries) {
    catalog.hidden.tooBig += library.tooBig
    catalog.manifests += library.tooBig
    const where = show(library.path)
    for (const manifest of library.manifests.values()) add(catalog, manifest, where, library)
  }
  return catalog
}

function add(catalog: Catalog, manifest: Manifest, shownAs: string, library: LibraryState): void {
  catalog.manifests += 1
  if (manifest.hasLastPlayed) catalog.withLastPlayed += 1
  if (manifest.kind === 'hidden') {
    catalog.hidden[manifest.reason] += 1
    return
  }
  const { appid, name, updating, lastPlayed, sizeOnDisk, language } = manifest
  const game: CatalogGame = {
    appid,
    name,
    updating,
    lastPlayed,
    sizeOnDisk,
    language,
    library: shownAs,
    libraryPath: library.path,
    install: library.install,
  }
  const before = catalog.games.get(appid)
  if (before !== undefined) catalog.hidden.duplicate += 1
  if (before === undefined || wins(game, before)) catalog.games.set(appid, game)
}

const wins = (game: CatalogGame, before: CatalogGame): boolean =>
  game.lastPlayed !== before.lastPlayed
    ? game.lastPlayed > before.lastPlayed
    : game.install.order < before.install.order
