import path from 'node:path'
import type {
  SteamBoard,
  SteamDiagnostics,
  SteamGame,
  SteamLook,
  SteamVariant,
} from '@shared/steam/types'
import { type DirWatcher, DirWatches } from '../fs/dir-watches.js'
import { artLayout, findArt, readArt } from './art.js'
import { type SteamFs, statOrNull } from './fs.js'
import {
  type Catalog,
  type CatalogGame,
  catalogOf,
  LibraryReader,
  type LibraryState,
  librariesOf,
  MAX_LIBRARIES,
} from './library.js'
import { type Install, type Located, locate } from './locate.js'
import type { LaunchPlan, PlatformDeps, SteamPlatform } from './platform/types.js'
import { type ProgramDeps, resolveProgram } from './programs.js'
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
/** Pictures held at most; the oldest go first. */
export const MAX_ART_CACHE = 1000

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

/** What a tile shows of a game, to tell a change the page would see from a rewrite it would not. */
const shown = (games: readonly SteamGame[]) => JSON.stringify(games)

export class SteamService {
  readonly #deps: SteamServiceDeps
  readonly #reader: LibraryReader
  readonly #queue: ScanQueue
  readonly #watches: DirWatches
  #subscribed = false
  #rev = 0
  #body: BoardBody = { state: 'scanning', games: [], libraries: 0, hidden: 0 }
  #scanned = false
  #located: Located = { installs: [], candidates: [] }
  #libraries: LibraryState[] = []
  #formats: ('new' | 'old')[] = []
  #stamps: VdfStamp[] = []
  #catalog: Catalog = { games: new Map(), hidden: emptyHidden(), manifests: 0, withLastPlayed: 0 }
  #root: string
  /** Registry answers, kept while elecdex runs; asked again only when no candidate was there. */
  #registry = new Map<string, Promise<{ value: string | null; undecodable: boolean }>>()
  #registryNote: string | null = null
  /** Pictures by look and appid; null for none, until the next board. */
  readonly #art = new Map<string, string | null>()

  constructor(deps: SteamServiceDeps) {
    this.#deps = deps
    this.#reader = new LibraryReader(deps.fs)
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

  /** A game's picture for a look, or null. */
  async art(appid: number, look: SteamLook): Promise<string | null> {
    const key = `${look}:${appid}`
    if (this.#art.has(key)) return this.#art.get(key) ?? null
    const game = this.#catalog.games.get(appid)
    if (game === undefined) return null
    const install = game.install
    const place = {
      librarycache: path.join(install.root, 'appcache', 'librarycache'),
      artDirs: this.#deps.platform.artDirs(install.root, install.variant, this.#platformDeps()),
      ignoreCase: this.#deps.platform.pathsIgnoreCase,
    }
    const found = await findArt(this.#deps.fs, place, appid, look)
    const data = found === null ? null : await readArt(this.#deps.fs, found, look, place.ignoreCase)
    // Kept only while some page shows the pane: a picture asked for after is not held.
    if (this.#subscribed) {
      this.#art.set(key, data)
      for (const old of this.#art.keys()) {
        if (this.#art.size <= MAX_ART_CACHE) break
        this.#art.delete(old)
      }
    }
    return data
  }

  /** How a game starts: an id not in the catalog is looked for once more first (§11.1). */
  async planFor(appid: number): Promise<LaunchPlan | null> {
    if (!this.#catalog.games.has(appid)) {
      await (this.#queue.running ? this.#queue.idle() : this.#queue.request({ kind: 'full' }))
    }
    const game = this.#catalog.games.get(appid)
    return game === undefined ? null : this.#deps.platform.launch(appid, game.install.variant)
  }

  async diagnostics(): Promise<SteamDiagnostics> {
    if (!this.#scanned) await this.#queue.request({ kind: 'full' })
    else await this.#queue.idle()
    const show = (text: string) => this.#show(text)
    const games = [...this.#catalog.games.values()]
    return {
      ...this.#deps.about,
      runs: await this.#runs(),
      protocol: this.#deps.protocolApp('steam://') || null,
      setting: this.#root === '' ? null : show(this.#root),
      candidates: this.#located.candidates.map((c) => ({
        root: show(c.root),
        from: c.from,
        variant: c.variant,
        result: c.result.startsWith('duplicate of ')
          ? `duplicate of ${show(c.result.slice(13))}`
          : c.result,
        real: c.real === null ? null : show(c.real),
      })),
      libraries: this.#libraries.map((library) => ({
        path: show(library.path),
        variant: library.install.variant,
        games: games.filter((game) => game.library === show(library.path)).length,
        state:
          library.state === 'unreadable' && this.#deps.platform.deniedHint !== null
            ? `unreadable (${this.#deps.platform.deniedHint})`
            : library.state,
      })),
      watching: this.watched().map(show),
      vdf: {
        format: formatOf(this.#formats),
        manifests: this.#catalog.manifests,
        withLastPlayed: this.#catalog.withLastPlayed,
      },
      shown: games.length,
      hidden: { ...this.#catalog.hidden },
      art: await this.#artSurvey(games),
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
    for (const [key, data] of this.#art) if (data === null) this.#art.delete(key)
    this.#rev += 1
    return { rev: this.#rev, ...this.#body }
  }

  #show(text: string): string {
    return redact(text, {
      home: this.#deps.home,
      user: this.#deps.user,
      ignoreCase: this.#deps.platform.pathsIgnoreCase,
    })
  }

  #platformDeps(): PlatformDeps {
    const root = this.#root.trim()
    const manualRoot =
      root === ''
        ? null
        : root === '~' || /^~[\\/]/.test(root)
          ? path.join(this.#deps.home, root.slice(1))
          : root
    const registry = this.#deps.registry
    return {
      home: this.#deps.home,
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
    const libraries =
      request.kind === 'full' || !this.#scanned || (await this.#vdfsChanged())
        ? await this.#readAll(request.kind === 'full')
        : await this.#readSome(request.dirs)
    // The roots changed while this ran: what it read belongs to the old ones.
    if (generation !== this.#queue.generation) return
    this.#libraries = libraries
    this.#scanned = true
    this.#catalog = catalogOf(libraries, (folder) => this.#show(folder))
    this.#watches.sync()
    this.#publish()
  }

  /** Every install's libraries, each read (as far as it changed); `relocate` looks for Steam again. */
  async #readAll(relocate: boolean): Promise<LibraryState[]> {
    if (relocate || !this.#scanned) {
      this.#registryNote = null
      this.#located = await locate(this.#deps.platform, this.#platformDeps(), this.#deps.fs)
    }
    const seen = new Set<string>()
    const read: LibraryState[] = []
    this.#formats = []
    const stamps: VdfStamp[] = []
    for (const install of this.#located.installs) {
      const named = await librariesOf(this.#deps.fs, install)
      this.#formats.push(...named.formats)
      stamps.push(...(await this.#stampsOf(install)))
      for (const folder of named.paths) {
        if (read.length >= MAX_LIBRARIES) break
        const library = await this.#reader.read(folder, install)
        const key = this.#deps.platform.pathsIgnoreCase ? library.path.toLowerCase() : library.path
        if (seen.has(key)) continue
        seen.add(key)
        read.push(library)
      }
    }
    this.#stamps = stamps
    return read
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

  /**
   * The programs a launch would run, and where each was found. With no Steam found, the native
   * Steam's: on Linux that says where `steam` would come from; elsewhere launches run nothing.
   */
  async #runs(): Promise<SteamDiagnostics['runs']> {
    const installs = this.#located.installs
    const variants = new Set<SteamVariant>(
      installs.length > 0 ? installs.map((i) => i.variant) : ['native'],
    )
    const runs: SteamDiagnostics['runs'] = []
    const asked = new Set<string>()
    for (const variant of variants) {
      const plan = this.#deps.platform.launch(1, variant)
      if (plan.kind !== 'spawn' || asked.has(plan.argv[0])) continue
      asked.add(plan.argv[0])
      const found = await resolveProgram(plan.argv[0], plan.fallbacks, this.#deps.programs)
      runs.push({ program: plan.argv[0], path: found?.path ?? null, via: found?.via ?? null })
    }
    return runs
  }

  async #artSurvey(games: readonly CatalogGame[]): Promise<SteamDiagnostics['art']> {
    const survey = { flat: 0, folders: 0, hashFolders: 0, found: 0, none: 0 }
    for (const game of games) {
      const place = {
        librarycache: path.join(game.install.root, 'appcache', 'librarycache'),
        artDirs: this.#deps.platform.artDirs(
          game.install.root,
          game.install.variant,
          this.#platformDeps(),
        ),
        ignoreCase: this.#deps.platform.pathsIgnoreCase,
      }
      const layout = await artLayout(this.#deps.fs, place, game.appid)
      if (layout.flat) survey.flat += 1
      if (layout.folder) survey.folders += 1
      if (layout.hashed) survey.hashFolders += 1
      if (layout.found) survey.found += 1
      else survey.none += 1
    }
    return survey
  }
}

function emptyHidden() {
  return { tools: 0, installing: 0, broken: 0, tooBig: 0, duplicate: 0 }
}

function formatOf(formats: readonly ('new' | 'old')[]): SteamDiagnostics['vdf']['format'] {
  if (formats.length === 0) return 'none'
  if (formats.every((f) => f === 'new')) return 'new'
  if (formats.every((f) => f === 'old')) return 'old'
  return 'mixed'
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
