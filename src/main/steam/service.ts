import path from 'node:path'
import type {
  SteamArt,
  SteamBoard,
  SteamDiagnostics,
  SteamGame,
  SteamLook,
} from '@shared/steam/types'
import { type DirWatcher, DirWatches } from '../fs/dir-watches.js'
import type { ArtPlace } from './art.js'
import { ArtCache, readHeldArt } from './art-cache.js'
import { artSurveyOf, formatOf, runsOf, skippedOf } from './diagnose.js'
import { type SteamFs, statOrNull } from './fs.js'
import {
  type Catalog,
  type CatalogGame,
  catalogOf,
  LibraryReader,
  type LibraryState,
  librariesOf,
  MAX_LIBRARIES,
  type VdfForm,
} from './library.js'
import { type CandidateReport, type Install, type Located, locate } from './locate.js'
import type { LaunchPlan, PlatformDeps, SteamPlatform } from './platform/types.js'
import type { ProgramDeps } from './programs.js'
import { redact } from './redact.js'
import { ScanQueue, type ScanRequest } from './scan-queue.js'

/**
 * The STEAM pane's main side (docs/steam.md §5.4): the catalog, the pictures held in memory, the
 * watches, and the board sent to the pages that show it. Nothing is read while no page is
 * subscribed; the first subscription reads everything again, and while some page is, a watch on
 * each library's steamapps folder reads again what changed, at most once every WATCH_DEBOUNCE_MS.
 * Nothing is kept on disk.
 *
 * The page knows a game by its appid; where it is and which Steam starts it stay here.
 */

/** How long a library's changes are gathered before it is read again (§5.4). */
export const WATCH_DEBOUNCE_MS = 2000

export interface SteamServiceDeps {
  platform: SteamPlatform
  fs: SteamFs
  home: string
  user: string
  env: Readonly<Record<string, string | undefined>>
  /** settings.json's steam.root, '' for none. */
  root: () => string
  /** A registry value (Windows), undefined elsewhere. */
  registry?:
    | ((key: string, value: string) => Promise<{ value: string | null; undecodable: boolean }>)
    | undefined
  /** Sends a board to every subscribed page. */
  publish: (board: SteamBoard) => void
  /** The watch of one folder (watch.ts; a stand-in in tests). */
  watch: (dir: string, onChange: () => void, onError: () => void) => DirWatcher
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (timer: unknown) => void
  /** For the diagnostics' header and `steam://` line. */
  about: { version: string; platform: string; install: string }
  protocolApp: (url: string) => string
  programs: ProgramDeps
}

interface VdfStamp {
  file: string
  mtimeMs: number
  size: number
}

type BoardBody = Omit<SteamBoard, 'rev'>

/** What one reading of every library found, taken whole or not at all (a stale one is dropped). */
interface Reading {
  libraries: LibraryState[]
  located: Located
  formats: VdfForm[]
  stamps: VdfStamp[]
}

const SCANNING: BoardBody = { state: 'scanning', games: [], libraries: 0, hidden: 0 }

/** What a tile shows of a game, to tell a change the page would see from a rewrite it would not. */
const shown = (games: readonly SteamGame[]) => JSON.stringify(games)

export class SteamService {
  readonly #deps: SteamServiceDeps
  readonly #reader: LibraryReader
  readonly #queue: ScanQueue
  readonly #watches: DirWatches
  #subscribed = false
  #rev = 0
  #body: BoardBody = SCANNING
  #scanned = false
  #located: Located = { installs: [], candidates: [] }
  #libraries: LibraryState[] = []
  #formats: VdfForm[] = []
  #stamps: VdfStamp[] = []
  #catalog: Catalog = emptyCatalog()
  #root: string
  /** Registry answers, kept while elecdex runs; asked again only when no candidate was there. */
  #registry = new Map<string, Promise<{ value: string | null; undecodable: boolean }>>()
  #registryNote: string | null = null
  /** The home's real path, found as Steam is first looked for (a /home that is a link). */
  #realHome: string | null = null
  /** Pictures by look and appid (art-cache.ts). */
  readonly #art: ArtCache

  constructor(deps: SteamServiceDeps) {
    this.#deps = deps
    this.#reader = new LibraryReader(deps.fs)
    this.#art = new ArtCache(deps.fs)
    this.#root = deps.root()
    this.#queue = new ScanQueue((request, generation) => this.#scan(request, generation))
    this.#watches = new DirWatches(
      {
        watch: deps.watch,
        notify: (dir) => void this.#queue.request({ kind: 'libraries', dirs: new Set([dir]) }),
        active: () => this.watched(),
        setTimer: deps.setTimer,
        clearTimer: deps.clearTimer,
      },
      { debounceMs: WATCH_DEBOUNCE_MS },
    )
  }

  /** Whether any page is subscribed: from none to some, everything is read again. */
  setSubscribed(anyone: boolean): void {
    if (anyone === this.#subscribed) return
    this.#subscribed = anyone
    if (anyone) {
      // Asked again only when the last look found no Steam at all, at most once a showing (§3.3).
      if (this.#scanned && this.#located.installs.length === 0) this.#registry.clear()
      void this.#queue.request({ kind: 'full' })
    } else {
      this.#art.clear()
    }
    this.#watches.sync()
  }

  /**
   * Looks for Steam and reads everything again, now (the not-found pane's LOOK AGAIN): the
   * registry too, when nothing was found. Resolves once the reading is done.
   */
  async lookAgain(): Promise<void> {
    if (this.#located.installs.length === 0) this.#registry.clear()
    await this.#queue.request({ kind: 'full' })
  }

  /** The board for a page just subscribed: the one held, under a new number (§5.4). */
  boardForNewPage(): SteamBoard {
    return this.#numbered()
  }

  /** Settings changed: only a different root means anything here (the look is the page's). */
  settingsChanged(): void {
    const root = this.#deps.root()
    if (root === this.#root) return
    this.#root = root
    this.#queue.newGeneration()
    this.#reader.clear()
    // Nothing found under the old root is shown, held, watched or started: a page subscribing next
    // sees `scanning`, and a launch meanwhile waits for the new reading (planFor).
    this.#body = SCANNING
    this.#art.clear()
    this.#catalog = emptyCatalog()
    this.#libraries = []
    this.#watches.sync()
    if (this.#subscribed) void this.#queue.request({ kind: 'full' })
    else this.#scanned = false
  }

  /** The steamapps folders watched now: none while no page is subscribed. */
  watched(): string[] {
    if (!this.#subscribed) return []
    const dirs = new Set<string>()
    for (const library of this.#libraries)
      if (library.steamapps !== null) dirs.add(library.steamapps)
    return [...dirs].sort()
  }

  /**
   * A game's picture for a look, or null. Asked only by a page that shows the board (the IPC
   * refuses the rest), so nothing is read while none does.
   */
  async art(appid: number, look: SteamLook): Promise<SteamArt | null> {
    const game = this.#catalog.games.get(appid)
    if (game === undefined) return null
    return this.#art.get(
      `${look}:${appid}`,
      () => readHeldArt(this.#deps.fs, this.#placeOf(game.install), appid, look, game.language),
      () => this.#subscribed,
    )
  }

  /** How a game starts: an id not in the catalog is looked for once more first (§11.1). */
  async planFor(appid: number): Promise<LaunchPlan | null> {
    if (!this.#catalog.games.has(appid)) {
      await (this.#queue.running ? this.#queue.idle() : this.#queue.request({ kind: 'full' }))
    }
    const game = this.#catalog.games.get(appid)
    return game === undefined ? null : this.#deps.platform.launch(appid, game.install.variant)
  }

  /**
   * Asked only by a page that shows the board (the IPC answers the rest with null). Which app takes
   * `steam://` is asked where a launch asks it anyway (Windows, macOS), else only when `full`:
   * Electron's call is synchronous, and on Linux may wait on xdg-mime (§11.2).
   */
  async diagnostics(full = true): Promise<SteamDiagnostics> {
    if (!this.#scanned) await this.#queue.request({ kind: 'full' })
    else await this.#queue.idle()
    const show = (text: string) => this.#show(text)
    const games = [...this.#catalog.games.values()]
    return {
      ...this.#deps.about,
      runs: await runsOf(this.#deps.platform, this.#located.installs, this.#deps.programs, show),
      ...(full || this.#deps.platform.launchesByProtocol
        ? { protocol: this.#deps.protocolApp('steam://') || null }
        : {}),
      setting: this.#root === '' ? null : show(this.#root),
      candidates: [...this.#ignoredSetting(), ...this.#located.candidates].map((c) => ({
        root: show(c.root),
        from: c.from,
        variant: c.variant,
        result: c.duplicateOf === null ? c.result : `duplicate of ${show(c.duplicateOf)}`,
        real: c.real === null ? null : show(c.real),
      })),
      libraries: this.#libraries.map((library) => ({
        path: show(library.path),
        variant: library.install.variant,
        games: games.filter((game) => game.libraryPath === library.path).length,
        state:
          library.state === 'unreadable' && this.#deps.platform.deniedHint !== null
            ? `unreadable (${this.#deps.platform.deniedHint})`
            : library.state,
      })),
      watching: this.watched().map(show),
      vdf: {
        format: formatOf(this.#formats),
        skipped: skippedOf(this.#formats),
        manifests: this.#catalog.manifests,
        withLastPlayed: this.#catalog.withLastPlayed,
      },
      shown: games.length,
      hidden: { ...this.#catalog.hidden },
      art: await artSurveyOf(this.#deps.fs, games, (install) => this.#placeOf(install)),
      registry: this.#registryNote,
    }
  }

  dispose(): void {
    this.#subscribed = false
    this.#watches.dispose()
    this.#art.clear()
  }

  #numbered(): SteamBoard {
    // Each board is a moment to look again for pictures that were not there (§6.3).
    this.#art.forgetMissing()
    this.#rev += 1
    return { rev: this.#rev, ...this.#body }
  }

  /** A path fit for the page: the home as ~ by its real path too, the user's name as <user>. */
  #show(text: string): string {
    const redaction = {
      home: this.#deps.home,
      user: this.#deps.user,
      ignoreCase: this.#deps.platform.pathsIgnoreCase,
    }
    const real = this.#realHome
    const once = real === null ? text : redact(text, { ...redaction, home: real, user: '' })
    return redact(once, redaction)
  }

  #placeOf(install: Install): ArtPlace {
    return {
      librarycache: path.join(install.root, 'appcache', 'librarycache'),
      artDirs: this.#deps.platform.artDirs(install.root, install.variant, this.#platformDeps()),
      ignoreCase: this.#deps.platform.pathsIgnoreCase,
    }
  }

  /** A setting that names no folder of its own, said as a candidate so a hand edit is not silent. */
  #ignoredSetting(): CandidateReport[] {
    if (this.#root.trim() === '' || this.#manualRoot() !== null) return []
    return [
      {
        root: this.#root,
        from: 'settings',
        variant: 'manual',
        result: 'not absolute',
        duplicateOf: null,
        real: null,
      },
    ]
  }

  /** The root settings.json names: `~` for home, and nothing for a relative path (whose base is no one's). */
  #manualRoot(): string | null {
    const root = this.#root.trim()
    if (root === '~' || /^~[\\/]/.test(root)) return path.join(this.#deps.home, root.slice(1))
    return path.isAbsolute(root) ? root : null
  }

  #platformDeps(): PlatformDeps {
    const manualRoot = this.#manualRoot()
    const registry = this.#deps.registry
    const realHome = this.#realHome
    return {
      home: this.#deps.home,
      ...(realHome === null || realHome === this.#deps.home ? {} : { realHome }),
      env: this.#deps.env,
      manualRoot,
      ...(registry === undefined
        ? {}
        : { registry: (key, value) => this.#registryValue(registry, key, value) }),
    }
  }

  async #registryValue(
    read: NonNullable<SteamServiceDeps['registry']>,
    key: string,
    value: string,
  ): Promise<string | null> {
    const id = `${key}\\${value}`
    let answer = this.#registry.get(id)
    if (answer === undefined) {
      answer = read(key, value).catch(() => ({ value: null, undecodable: false }))
      this.#registry.set(id, answer)
    }
    const { value: found, undecodable } = await answer
    if (undecodable) this.#registryNote = 'undecodable'
    return found
  }

  async #scan(request: ScanRequest, generation: number): Promise<void> {
    const reading =
      request.kind === 'full' || !this.#scanned || (await this.#vdfsChanged())
        ? await this.#readAll(request.kind === 'full')
        : { ...this.#held(), libraries: await this.#readSome(request.dirs) }
    // The roots changed while this ran: what it read belongs to the old ones.
    if (generation !== this.#queue.generation) return
    this.#libraries = reading.libraries
    this.#located = reading.located
    this.#formats = reading.formats
    this.#stamps = reading.stamps
    this.#scanned = true
    this.#catalog = catalogOf(reading.libraries, (folder) => this.#show(folder))
    this.#watches.sync()
    this.#publish()
  }

  #held(): Reading {
    return {
      libraries: this.#libraries,
      located: this.#located,
      formats: this.#formats,
      stamps: this.#stamps,
    }
  }

  /** Every install's libraries, each read (as far as it changed); `relocate` looks for Steam again. */
  async #readAll(relocate: boolean): Promise<Reading> {
    let located = this.#located
    if (relocate || !this.#scanned) {
      this.#registryNote = null
      this.#realHome ??= await this.#deps.fs.realpath(this.#deps.home).catch(() => null)
      located = await locate(this.#deps.platform, this.#platformDeps(), this.#deps.fs)
    }
    const seen = new Set<string>()
    const read: LibraryState[] = []
    const formats: VdfForm[] = []
    const stamps: VdfStamp[] = []
    for (const install of located.installs) {
      const named = await librariesOf(this.#deps.fs, install)
      formats.push(...named.formats)
      stamps.push(...(await this.#stampsOf(install)))
      await this.#readLibraries(named.paths, install, seen, read)
    }
    return { libraries: read, located, formats, stamps }
  }

  /**
   * Reads an install's libraries into `read`, up to MAX_LIBRARIES. Each is told apart by its real
   * path before it is read, so a library two roots name is read and listed once.
   */
  async #readLibraries(
    folders: readonly string[],
    install: Install,
    seen: Set<string>,
    read: LibraryState[],
  ): Promise<void> {
    for (const folder of folders) {
      if (read.length >= MAX_LIBRARIES) return
      const resolved = await this.#reader.resolve(folder)
      const real = 'real' in resolved ? resolved.real : folder
      const key = this.#deps.platform.pathsIgnoreCase ? real.toLowerCase() : real
      if (seen.has(key)) continue
      seen.add(key)
      read.push(await this.#reader.read(folder, install, resolved))
    }
  }

  /** Only the libraries whose steamapps folder changed; the others as they were. */
  async #readSome(dirs: ReadonlySet<string>): Promise<LibraryState[]> {
    const read: LibraryState[] = []
    for (const library of this.#libraries) {
      read.push(
        library.steamapps !== null && dirs.has(library.steamapps)
          ? await this.#reader.read(library.path, library.install)
          : library,
      )
    }
    return read
  }

  async #stampsOf(install: Install): Promise<VdfStamp[]> {
    const stamps: VdfStamp[] = []
    for (const file of install.vdfs) {
      const stat = await statOrNull(this.#deps.fs, file)
      stamps.push({ file, mtimeMs: stat?.mtimeMs ?? -1, size: stat?.size ?? -1 })
    }
    return stamps
  }

  /** Whether a libraryfolders.vdf changed since the libraries were read: a library added or gone. */
  async #vdfsChanged(): Promise<boolean> {
    for (const stamp of this.#stamps) {
      const stat = await statOrNull(this.#deps.fs, stamp.file)
      if ((stat?.mtimeMs ?? -1) !== stamp.mtimeMs || (stat?.size ?? -1) !== stamp.size) return true
    }
    return false
  }

  /** A new board to the pages, when what they would show changed (or the first after a scan). */
  #publish(): void {
    const games = [...this.#catalog.games.values()].map(pageGame)
    const body: BoardBody = {
      state: this.#located.installs.length === 0 ? 'missing' : 'ok',
      games,
      libraries: this.#libraries.filter((library) => library.state === 'ok').length,
      hidden: Object.values(this.#catalog.hidden).reduce((sum, n) => sum + n, 0),
    }
    const same =
      body.state === this.#body.state &&
      body.libraries === this.#body.libraries &&
      body.hidden === this.#body.hidden &&
      shown(body.games) === shown(this.#body.games)
    this.#body = body
    if (same || !this.#subscribed) return
    this.#deps.publish(this.#numbered())
  }
}

function emptyCatalog(): Catalog {
  return {
    games: new Map(),
    hidden: { tools: 0, soundtracks: 0, installing: 0, broken: 0, tooBig: 0, duplicate: 0 },
    manifests: 0,
    withLastPlayed: 0,
  }
}

function pageGame(game: CatalogGame): SteamGame {
  return {
    id: String(game.appid),
    name: game.name,
    updating: game.updating,
    lastPlayed: game.lastPlayed,
    sizeOnDisk: game.sizeOnDisk,
    library: game.library,
    variant: game.install.variant,
  }
}
