import type { AgentBoard } from '@shared/agents'
import type {
  AiAskResult,
  AiKeyStorage,
  AiModelsResult,
  AiProviderStatus,
  ChatEvent,
  ChatSendResult,
  ChatSummary,
} from '@shared/ai'
import type { AttachmentView, AttachResult } from '@shared/ai-attach'
import type { Alarm, AlarmPatch, AlarmRing, AlarmsFile, NewAlarm } from '@shared/alarms'
import type {
  AppInfo,
  CloudAlertView,
  ElecdexApi,
  MachineFacts,
  PtyCreateOptions,
  PtyHandlers,
  PtySessionSummary,
  StartDirectory,
  ThemeCatalog,
  WindowState,
} from '@shared/api'
import type { MixerUpdate, SpectrumUpdate } from '@shared/audio'
import type { AwsBoard, DrillItem, DrillRow, HistoryEvent } from '@shared/aws/types'
import type { BackgroundState } from '@shared/background'
import { CH, type PtyPortMessage, type PtyPortRequest } from '@shared/channels'
import type { Chip8ImportResult, Chip8Program, Chip8SlotInfo } from '@shared/chip8-library'
import type { ClipBoard, ClipRestoreResult } from '@shared/clipboard'
import type { DiskMapBoard, DiskRoot, DiskView, ScanStart } from '@shared/diskmap/model'
import type { DisplayList } from '@shared/display'
import type { DockerBoard, DockerControlResult } from '@shared/docker'
import type { ElecEvent, ElecSubmitResult, SessionSummary } from '@shared/elec'
import type { CardAnswer } from '@shared/elec16/card'
import type { LinkAnswer } from '@shared/elec16/link'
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
} from '@shared/elec16-units'
import type { Elec16WritePiece, Elec16WriteResult } from '@shared/elec16-write'
import type { FeedUpdate } from '@shared/feeds'
import type { DirResult, DriveInfo } from '@shared/fs'
import type { GitDiff, GitFile, GitLog, GitRepoRef, GitState } from '@shared/git'
import type { GitSyncResult } from '@shared/git-sync'
import type { GithubBoard, RepoDetail } from '@shared/github/types'
import type { LauncherEntry, LaunchResult } from '@shared/launcher'
import type { SavedLayoutSummary } from '@shared/layouts'
import {
  keyOf,
  type LogExplainEvent,
  type LogExplainPreview,
  type LogFileRef,
  type LogSubscribeRequest,
  type LogWatchEvent,
} from '@shared/logwatch/types'
import { chartKey, type MarketUpdate } from '@shared/markets'
import type { MetricSample, MetricSourceId, MetricsStats } from '@shared/metrics'
import type { Note, NotesFile } from '@shared/notes'
import type { NowPlaying, NowPlayingControlResult } from '@shared/now-playing'
import type { OrbitUpdate } from '@shared/orbits'
import type { PluginCatalog, PluginInstalled } from '@shared/plugins'
import type { QuakeAlert, QuakeState } from '@shared/quakes'
import type { LayoutTree } from '@shared/schemas/layout'
import type { Settings } from '@shared/settings'
import type { SnippetAdded, SnippetDraft, SnippetView } from '@shared/snippets'
import type {
  SteamArt,
  SteamBoard,
  SteamDiagnostics,
  SteamLaunchResult,
  SteamPickResult,
  SteamRootProblem,
} from '@shared/steam/types'
import type { NewTask, Task, TaskList, TaskPatch, TaskReminder, TasksFile } from '@shared/tasks'
import type { TranslateBoard } from '@shared/translate/board'
import type { UpdateStatus } from '@shared/updates'
import type { AwakeState } from '@shared/utility'
import type { OfficeInfo } from '@shared/weather'
import type { WeatherUpdate } from '@shared/weather-report'
import type { WebState } from '@shared/web'
import { contextBridge, ipcRenderer } from 'electron'
import { runFollowing } from './run-follow.js'

/**
 * The only bridge between the sandboxed renderer and the main process.
 *
 * Rules for this file:
 *  - never expose `ipcRenderer` itself, only narrow typed functions
 *  - never expose a function that takes a channel name from the caller
 *  - keep it free of Node API usage so it keeps working under `sandbox: true`
 *
 * A MessagePort cannot cross `contextBridge`, so this file holds the ports and
 * relays them: main transfers a port here, and the renderer only ever sees the
 * callbacks. See docs/architecture.md section 4.3.
 */

/*
 * One session can have several attaches at once - a pane remounting while its
 * last mount lets go, a test reading the screen - so every table here holds a
 * list per session, in order. Main answers attaches in the order they are
 * asked, so the first port to arrive is the first waiter's. Kept as one entry
 * per session, a second attach once took the first one's place: the first
 * waited for its port for ever, or, once the second let go, every key typed in
 * the pane still attached went nowhere.
 */

/** Ports handed to us by main, keyed by session id, awaiting an attach. */
const ports = new Map<string, MessagePort[]>()
/** Attaches whose port has not arrived yet, with the resolvers waiting for it. */
const pending = new Map<string, ((port: MessagePort) => void)[]>()

function pushTo<T>(table: Map<string, T[]>, id: string, item: T): void {
  const list = table.get(id)
  if (list) list.push(item)
  else table.set(id, [item])
}

function shiftFrom<T>(table: Map<string, T[]>, id: string): T | undefined {
  const list = table.get(id)
  const item = list?.shift()
  if (list?.length === 0) table.delete(id)
  return item
}

function removeFrom<T>(table: Map<string, T[]>, id: string, item: T): void {
  const list = table.get(id)
  if (!list) return
  const at = list.indexOf(item)
  if (at !== -1) list.splice(at, 1)
  if (list.length === 0) table.delete(id)
}

ipcRenderer.on(CH.pty.port, (event, payload: { id: string }) => {
  const port = event.ports[0]
  if (!port) return

  const waiting = shiftFrom(pending, payload.id)
  if (waiting) waiting(port)
  else pushTo(ports, payload.id, port)
})

/** The port main transfers for this attach of `id`, and a way to stop waiting for it. */
function awaitPort(id: string): { port: Promise<MessagePort>; cancel(): void } {
  const existing = shiftFrom(ports, id)
  if (existing) return { port: Promise.resolve(existing), cancel: () => {} }
  let waiter: ((port: MessagePort) => void) | null = null
  const port = new Promise<MessagePort>((resolve) => {
    waiter = resolve
    pushTo(pending, id, resolve)
  })
  return {
    port,
    cancel: () => {
      if (waiter !== null) removeFrom(pending, id, waiter)
    },
  }
}

async function attach(id: string, handlers: PtyHandlers): Promise<() => void> {
  // Ask for the port first, then wait: main posts it during the invoke, so the
  // listener above may well receive it before this promise settles.
  const awaited = awaitPort(id)
  const ok = (await ipcRenderer.invoke(CH.pty.attach, id)) as boolean
  if (!ok) {
    // Main sends no port for a refused attach.
    awaited.cancel()
    throw new Error(`No such terminal session: ${id}`)
  }
  const portPromise = awaited.port

  const port = await portPromise
  let detached = false

  port.onmessage = (event: MessageEvent) => {
    if (detached) return
    const msg = event.data as PtyPortMessage
    switch (msg.t) {
      case 'data':
        handlers.onData(msg.chunk)
        break
      case 'exit':
        handlers.onExit(msg.code, msg.signal)
        break
      case 'cwd':
        handlers.onCwd(msg.cwd)
        break
      case 'commandEnd':
        handlers.onCommandEnd(msg.exitCode, msg.durationMs)
        break
      case 'integrationUnavailable':
        handlers.onIntegrationUnavailable()
        break
    }
  }
  port.start()
  pushTo(live, id, port)

  return () => {
    if (detached) return
    detached = true
    port.onmessage = null
    port.close()
    removeFrom(live, id, port)
  }
}

/**
 * Attached ports, so write/resize can reach the right session synchronously:
 * the newest, while any attach of the session is still held.
 */
const live = new Map<string, MessagePort[]>()

function post(id: string, request: PtyPortRequest): void {
  live.get(id)?.at(-1)?.postMessage(request)
}

/*
 * Metrics.
 *
 * Reference-counted here so that ten widgets reading `cpu.load` are one
 * subscription as far as main is concerned, and the source stops being polled
 * only when the last of them lets go. The last sample per source is cached so a
 * widget mounted after the first one renders immediately rather than waiting for
 * the next tick - main only replays on the *first* subscription.
 */
type SampleHandler = (sample: MetricSample) => void
const metricHandlers = new Map<MetricSourceId, Set<SampleHandler>>()
const lastSample = new Map<MetricSourceId, MetricSample>()

ipcRenderer.on(CH.metrics.sample, (_event, sample: MetricSample) => {
  lastSample.set(sample.id, sample)
  for (const handler of metricHandlers.get(sample.id) ?? []) handler(sample)
})

function subscribeMetric(id: MetricSourceId, handler: SampleHandler): () => void {
  let handlers = metricHandlers.get(id)
  if (!handlers) {
    handlers = new Set()
    metricHandlers.set(id, handlers)
    ipcRenderer.send(CH.metrics.subscribe, id)
  } else {
    const cached = lastSample.get(id)
    if (cached) queueMicrotask(() => handler(cached))
  }
  handlers.add(handler)

  let active = true
  return () => {
    if (!active) return
    active = false
    const set = metricHandlers.get(id)
    if (!set) return
    set.delete(handler)
    if (set.size === 0) {
      metricHandlers.delete(id)
      lastSample.delete(id)
      ipcRenderer.send(CH.metrics.unsubscribe, id)
    }
  }
}

/**
 * A reference-counted fan-out for a keyed main-process subscription: the first
 * handler for a key sends `subscribe`, the last one to leave sends
 * `unsubscribe`, and every event for the key reaches every handler. Used for
 * directory watches, weather locations, market symbols and feeds, which follow
 * the metrics rules.
 */
function keyedSubscriptions<T>(channels: {
  subscribe: string
  unsubscribe: string
  event: string
  keyOf: (payload: T) => string
}) {
  const handlers = new Map<string, Set<(payload: T) => void>>()
  const last = new Map<string, T>()

  ipcRenderer.on(channels.event, (_event, payload: T) => {
    const key = channels.keyOf(payload)
    last.set(key, payload)
    for (const handler of handlers.get(key) ?? []) handler(payload)
  })

  return (key: string, handler: (payload: T) => void): (() => void) => {
    let set = handlers.get(key)
    if (!set) {
      set = new Set()
      handlers.set(key, set)
      ipcRenderer.send(channels.subscribe, key)
    } else {
      const cached = last.get(key)
      if (cached !== undefined) queueMicrotask(() => handler(cached))
    }
    set.add(handler)

    let active = true
    return () => {
      if (!active) return
      active = false
      const current = handlers.get(key)
      if (!current) return
      current.delete(handler)
      if (current.size === 0) {
        handlers.delete(key)
        last.delete(key)
        ipcRenderer.send(channels.unsubscribe, key)
      }
    }
  }
}

const watchDir = keyedSubscriptions<string>({
  subscribe: CH.fs.watch,
  unsubscribe: CH.fs.unwatch,
  event: CH.fs.changed,
  keyOf: (dir) => dir,
})

const subscribeWeather = keyedSubscriptions<WeatherUpdate>({
  subscribe: CH.weather.subscribe,
  unsubscribe: CH.weather.unsubscribe,
  event: CH.weather.update,
  keyOf: (update) => update.key,
})

/** Registers a listener for a main -> renderer broadcast; returns its removal. */
function listen<T>(channel: string, handler: (payload: T) => void): () => void {
  const wrapped = (_event: unknown, payload: T) => handler(payload)
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

const subscribeMarket = keyedSubscriptions<MarketUpdate>({
  subscribe: CH.markets.subscribe,
  unsubscribe: CH.markets.unsubscribe,
  event: CH.markets.update,
  keyOf: (update) => update.key,
})

/** The one clipboard history, shared by every pane showing it. */
const subscribeClipboard = keyedSubscriptions<ClipBoard>({
  subscribe: CH.clipboard.subscribe,
  unsubscribe: CH.clipboard.unsubscribe,
  event: CH.clipboard.update,
  keyOf: () => 'board',
})

/** The one media session, shared by every pane showing it. */
const subscribeNowPlaying = keyedSubscriptions<NowPlaying>({
  subscribe: CH.nowPlaying.subscribe,
  unsubscribe: CH.nowPlaying.unsubscribe,
  event: CH.nowPlaying.update,
  keyOf: () => 'session',
})

/** The one Docker engine's list, shared by every pane showing it. */
const subscribeDocker = keyedSubscriptions<DockerBoard>({
  subscribe: CH.docker.subscribe,
  unsubscribe: CH.docker.unsubscribe,
  event: CH.docker.update,
  keyOf: () => 'board',
})

/** The one STEAM board, shared by every pane showing it (docs/steam.md §5.4). */
const subscribeSteam = keyedSubscriptions<SteamBoard>({
  subscribe: CH.steam.subscribe,
  unsubscribe: CH.steam.unsubscribe,
  event: CH.steam.update,
  keyOf: () => 'board',
})

/** GITHUB STATUS boards by key, each shared by every pane showing it. */
const subscribeGithub = keyedSubscriptions<GithubBoard>({
  subscribe: CH.github.subscribe,
  unsubscribe: CH.github.unsubscribe,
  event: CH.github.update,
  keyOf: (board) => board.key,
})

/** AWS STATUS boards by key, each shared by every pane showing it. */
const subscribeAws = keyedSubscriptions<AwsBoard>({
  subscribe: CH.aws.subscribe,
  unsubscribe: CH.aws.unsubscribe,
  event: CH.aws.update,
  keyOf: (board) => board.key,
})

/** The one TRANSLATE board: engine, models and fetch, shared by every pane showing it. */
const subscribeTranslate = keyedSubscriptions<TranslateBoard>({
  subscribe: CH.translate.subscribe,
  unsubscribe: CH.translate.unsubscribe,
  event: CH.translate.board,
  keyOf: () => 'board',
})

/** A pane's TRANSLATE run: a snapshot, then numbered patches (preload/run-follow.ts). */
const followRun = runFollowing(ipcRenderer, {
  follow: CH.translate.follow,
  unfollow: CH.translate.unfollow,
  event: CH.translate.runEvent,
})

/** The one agents board: every handler shares one subscription, as a keyed one would. */
const subscribeAgents = keyedSubscriptions<AgentBoard>({
  subscribe: CH.agents.subscribe,
  unsubscribe: CH.agents.unsubscribe,
  event: CH.agents.update,
  keyOf: () => 'board',
})

const subscribeOrbits = keyedSubscriptions<OrbitUpdate>({
  subscribe: CH.orbits.subscribe,
  unsubscribe: CH.orbits.unsubscribe,
  event: CH.orbits.update,
  keyOf: (update) => update.set,
})

const subscribeGit = keyedSubscriptions<GitState>({
  subscribe: CH.git.subscribe,
  unsubscribe: CH.git.unsubscribe,
  event: CH.git.update,
  keyOf: (state) => state.repoId,
})

/** DISK MAP: one board for every root; a root is followed while any of its panes is seen. */
const diskBoards = new Map<string, Set<(board: DiskMapBoard) => void>>()
let lastDiskBoard: DiskMapBoard | null = null
ipcRenderer.on(CH.diskmap.board, (_event, board: DiskMapBoard) => {
  lastDiskBoard = board
  for (const set of diskBoards.values()) for (const handler of set) handler(board)
})

function subscribeDiskMap(rootId: string, handler: (board: DiskMapBoard) => void): () => void {
  let set = diskBoards.get(rootId)
  if (!set) {
    set = new Set()
    diskBoards.set(rootId, set)
    ipcRenderer.send(CH.diskmap.subscribe, rootId)
  } else if (lastDiskBoard !== null) {
    const board = lastDiskBoard
    queueMicrotask(() => handler(board))
  }
  set.add(handler)
  let active = true
  return () => {
    if (!active) return
    active = false
    const current = diskBoards.get(rootId)
    if (!current) return
    current.delete(handler)
    if (current.size === 0) {
      diskBoards.delete(rootId)
      ipcRenderer.send(CH.diskmap.unsubscribe, rootId)
    }
  }
}

/** DISK MAP's holds: main hears the first pane of a root and the last, once per page. */
const diskHolds = new Map<string, number>()
function holdDiskRoot(rootId: string): () => void {
  const count = diskHolds.get(rootId) ?? 0
  diskHolds.set(rootId, count + 1)
  if (count === 0) ipcRenderer.send(CH.diskmap.hold, rootId)
  let held = true
  return () => {
    if (!held) return
    held = false
    const left = (diskHolds.get(rootId) ?? 1) - 1
    if (left > 0) {
      diskHolds.set(rootId, left)
      return
    }
    diskHolds.delete(rootId)
    ipcRenderer.send(CH.diskmap.release, rootId)
  }
}

/**
 * LOG WATCH: one subscription a file and encoding, as the page's feed for it (one a key) asks.
 * What arrives is added to what the page holds, so a second handler on the same key would miss
 * what came before it: the page shares its one feed between panes instead.
 */
const logHandlers = new Map<string, Set<(event: LogWatchEvent) => void>>()

ipcRenderer.on(CH.logwatch.event, (_event, payload: LogWatchEvent) => {
  for (const handler of logHandlers.get(payload.key) ?? []) handler(payload)
})

function subscribeLog(
  request: LogSubscribeRequest,
  handler: (event: LogWatchEvent) => void,
): () => void {
  const key = keyOf(request.id, request.encoding)
  let set = logHandlers.get(key)
  if (!set) {
    set = new Set()
    logHandlers.set(key, set)
    ipcRenderer.send(CH.logwatch.subscribe, request)
  }
  set.add(handler)
  let active = true
  return () => {
    if (!active) return
    active = false
    const current = logHandlers.get(key)
    if (!current) return
    current.delete(handler)
    if (current.size === 0) {
      logHandlers.delete(key)
      ipcRenderer.send(CH.logwatch.unsubscribe, request.id, request.encoding)
    }
  }
}

const subscribeFeed = keyedSubscriptions<FeedUpdate>({
  subscribe: CH.feeds.subscribe,
  unsubscribe: CH.feeds.unsubscribe,
  event: CH.feeds.update,
  keyOf: (update) => update.url,
})

/**
 * Streams followed as a snapshot and then deltas: the AI chat's conversations
 * and ELEC's deliberations. Reference-counted like the rest, but what arrives
 * is not a whole state each time, so a second pane joining the same stream asks
 * main for a snapshot of its own, which main sends only after bringing everyone
 * up to the same place.
 */
function snapshotSubscriptions<T>(channels: {
  subscribe: string
  unsubscribe: string
  snapshot: string
  event: string
  keyOf: (event: T) => string
}): (key: string, handler: (event: T) => void) => () => void {
  const handlers = new Map<string, Set<(event: T) => void>>()

  ipcRenderer.on(channels.event, (_event, payload: T) => {
    for (const handler of handlers.get(channels.keyOf(payload)) ?? []) handler(payload)
  })

  return (key, handler) => {
    let set = handlers.get(key)
    let active = true
    if (!set) {
      set = new Set()
      handlers.set(key, set)
      ipcRenderer.send(channels.subscribe, key)
    } else {
      void (ipcRenderer.invoke(channels.snapshot, key) as Promise<T | null>).then((event) => {
        if (active && event !== null) handler(event)
      })
    }
    set.add(handler)

    return () => {
      if (!active) return
      active = false
      const current = handlers.get(key)
      if (!current) return
      current.delete(handler)
      if (current.size === 0) {
        handlers.delete(key)
        ipcRenderer.send(channels.unsubscribe, key)
      }
    }
  }
}

const subscribeChat = snapshotSubscriptions<ChatEvent>({
  subscribe: CH.ai.subscribe,
  unsubscribe: CH.ai.unsubscribe,
  snapshot: CH.ai.snapshot,
  event: CH.ai.event,
  keyOf: (event) => event.chatId,
})

const subscribeSession = snapshotSubscriptions<ElecEvent>({
  subscribe: CH.elec.subscribe,
  unsubscribe: CH.elec.unsubscribe,
  snapshot: CH.elec.snapshot,
  event: CH.elec.event,
  keyOf: (event) => event.sessionId,
})

/**
 * The earthquake list: every change is broadcast, so observing is just listening
 * (after one read of the current state); subscribing also tells main, reference
 * counted, that a pane needs the list kept current.
 */
let quakeSubscribers = 0

function observeQuakes(handler: (state: QuakeState) => void): () => void {
  let live = true
  // A change broadcast before the read answers is newer than what the read returns.
  let updated = false
  const off = listen<QuakeState>(CH.quakes.update, (state) => {
    updated = true
    handler(state)
  })
  void (ipcRenderer.invoke(CH.quakes.state) as Promise<QuakeState>).then((state) => {
    if (live && !updated) handler(state)
  })
  return () => {
    live = false
    off()
  }
}

function subscribeQuakes(handler: (state: QuakeState) => void): () => void {
  const off = observeQuakes(handler)
  quakeSubscribers += 1
  if (quakeSubscribers === 1) ipcRenderer.send(CH.quakes.subscribe)
  let active = true
  return () => {
    if (!active) return
    active = false
    off()
    quakeSubscribers -= 1
    if (quakeSubscribers === 0) ipcRenderer.send(CH.quakes.unsubscribe)
  }
}

/**
 * A reference-counted subscription to one main-process stream: the first handler
 * subscribes, the last to leave unsubscribes, and every update reaches every handler.
 */
function sharedStream<T>(channels: { subscribe: string; unsubscribe: string; event: string }) {
  const handlers = new Set<(update: T) => void>()
  let off: (() => void) | null = null
  return (handler: (update: T) => void): (() => void) => {
    handlers.add(handler)
    if (handlers.size === 1) {
      off = listen<T>(channels.event, (update) => {
        for (const h of handlers) h(update)
      })
      ipcRenderer.send(channels.subscribe)
    }
    let active = true
    return () => {
      if (!active) return
      active = false
      handlers.delete(handler)
      if (handlers.size > 0) return
      off?.()
      off = null
      ipcRenderer.send(channels.unsubscribe)
    }
  }
}

const subscribeSpectrum = sharedStream<SpectrumUpdate>({
  subscribe: CH.audio.spectrumSubscribe,
  unsubscribe: CH.audio.spectrumUnsubscribe,
  event: CH.audio.spectrum,
})

const subscribeMixer = sharedStream<MixerUpdate>({
  subscribe: CH.audio.mixerSubscribe,
  unsubscribe: CH.audio.mixerUnsubscribe,
  event: CH.audio.mixer,
})

const api: ElecdexApi = {
  system: {
    platform: process.platform,
    info: () => ipcRenderer.invoke(CH.system.info) as Promise<AppInfo>,
    machine: () => ipcRenderer.invoke(CH.system.machine) as Promise<MachineFacts>,
    displays: () => ipcRenderer.invoke(CH.system.displays) as Promise<DisplayList>,
    openExternal: (url) => ipcRenderer.invoke(CH.system.openExternal, url) as Promise<void>,
    toggleDevTools: () => ipcRenderer.send(CH.system.toggleDevTools),
    setFullscreen: (on) => ipcRenderer.send(CH.system.setFullscreen, on),
    toggleFullscreen: () => ipcRenderer.send(CH.system.toggleFullscreen),
    quit: () => ipcRenderer.send(CH.system.quit),
    closeWindow: () => ipcRenderer.send(CH.system.closeWindow),
    minimize: () => ipcRenderer.send(CH.system.minimize),
    windowState: () => ipcRenderer.invoke(CH.system.windowState) as Promise<WindowState>,
    onWindowState: (handler) => listen<WindowState>(CH.system.windowStateChanged, handler),
    setTitleBarColors: (colors) => ipcRenderer.send(CH.system.setTitleBarColors, colors),
    unreadableFiles: () => ipcRenderer.invoke(CH.system.unreadableFiles) as Promise<string[]>,
    onUnreadableFiles: (handler) => listen<string[]>(CH.system.unreadableFilesChanged, handler),
  },
  background: {
    state: () => ipcRenderer.invoke(CH.background.state) as Promise<BackgroundState>,
    onChange: (handler) => listen<BackgroundState>(CH.background.changed, handler),
    setLaunchAtLogin: (on) =>
      ipcRenderer.invoke(CH.background.setLaunchAtLogin, on) as Promise<BackgroundState>,
    onOpenSettings: (handler) => listen<void>(CH.background.openSettings, () => handler()),
    suspendShortcut: (on) => ipcRenderer.send(CH.background.suspendShortcut, on),
  },
  pty: {
    create: (opts?: PtyCreateOptions) =>
      ipcRenderer.invoke(CH.pty.create, opts ?? {}) as Promise<PtySessionSummary>,
    attach,
    write: (id, data) => post(id, { t: 'write', data }),
    resize: (id, cols, rows) => post(id, { t: 'resize', cols, rows }),
    clearScrollback: (id) => post(id, { t: 'clear' }),
    dispose: (id) => ipcRenderer.invoke(CH.pty.dispose, id) as Promise<void>,
    list: () => ipcRenderer.invoke(CH.pty.list) as Promise<PtySessionSummary[]>,
  },
  metrics: {
    subscribe: (id, handler) => subscribeMetric(id, handler as SampleHandler),
    stats: () => ipcRenderer.invoke(CH.metrics.stats) as Promise<MetricsStats>,
  },
  settings: {
    get: () => ipcRenderer.invoke(CH.settings.get) as Promise<Settings>,
    patch: (patch) => ipcRenderer.invoke(CH.settings.patch, patch) as Promise<Settings>,
    onChange: (handler) => listen<Settings>(CH.settings.changed, handler),
    openFile: () => ipcRenderer.invoke(CH.settings.openFile) as Promise<string | null>,
    startDirectory: () => ipcRenderer.invoke(CH.settings.startDirectory) as Promise<StartDirectory>,
    chooseStartDirectory: () =>
      ipcRenderer.invoke(CH.settings.chooseStartDirectory) as Promise<string | null>,
  },
  markets: {
    subscribe: (symbol, range, handler) => subscribeMarket(chartKey(symbol, range), handler),
    watching: () => ipcRenderer.invoke(CH.markets.watching) as Promise<string[]>,
    charts: () => ipcRenderer.invoke(CH.markets.charts) as Promise<string[]>,
  },
  feeds: {
    subscribe: (url, handler) => subscribeFeed(url, handler),
    watching: () => ipcRenderer.invoke(CH.feeds.watching) as Promise<string[]>,
    discover: (input) => ipcRenderer.invoke(CH.feeds.discover, input),
    image: (url) => ipcRenderer.invoke(CH.feeds.image, url),
    markRead: (feed, key, read) => ipcRenderer.invoke(CH.feeds.markRead, feed, key, read),
    markAllRead: (entries) => ipcRenderer.invoke(CH.feeds.markAllRead, entries),
    importOpml: () => ipcRenderer.invoke(CH.feeds.importOpml),
    exportOpml: (feeds) => ipcRenderer.invoke(CH.feeds.exportOpml, feeds),
  },
  clipboard: {
    subscribe: (handler) => subscribeClipboard('board', handler),
    restore: (id) => ipcRenderer.invoke(CH.clipboard.restore, id) as Promise<ClipRestoreResult>,
    remove: (id) => ipcRenderer.send(CH.clipboard.remove, id),
    clear: () => ipcRenderer.send(CH.clipboard.clear),
    pause: (paused) => ipcRenderer.send(CH.clipboard.pause, paused),
    watching: () => ipcRenderer.invoke(CH.clipboard.watching) as Promise<string[]>,
  },
  snippets: {
    list: () => ipcRenderer.invoke(CH.snippets.list) as Promise<SnippetView[]>,
    fromClip: (clipId) => ipcRenderer.invoke(CH.snippets.fromClip, clipId) as Promise<SnippetAdded>,
    create: (name, text) =>
      ipcRenderer.invoke(CH.snippets.create, name, text) as Promise<SnippetAdded>,
    read: (id) => ipcRenderer.invoke(CH.snippets.read, id) as Promise<SnippetDraft | null>,
    update: (id, change) => ipcRenderer.invoke(CH.snippets.update, id, change) as Promise<boolean>,
    move: (id, index) => ipcRenderer.invoke(CH.snippets.move, id, index) as Promise<boolean>,
    remove: (id) => ipcRenderer.invoke(CH.snippets.remove, id) as Promise<boolean>,
    copy: (id) => ipcRenderer.invoke(CH.snippets.copy, id) as Promise<'ok' | 'missing' | 'failed'>,
    onChange: (handler) => listen<SnippetView[]>(CH.snippets.changed, handler),
  },
  nowPlaying: {
    subscribe: (handler) => subscribeNowPlaying('session', handler),
    control: (action) =>
      ipcRenderer.invoke(CH.nowPlaying.control, action) as Promise<NowPlayingControlResult>,
    seek: (seconds) =>
      ipcRenderer.invoke(CH.nowPlaying.seek, seconds) as Promise<NowPlayingControlResult>,
    art: () => ipcRenderer.invoke(CH.nowPlaying.art) as Promise<string | null>,
    watching: () => ipcRenderer.invoke(CH.nowPlaying.watching) as Promise<string[]>,
  },
  docker: {
    subscribe: (handler) => subscribeDocker('board', handler),
    control: (id, action) =>
      ipcRenderer.invoke(CH.docker.control, id, action) as Promise<DockerControlResult>,
    watching: () => ipcRenderer.invoke(CH.docker.watching) as Promise<string[]>,
  },
  github: {
    subscribe: (key, handler) => subscribeGithub(key, handler),
    refresh: (key) => ipcRenderer.invoke(CH.github.refresh, key) as Promise<number>,
    detail: (key, repo) =>
      ipcRenderer.invoke(CH.github.detail, key, repo) as Promise<RepoDetail | 'waiting' | null>,
    open: (key, id) => ipcRenderer.invoke(CH.github.open, key, id) as Promise<boolean>,
    watching: () => ipcRenderer.invoke(CH.github.watching) as Promise<string[]>,
  },
  aws: {
    subscribe: (key, handler) => subscribeAws(key, handler),
    refresh: (key) => ipcRenderer.invoke(CH.aws.refresh, key) as Promise<number>,
    drill: (key, service) =>
      ipcRenderer.invoke(CH.aws.drill, key, service) as Promise<DrillRow[] | null>,
    item: (key, service, id, region) =>
      ipcRenderer.invoke(CH.aws.item, key, service, id, region) as Promise<
        DrillItem | 'unread' | null
      >,
    history: (key, service, id, region) =>
      ipcRenderer.invoke(CH.aws.history, key, service, id, region) as Promise<
        HistoryEvent[] | null
      >,
    open: (key, id) => ipcRenderer.invoke(CH.aws.open, key, id) as Promise<boolean>,
    costExplorer: (key, answer) =>
      ipcRenderer.invoke(CH.aws.costExplorer, key, answer) as Promise<boolean>,
    quota: (key, quota) => ipcRenderer.invoke(CH.aws.quota, key, quota) as Promise<boolean>,
    keep: (key, id, on) => ipcRenderer.invoke(CH.aws.keep, key, id, on) as Promise<boolean>,
    sweep: (key, what) => ipcRenderer.invoke(CH.aws.sweep, key, what) as Promise<number>,
    metricData: (key, answer) =>
      ipcRenderer.invoke(CH.aws.metricData, key, answer) as Promise<boolean>,
    profiles: () => ipcRenderer.invoke(CH.aws.profiles) as Promise<string[]>,
    watching: () => ipcRenderer.invoke(CH.aws.watching) as Promise<string[]>,
  },
  cloud: {
    onAlert: (handler) => listen<CloudAlertView>(CH.cloud.alert, handler),
    open: (alertId) => ipcRenderer.invoke(CH.cloud.open, alertId) as Promise<boolean>,
    watching: () => ipcRenderer.invoke(CH.cloud.watching) as Promise<string[]>,
  },
  translate: {
    subscribe: (handler) => subscribeTranslate('board', handler),
    engineStart: () => ipcRenderer.invoke(CH.translate.engineStart),
    engineStop: () => ipcRenderer.invoke(CH.translate.engineStop),
    engineRestart: () => ipcRenderer.invoke(CH.translate.engineRestart),
    setSource: (kind) => ipcRenderer.invoke(CH.translate.setSource, kind),
    pickOwn: () => ipcRenderer.invoke(CH.translate.pickOwn),
    testExternal: (address) => ipcRenderer.invoke(CH.translate.testExternal, address),
    consent: (modelId) => ipcRenderer.invoke(CH.translate.consent, modelId),
    fetch: (modelId) => ipcRenderer.invoke(CH.translate.fetch, modelId),
    pause: () => ipcRenderer.invoke(CH.translate.pause),
    cancelFetch: () => ipcRenderer.invoke(CH.translate.cancelFetch),
    removeModel: (modelId) => ipcRenderer.invoke(CH.translate.removeModel, modelId),
    logs: () => ipcRenderer.invoke(CH.translate.logs),
    selfTest: () => ipcRenderer.invoke(CH.translate.selfTest),
    checkUpdates: () => ipcRenderer.invoke(CH.translate.checkUpdates),
    openLicence: (page) => ipcRenderer.invoke(CH.translate.openLicence, page),
    run: (request) => ipcRenderer.invoke(CH.translate.run, request),
    follow: (paneId, handler) => followRun(paneId, handler),
    stop: (paneId) => ipcRenderer.send(CH.translate.stop, paneId),
    clear: (paneId) => ipcRenderer.send(CH.translate.clear, paneId),
    cancelLive: (paneId) => ipcRenderer.send(CH.translate.cancelLive, paneId),
    editBlock: (paneId, index, text) =>
      ipcRenderer.invoke(CH.translate.editBlock, paneId, index, text),
    retryBlock: (paneId, index) => ipcRenderer.invoke(CH.translate.retryBlock, paneId, index),
    roundTrip: (paneId, lang) => ipcRenderer.invoke(CH.translate.roundTrip, paneId, lang),
    clipboardText: () => ipcRenderer.invoke(CH.translate.clipboardText),
    glossaries: () => ipcRenderer.invoke(CH.translate.glossaries),
    glossarySave: (glossary) => ipcRenderer.invoke(CH.translate.glossarySave, glossary),
    glossaryRemove: (id) => ipcRenderer.invoke(CH.translate.glossaryRemove, id),
    history: () => ipcRenderer.invoke(CH.translate.history),
    historyRemove: (id) => ipcRenderer.invoke(CH.translate.historyRemove, id),
    historyClear: () => ipcRenderer.invoke(CH.translate.historyClear),
    historyOpen: (paneId, id) => ipcRenderer.invoke(CH.translate.historyOpen, paneId, id),
    watching: () => ipcRenderer.invoke(CH.translate.watching),
  },
  elec16: {
    board: (seed) => ipcRenderer.invoke(CH.elec16.board, seed) as Promise<Elec16Board>,
    create: (seed) => ipcRenderer.invoke(CH.elec16.create, seed) as Promise<Elec16Unit>,
    update: (unit, change) =>
      ipcRenderer.invoke(CH.elec16.update, unit, change) as Promise<Elec16Unit | null>,
    remove: (unit) => ipcRenderer.invoke(CH.elec16.remove, unit) as Promise<boolean>,
    readFile: (unit, name) =>
      ipcRenderer.invoke(CH.elec16.readFile, unit, name) as Promise<Uint8Array | null>,
    writeFile: (unit, name, bytes) =>
      ipcRenderer.invoke(CH.elec16.writeFile, unit, name, bytes) as Promise<number>,
    claim: (unit, pane) => ipcRenderer.invoke(CH.elec16.claim, unit, pane) as Promise<Elec16Claim>,
    moveHere: (unit, pane) =>
      ipcRenderer.invoke(CH.elec16.moveHere, unit, pane) as Promise<Elec16Claim>,
    release: (unit, pane, snapshot) =>
      ipcRenderer.invoke(CH.elec16.release, unit, pane, snapshot) as Promise<boolean>,
    save: (unit, pane, snapshot) =>
      ipcRenderer.invoke(CH.elec16.save, unit, pane, snapshot) as Promise<boolean>,
    card: (unit, pane, request) =>
      ipcRenderer.invoke(CH.elec16.card, unit, pane, request) as Promise<CardAnswer>,
    link: (unit, pane, request) =>
      ipcRenderer.invoke(CH.elec16.link, unit, pane, request) as Promise<LinkAnswer>,
    linkDrop: (unit, pane, serial) => ipcRenderer.send(CH.elec16.linkDrop, unit, pane, serial),
    files: (unit) => ipcRenderer.invoke(CH.elec16.files, unit) as Promise<Elec16FileInfo[]>,
    soft: () => ipcRenderer.invoke(CH.elec16.soft) as Promise<Elec16FileInfo[]>,
    import: (unit) =>
      ipcRenderer.invoke(CH.elec16.import, unit) as Promise<Elec16ImportResult | null>,
    export: (unit, name) => ipcRenderer.invoke(CH.elec16.export, unit, name) as Promise<boolean>,
    savePng: (png, model) =>
      ipcRenderer.invoke(CH.elec16.savePng, png, model) as Promise<Elec16PngSave>,
    onChange: (handler) => listen<Elec16Board>(CH.elec16.changed, handler),
    onFilesChange: (handler) => listen<string>(CH.elec16.filesChanged, handler),
    onGiveBack: (handler) => listen<string>(CH.elec16.giveBack, handler),
    games: () => ipcRenderer.invoke(CH.elec16.games) as Promise<Elec16Game[]>,
    importGame: () => ipcRenderer.invoke(CH.elec16.gamesImport) as Promise<Elec16GameImport | null>,
    removeGame: (id) => ipcRenderer.invoke(CH.elec16.gamesRemove, id) as Promise<boolean>,
    insertGame: (unit, pane, id) =>
      ipcRenderer.invoke(CH.elec16.gamesInsert, unit, pane, id) as Promise<Elec16Unit | null>,
    onGamesChange: (handler) => listen<null>(CH.elec16.gamesChanged, () => handler()),
    gameImage: (unit, pane) =>
      ipcRenderer.invoke(CH.elec16.gamesImage, unit, pane) as Promise<{
        image: Uint8Array
        digest: Uint8Array
      } | null>,
    devOpen: (pane) => ipcRenderer.invoke(CH.elec16.devOpen, pane) as Promise<Elec16DevOpen | null>,
    devNew: (pane) => ipcRenderer.invoke(CH.elec16.devNew, pane) as Promise<Elec16DevOpen | null>,
    devState: (pane) => ipcRenderer.invoke(CH.elec16.devState, pane) as Promise<Elec16DevState>,
    devRead: (pane, gen) =>
      ipcRenderer.invoke(CH.elec16.devRead, pane, gen) as Promise<Elec16DevFiles>,
    devWrite: (pane, gen, assets, compiled) =>
      ipcRenderer.invoke(CH.elec16.devWrite, pane, gen, assets, compiled) as Promise<boolean>,
    devInstall: (pane, gen, image) =>
      ipcRenderer.invoke(CH.elec16.devInstall, pane, gen, image) as Promise<Elec16GameImport>,
    devClose: (pane) => ipcRenderer.invoke(CH.elec16.devClose, pane) as Promise<void>,
    devWatch: (pane, on) => ipcRenderer.send(CH.elec16.devWatch, pane, on),
    onDevChange: (handler) => listen<string>(CH.elec16.devChanged, handler),
    devWatching: () => ipcRenderer.invoke(CH.elec16.devWatching) as Promise<string[]>,
    write: (pane, request) =>
      ipcRenderer.invoke(CH.elec16.write, pane, request) as Promise<Elec16WriteResult>,
    writeFix: (pane, fix) =>
      ipcRenderer.invoke(CH.elec16.writeFix, pane, fix) as Promise<Elec16WriteResult>,
    writeStop: (pane) => ipcRenderer.send(CH.elec16.writeStop, pane),
    onWriteText: (handler) => listen<Elec16WritePiece>(CH.elec16.writeText, handler),
    writing: () => ipcRenderer.invoke(CH.elec16.writing) as Promise<string[]>,
  },
  chip8: {
    list: () => ipcRenderer.invoke(CH.chip8.list) as Promise<Chip8Program[]>,
    rom: (id) => ipcRenderer.invoke(CH.chip8.rom, id) as Promise<Uint8Array | null>,
    tune: (id, tuning) => ipcRenderer.invoke(CH.chip8.tune, id, tuning) as Promise<boolean>,
    favourite: (id, on) => ipcRenderer.invoke(CH.chip8.favourite, id, on) as Promise<boolean>,
    import: () => ipcRenderer.invoke(CH.chip8.import) as Promise<Chip8ImportResult | null>,
    update: (id, change) => ipcRenderer.invoke(CH.chip8.update, id, change) as Promise<boolean>,
    remove: (id) => ipcRenderer.invoke(CH.chip8.remove, id) as Promise<boolean>,
    slots: (id) => ipcRenderer.invoke(CH.chip8.slots, id) as Promise<Chip8SlotInfo[]>,
    save: (id, slot, snapshot) =>
      ipcRenderer.invoke(CH.chip8.save, id, slot, snapshot) as Promise<Chip8SlotInfo | null>,
    load: (id, slot) => ipcRenderer.invoke(CH.chip8.load, id, slot) as Promise<Uint8Array | null>,
    onChange: (handler) => listen<Chip8Program[]>(CH.chip8.changed, handler),
  },
  utility: {
    awake: {
      state: () => ipcRenderer.invoke(CH.utility.awakeState) as Promise<AwakeState>,
      set: (request) => ipcRenderer.invoke(CH.utility.awakeSet, request) as Promise<AwakeState>,
      extend: () => ipcRenderer.invoke(CH.utility.awakeExtend) as Promise<AwakeState>,
      onChange: (handler) => listen<AwakeState>(CH.utility.awakeChanged, handler),
    },
    seal: (secret) => ipcRenderer.invoke(CH.utility.seal, secret) as Promise<string | null>,
    unseal: (sealed) => ipcRenderer.invoke(CH.utility.unseal, sealed) as Promise<string | null>,
    copy: (what) => ipcRenderer.invoke(CH.utility.copy, what) as Promise<boolean>,
  },
  diskmap: {
    roots: () => ipcRenderer.invoke(CH.diskmap.roots) as Promise<DiskRoot[]>,
    pickFolder: () =>
      ipcRenderer.invoke(CH.diskmap.pickFolder) as Promise<DiskRoot | { problem: string } | null>,
    hold: (rootId) => holdDiskRoot(rootId),
    subscribe: (rootId, handler) => subscribeDiskMap(rootId, handler),
    scan: (rootId, at) => ipcRenderer.invoke(CH.diskmap.scan, rootId, at) as Promise<ScanStart>,
    pause: (rootId) => ipcRenderer.send(CH.diskmap.pause, rootId),
    resume: (rootId) => ipcRenderer.send(CH.diskmap.resume, rootId),
    stop: (rootId) => ipcRenderer.send(CH.diskmap.stop, rootId),
    view: (rootId, at, depth) =>
      ipcRenderer.invoke(CH.diskmap.view, rootId, at, depth) as Promise<
        DiskView | 'not-found' | null
      >,
    reveal: (rootId, at) => ipcRenderer.invoke(CH.diskmap.reveal, rootId, at) as Promise<boolean>,
    copyPath: (rootId, at) =>
      ipcRenderer.invoke(CH.diskmap.copyPath, rootId, at) as Promise<boolean>,
    forget: (rootId) => ipcRenderer.invoke(CH.diskmap.forget, rootId) as Promise<boolean>,
    watching: () => ipcRenderer.invoke(CH.diskmap.watching) as Promise<string[]>,
  },
  logwatch: {
    subscribe: (request, handler) => subscribeLog(request, handler),
    pick: (newest) =>
      ipcRenderer.invoke(CH.logwatch.pick, newest) as Promise<
        { file: LogFileRef } | { problem: string } | null
      >,
    describe: (id) => ipcRenderer.invoke(CH.logwatch.describe, id) as Promise<LogFileRef | null>,
    recent: () => ipcRenderer.invoke(CH.logwatch.recent) as Promise<LogFileRef[]>,
    setFormat: (id, format) =>
      ipcRenderer.invoke(CH.logwatch.setFormat, id, format) as Promise<boolean>,
    preview: (request) =>
      ipcRenderer.invoke(CH.logwatch.preview, request) as Promise<LogExplainPreview | null>,
    explain: (request) =>
      ipcRenderer.invoke(CH.logwatch.explain, request) as Promise<
        { token: string } | { problem: string }
      >,
    cancelExplain: (token) => ipcRenderer.send(CH.logwatch.cancelExplain, token),
    onExplained: (handler) => listen<LogExplainEvent>(CH.logwatch.explained, handler),
    watching: () => ipcRenderer.invoke(CH.logwatch.watching) as Promise<string[]>,
  },
  agents: {
    subscribe: (handler) => subscribeAgents('board', handler),
    diff: (request) => ipcRenderer.invoke(CH.agents.diff, request) as Promise<GitDiff | null>,
    watching: () => ipcRenderer.invoke(CH.agents.watching) as Promise<string[]>,
  },
  orbits: {
    subscribe: (set, handler) => subscribeOrbits(set, handler),
    watching: () => ipcRenderer.invoke(CH.orbits.watching) as Promise<string[]>,
  },
  git: {
    subscribe: (repoId, handler) => subscribeGit(repoId, handler),
    pick: () =>
      ipcRenderer.invoke(CH.git.pick) as Promise<{ repo: GitRepoRef } | { problem: string } | null>,
    recent: () => ipcRenderer.invoke(CH.git.recent) as Promise<GitRepoRef[]>,
    diff: (request) => ipcRenderer.invoke(CH.git.diff, request) as Promise<GitDiff | null>,
    commit: (repoId, oid) =>
      ipcRenderer.invoke(CH.git.commit, repoId, oid) as Promise<GitFile[] | null>,
    log: (request) => ipcRenderer.invoke(CH.git.log, request) as Promise<GitLog | null>,
    open: (repoId, path, line) =>
      ipcRenderer.invoke(CH.git.open, repoId, path, line) as Promise<
        { ok: true } | { ok: false; message: string }
      >,
    reveal: (repoId, path) => ipcRenderer.invoke(CH.git.reveal, repoId, path) as Promise<boolean>,
    sync: (repoId, action) =>
      ipcRenderer.invoke(CH.git.sync, repoId, action) as Promise<GitSyncResult | null>,
    watching: () => ipcRenderer.invoke(CH.git.watching) as Promise<string[]>,
  },
  ai: {
    providers: () => ipcRenderer.invoke(CH.ai.providers) as Promise<AiProviderStatus[]>,
    onProviders: (handler) => listen<AiProviderStatus[]>(CH.ai.providersChanged, handler),
    setKey: (providerId, key) =>
      ipcRenderer.invoke(CH.ai.setKey, providerId, key) as Promise<AiKeyStorage>,
    removeKey: (providerId) => ipcRenderer.invoke(CH.ai.removeKey, providerId) as Promise<void>,
    models: (providerId) => ipcRenderer.invoke(CH.ai.models, providerId) as Promise<AiModelsResult>,
    chats: () => ipcRenderer.invoke(CH.ai.chats) as Promise<ChatSummary[]>,
    onChats: (handler) => listen<ChatSummary[]>(CH.ai.chatsChanged, handler),
    create: () => ipcRenderer.invoke(CH.ai.create) as Promise<string | null>,
    remove: (chatId) => ipcRenderer.invoke(CH.ai.remove, chatId) as Promise<boolean>,
    export: (chatId) => ipcRenderer.invoke(CH.ai.export, chatId) as Promise<string | null>,
    subscribe: subscribeChat,
    send: (chatId, request) =>
      ipcRenderer.invoke(CH.ai.send, chatId, request) as Promise<ChatSendResult>,
    stop: (chatId) => ipcRenderer.send(CH.ai.stop, chatId),
    active: () => ipcRenderer.invoke(CH.ai.active) as Promise<string[]>,
    attach: (draftId, upload) =>
      ipcRenderer.invoke(CH.ai.attach, draftId, upload) as Promise<AttachResult>,
    pending: (draftId) => ipcRenderer.invoke(CH.ai.pending, draftId) as Promise<AttachmentView[]>,
    detach: (draftId, attachmentId) =>
      ipcRenderer.invoke(CH.ai.detach, draftId, attachmentId) as Promise<AttachmentView[]>,
    discard: (draftId) => ipcRenderer.invoke(CH.ai.discard, draftId) as Promise<void>,
    thumbs: (chatId) => ipcRenderer.invoke(CH.ai.thumbs, chatId) as Promise<Record<string, string>>,
    askSky: (request) => ipcRenderer.invoke(CH.ai.askSky, request) as Promise<AiAskResult>,
  },
  elec: {
    sessions: () => ipcRenderer.invoke(CH.elec.sessions) as Promise<SessionSummary[]>,
    onSessions: (handler) => listen<SessionSummary[]>(CH.elec.sessionsChanged, handler),
    submit: (motion) => ipcRenderer.invoke(CH.elec.submit, motion) as Promise<ElecSubmitResult>,
    remove: (sessionId) => ipcRenderer.invoke(CH.elec.remove, sessionId) as Promise<boolean>,
    export: (sessionId) => ipcRenderer.invoke(CH.elec.export, sessionId) as Promise<string | null>,
    subscribe: subscribeSession,
    stop: (sessionId) => ipcRenderer.send(CH.elec.stop, sessionId),
    active: () => ipcRenderer.invoke(CH.elec.active) as Promise<string[]>,
  },
  audio: {
    spectrum: subscribeSpectrum,
    restoreMonitor: () => ipcRenderer.send(CH.audio.restoreMonitor),
    mixer: subscribeMixer,
    mixerCommand: (command) => ipcRenderer.send(CH.audio.mixerCommand, command),
  },
  plugins: {
    catalog: () => ipcRenderer.invoke(CH.plugins.catalog) as Promise<PluginCatalog>,
    onChange: (handler) => listen<PluginCatalog>(CH.plugins.changed, handler),
    openFolder: () => ipcRenderer.invoke(CH.plugins.openFolder) as Promise<void>,
    install: () => ipcRenderer.invoke(CH.plugins.install) as Promise<PluginInstalled>,
    fetch: (id, url, headers) => ipcRenderer.invoke(CH.plugins.fetch, id, url, headers),
    storageLoad: (id) =>
      ipcRenderer.invoke(CH.plugins.storageLoad, id) as Promise<Record<string, unknown>>,
    storageSet: (id, key, value, remove) =>
      ipcRenderer.invoke(CH.plugins.storageSet, id, key, value, remove) as Promise<boolean>,
    signIn: (id, host) => ipcRenderer.invoke(CH.plugins.signIn, id, host) as Promise<void>,
    signOut: (id) => ipcRenderer.invoke(CH.plugins.signOut, id) as Promise<void>,
    closeSignIn: (id) => ipcRenderer.send(CH.plugins.closeSignIn, id),
    onSession: (handler) => listen<string>(CH.plugins.session, handler),
    notify: (id, message) => ipcRenderer.send(CH.plugins.notify, id, message),
    forget: (id) => ipcRenderer.invoke(CH.plugins.forget, id) as Promise<void>,
  },
  quakes: {
    subscribe: subscribeQuakes,
    observe: observeQuakes,
    onAlert: (handler) => listen<QuakeAlert>(CH.quakes.alert, handler),
  },
  notes: {
    list: () => ipcRenderer.invoke(CH.notes.list) as Promise<NotesFile>,
    create: () => ipcRenderer.invoke(CH.notes.create) as Promise<Note | null>,
    save: (id, body) => ipcRenderer.invoke(CH.notes.save, id, body) as Promise<Note | null>,
    remove: (id) => ipcRenderer.invoke(CH.notes.remove, id) as Promise<boolean>,
    export: (id) => ipcRenderer.invoke(CH.notes.export, id) as Promise<string | null>,
    onChange: (handler) => listen<NotesFile>(CH.notes.changed, handler),
  },
  tasks: {
    list: () => ipcRenderer.invoke(CH.tasks.list) as Promise<TasksFile>,
    add: (task: NewTask) => ipcRenderer.invoke(CH.tasks.add, task) as Promise<Task | null>,
    update: (id: string, patch: TaskPatch) =>
      ipcRenderer.invoke(CH.tasks.update, id, patch) as Promise<Task | null>,
    remove: (id) => ipcRenderer.invoke(CH.tasks.remove, id) as Promise<boolean>,
    clearCompleted: (listId) =>
      ipcRenderer.invoke(CH.tasks.clearCompleted, listId) as Promise<number>,
    addList: (name) => ipcRenderer.invoke(CH.tasks.addList, name) as Promise<TaskList | null>,
    renameList: (id, name) => ipcRenderer.invoke(CH.tasks.renameList, id, name) as Promise<boolean>,
    removeList: (id) => ipcRenderer.invoke(CH.tasks.removeList, id) as Promise<boolean>,
    onChange: (handler) => listen<TasksFile>(CH.tasks.changed, handler),
    onRemind: (handler) => listen<TaskReminder>(CH.tasks.remind, handler),
  },
  alarms: {
    list: () => ipcRenderer.invoke(CH.alarms.list) as Promise<AlarmsFile>,
    add: (alarm: NewAlarm) => ipcRenderer.invoke(CH.alarms.add, alarm) as Promise<Alarm | null>,
    update: (id: string, patch: AlarmPatch) =>
      ipcRenderer.invoke(CH.alarms.update, id, patch) as Promise<Alarm | null>,
    remove: (id) => ipcRenderer.invoke(CH.alarms.remove, id) as Promise<boolean>,
    onChange: (handler) => listen<AlarmsFile>(CH.alarms.changed, handler),
    onRing: (handler) => listen<AlarmRing>(CH.alarms.ring, handler),
  },
  updates: {
    status: () => ipcRenderer.invoke(CH.updates.status) as Promise<UpdateStatus>,
    check: () => ipcRenderer.invoke(CH.updates.check) as Promise<UpdateStatus>,
    onChange: (handler) => listen<UpdateStatus>(CH.updates.changed, handler),
  },
  web: {
    open: (paneId, claim, widget, url) =>
      ipcRenderer.invoke(CH.web.open, paneId, claim, widget, url) as Promise<WebState | null>,
    show: (paneId, claim, rect) => ipcRenderer.send(CH.web.show, paneId, claim, rect),
    hide: (paneId, claim, snapshot) =>
      ipcRenderer.invoke(CH.web.hide, paneId, claim, snapshot) as Promise<string | null>,
    command: (paneId, command) => ipcRenderer.send(CH.web.command, paneId, command),
    close: (paneId, claim) => ipcRenderer.send(CH.web.close, paneId, claim),
    list: () => ipcRenderer.invoke(CH.web.list) as Promise<string[]>,
    setAppearance: (appearance) => ipcRenderer.send(CH.web.appearance, appearance),
    focus: (paneId) => ipcRenderer.send(CH.web.focus, paneId),
    focusWorkspace: () => ipcRenderer.send(CH.web.focusWorkspace),
    leaveToPage: (actions) => ipcRenderer.send(CH.web.leaveToPage, actions),
    clearData: () => ipcRenderer.invoke(CH.web.clearData) as Promise<void>,
    onState: (paneId, handler) =>
      listen<WebState>(CH.web.state, (state) => {
        if (state.paneId === paneId) handler(state)
      }),
    onSnapshot: (paneId, handler) =>
      listen<{ paneId: string; image: string }>(CH.web.snapshot, (payload) => {
        if (payload.paneId === paneId) handler(payload.image)
      }),
    onShortcut: (handler) => listen<string>(CH.web.shortcut, handler),
    onFocused: (handler) => listen<string>(CH.web.focused, handler),
  },
  launcher: {
    list: () => ipcRenderer.invoke(CH.launcher.list) as Promise<LauncherEntry[]>,
    icon: (id) => ipcRenderer.invoke(CH.launcher.icon, id) as Promise<string | null>,
    launch: (id) => ipcRenderer.invoke(CH.launcher.launch, id) as Promise<LaunchResult>,
    onChange: (handler) => listen<void>(CH.launcher.changed, () => handler()),
  },
  steam: {
    subscribe: (handler) => subscribeSteam('board', handler),
    art: (id, look) => ipcRenderer.invoke(CH.steam.art, id, look) as Promise<SteamArt | null>,
    launch: (id) => ipcRenderer.invoke(CH.steam.launch, id) as Promise<SteamLaunchResult>,
    diagnostics: (full: boolean) =>
      ipcRenderer.invoke(CH.steam.diagnostics, full) as Promise<SteamDiagnostics | null>,
    watching: () => ipcRenderer.invoke(CH.steam.watching) as Promise<string[]>,
    pickRoot: () => ipcRenderer.invoke(CH.steam.pickRoot) as Promise<SteamPickResult>,
    clearRoot: () => ipcRenderer.invoke(CH.steam.clearRoot) as Promise<SteamRootProblem | null>,
    lookAgain: () => ipcRenderer.invoke(CH.steam.lookAgain) as Promise<void>,
  },
  themes: {
    list: () => ipcRenderer.invoke(CH.themes.list) as Promise<ThemeCatalog>,
    reveal: () => ipcRenderer.invoke(CH.themes.reveal) as Promise<void>,
    onChange: (handler) => listen<ThemeCatalog>(CH.themes.changed, handler),
  },
  fs: {
    readDir: (path) => ipcRenderer.invoke(CH.fs.readDir, path) as Promise<DirResult>,
    drives: () => ipcRenderer.invoke(CH.fs.drives) as Promise<DriveInfo[]>,
    // Main reports the directory normalised; a "changed" event for it is only
    // matched if the watch was keyed the same way, so callers pass listing paths.
    watch: (path, handler) => watchDir(path, () => handler()),
  },
  weather: {
    subscribe: (office, handler) => subscribeWeather(office, handler),
    offices: () => ipcRenderer.invoke(CH.weather.offices) as Promise<OfficeInfo[]>,
    watching: () => ipcRenderer.invoke(CH.weather.watching) as Promise<string[]>,
  },
  layout: {
    load: () => ipcRenderer.invoke(CH.layout.load) as Promise<LayoutTree>,
    save: (tree) => ipcRenderer.invoke(CH.layout.save, tree) as Promise<LayoutTree>,
    reset: () => ipcRenderer.invoke(CH.layout.reset) as Promise<LayoutTree>,
    reveal: () => ipcRenderer.invoke(CH.layout.revealFile) as Promise<void>,
    saved: {
      list: () => ipcRenderer.invoke(CH.layout.savedList) as Promise<SavedLayoutSummary[]>,
      save: (name, tree) =>
        ipcRenderer.invoke(CH.layout.savedSave, name, tree) as Promise<SavedLayoutSummary[]>,
      apply: (id) => ipcRenderer.invoke(CH.layout.savedApply, id) as Promise<LayoutTree | null>,
      remove: (id) =>
        ipcRenderer.invoke(CH.layout.savedRemove, id) as Promise<SavedLayoutSummary[]>,
      rename: (id, name) =>
        ipcRenderer.invoke(CH.layout.savedRename, id, name) as Promise<SavedLayoutSummary[]>,
      move: (id, delta) =>
        ipcRenderer.invoke(CH.layout.savedMove, id, delta) as Promise<SavedLayoutSummary[]>,
      reveal: () => ipcRenderer.invoke(CH.layout.savedReveal) as Promise<void>,
      addPreset: (presetId) =>
        ipcRenderer.invoke(CH.layout.savedAddPreset, presetId) as Promise<{
          list: SavedLayoutSummary[]
          id: string | null
        }>,
      restorePreset: (id) =>
        ipcRenderer.invoke(CH.layout.savedRestorePreset, id) as Promise<SavedLayoutSummary[]>,
    },
  },
}

contextBridge.exposeInMainWorld('elecdex', api)
