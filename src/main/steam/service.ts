import path from 'node:path'
import type {
  SteamBoard,
  SteamDiagnostics,
  SteamGame,
  SteamLook,
  SteamVariant,
} from '@shared/steam/types'
import { type DirWatcher, DirWatches } from '../fs/dir-watches.js'
import { type ArtPlace, artLayout, findArt, readArt } from './art.js'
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

/** A picture held: none, or its data with the file's time and size when it was read (§6.3). */
type HeldArt = null | { data: string; file: string; mtimeMs: number; size: number }

/** What one reading of every library found, taken whole or not at all (a stale one is dropped). */
interface Reading {
  libraries: LibraryState[]
  located: Located
  formats: ('new' | 'old')[]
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
  #formats: ('new' | 'old')[] = []
  #stamps: VdfStamp[] = []
  #catalog: Catalog = { games: new Map(), hidden: emptyHidden(), manifests: 0, withLastPlayed: 0 }
  #root: string
  /** Registry answers, kept while elecdex runs; asked again only when no candidate was there. */
  #registry = new Map<string, Promise<{ value: string | null; undecodable: boolean }>>()
  #registryNote: string | null = null
  /** Pictures by look and appid; null for none, until the next board. */
  readonly #art = new Map<string, HeldArt>()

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
    // Nothing found under the old root is shown or held: a page subscribing next sees `scanning`.
    this.#body = SCANNING
    this.#art.clear()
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
  async art(appid: number, look: SteamLook): Promise<string | null> {
    const key = `${look}:${appid}`
    // A board sent while this looks forgets "no picture": an answer from before it is not kept.
    const rev = this.#rev
    const held = await this.#heldArt(key)
    if (held !== undefined) return held?.data ?? null
    const game = this.#catalog.games.get(appid)
    if (game === undefined) return null
    const read = await this.#readArt(game.install, appid, look)
    if (this.#subscribed && rev === this.#rev) this.#holdArt(key, read)
    return read?.data ?? null
  }

  /** A game's picture as read, with its file's time and size; null for none. */
  async #readArt(install: Install, appid: number, look: SteamLook): Promise<HeldArt> {
    const place = this.#placeOf(install)
    const found = await findArt(this.#deps.fs, place, appid, look)
    if (found === null) return null
    const data = await readArt(this.#deps.fs, found, look, place.ignoreCase)
    const stat = data === null ? null : await statOrNull(this.#deps.fs, found.file)
    return data === null || stat === null
      ? null
      : { data, file: found.file, mtimeMs: stat.mtimeMs, size: stat.size }
  }

  /** Kept, the oldest going past MAX_ART_CACHE. */
  #holdArt(key: string, art: HeldArt): void {
    this.#art.set(key, art)
    for (const old of this.#art.keys()) {
      if (this.#art.size <= MAX_ART_CACHE) break
      this.#art.delete(old)
    }
  }

  /** The picture held for a key while its file is as it was read; undefined to look again. */
  async #heldArt(key: string): Promise<HeldArt | undefined> {
    const held = this.#art.get(key)
    if (held === undefined || held === null) return held
    const stat = await statOrNull(this.#deps.fs, held.file)
    if (stat !== null && stat.mtimeMs === held.mtimeMs && stat.size === held.size) return held
    this.#art.delete(key)
    return undefined
  }

  /** How a game starts: an id not in the catalog is looked for once more first (§11.1). */
  async planFor(appid: number): Promise<LaunchPlan | null> {
    if (!this.#catalog.games.has(appid)) {
      await (this.#queue.running ? this.#queue.idle() : this.#queue.request({ kind: 'full' }))
    }
    const game = this.#catalog.games.get(appid)
    return game === undefined ? null : this.#deps.platform.launch(appid, game.install.variant)
  }

  /** Asked only by a page that shows the board (the IPC answers the rest with null). */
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

  #placeOf(install: Install): ArtPlace {
    return {
      librarycache: path.join(install.root, 'appcache', 'librarycache'),
      artDirs: this.#deps.platform.artDirs(install.root, install.variant, this.#platformDeps()),
      ignoreCase: this.#deps.platform.pathsIgnoreCase,
    }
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
      located = await locate(this.#deps.platform, this.#platformDeps(), this.#deps.fs)
    }
    const seen = new Set<string>()
    const read: LibraryState[] = []
    const formats: ('new' | 'old')[] = []
    const stamps: VdfStamp[] = []
    for (const install of located.installs) {
      const named = await librariesOf(this.#deps.fs, install)
      formats.push(...named.formats)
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
    return { libraries: read, located, formats, stamps }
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
      runs.push({
        program: plan.argv[0],
        path: found === null ? null : this.#show(found.path),
        via: found?.via ?? null,
      })
    }
    return runs
  }

  async #artSurvey(games: readonly CatalogGame[]): Promise<SteamDiagnostics['art']> {
    const survey = { flat: 0, folders: 0, hashFolders: 0, found: 0, none: 0 }
    for (const game of games) {
      const layout = await artLayout(this.#deps.fs, this.#placeOf(game.install), game.appid)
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
