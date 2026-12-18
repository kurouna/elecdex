import type { AgentBoard, AgentDiffRequest } from './agents.js'
import type {
  AiAskRequest,
  AiAskResult,
  AiKeyStorage,
  AiModelsResult,
  AiProviderStatus,
  ChatEvent,
  ChatRequest,
  ChatSendResult,
  ChatSummary,
} from './ai.js'
import type { AttachmentView, AttachResult, AttachUpload } from './ai-attach.js'
import type { Alarm, AlarmPatch, AlarmRing, AlarmsFile, NewAlarm } from './alarms.js'
import type { MixerCommand, MixerUpdate, SpectrumUpdate } from './audio.js'
import type {
  AwsBoard,
  AwsList,
  AwsService,
  DrillItem,
  DrillRow,
  HistoryEvent,
} from './aws/types.js'
import type { BackgroundState } from './background.js'
import type {
  Chip8ImportChange,
  Chip8ImportResult,
  Chip8Program,
  Chip8Slot,
  Chip8SlotInfo,
  Chip8Tuning,
} from './chip8-library.js'
import type { ClipBoard, ClipRestoreResult } from './clipboard.js'
import type { DiskMapBoard, DiskRoot, DiskView, ScanStart } from './diskmap/model.js'
import type { DisplayList } from './display.js'
import type { DockerAction, DockerBoard, DockerControlResult } from './docker.js'
import type { ElecEvent, ElecSubmitResult, SessionSummary } from './elec.js'
import type { CardAnswer, CardRequest } from './elec16/card.js'
import type { LinkAnswer, LinkRequest } from './elec16/link.js'
import type { ModelId } from './elec16/map.js'
import type {
  Elec16Board,
  Elec16Claim,
  Elec16DevFiles,
  Elec16DevOpen,
  Elec16DevState,
  Elec16FileInfo,
  Elec16Game,
  Elec16GameImport,
  Elec16ImportResult,
  Elec16PngSave,
  Elec16Unit,
  Elec16UnitChange,
  Elec16UnitSeed,
} from './elec16-units.js'
import type {
  Elec16WriteFix,
  Elec16WritePiece,
  Elec16WriteRequest,
  Elec16WriteResult,
} from './elec16-write.js'
import type { FeedUpdate } from './feeds.js'
import type { DiscoverResult } from './feeds-discover.js'
import type { DirResult, DriveInfo } from './fs.js'
import type {
  GitDiff,
  GitDiffRequest,
  GitFile,
  GitLog,
  GitLogRequest,
  GitRepoRef,
  GitState,
} from './git.js'
import type { GitSyncAction, GitSyncResult } from './git-sync.js'
import type { GithubBoard, RepoDetail } from './github/types.js'
import type { LauncherEntry, LaunchResult } from './launcher.js'
import type { SavedLayoutSummary } from './layouts.js'
import type {
  LogExplainEvent,
  LogExplainPreview,
  LogExplainRequest,
  LogFileRef,
  LogFormat,
  LogSubscribeRequest,
  LogWatchEvent,
} from './logwatch/types.js'
import type { ChartRange, MarketUpdate } from './markets.js'
import type { MetricSample, MetricSourceId, MetricsStats } from './metrics.js'
import type { Note, NotesFile } from './notes.js'
import type { NowPlaying, NowPlayingAction, NowPlayingControlResult } from './now-playing.js'
import type { OrbitSet, OrbitUpdate } from './orbits.js'
import type { PluginCatalog, PluginInstalled } from './plugins.js'
import type { QuakeAlert, QuakeState } from './quakes.js'
import type { LayoutTree } from './schemas/layout.js'
import type { Settings, SettingsPatch } from './settings.js'
import type { SnippetAdded, SnippetDraft, SnippetView } from './snippets.js'
import type {
  SteamArt,
  SteamBoard,
  SteamDiagnostics,
  SteamLaunchResult,
  SteamLook,
  SteamPickResult,
  SteamRootProblem,
} from './steam/types.js'
import type { NewTask, Task, TaskList, TaskPatch, TaskReminder, TasksFile } from './tasks.js'
import type { Theme, ThemeProblem } from './theme.js'
import type { EngineSourceKind, LicencePage, TranslateBoard } from './translate/board.js'
import type { Glossary } from './translate/glossary.js'
import type { HistoryRow } from './translate/history.js'
import type { RunEvent, RunRequest } from './translate/run.js'
import type { UpdateStatus } from './updates.js'
import type { AwakeRequest, AwakeState, UtilityCopy } from './utility.js'
import type { OfficeInfo } from './weather.js'
import type { WeatherUpdate } from './weather-report.js'
import type { WebAppearance, WebCommand, WebRect, WebState } from './web.js'

/**
 * The single source of truth for the renderer <-> main boundary.
 *
 * The renderer has no Node access, no `@electron/remote` and no network origin
 * other than itself. Everything it can do off-thread goes through this surface,
 * which `preload` exposes on `window.elecdex` via `contextBridge`.
 *
 * Later phases extend this with `metrics`, `settings`, `theme`, `layout` and
 * `fs` - see docs/architecture.md section 4.2.
 */

export interface AppInfo {
  name: string
  version: string
  platform: NodeJS.Platform
  arch: string
  isPackaged: boolean
  versions: {
    electron: string
    chrome: string
    node: string
    v8: string
  }
  /** False when started with `--no-intro`: the boot sequence is skipped. */
  intro: boolean
  /** Facts about this machine, for the boot log and the greeting. */
  host: HostFacts
}

export interface HostFacts {
  /** Login name, or null where the OS will not say. */
  user: string | null
  /** The user's home directory, where a detached file browser starts. */
  home: string
  hostname: string
  osRelease: string
  cpuModel: string
  cpuThreads: number
  totalMemory: number
}

/**
 * What the boot log reports about the machine: all of it read from the OS and
 * Electron at the time, none of it invented. No network addresses: the log is on
 * screen for anyone looking.
 */
export interface MachineFacts {
  /** The OS's own name and version, e.g. "Windows 11 Pro", "10.0.26200". */
  kernel: { name: string; release: string; machine: string }
  /** The first processor's reported speed. */
  cpuSpeedMhz: number
  freeMemory: number
  /** The main process. */
  pid: number
  /** When the main process started, in ms since the epoch. */
  startedAt: number
  /** The command-line switches elecdex was started with, names only. */
  switches: string[]
  /** The volume holding the home folder: its root and sizes. */
  volume: { root: string; total: number; free: number } | null
  /** Network interfaces with an address beyond loopback, by name only. */
  network: string[]
  gpus: Array<{ vendorId: number; deviceId: number; name: string; driver: string }>
  displays: Array<{ width: number; height: number; hz: number; scale: number; internal: boolean }>
}

export interface WindowState {
  fullscreen: boolean
  /** Put away in the notification area, or minimised: nothing of the page is on screen. */
  hidden: boolean
}

/** Colours for the window's own title bar controls, as #rrggbb. */
export interface TitleBarColors {
  background: string
  symbols: string
}

export interface SystemApi {
  /** The OS, known without a round trip: some controls exist only on some platforms. */
  readonly platform: NodeJS.Platform
  info(): Promise<AppInfo>
  machine(): Promise<MachineFacts>
  /** The displays elecdex can open on, counted from the left, asked afresh each time. */
  displays(): Promise<DisplayList>
  /** Opens a http(s) URL in the user's default browser. Rejects anything else. */
  openExternal(url: string): Promise<void>
  toggleDevTools(): void
  setFullscreen(on: boolean): void
  toggleFullscreen(): void
  /** Quits the app. Every shell is ended, as on any other exit. */
  quit(): void
  /**
   * Closes the window, exactly as its own close button does: with "keep running
   * in the notification area" on it goes there, and otherwise elecdex quits.
   */
  closeWindow(): void
  /**
   * Minimises the window, fullscreen or not. Windows and Linux only: macOS will
   * not minimise a fullscreen window, and there the native controls suffice.
   */
  minimize(): void
  windowState(): Promise<WindowState>
  /** Called when the window enters or leaves fullscreen, or is hidden or shown. Returns an unsubscribe. */
  onWindowState(handler: (state: WindowState) => void): () => void
  /**
   * Paints the minimise/maximise/close controls (Windows, Linux) to match the
   * theme; the rest of the title bar is drawn by the page.
   */
  setTitleBarColors(colors: TitleBarColors): void
  /**
   * The names of the user's files main found there but could not read (another program holding
   * them open) and is reading again by itself; their panes show the default meanwhile.
   */
  unreadableFiles(): Promise<string[]>
  /** Called with that list whenever it changes. Returns an unsubscribe. */
  onUnreadableFiles(handler: (files: string[]) => void): () => void
}

/** Running in the background, Windows only (shared/background.ts). */
export interface BackgroundApi {
  state(): Promise<BackgroundState>
  onChange(handler: (state: BackgroundState) => void): () => void
  /** Adds or removes the sign-in entry; turning it on also turns it back on in Task Manager. */
  setLaunchAtLogin(on: boolean): Promise<BackgroundState>
  /** Called when the notification-area menu asks for the settings. Returns an unsubscribe. */
  onOpenSettings(handler: () => void): () => void
  /**
   * Stops the system-wide shortcut from acting while the settings record new
   * keys, so pressing the keys it holds records them instead of putting the
   * window away. Main hands them back on its own if the page goes away.
   */
  suspendShortcut(on: boolean): void
}

/**
 * What a page may ask of a new shell: where, and how big. Never which program or with what
 * arguments - main starts the platform's shell itself (CLAUDE.md: no path-taking "run").
 */
export interface PtyCreateOptions {
  cwd?: string
  cols?: number
  rows?: number
}

export interface PtySessionSummary {
  id: string
  shell: string
  /** Last reported working directory, or null before the first OSC 7. */
  cwd: string | null
  createdAt: number
}

export interface PtyHandlers {
  onData(chunk: Uint8Array): void
  onExit(code: number, signal: number | undefined): void
  onCwd(cwd: string | null): void
  onCommandEnd(exitCode: number | null, durationMs: number): void
  /**
   * Shell integration produced nothing - either the shell is not instrumented
   * or the script did not load. The UI should stop showing cwd as pending.
   */
  onIntegrationUnavailable(): void
}

export interface PtyApi {
  create(opts?: PtyCreateOptions): Promise<PtySessionSummary>
  /**
   * Subscribes to a session's output and events. Returns a detach function.
   *
   * Detaching does not kill the session - that is what makes a pane movable and
   * survivable across a window reload. Use `dispose` to actually end it.
   */
  attach(id: string, handlers: PtyHandlers): Promise<() => void>
  write(id: string, data: string): void
  resize(id: string, cols: number, rows: number): void
  /** Clears the session's scrollback in main, as the pane clears its own. */
  clearScrollback(id: string): void
  dispose(id: string): Promise<void>
  list(): Promise<PtySessionSummary[]>
}

export interface LayoutApi {
  load(): Promise<LayoutTree>
  /** Persists the tree. Returns the normalised value that was actually written. */
  save(tree: LayoutTree): Promise<LayoutTree>
  reset(): Promise<LayoutTree>
  /** Shows layout.json in the system's file manager. Main knows the file; the page names none. */
  reveal(): Promise<void>
  /**
   * Arrangements kept by name (shared/layouts.ts), in a file of their own. The
   * trees stay in main: the renderer lists names and asks for one to be applied,
   * which main writes over the live layout and hands back.
   */
  saved: SavedLayoutsApi
}

export interface SavedLayoutsApi {
  list(): Promise<SavedLayoutSummary[]>
  /** Saves the tree under a name, replacing one already saved under it. Returns the new list. */
  save(name: string, tree: LayoutTree): Promise<SavedLayoutSummary[]>
  /** Makes a saved layout the live one. Null when there is no such layout. */
  apply(id: string): Promise<LayoutTree | null>
  remove(id: string): Promise<SavedLayoutSummary[]>
  /** Renames one. The list comes back unchanged when the name is not usable. */
  rename(id: string, name: string): Promise<SavedLayoutSummary[]>
  /**
   * Moves one up or down the list by `delta` places, which is how a layout is
   * put on a number shortcut. Unchanged at either end.
   */
  move(id: string, delta: number): Promise<SavedLayoutSummary[]>
  /** Shows layouts.json, the file to copy to another machine, in the system's file manager. */
  reveal(): Promise<void>
  /**
   * Makes a preset one of the saved layouts, or finds the one already made from
   * it, and answers with the list and that layout's id - null when the preset is
   * unknown or the list is full. Applying it is a separate step, `apply`.
   */
  addPreset(presetId: string): Promise<{ list: SavedLayoutSummary[]; id: string | null }>
  /** Puts a layout made from a preset back to that preset. Unchanged for any other. */
  restorePreset(id: string): Promise<SavedLayoutSummary[]>
}

export interface SettingsApi {
  get(): Promise<Settings>
  /** Applies a partial change. Resolves with the settings actually in effect. */
  patch(patch: SettingsPatch): Promise<Settings>
  /** Called with the full settings after any change, including hand edits to the file. */
  onChange(handler: (settings: Settings) => void): () => void
  /** Opens settings.json in the user's editor. Resolves with an error message, or null. */
  openFile(): Promise<string | null>
  /**
   * Where a new shell starts under the current setting, and whether that is home
   * because the folder set is not one (missing, or not a folder).
   */
  startDirectory(): Promise<StartDirectory>
  /** Asks for a folder with the system's picker; resolves with it, or null when cancelled. */
  chooseStartDirectory(): Promise<string | null>
}

export interface StartDirectory {
  path: string
  fellBack: boolean
  /** The folder set is a network share, never used (the settings say so, not "not a folder"). */
  share?: true
}

export interface UpdatesApi {
  status(): Promise<UpdateStatus>
  /** Checks GitHub now, whether or not the daily check is on. */
  check(): Promise<UpdateStatus>
  onChange(handler: (status: UpdateStatus) => void): () => void
}

export interface MarketsApi {
  /**
   * Keeps a symbol's quote and its chart over `range` current (about once a
   * minute). The handler gets the cached state at once and every update after.
   */
  subscribe(symbol: string, range: ChartRange, handler: (update: MarketUpdate) => void): () => void
  /** Diagnostics: symbols main is currently polling. */
  watching(): Promise<string[]>
  /** Diagnostics: the charts main is keeping, as "symbol|range". */
  charts(): Promise<string[]>
}

/**
 * The AI chat pane. Every request to a provider is main's; the page names a
 * provider by its id in the settings and never sees its key.
 */
export interface AiApi {
  /** Whether a key is held for each provider, and how - never the key. */
  providers(): Promise<AiProviderStatus[]>
  onProviders(handler: (status: AiProviderStatus[]) => void): () => void
  /**
   * Hands a key to main: 'stored' when the system encrypted it onto disk,
   * 'session' when it cannot and the key lasts until elecdex quits, null when
   * it was not a key.
   */
  setKey(providerId: string, key: string): Promise<AiKeyStorage>
  removeKey(providerId: string): Promise<void>
  /** Asks the provider which models it has. Only when the user asks: it is a request. */
  models(providerId: string): Promise<AiModelsResult>
  chats(): Promise<ChatSummary[]>
  onChats(handler: (chats: ChatSummary[]) => void): () => void
  /** A new, empty conversation's id; null when no more can be kept. */
  create(): Promise<string | null>
  remove(chatId: string): Promise<boolean>
  /** Saves the conversation as markdown where the user says; answers the path, or null. */
  export(chatId: string): Promise<string | null>
  /**
   * Follows a conversation: a snapshot at once, then what is written as it is
   * written (fold the events with `applyChatEvent`). An answer nobody follows
   * any more is stopped.
   */
  subscribe(chatId: string, handler: (event: ChatEvent) => void): () => void
  send(chatId: string, request: ChatRequest): Promise<ChatSendResult>
  stop(chatId: string): void
  /** Diagnostics: the conversations an answer is being written for. */
  active(): Promise<string[]>
  /**
   * Hands main a file the user picked, dropped or pasted, as bytes - never a path - to wait in a
   * draft until its question is sent (`ChatRequest.draft`). Main judges what it is.
   */
  attach(draftId: string, upload: AttachUpload): Promise<AttachResult>
  pending(draftId: string): Promise<AttachmentView[]>
  detach(draftId: string, attachmentId: string): Promise<AttachmentView[]>
  discard(draftId: string): Promise<void>
  /** The small pictures of a conversation's images, by attachment id. */
  thumbs(chatId: string): Promise<Record<string, string>>
  /**
   * SKY's ASK: one sentence read into a search (docs/sky.md section 10.5). No conversation is
   * kept, nothing is streamed, and the prompt is main's - the page sends the words and where
   * and when the chart is, and gets the model's text back to read with shared/sky/ask.ts.
   */
  askSky(request: AiAskRequest): Promise<AiAskResult>
}

/**
 * The ELEC system pane. The page puts a motion; main reads the seats, their
 * standpoints and the rule from the settings, asks the providers and keeps the
 * deliberation. Keys stay in main, as for the chat pane.
 */
export interface ElecApi {
  sessions(): Promise<SessionSummary[]>
  onSessions(handler: (sessions: SessionSummary[]) => void): () => void
  submit(motion: string): Promise<ElecSubmitResult>
  remove(sessionId: string): Promise<boolean>
  /** Saves the deliberation as markdown where the user says; answers the path, or null. */
  export(sessionId: string): Promise<string | null>
  /**
   * Follows a deliberation: a snapshot at once, then the answers as they are
   * written (fold the events with `applyElecEvent`). One nobody follows any more
   * is stopped.
   */
  subscribe(sessionId: string, handler: (event: ElecEvent) => void): () => void
  stop(sessionId: string): void
  /** Diagnostics: the deliberations being voted. */
  active(): Promise<string[]>
}

export interface FeedsApi {
  /**
   * Keeps an RSS or Atom feed's items current (every 15 minutes, or as the feed
   * asks, up to an hour). The URL must be in feedUrl's canonical form. The
   * handler gets the cached state at once and every update after.
   */
  subscribe(url: string, handler: (update: FeedUpdate) => void): () => void
  /** Diagnostics: feeds main is currently keeping up to date. */
  watching(): Promise<string[]>
  /**
   * The feeds behind what the ADD box was given: a site or feed URL, `github:owner/repo`,
   * `youtube:@handle`. Fetches the page once (and a few usual places when it names none).
   */
  discover(input: string): Promise<DiscoverResult>
  /** An item's picture as a data URL; null unless a watched feed names it and it could be read. */
  image(url: string): Promise<string | null>
  /** Marks an item (feedItemKey) of a watched feed read or unread; every pane hears it. */
  markRead(feed: string, key: string, read: boolean): Promise<boolean>
  /** Marks the items given read, each by its watched feed and key; the file is written once. */
  markAllRead(entries: { feed: string; key: string }[]): Promise<boolean>
  /** Main's own file picker, then the feeds the OPML file lists; null when cancelled. */
  importOpml(): Promise<
    { ok: true; feeds: { url: string; title: string }[] } | { ok: false; error: string } | null
  >
  /** Main's own save dialog, then the feeds written as OPML; the path, or null when cancelled. */
  exportOpml(feeds: { url: string; title: string }[]): Promise<string | null>
}

/**
 * The clipboard pane: what was copied while a pane was seen, kept in main's
 * memory. The page gets previews and puts an entry back by its id.
 */
export interface ClipboardApi {
  /**
   * Keeps the history current while subscribed: at once, then after each
   * change. Main reads the clipboard only while some page is subscribed.
   */
  subscribe(handler: (board: ClipBoard) => void): () => void
  /** Puts an entry back on the clipboard, its HTML with it. */
  restore(id: string): Promise<ClipRestoreResult>
  /** Takes an entry out of the history; the clipboard itself is left as it is. */
  remove(id: string): void
  clear(): void
  /** Stops reading the clipboard until resumed, with panes still open. */
  pause(paused: boolean): void
  /** Diagnostics: `['clipboard']` while main reads the clipboard, else none. */
  watching(): Promise<string[]>
}

/**
 * The clipboard pane's snippets: kept by main in snippets.json. The page gets
 * previews, names a snippet by its id, and is given its whole text only to edit it.
 */
export interface SnippetsApi {
  list(): Promise<SnippetView[]>
  /** Keeps a history entry, its formatting with it; one already kept answers its id. */
  fromClip(clipId: string): Promise<SnippetAdded>
  /** Keeps a text written by hand. */
  create(name: string, text: string): Promise<SnippetAdded>
  /** Its name and whole text, for the editor. */
  read(id: string): Promise<SnippetDraft | null>
  /** Renames or rewrites one; a new text drops the formatting it was copied with. */
  update(id: string, change: { name?: string; text?: string }): Promise<boolean>
  /** Moves one to a place in the list. */
  move(id: string, index: number): Promise<boolean>
  remove(id: string): Promise<boolean>
  /** Puts one on the clipboard, its formatting with it. */
  copy(id: string): Promise<'ok' | 'missing' | 'failed'>
  /** Every change, however it was made - another pane, or a hand edit of snippets.json. */
  onChange(handler: (snippets: SnippetView[]) => void): () => void
}

/**
 * The NOW PLAYING pane: the media session the system calls current, read by
 * main while a pane is seen, and its player's three buttons.
 */
export interface NowPlayingApi {
  /**
   * Keeps the session current while subscribed: at once, then after each
   * change. Main reads it only while some page is subscribed.
   */
  subscribe(handler: (state: NowPlaying) => void): () => void
  /** Presses a button of the player shown: only these three, never the volume. */
  control(action: NowPlayingAction): Promise<NowPlayingControlResult>
  /** Moves the track to `seconds` from its start, when the player takes a new position. */
  seek(seconds: number): Promise<NowPlayingControlResult>
  /** The art at the card's size (a JPEG data URL), asked for only when the card opens. */
  art(): Promise<string | null>
  /** Diagnostics: `['session']` while main reads the media session, else none. */
  watching(): Promise<string[]>
}

/**
 * The DOCKER pane: the local engine's containers, followed by main while a pane
 * is seen, and five presses on one of them.
 */
/** The CHIP-8 pane (docs/architecture.md section 5.18): read-only, by id. */
export interface Chip8Api {
  /** Every program the pane can load, with the user's tuning and stars. */
  list(): Promise<Chip8Program[]>
  /** A program's bytes, or null for an id that is not in the list. */
  rom(id: string): Promise<Uint8Array | null>
  /** Keeps the user's speed and quirks for a program; null goes back to its own. */
  tune(id: string, tuning: Chip8Tuning | null): Promise<boolean>
  favourite(id: string, on: boolean): Promise<boolean>
  /** Opens main's picker; null when nothing was picked. */
  import(): Promise<Chip8ImportResult | null>
  /** Renames an imported program or changes its machine (which forgets its saves). */
  update(id: string, change: Chip8ImportChange): Promise<boolean>
  /** Takes an imported program out, with its saves. */
  remove(id: string): Promise<boolean>
  /** The slots that hold a machine of a program. */
  slots(id: string): Promise<Chip8SlotInfo[]>
  /** Keeps a machine (a snapshot, shared/chip8/snapshot.ts) in a slot. */
  save(id: string, slot: Chip8Slot, snapshot: Uint8Array): Promise<Chip8SlotInfo | null>
  load(id: string, slot: Chip8Slot): Promise<Uint8Array | null>
  /** The library after every change, from any pane. */
  onChange(handler: (programs: Chip8Program[]) => void): () => void
}

/**
 * The ELEC-16 pane's units (docs/elec16.md section 8): main keeps each unit's battery backup
 * and memory card, and lets one pane at a time run a unit, by (page, pane id).
 */
export interface Elec16Api {
  /** Every unit and who holds it; the first unit is made, from `seed`, when there is none. */
  board(seed?: Elec16UnitSeed): Promise<Elec16Board>
  create(seed?: Elec16UnitSeed): Promise<Elec16Unit>
  update(unit: string, change: Elec16UnitChange): Promise<Elec16Unit | null>
  /** Throws a unit away with its RAM and card: not one a pane holds, nor the last. */
  remove(unit: string): Promise<boolean>
  /** The unit for this pane, with its battery backup; no while another pane holds it. */
  claim(unit: string, pane: string): Promise<Elec16Claim>
  /** The unit for this pane even though another holds it: that one is asked to give it back. */
  moveHere(unit: string, pane: string): Promise<Elec16Claim>
  /** Lets the unit go, with its machine as it is (null: as last saved). */
  release(unit: string, pane: string, snapshot: Uint8Array | null): Promise<boolean>
  /** Writes the battery backup; only the pane that holds the unit can. */
  save(unit: string, pane: string, snapshot: Uint8Array): Promise<boolean>
  /** A card command the machine gave (shared/elec16/card.ts), done on the unit's card. */
  card(unit: string, pane: string, request: CardRequest): Promise<CardAnswer>
  /** A LINK request the machine made (shared/elec16/link.ts), given to the service it names. */
  link(unit: string, pane: string, request: LinkRequest): Promise<LinkAnswer>
  /** The machine let a LINK request go (CANCEL, BRK, RESET): main stops asking for it. */
  linkDrop(unit: string, pane: string, serial: number): void
  files(unit: string): Promise<Elec16FileInfo[]>
  /** The SOFT CARD's programs: elecdex's own, read by every unit. */
  soft(): Promise<Elec16FileInfo[]>
  /** Opens main's picker and puts the file on the unit's card; null when nothing was picked. */
  import(unit: string): Promise<Elec16ImportResult | null>
  /** Saves a card file where the user picks; false when nothing was saved. */
  export(unit: string, name: string): Promise<boolean>
  /**
   * SAVE PNG: the screen's picture (PNG bytes) of a model, saved where the user picks under a
   * name main gives it: how it ended (`failed` too for what main refuses).
   */
  savePng(png: Uint8Array, model: ModelId): Promise<Elec16PngSave>
  /** CODE: a card file's bytes (the SOFT CARD's too); null when there is no such file. */
  readFile(unit: string, name: string): Promise<Uint8Array | null>
  /** CODE: a .TS source or a .BIN program written to the card: the card's status (0 ok). */
  writeFile(unit: string, name: string, bytes: Uint8Array): Promise<number>
  onChange(handler: (board: Elec16Board) => void): () => void
  onFilesChange(handler: (unit: string) => void): () => void
  /** main asks for a unit back (MOVE HERE in another pane): release it, with its machine. */
  onGiveBack(handler: (unit: string) => void): () => void
  /** ELEC-16 PLAY's game shelf: the bundled games and the imported ones (no images). */
  games(): Promise<Elec16Game[]>
  /** Opens main's picker and puts a .E16G on the shelf; null when nothing was picked. */
  importGame(): Promise<Elec16GameImport | null>
  /** An imported game taken off the shelf. */
  removeGame(id: string): Promise<boolean>
  /** GAMES: a game put in the unit's slot (null: taken out); only the pane that holds it. */
  insertGame(unit: string, pane: string, id: string | null): Promise<Elec16Unit | null>
  onGamesChange(handler: () => void): () => void
  /**
   * The image (and hash) of the game in the unit's slot, for a machine restored while it ran
   * one: its ROM is not in the snapshot. Only the pane that holds the unit; null for none.
   */
  gameImage(unit: string, pane: string): Promise<{ image: Uint8Array; digest: Uint8Array } | null>
  /**
   * A game's development folder (docs/elec16-play.md section 11), through main's picker: one
   * a pane at a time, known to the page by its name only. null when nothing was picked.
   */
  devOpen(pane: string): Promise<Elec16DevOpen | null>
  /** An empty folder picked, the template written into it, and opened. */
  devNew(pane: string): Promise<Elec16DevOpen | null>
  /** The folder the pane has open (a pane mounted again takes it up); null for none. */
  devState(pane: string): Promise<Elec16DevState>
  /** The open folder's files that game.json names, for a build of opening `gen`. */
  devRead(pane: string, gen: number): Promise<Elec16DevFiles>
  /** The build's assets.e16.ts and compiled.s written into the folder; false when not. */
  devWrite(pane: string, gen: number, assets: string, compiled: string): Promise<boolean>
  /** A built cartridge onto the shelf, in place of an earlier build of the same id. */
  devInstall(pane: string, gen: number, image: Uint8Array): Promise<Elec16GameImport>
  devClose(pane: string): Promise<void>
  /** Watches the pane's folder (true) or stops; a change is told by onDevChange. */
  devWatch(pane: string, on: boolean): void
  /** A pane's folder changed: its id. */
  onDevChange(handler: (pane: string) => void): () => void
  /** For tests: the panes whose folders main watches. */
  devWatching(): Promise<string[]>
  /**
   * CODE's WRITE (docs/elec16-write.md): a SEND - the person's words and the editor's program to
   * a provider of the AI settings - begins the pane's conversation; its answer's text comes by
   * onWriteText as it is written, and the whole when it ends.
   */
  write(pane: string, request: Elec16WriteRequest): Promise<Elec16WriteResult>
  /** e16c's errors for the last answer, in the same conversation: two fixes a SEND at most. */
  writeFix(pane: string, fix: Elec16WriteFix): Promise<Elec16WriteResult>
  /** Stops what the pane asked and forgets its conversation. */
  writeStop(pane: string): void
  onWriteText(handler: (piece: Elec16WritePiece) => void): () => void
  /** For tests: the panes with a request under way, as page/pane. */
  writing(): Promise<string[]>
}

/**
 * GITHUB STATUS (docs/github.md). The page names a board by its key and an item by its opaque id;
 * main runs gh, keeps the token to itself and opens only URLs it read.
 */
export interface GithubApi {
  /** Keeps a board current while subscribed; main reads it only while some page is. */
  subscribe(key: string, handler: (board: GithubBoard) => void): () => void
  /** Every reading now, at most once in 30 s per board: answers the wait left (ms). */
  refresh(key: string): Promise<number>
  /**
   * One watched repository's runs, open PRs and releases (read when opened, kept 5 min).
   * `waiting` until the board can read it (its first list of repositories, a sign-in); null for
   * a repository the board does not watch.
   */
  detail(key: string, repo: string): Promise<RepoDetail | 'waiting' | null>
  /** Opens an item the board showed, in the browser. */
  open(key: string, id: string): Promise<boolean>
  /** Diagnostics: the boards main reads now, sorted; empty when idle. */
  watching(): Promise<string[]>
}

/**
 * AWS STATUS (docs/aws.md): a board per profile and regions, read by main through AWS CLI only
 * while a pane is seen. The page sends a board key and ids of what main showed - never a command,
 * an argument, a URL or a path.
 */
export interface AwsApi {
  subscribe(key: string, handler: (board: AwsBoard) => void): () => void
  /** Every reading now, at most once in 30 s per board: answers the wait left (ms). */
  refresh(key: string): Promise<number>
  /** A service's list for the drill-down, or one of RESOURCES' lists, from main's last reading. */
  drill(key: string, service: AwsService | AwsList): Promise<DrillRow[] | null>
  /**
   * One resource of that list: its fields, what is related, its findings. `unread` while the
   * reading it would be in has not answered yet; null when it is gone, or not this board's.
   */
  item(
    key: string,
    service: AwsService,
    id: string,
    region?: string,
  ): Promise<DrillItem | 'unread' | null>
  /** Its CloudTrail, read when HISTORY is pressed (free; kept five minutes). */
  history(
    key: string,
    service: AwsService,
    id: string,
    region?: string,
  ): Promise<HistoryEvent[] | null>
  /** Opens a console page main builds from its own reading (item:… or account:… ids). */
  open(key: string, id: string): Promise<boolean>
  /** Cost Explorer's answer for the board's account (a paid API, asked once; aws.md §3.3). */
  costExplorer(
    key: string,
    answer:
      | { state: 'on' | 'off' | 'later'; every?: 'manual' | 'day' | '12h'; cap?: number }
      /** The monthly cap alone: the account's answer stays as it is. */
      | { cap: number },
  ): Promise<boolean>
  /** The cost QUOTA of the board's account, USD (0 is off). */
  quota(key: string, quota: { usd: number; steps: '80-100' | '100' }): Promise<boolean>
  /**
   * KEEP (aws.md §14.3): marks a row of RESOURCES' LOOKS FORGOTTEN, by its `key`, as meant to
   * stay (`on`), or takes a mark off. Main takes only keys of its own last list and marks.
   */
  keep(key: string, id: string, on: boolean): Promise<boolean>
  /**
   * ELSEWHERE's sweep of the regions the pane does not show: `now` reads them again (at most
   * once in 30 s; answers the wait left, ms), `on` and `off` set the account's weekly sweep.
   */
  sweep(key: string, what?: 'now' | 'on' | 'off'): Promise<number>
  /** GetMetricData for the board's account (a paid API, ON by default; aws.md §14.4a). */
  metricData(
    key: string,
    answer: { on: boolean; cap?: 25_000 | 100_000 | 500_000 },
  ): Promise<boolean>
  /** The profiles AWS CLI knows (`aws configure list-profiles`, a local read). */
  profiles(): Promise<string[]>
  watching(): Promise<string[]>
}

/** The CLI panes' toasts: a public incident, a cost QUOTA step. */
export interface CloudApi {
  onAlert(handler: (alert: CloudAlertView) => void): () => void
  /** Opens the status page of an incident a toast named. */
  open(alertId: string): Promise<boolean>
  /** Diagnostics: the public statuses main reads now (status:aws, status:github). */
  watching(): Promise<string[]>
}

/** A toast from main: OPEN STATUS for an incident, OPEN COST (that board's COST tab) for a QUOTA. */
export interface CloudAlertView {
  id: string
  title: string
  body: string
  /** The body without the account, for while a pane masks (MASK). */
  maskedBody: string
  tone: 'warn' | 'danger'
  action: { kind: 'status' } | { kind: 'cost'; key: string }
}

export interface DockerApi {
  /**
   * Keeps the list current while subscribed: at once, then after each change.
   * Main talks to the engine only while some page is subscribed.
   */
  subscribe(handler: (board: DockerBoard) => void): () => void
  /** Presses on a container of the list shown, by its short id: never a removal or a kill. */
  control(id: string, action: DockerAction): Promise<DockerControlResult>
  /** Diagnostics: `['engine']` while main follows the engine, else none. */
  watching(): Promise<string[]>
}

/**
 * The TRANSLATE pane (docs/translate.md §8.3). The page sees the engine as a board and never its
 * key; where it comes from changes only through main's picker and an external server's TEST.
 */
export interface TranslateApi {
  /** The board at once, then after each change. Shared by every pane showing it. */
  subscribe(handler: (board: TranslateBoard) => void): () => void
  engineStart(): Promise<void>
  engineStop(): Promise<void>
  engineRestart(): Promise<void>
  setSource(kind: EngineSourceKind): Promise<{ problem: string } | null>
  /** Main's file picker; null when it was closed. */
  pickOwn(): Promise<{ build: number } | { problem: string } | null>
  testExternal(
    address: string,
  ): Promise<{ ok: true; host: string } | { ok: false; problem: string }>
  /**
   * Records that the PLaMo Community License was agreed to for a model, and the fetch with it:
   * in engine.json and in the consent log (translate/licence-consents.txt). It is for the newest
   * commit of the model's repository, asked of Hugging Face; the answer is that commit.
   */
  consent(modelId: string): Promise<{ revision: string } | { problem: string } | undefined>
  /** ENGINE opened: newer commits of the models in place, asked at most once a day. */
  checkUpdates(): Promise<void>
  /**
   * Fetches what a model needs (the engine first when elecdex provides it). The model in use stays
   * in use: choosing the fetched one is the page's, once it is in place.
   */
  fetch(modelId: string): Promise<{ problem: string } | null>
  pause(): Promise<void>
  cancelFetch(): Promise<void>
  removeModel(modelId: string): Promise<void>
  logs(): Promise<string[]>
  /** READY's one sentence through the engine; not kept in the history. */
  selfTest(): Promise<{ text: string; tokensPerSecond: number } | { problem: string }>
  /** Opens one of the fixed licence pages in the browser (LICENCE_PAGES). */
  openLicence(page: LicencePage): Promise<void>
  /** Translates a pane's text; main holds the run, the answer is its version. */
  run(request: RunRequest): Promise<{ version: number } | { problem: string }>
  /** Follows a pane's run: a snapshot first, then patches. */
  follow(paneId: string, handler: (event: RunEvent) => void): () => void
  /** STOP: the block being written stays, the rest is not translated. */
  stop(paneId: string): void
  /** CLEAR: the pane's run is put away; the translation goes with the source. */
  clear(paneId: string): void
  /** The pane went out of sight: a LIVE run stops. */
  cancelLive(paneId: string): void
  editBlock(paneId: string, index: number, text: string): Promise<void>
  retryBlock(paneId: string, index: number): Promise<void>
  roundTrip(paneId: string, lang: string): Promise<void>
  /** The clipboard's text for Ctrl+Shift+Y, or null when it holds none. */
  clipboardText(): Promise<string | null>
  glossaries(): Promise<Glossary[]>
  /** Adds or replaces a glossary, whole; a problem when it is not one. */
  glossarySave(glossary: Glossary): Promise<{ problem: string } | null>
  glossaryRemove(id: string): Promise<void>
  /** The history, newest first, each entry's start only. */
  history(): Promise<HistoryRow[]>
  historyRemove(id: string): Promise<void>
  historyClear(): Promise<void>
  /** Puts an entry on a pane as a finished translation; its version, or why not. */
  historyOpen(paneId: string, id: string): Promise<{ version: number } | { problem: string }>
  /** Diagnostics: `board`, `fetch`, `run:<paneId>`; empty when idle. */
  watching(): Promise<string[]>
}

/**
 * The UTILITY pane (docs/architecture.md section 5.16). AWAKE's hold is main's -
 * one for the machine, kept whether or not a pane shows it - and the page is
 * told of every change. Sealed secrets and copies go through main too.
 */
export interface UtilityApi {
  awake: {
    state(): Promise<AwakeState>
    set(request: AwakeRequest): Promise<AwakeState>
    /** Makes a timed hold `AWAKE_EXTEND_MS` longer. */
    extend(): Promise<AwakeState>
    onChange(handler: (state: AwakeState) => void): () => void
  }
  /** A secret sealed for the page to keep, or null where the system cannot encrypt. */
  seal(secret: string): Promise<string | null>
  /** A secret sealed here, again; null when it cannot be opened (another machine). */
  unseal(sealed: string): Promise<string | null>
  /** Puts text or a PNG on the clipboard; false when it was refused or failed. */
  copy(what: UtilityCopy): Promise<boolean>
}

/**
 * The AI AGENT pane (experimental): coding agents at work on this machine, read
 * from their own local records by the layer in main (agents/hub.ts).
 */
export interface AgentsApi {
  /** Keeps the board current while subscribed: at once, then after each change. */
  subscribe(handler: (board: AgentBoard) => void): () => void
  /** What a session did to one of its files, or null when that cannot be read. */
  diff(request: AgentDiffRequest): Promise<GitDiff | null>
  /** Diagnostics: `['records']` while main reads agents' records, else none. */
  watching(): Promise<string[]>
}

/** The ORBIT pane's orbital elements, downloaded by main under CelesTrak's rules. */
export interface OrbitsApi {
  /**
   * Keeps a set of elements while subscribed: the last copy at once, then each
   * new download (the stations twice a day, Starlink once).
   */
  subscribe(set: OrbitSet, handler: (update: OrbitUpdate) => void): () => void
  /** Diagnostics: the sets main is keeping, sorted. */
  watching(): Promise<string[]>
}

/**
 * The git pane: it reads, and fetches or pulls (fast-forward only) when the user
 * presses. Repositories are known to the page by id.
 */
export interface GitApi {
  /**
   * Keeps a repository's state current while subscribed: main watches its
   * folder and reads it after each change, at most once a second.
   */
  subscribe(repoId: string, handler: (state: GitState) => void): () => void
  /**
   * Main opens a folder picker and adds the repository the chosen folder is in.
   * Null when the picker was closed; a problem when the folder is not in one.
   */
  pick(): Promise<{ repo: GitRepoRef } | { problem: string } | null>
  /** Repositories used before on this machine, most recent first. */
  recent(): Promise<GitRepoRef[]>
  diff(request: GitDiffRequest): Promise<GitDiff | null>
  /** The files a commit changed, or null when it cannot be read. */
  commit(repoId: string, oid: string): Promise<GitFile[] | null>
  /**
   * The commits for the graph, with their parents and the names on them; null
   * while the repository is not open in a pane. Asked again when the state's
   * `historyAt` moves.
   */
  log(request: GitLogRequest): Promise<GitLog | null>
  /**
   * Opens a file of the repository with the command in settings (`git.openCommand`),
   * at `line` where the command takes one, or with the system's own application.
   */
  open(
    repoId: string,
    path: string,
    line: number | null,
  ): Promise<{ ok: true } | { ok: false; message: string }>
  /** Shows the file in the system's file manager. */
  reveal(repoId: string, path: string): Promise<boolean>
  /**
   * Fetches, or pulls fast-forward only, a repository this page shows. Null when
   * the page does not show it.
   */
  sync(repoId: string, action: GitSyncAction): Promise<GitSyncResult | null>
  /** Diagnostics: the repositories main is watching. */
  watching(): Promise<string[]>
}

/**
 * The DISK MAP pane (docs/diskmap.md §8): what takes the space on a drive or a folder. Roots are
 * main's ids and nodes names from the root; no method takes a path. A scan runs only on a press,
 * one at a time across the app, in a process of its own.
 */
export interface DiskMapApi {
  /** The drives (less those on the network) and the folders picked before. */
  roots(): Promise<DiskRoot[]>
  /** Main opens a folder picker; null when it was closed. */
  pickFolder(): Promise<DiskRoot | { problem: string } | null>
  /** A pane of the root is open: a scan of it goes on until the last such pane closes. */
  hold(rootId: string): () => void
  /** The board at once, then on each change, while a pane of the root is seen. */
  subscribe(rootId: string, handler: (board: DiskMapBoard) => void): () => void
  /** The whole root, or RESCAN HERE's folder; `busy` names the root being scanned. */
  scan(rootId: string, at: string[] | null): Promise<ScanStart>
  pause(rootId: string): void
  resume(rootId: string): void
  stop(rootId: string): void
  /** The folder at `at`, `depth` levels (1-6); null when never scanned. */
  view(rootId: string, at: string[], depth: number): Promise<DiskView | 'not-found' | null>
  /** Shows the node in the file manager; false when main's tree has no such node. */
  reveal(rootId: string, at: string[]): Promise<boolean>
  /** Main puts the node's path on the clipboard; the page never sees it. */
  copyPath(rootId: string, at: string[]): Promise<boolean>
  /** Clears the root's last scans, and a folder root itself. */
  forget(rootId: string): Promise<boolean>
  /** Diagnostics: `seen <id>` for roots followed, `scan <id>` for the scan under way. */
  watching(): Promise<string[]>
}

/**
 * The LOG WATCH pane (docs/logwatch.md): log files known to the page by id, followed while a pane
 * shows them, read only where they grew. Nothing is written to them.
 */
export interface LogWatchApi {
  /**
   * Follows a file in an encoding: what the page lacks after `since` at once (or everything,
   * `reset`), then what is read, on the quarter seconds. Returns an unsubscribe.
   */
  subscribe(request: LogSubscribeRequest, handler: (event: LogWatchEvent) => void): () => void
  /**
   * Main opens a file picker. `newest`: follow the newest file in its folder whose name is like
   * the one chosen. Null when the picker was closed; a problem when the file cannot be followed.
   */
  pick(newest: boolean): Promise<{ file: LogFileRef } | { problem: string } | null>
  /** Files watched before on this machine, most recent first. */
  recent(): Promise<LogFileRef[]>
  /** A file as the page may know it; null for an id this machine does not know. */
  describe(id: string): Promise<LogFileRef | null>
  /** Reads a file in a dialect from now on (null: detected), every pane following it afresh. */
  setFormat(id: string, format: LogFormat | null): Promise<boolean>
  /** What EXPLAIN would send for a line; null when main no longer holds it. */
  preview(request: LogExplainRequest): Promise<LogExplainPreview | null>
  /** Asks a provider about a line; the answer comes to `onExplained` under the token. */
  explain(request: LogExplainRequest): Promise<{ token: string } | { problem: string }>
  cancelExplain(token: string): void
  onExplained(handler: (event: LogExplainEvent) => void): () => void
  /** Diagnostics: the file ids main is following. */
  watching(): Promise<string[]>
}

export interface QuakesApi {
  /**
   * Keeps the earthquake list and tsunami state current while subscribed (a quakes pane). The
   * handler gets the current state at once and every change after. Returns an
   * unsubscribe.
   */
  subscribe(handler: (state: QuakeState) => void): () => void
  /**
   * Follows the list without keeping it current: the state now and every change,
   * which is empty and inactive unless alerts or a quakes pane keep it running.
   */
  observe(handler: (state: QuakeState) => void): () => void
  /** Earthquakes and a tsunami being announced, as they are decided in main. */
  onAlert(handler: (alert: QuakeAlert) => void): () => void
}

/**
 * Notes. The text lives in main (notes.json), so it outlives the pane showing it
 * and two panes can show the same note.
 */
export interface NotesApi {
  list(): Promise<NotesFile>
  /** A new, empty note, or null when the file is full. */
  create(): Promise<Note | null>
  /** Stores a body and answers the note as kept, with its new revision. */
  save(id: string, body: string): Promise<Note | null>
  remove(id: string): Promise<boolean>
  /** Asks the user where to write the note as markdown; answers the path, or null. */
  export(id: string): Promise<string | null>
  /** Every change, however it was made - another pane, or a hand edit of notes.json. */
  onChange(handler: (file: NotesFile) => void): () => void
}

/** Tasks and their deadlines. Reminders are scheduled in main, pane open or not. */
export interface TasksApi {
  list(): Promise<TasksFile>
  add(task: NewTask): Promise<Task | null>
  update(id: string, patch: TaskPatch): Promise<Task | null>
  remove(id: string): Promise<boolean>
  /** Drops every completed task in a list; answers how many went. */
  clearCompleted(listId: string): Promise<number>
  addList(name: string): Promise<TaskList | null>
  renameList(id: string, name: string): Promise<boolean>
  removeList(id: string): Promise<boolean>
  onChange(handler: (file: TasksFile) => void): () => void
  /** A deadline reached, as main decided it. */
  onRemind(handler: (reminder: TaskReminder) => void): () => void
}

/** Alarms: a time of day, scheduled in main so it goes off with the pane closed. */
export interface AlarmsApi {
  list(): Promise<AlarmsFile>
  add(alarm: NewAlarm): Promise<Alarm | null>
  update(id: string, patch: AlarmPatch): Promise<Alarm | null>
  remove(id: string): Promise<boolean>
  onChange(handler: (file: AlarmsFile) => void): () => void
  /** One went off, as main decided it. */
  onRing(handler: (ring: AlarmRing) => void): () => void
}

export interface LauncherApi {
  /** User entries from settings.json first, then the platform's applications. */
  list(): Promise<LauncherEntry[]>
  /** The entry's icon as a data: URL, or null. */
  icon(id: string): Promise<string | null>
  launch(id: string): Promise<LaunchResult>
  /** The platform's list changed in a background rescan; ask for it again. Returns unsubscribe. */
  onChange(handler: () => void): () => void
}

/**
 * The STEAM pane (docs/steam.md §11): games by appid, read from Steam's own files on this computer.
 * The page never gives main a path, a URL or a command.
 */
export interface SteamApi {
  /** Keeps the board current while subscribed: at once, then after each change. */
  subscribe(handler: (board: SteamBoard) => void): () => void
  /** A game's picture for a look, as a data URL, or null. */
  art(id: string, look: SteamLook): Promise<SteamArt | null>
  /** Starts a game of the board, through Steam. Only from a page that shows the board. */
  launch(id: string): Promise<SteamLaunchResult>
  /**
   * Null for a page that does not show the board: nothing is read for it. `full` for ⓘ and COPY:
   * the `steam://` line is asked then on every system (on Linux only then).
   */
  diagnostics(full: boolean): Promise<SteamDiagnostics | null>
  /** Diagnostics: `['board']` while some page is subscribed, else none. */
  watching(): Promise<string[]>
  /** Opens the OS's folder dialog; the folder chosen, if it holds a Steam, becomes `steam.root`. */
  pickRoot(): Promise<SteamPickResult>
  /** Empties `steam.root`. */
  /** Null when it was cleared, else why not. */
  clearRoot(): Promise<SteamRootProblem | null>
  /**
   * Looks for Steam and reads every library again, now: for the not-found pane, which watches no
   * folder. Resolves once done; nothing for a page that does not show the board.
   */
  lookAgain(): Promise<void>
}

/** Web panes (docs/architecture.md section 5.4): a view main owns, per pane id. */
export interface WebApi {
  /**
   * Creates the pane's view, or takes over the one it already has (a moved pane, a
   * reloaded page). `claim` is this mount's own token: show, hide and close with an
   * older one are ignored. `widget` names the preset; `url` is where the pane was
   * last, used when there is no view yet and the preset allows it.
   */
  open(paneId: string, claim: string, widget: string, url: string | null): Promise<WebState | null>
  /** Shows the view over a rectangle of the window, in CSS pixels. */
  show(paneId: string, claim: string, rect: WebRect): void
  /** Hides the view; with `snapshot`, resolves with a picture of it (a data: URL). */
  hide(paneId: string, claim: string, snapshot: boolean): Promise<string | null>
  command(paneId: string, command: WebCommand): void
  /** Destroys the view: its pane has been closed. A null claim closes it whoever holds it. */
  close(paneId: string, claim: string | null): void
  /** Pane ids that have a view. */
  list(): Promise<string[]>
  setAppearance(appearance: WebAppearance): void
  focus(paneId: string): void
  /** Takes the keyboard back from a page, for the workspace element that has focus. */
  focusWorkspace(): void
  /**
   * The shortcut action ids that would do nothing for the focused web pane now: main leaves
   * their keys to its page (a word selected, the page zoomed) rather than taking them.
   */
  leaveToPage(actions: string[]): void
  /** Signs out of every site: deletes the web panes' cookies, storage and cache. */
  clearData(): Promise<void>
  /** The pane's page changed. Returns an unsubscribe. */
  onState(paneId: string, handler: (state: WebState) => void): () => void
  /** A new picture of the pane's hidden view (its colours changed under a dialog). */
  onSnapshot(paneId: string, handler: (image: string) => void): () => void
  /** A shortcut was pressed in a page: the action id, to run as if pressed in the workspace. */
  onShortcut(handler: (action: string) => void): () => void
  /** A page took the keyboard. */
  onFocused(handler: (paneId: string) => void): () => void
}

export interface ThemeCatalog {
  themes: Theme[]
  /** Theme files that could not be used, and why. */
  problems: ThemeProblem[]
}

export interface ThemesApi {
  /** Built-in themes overlaid with those in the user's themes folder. */
  list(): Promise<ThemeCatalog>
  /** Shows the user's themes folder in the system's file manager. */
  reveal(): Promise<void>
  onChange(handler: (catalog: ThemeCatalog) => void): () => void
}

export interface FsApi {
  /** Lists a directory. Paths must be absolute. */
  readDir(path: string): Promise<DirResult>
  drives(): Promise<DriveInfo[]>
  /**
   * Calls `handler` (debounced) when the directory's entries change. Returns a
   * function that stops watching. Watches are reference-counted per directory.
   */
  watch(path: string, handler: () => void): () => void
}

export interface WeatherApi {
  /**
   * Keeps the forecast for a location key (see locationKey in weather-report.ts)
   * current, from whichever source the key names. The handler gets the cached
   * state at once and every update after. Returns an unsubscribe.
   */
  subscribe(key: string, handler: (update: WeatherUpdate) => void): () => void
  /** JMA forecast offices, for choosing one in Japan. Fetched from JMA on first use. */
  offices(): Promise<OfficeInfo[]>
  /** Diagnostics: what main is currently keeping up to date (jma:office, met:..., nws:...). */
  watching(): Promise<string[]>
}

export interface MetricsApi {
  /**
   * Starts receiving a source. The handler gets the last known sample at once,
   * when there is one, and every new sample after. Returns an unsubscribe.
   *
   * Subscriptions are reference-counted: many widgets reading one source cost
   * one poll, and the source stops being polled when the last one unsubscribes.
   */
  subscribe<K extends MetricSourceId>(id: K, handler: (sample: MetricSample<K>) => void): () => void
  /** Diagnostics: what the collector is polling and how often it has run. */
  stats(): Promise<MetricsStats>
}

export interface AudioApi {
  /**
   * The spectrum of the system's output while a handler is subscribed: capture
   * starts with the first and stops with the last. The handler hears the capture's
   * status at once, then frames while there is sound.
   */
  spectrum(handler: (update: SpectrumUpdate) => void): () => void
  /**
   * Unmutes the monitor the spectrum records and sets it to 100%, after the pane
   * reported it `muted`. Only a page showing a spectrum may ask; Linux only.
   */
  restoreMonitor(): void
  /** The mixer's state and peak levels while a handler is subscribed. */
  mixer(handler: (update: MixerUpdate) => void): () => void
  /** Sets a channel's volume or mute; main checks the command against the channels it has. */
  mixerCommand(command: MixerCommand): void
}

export interface PluginsApi {
  catalog(): Promise<PluginCatalog>
  onChange(handler: (catalog: PluginCatalog) => void): () => void
  openFolder(): Promise<void>
  /**
   * Asks the user for a folder and copies the plugin in it into the plugins
   * folder. The page hands in no path - main opens the picker itself - and what
   * is copied is what the scanner would read, nothing else.
   */
  install(): Promise<PluginInstalled>
  /** A GET for a plugin; main checks the URL and every redirect against the plugin's grant. */
  fetch(
    id: string,
    url: string,
    headers: Record<string, string> | undefined,
  ): Promise<
    | { ok: true; status: number; headers: Record<string, string>; body: string }
    | { ok: false; error: string }
  >
  storageLoad(id: string): Promise<Record<string, unknown>>
  /** One change to a plugin's storage; resolves false when it would be over the limit. */
  storageSet(id: string, key: string, value: unknown, remove: boolean): Promise<boolean>
  /** Opens the sign-in window for a session host; resolves when it is closed. */
  signIn(id: string, host: string): Promise<void>
  signOut(id: string): Promise<void>
  /** Closes the plugin's sign-in window, if one is open. */
  closeSignIn(id: string): void
  /**
   * Called with a plugin id when its sign-in session may have changed: the sign-in window
   * closed, its cookies changed while it was open, or the user signed out.
   */
  onSession(handler: (id: string) => void): () => void
  /** A system notification, shown only while no elecdex window is in front. */
  notify(id: string, message: { title: string; body?: string | undefined }): void
  /** Deletes the plugin's stored data and signs it out. */
  forget(id: string): Promise<void>
}

export interface ElecdexApi {
  system: SystemApi
  background: BackgroundApi
  pty: PtyApi
  layout: LayoutApi
  metrics: MetricsApi
  fs: FsApi
  weather: WeatherApi
  settings: SettingsApi
  themes: ThemesApi
  launcher: LauncherApi
  steam: SteamApi
  markets: MarketsApi
  feeds: FeedsApi
  clipboard: ClipboardApi
  snippets: SnippetsApi
  nowPlaying: NowPlayingApi
  docker: DockerApi
  github: GithubApi
  aws: AwsApi
  cloud: CloudApi
  translate: TranslateApi
  utility: UtilityApi
  chip8: Chip8Api
  elec16: Elec16Api
  git: GitApi
  logwatch: LogWatchApi
  diskmap: DiskMapApi
  orbits: OrbitsApi
  agents: AgentsApi
  ai: AiApi
  elec: ElecApi
  quakes: QuakesApi
  notes: NotesApi
  tasks: TasksApi
  alarms: AlarmsApi
  updates: UpdatesApi
  audio: AudioApi
  plugins: PluginsApi
  web: WebApi
}

declare global {
  interface Window {
    readonly elecdex: ElecdexApi
  }
}
