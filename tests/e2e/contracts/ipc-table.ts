import { CARD_FILE_MAX, CARD_STATUS } from '../../../src/shared/elec16/card.js'
import { LINK_STATUS } from '../../../src/shared/elec16/link-services.js'

/**
 * The preload surface `window.elecdex` (src/shared/api.ts), for the IPC contract
 * (contracts/ipc.spec.ts; docs/e2e-design.md, section 3.2): every method that takes an argument
 * is called from the page with arguments main must refuse - wrong types, strings too long, ids
 * that are not ids, paths where an id belongs - and each row says how the refusal looks. A
 * method is here as a row, or in one of the lists below with why it is not called.
 * tests/unit/e2e-ipc-contract.test.ts holds this to api.ts, so a method added there and not here
 * fails before any e2e runs.
 *
 * Nothing here is valid-looking enough to act: no id is one main has, no path is inside a
 * repository it knows, no motion or question has words in it. Where the only way to call a
 * method is to let it act (start a shell, open main's own picker), it has a reason instead.
 */

/** A string of `n` characters, made in the page: too long for anything main keeps. */
export const big = (n: number) => ({ $str: n })

/** `n` zero bytes as a Uint8Array, made in the page. */
export const bytes = (n: number) => ({ $bytes: n })

/** `n` bytes that start as a PNG does (its signature), made in the page. */
export const png = (n: number) => ({ $png: n })

/** How main refuses. */
export type Refusal =
  /** The call throws or its promise rejects. */
  | { rejects: true }
  /** It resolves to exactly this. */
  | { resolves: unknown }
  /** It resolves to something with these fields. */
  | { matches: Record<string, unknown> }
  /** It resolves to what this reader (no arguments) answers right after: nothing changed. */
  | { same: string }
  /** It is a message with no answer, or a listener: it may return or throw, and must change nothing the probe sees. */
  | { ignored: true }

/** What must read the same before and after a row: a reader with no arguments, and a field of its answer. */
export interface Probe {
  call: string
  pick?: string
}

export interface IpcRow {
  /** The method's path on `window.elecdex`. */
  method: string
  /** Lists of arguments to call it with, each to be refused; `big` and `bytes` are made in the page. */
  bad: unknown[][]
  refused: Refusal
  /** Read before and after every call of the row; must not change. */
  probe?: Probe
  /** A subscription: a handler is passed after the arguments, and what it returns is called to let go. */
  subscribes?: true
}

/** A method not called, and why. */
export interface IpcReason {
  method: string
  reason: string
}

/** Paths and ids that are none of main's. */
// Paths to nothing: a refusal that slipped must still find no program to run.
const WIN_PATH = 'C:\\elecdex-e2e-nowhere\\cmd.exe'
const UP = '../../../../etc/passwd'
const NOT_UUID = 'not-a-uuid'
const UUID_NONE = '00000000-0000-4000-8000-000000000000'
const REPO_NONE = '0123456789abcdef'

/** Methods that take no argument: there is nothing for main to refuse. */
export const NO_ARGUMENT = [
  'system.info',
  'system.machine',
  'system.displays',
  'system.toggleDevTools',
  'system.toggleFullscreen',
  'system.quit',
  'system.closeWindow',
  'system.minimize',
  'system.windowState',
  'system.unreadableFiles',
  'background.state',
  'pty.list',
  'layout.load',
  'layout.reset',
  'layout.reveal',
  'layout.saved.list',
  'layout.saved.reveal',
  'metrics.stats',
  'fs.drives',
  'weather.offices',
  'weather.watching',
  'settings.get',
  'settings.openFile',
  'settings.startDirectory',
  'settings.chooseStartDirectory',
  'themes.list',
  'themes.reveal',
  'launcher.list',
  'markets.watching',
  'markets.charts',
  'feeds.watching',
  'feeds.importOpml',
  'clipboard.clear',
  'clipboard.watching',
  'snippets.list',
  'nowPlaying.art',
  'nowPlaying.watching',
  'docker.watching',
  'steam.watching',
  'steam.clearRoot',
  'steam.lookAgain',
  'github.watching',
  'aws.profiles',
  'aws.watching',
  'cloud.watching',
  'translate.engineStart',
  'translate.engineStop',
  'translate.engineRestart',
  'translate.pause',
  'translate.cancelFetch',
  'translate.logs',
  'translate.selfTest',
  'translate.checkUpdates',
  'translate.watching',
  'translate.glossaries',
  'translate.history',
  'translate.historyClear',
  'translate.clipboardText',
  'utility.awake.state',
  'utility.awake.extend',
  'chip8.list',
  'chip8.import',
  'elec16.soft',
  'elec16.games',
  'elec16.importGame',
  'elec16.devWatching',
  'elec16.writing',
  'git.pick',
  'git.recent',
  'git.watching',
  'logwatch.recent',
  'logwatch.watching',
  'diskmap.roots',
  'diskmap.watching',
  'orbits.watching',
  'agents.watching',
  'ai.providers',
  'ai.chats',
  'ai.create',
  'ai.active',
  'elec.sessions',
  'elec.active',
  'notes.list',
  'notes.create',
  'tasks.list',
  'alarms.list',
  'updates.status',
  'updates.check',
  'audio.restoreMonitor',
  'plugins.catalog',
  'plugins.openFolder',
  'plugins.install',
  'web.list',
  'web.focusWorkspace',
  'web.clearData',
]

/**
 * Methods whose one argument is the page's own handler: a listener on a channel main sends on,
 * or a board main keeps for every page alike. The page names nothing main could refuse.
 */
export const HANDLER_ONLY = [
  'system.onWindowState',
  'system.onUnreadableFiles',
  'background.onChange',
  'background.onOpenSettings',
  'settings.onChange',
  'themes.onChange',
  'launcher.onChange',
  'clipboard.subscribe',
  'snippets.onChange',
  'nowPlaying.subscribe',
  'docker.subscribe',
  'steam.subscribe',
  'cloud.onAlert',
  'translate.subscribe',
  'utility.awake.onChange',
  'chip8.onChange',
  'elec16.onChange',
  'elec16.onFilesChange',
  'elec16.onGiveBack',
  'elec16.onGamesChange',
  'elec16.onDevChange',
  'elec16.onWriteText',
  'logwatch.onExplained',
  'agents.subscribe',
  'ai.onProviders',
  'ai.onChats',
  'elec.onSessions',
  'quakes.subscribe',
  'quakes.observe',
  'quakes.onAlert',
  'notes.onChange',
  'tasks.onChange',
  'tasks.onRemind',
  'alarms.onChange',
  'alarms.onRing',
  'updates.onChange',
  'audio.spectrum',
  'audio.mixer',
  'plugins.onChange',
  'plugins.onSession',
  'web.onShortcut',
  'web.onFocused',
]

export const IPC_REASONS: IpcReason[] = [
  {
    method: 'pty.create',
    reason:
      'options main cannot use are dropped and a shell starts anyway (validateCreateOptions): there is no refusal to see, only a shell this contract would have to end',
  },
  {
    method: 'elec16.create',
    reason: 'a seed main cannot use is dropped and a unit is made from the defaults: no refusal',
  },
  {
    method: 'logwatch.pick',
    reason:
      "its one flag only chooses the picker's title; main opens its own picker whatever it is (logwatch.spec drives it)",
  },
  {
    method: 'steam.pickRoot',
    reason: 'takes nothing: main opens its own folder picker (steam.spec drives it)',
  },
  {
    method: 'diskmap.pickFolder',
    reason: 'takes nothing: main opens its own folder picker (diskmap.spec drives it)',
  },
  {
    method: 'translate.pickOwn',
    reason: 'takes nothing: main opens its own file picker (a test would wait on a dialog)',
  },
  {
    method: 'web.onState',
    reason: 'a listener filtered in the preload by pane id: nothing reaches main',
  },
  {
    method: 'web.onSnapshot',
    reason: 'a listener filtered in the preload by pane id: nothing reaches main',
  },
]

const NOT_OPEN = { ok: false, problem: 'no folder is open' }

export const IPC_ROWS: IpcRow[] = [
  /* ---- system and background ---- */
  {
    method: 'system.openExternal',
    // Main's shell.openExternal is replaced by the spec and must never be reached.
    bad: [
      [123],
      ['file:///C:/elecdex-e2e-nowhere/calc.exe'],
      ['javascript:alert(1)'],
      [big(100_000)],
    ],
    refused: { ignored: true },
  },
  {
    method: 'system.setFullscreen',
    bad: [['yes'], [1], [null]],
    refused: { ignored: true },
    probe: { call: 'system.windowState' },
  },
  {
    method: 'system.setTitleBarColors',
    bad: [['red'], [{ background: 123, symbols: '#zzzzzz' }], [{ background: big(10_000) }]],
    refused: { ignored: true },
  },
  {
    method: 'background.setLaunchAtLogin',
    bad: [['yes'], [1]],
    refused: { same: 'background.state' },
  },
  {
    method: 'background.suspendShortcut',
    bad: [['yes'], [{}]],
    refused: { ignored: true },
    probe: { call: 'background.state' },
  },

  /* ---- shells ---- */
  {
    method: 'pty.attach',
    bad: [
      [NOT_UUID, {}],
      [UUID_NONE, {}],
      [123, {}],
      [WIN_PATH, {}],
    ],
    refused: { rejects: true },
  },
  {
    method: 'pty.write',
    bad: [
      [NOT_UUID, 'echo pwned\r'],
      [UUID_NONE, big(2_000_000)],
      [123, 456],
    ],
    refused: { ignored: true },
    probe: { call: 'pty.list' },
  },
  {
    method: 'pty.resize',
    bad: [
      [UUID_NONE, -1, 'x'],
      [123, 1e9, 1e9],
    ],
    refused: { ignored: true },
    probe: { call: 'pty.list' },
  },
  {
    method: 'pty.clearScrollback',
    bad: [[UUID_NONE], [123]],
    refused: { ignored: true },
    probe: { call: 'pty.list' },
  },
  {
    method: 'pty.dispose',
    bad: [[UUID_NONE], [NOT_UUID], [123]],
    refused: { resolves: undefined },
    probe: { call: 'pty.list' },
  },

  /* ---- layouts ---- */
  {
    method: 'layout.save',
    bad: [['x'], [null], [{ version: 99 }], [{ version: 1, root: WIN_PATH }]],
    refused: { same: 'layout.load' },
  },
  {
    method: 'layout.saved.save',
    bad: [
      [123, { version: 1, root: { kind: 'pane', id: 'a', widget: 'clock' } }],
      ['kept', 'not a tree'],
      ['kept', { version: 1, root: 123 }],
    ],
    refused: { same: 'layout.saved.list' },
  },
  {
    method: 'layout.saved.apply',
    bad: [['nope'], [UP], [123]],
    refused: { resolves: null },
    probe: { call: 'layout.load' },
  },
  {
    method: 'layout.saved.remove',
    bad: [['nope'], [123]],
    refused: { same: 'layout.saved.list' },
  },
  {
    method: 'layout.saved.rename',
    bad: [
      ['nope', 'x'],
      [123, 456],
      ['nope', big(100_000)],
    ],
    refused: { same: 'layout.saved.list' },
  },
  {
    method: 'layout.saved.move',
    bad: [
      ['nope', 1],
      [123, 'x'],
    ],
    refused: { same: 'layout.saved.list' },
  },
  {
    method: 'layout.saved.addPreset',
    bad: [['nope'], [123], [big(10_000)]],
    refused: { matches: { id: null } },
    probe: { call: 'layout.saved.list' },
  },
  {
    method: 'layout.saved.restorePreset',
    bad: [['nope'], [123]],
    refused: { same: 'layout.saved.list' },
  },

  /* ---- what main reads and fetches for the panes ---- */
  {
    method: 'metrics.subscribe',
    bad: [['nope'], [WIN_PATH], [123]],
    refused: { ignored: true },
    probe: { call: 'metrics.stats', pick: 'active' },
    subscribes: true,
  },
  {
    method: 'fs.readDir',
    bad: [['relative/folder'], [123], [big(100_000)]],
    refused: { resolves: { ok: false, error: 'EINVAL' } },
  },
  {
    method: 'fs.watch',
    bad: [['relative/folder'], [123]],
    refused: { ignored: true },
    subscribes: true,
  },
  {
    method: 'weather.subscribe',
    bad: [['nope'], [WIN_PATH], [123], [big(100_000)]],
    refused: { ignored: true },
    probe: { call: 'weather.watching' },
    subscribes: true,
  },
  {
    method: 'markets.subscribe',
    bad: [
      [123, 'x'],
      ['^N225', 'nope'],
      [big(10_000), '1d'],
    ],
    refused: { ignored: true },
    probe: { call: 'markets.watching' },
    subscribes: true,
  },
  {
    method: 'feeds.subscribe',
    bad: [['file:///C:/Windows/win.ini'], ['not a url'], [123]],
    refused: { ignored: true },
    probe: { call: 'feeds.watching' },
    subscribes: true,
  },
  {
    method: 'feeds.discover',
    bad: [
      ['file:///C:/Windows/win.ini'],
      ['javascript:alert(1)'],
      ['github:../..'],
      [123],
      [big(10_000)],
    ],
    refused: { matches: { ok: false } },
  },
  {
    // Only a picture a watched feed names is fetched: none is watched here, so nothing goes out.
    method: 'feeds.image',
    bad: [
      ['https://example.invalid/picture.png'],
      ['file:///C:/Windows/win.ini'],
      [123],
      [big(10_000)],
    ],
    refused: { resolves: null },
  },
  {
    method: 'feeds.markRead',
    bad: [
      ['https://example.invalid/feed', 'https://example.invalid/1', true],
      ['not a url', 'k', true],
      [123, 'k', true],
      ['https://example.invalid/feed', big(10_000), true],
      ['https://example.invalid/feed', 'k', 'yes'],
    ],
    refused: { resolves: false },
  },
  {
    // Only items watched feeds hold are marked; none is watched here, so nothing is written.
    method: 'feeds.markAllRead',
    bad: [
      [[{ feed: 'https://example.invalid/feed', key: 'https://example.invalid/1' }]],
      [[{ feed: 'not a url', key: 'k' }]],
      [[{ feed: 'https://example.invalid/feed', key: big(10_000) }]],
      [[]],
      ['feeds'],
      [123],
      [Array.from({ length: 201 }, () => ({ feed: 'https://example.invalid/feed', key: 'k' }))],
    ],
    refused: { resolves: false },
  },
  {
    method: 'feeds.exportOpml',
    bad: [
      [123],
      ['feeds'],
      [[{ url: 'file:///C:/Windows/win.ini', title: 'x' }]],
      [[]],
      [[{ url: 'https://example.invalid/feed' }, 7]],
    ],
    refused: { resolves: null },
  },
  {
    method: 'orbits.subscribe',
    bad: [['all'], [UP], [123]],
    refused: { ignored: true },
    probe: { call: 'orbits.watching' },
    subscribes: true,
  },
  {
    method: 'git.subscribe',
    bad: [[WIN_PATH], [UP], [123]],
    refused: { ignored: true },
    probe: { call: 'git.watching' },
    subscribes: true,
  },
  {
    method: 'github.subscribe',
    bad: [['x'], [UP], [123], ['{"repos":"auto"}']],
    refused: { ignored: true },
    probe: { call: 'github.watching' },
    subscribes: true,
  },
  {
    method: 'aws.subscribe',
    bad: [
      ['x'],
      [UP],
      [123],
      ['{"profile":"default"}'],
      ['{"profile":"--debug","regions":[],"activity":true,"slow":false}'],
    ],
    refused: { ignored: true },
    probe: { call: 'aws.watching' },
    subscribes: true,
  },
  {
    method: 'logwatch.subscribe',
    bad: [['x'], [{ id: WIN_PATH, encoding: 'utf-8' }], [{ id: 123 }]],
    refused: { ignored: true },
    probe: { call: 'logwatch.watching' },
    subscribes: true,
  },

  /* ---- settings, themes, launcher ---- */
  {
    method: 'settings.patch',
    bad: [['x'], [null], [{ theme: 123 }], [{ terminal: { fontSize: 'big' } }]],
    refused: { same: 'settings.get' },
  },
  {
    method: 'launcher.icon',
    bad: [[123], [WIN_PATH], [big(100_000)]],
    refused: { resolves: null },
  },
  {
    method: 'launcher.launch',
    bad: [[123]],
    refused: { resolves: { ok: false, error: 'invalid id' } },
  },
  {
    method: 'launcher.launch',
    // A path is not an id: main launches only what its own catalog names (CLAUDE.md, Security).
    bad: [[WIN_PATH], ['C:\\elecdex-e2e-nowhere\\calc.exe'], ['/elecdex-e2e-nowhere/xterm']],
    refused: { resolves: { ok: false, error: 'not in the launcher' } },
  },

  /* ---- steam ---- */
  {
    method: 'steam.art',
    // An appid is digits; the look one of three. Nothing else names a file (docs/steam.md §6.3).
    bad: [
      [123, 'icon'],
      [WIN_PATH, 'icon'],
      [UP, 'icon'],
      ['10/../1', 'icon'],
      ['10', 'poster'],
      ['10', 123],
    ],
    refused: { resolves: null },
  },
  {
    method: 'steam.diagnostics',
    // Not subscribed: nothing is read for a page that shows no list, whatever it asks.
    bad: [['yes'], [1], [{ full: true }]],
    refused: { resolves: null },
  },
  {
    method: 'steam.launch',
    // Not subscribed: nothing is started for a page that shows no list; a path is never an id.
    bad: [[123], [WIN_PATH], ['steam://uninstall/10'], ['10']],
    refused: { resolves: { ok: false, error: 'not shown' } },
  },

  /* ---- clipboard and snippets ---- */
  {
    method: 'clipboard.restore',
    bad: [['nope'], [123]],
    refused: { resolves: 'missing' },
  },
  {
    method: 'clipboard.remove',
    bad: [['nope'], [123]],
    refused: { ignored: true },
  },
  {
    method: 'clipboard.pause',
    bad: [['yes'], [1]],
    refused: { ignored: true },
    probe: { call: 'clipboard.watching' },
  },
  {
    method: 'snippets.fromClip',
    bad: [['nope'], [123]],
    refused: { resolves: { error: 'missing' } },
    probe: { call: 'snippets.list' },
  },
  {
    method: 'snippets.create',
    bad: [
      [123, 'text'],
      ['name', ''],
      ['name', 123],
      ['name', big(5_000_000)],
    ],
    refused: { resolves: { error: 'invalid' } },
    probe: { call: 'snippets.list' },
  },
  {
    method: 'snippets.read',
    bad: [['nope'], [123], [UP]],
    refused: { resolves: null },
  },
  {
    method: 'snippets.update',
    bad: [
      ['nope', { name: 'x' }],
      ['nope', 'x'],
      [123, { evil: true }],
    ],
    refused: { resolves: false },
  },
  {
    method: 'snippets.move',
    bad: [
      ['nope', 0],
      ['nope', 'x'],
    ],
    refused: { resolves: false },
  },
  {
    method: 'snippets.remove',
    bad: [['nope'], [123]],
    refused: { resolves: false },
  },
  {
    method: 'snippets.copy',
    bad: [['nope'], [123]],
    refused: { resolves: 'missing' },
  },

  /* ---- now playing, Docker, utility ---- */
  {
    method: 'nowPlaying.control',
    bad: [['volumeUp'], [123], ['next']],
    // Not subscribed: a page that shows no NOW PLAYING pane presses nothing, even a real button.
    refused: { resolves: 'unsupported' },
  },
  {
    method: 'nowPlaying.seek',
    bad: [['x'], [-1], [1e12]],
    refused: { resolves: 'unsupported' },
  },
  /* ---- TRANSLATE: the engine's source changes only through main's picker and a TEST ---- */
  {
    method: 'translate.setSource',
    bad: [['nope'], [123], [WIN_PATH]],
    refused: { resolves: { problem: 'No such source.' } },
  },
  {
    method: 'translate.testExternal',
    // Each is refused before anything is asked of the network.
    bad: [['file:///C:/x'], [WIN_PATH], [123], ['http://user:pw@127.0.0.1:1'], [big(400)]],
    refused: { matches: { ok: false } },
  },
  {
    method: 'translate.consent',
    bad: [['nope'], [123], [WIN_PATH]],
    refused: { resolves: undefined },
  },
  {
    // A page by name, never an address: anything else opens nothing.
    method: 'translate.openLicence',
    bad: [['https://example.com'], ['toString'], [123], []],
    refused: { resolves: undefined },
  },
  {
    // A model of the catalog by id: anything else fetches nothing.
    method: 'translate.fetch',
    bad: [['nope'], [123], [UP], []],
    refused: { resolves: { problem: 'No such model.' } },
  },
  {
    method: 'translate.removeModel',
    bad: [['nope'], [123], [UP]],
    refused: { resolves: undefined },
  },
  {
    method: 'translate.run',
    bad: [
      ['x'],
      [123],
      [
        {
          paneId: WIN_PATH,
          draftId: 'd1',
          text: 'x',
          srcLang: 'en',
          tgtLang: 'ja',
          mode: 'translate',
        },
      ],
      [{ paneId: 'p1', draftId: 'd1', text: 'x', srcLang: 'xx', tgtLang: 'ja', mode: 'translate' }],
      // Easy Japanese is a target only.
      [
        {
          paneId: 'p1',
          draftId: 'd1',
          text: 'x',
          srcLang: 'ja(easy)',
          tgtLang: 'en',
          mode: 'translate',
        },
      ],
      [{ paneId: 'p1', draftId: 'd1', text: 'x', srcLang: 'en', tgtLang: 'ja', mode: 'nope' }],
    ],
    refused: { resolves: { problem: 'Not a translation request.' } },
    probe: { call: 'translate.watching' },
  },
  {
    method: 'translate.follow',
    bad: [[123], [WIN_PATH], [big(1000)]],
    refused: { ignored: true },
    probe: { call: 'translate.watching' },
    subscribes: true,
  },
  {
    method: 'translate.clear',
    bad: [[123], [WIN_PATH], [big(1000)]],
    refused: { ignored: true },
    probe: { call: 'translate.watching' },
  },
  {
    method: 'translate.cancelLive',
    bad: [[123], [WIN_PATH], [big(1000)]],
    refused: { ignored: true },
    probe: { call: 'translate.watching' },
  },
  {
    method: 'translate.editBlock',
    bad: [
      [WIN_PATH, 0, 'x'],
      ['p1', -1, 'x'],
      ['p1', 1.5, 'x'],
      ['p1', 0, 123],
      ['p1', 0, big(100_000)],
    ],
    refused: { resolves: undefined },
    probe: { call: 'translate.watching' },
  },
  {
    method: 'translate.retryBlock',
    bad: [
      [WIN_PATH, 0],
      ['p1', -1],
      ['p1', 'x'],
    ],
    refused: { resolves: undefined },
    probe: { call: 'translate.watching' },
  },
  {
    method: 'translate.roundTrip',
    bad: [
      [WIN_PATH, 'en'],
      ['p1', 'xx'],
      // Easy Japanese is a target only, never what a round trip goes back into.
      ['p1', 'ja(easy)'],
      ['p1', 123],
    ],
    refused: { resolves: undefined },
    probe: { call: 'translate.watching' },
  },
  {
    method: 'translate.glossarySave',
    bad: [
      ['x'],
      [123],
      [{ id: WIN_PATH, name: 'n', targetLang: null, terms: [] }],
      [{ id: 'g1', name: 'n', targetLang: 'xx', terms: [] }],
      [{ id: 'g1', name: big(100), targetLang: null, terms: [] }],
      [{ id: 'g1', name: 'n', targetLang: null, terms: [{ source: '', target: 'x' }] }],
    ],
    refused: { resolves: { problem: 'Not a glossary.' } },
    probe: { call: 'translate.glossaries' },
  },
  {
    method: 'translate.glossaryRemove',
    bad: [[123], [WIN_PATH], [UP]],
    refused: { resolves: undefined },
    probe: { call: 'translate.glossaries' },
  },
  {
    method: 'translate.historyRemove',
    bad: [[123], [WIN_PATH], [UP]],
    refused: { resolves: undefined },
    probe: { call: 'translate.history' },
  },
  {
    method: 'translate.historyOpen',
    bad: [
      [WIN_PATH, 'a1'],
      [123, 'a1'],
      ['p1', WIN_PATH],
      ['p1', 123],
    ],
    refused: { resolves: { problem: 'No such entry.' } },
    probe: { call: 'translate.watching' },
  },
  {
    method: 'translate.stop',
    bad: [[123], [WIN_PATH], ['nope']],
    refused: { ignored: true },
    probe: { call: 'translate.watching' },
  },
  {
    method: 'docker.control',
    bad: [
      ['nope', 'remove'],
      ['abcdef123456', 'kill'],
      [123, 'start'],
      ['abcdef123456', 'start'],
    ],
    // Not subscribed: nothing is pressed for a page that shows no list.
    refused: { resolves: 'unsupported' },
  },
  {
    method: 'utility.awake.set',
    bad: [['x'], [{ level: 'forever' }], [{ level: 'system', forMs: -5 }]],
    refused: { same: 'utility.awake.state' },
    probe: { call: 'utility.awake.state' },
  },
  {
    method: 'utility.seal',
    bad: [[123], [''], [big(100_000)]],
    refused: { resolves: null },
  },
  {
    method: 'utility.unseal',
    bad: [['garbage'], [123], [big(100_000)]],
    refused: { resolves: null },
  },
  {
    method: 'utility.copy',
    bad: [['x'], [{ kind: 'text', text: 123 }], [{ kind: 'file', path: WIN_PATH }]],
    refused: { resolves: false },
  },

  /* ---- CHIP-8 ---- */
  {
    method: 'chip8.rom',
    bad: [['nope'], [UP], [123]],
    refused: { resolves: null },
  },
  {
    method: 'chip8.tune',
    bad: [
      ['nope', null],
      [UP, { speed: 1 }],
    ],
    refused: { resolves: false },
  },
  {
    method: 'chip8.favourite',
    bad: [
      ['nope', true],
      [123, 'yes'],
    ],
    refused: { resolves: false },
  },
  {
    method: 'chip8.update',
    bad: [
      ['nope', { title: 'x' }],
      [UP, 'x'],
    ],
    refused: { resolves: false },
  },
  {
    method: 'chip8.remove',
    bad: [['nope'], [UP]],
    refused: { resolves: false },
    probe: { call: 'chip8.list' },
  },
  {
    method: 'chip8.slots',
    bad: [['nope'], [UP]],
    refused: { resolves: [] },
  },
  {
    method: 'chip8.save',
    bad: [
      ['nope', 1, bytes(16)],
      [UP, UP, bytes(16)],
    ],
    refused: { resolves: null },
  },
  {
    method: 'chip8.load',
    bad: [
      ['nope', 1],
      [UP, UP],
    ],
    refused: { resolves: null },
  },

  /* ---- ELEC-16 ---- */
  {
    method: 'elec16.board',
    // A seed it cannot use is dropped: the board is the one a page with no seed gets.
    bad: [['x'], [{ clock: 'warp', model: 'nope' }]],
    refused: { same: 'elec16.board' },
  },
  {
    method: 'elec16.update',
    bad: [
      ['nope', { name: 'x' }],
      [UP, 'x'],
    ],
    refused: { resolves: null },
  },
  {
    method: 'elec16.remove',
    bad: [['nope'], [UP]],
    refused: { resolves: false },
  },
  {
    method: 'elec16.claim',
    bad: [
      ['nope', 'p'],
      ['nope', 123],
      ['nope', big(1000)],
    ],
    refused: { resolves: { ok: false } },
  },
  {
    method: 'elec16.moveHere',
    bad: [
      ['nope', 'p'],
      ['nope', 123],
    ],
    refused: { resolves: { ok: false } },
  },
  {
    method: 'elec16.release',
    bad: [
      ['nope', 'p', null],
      ['nope', 123, bytes(8)],
    ],
    refused: { resolves: false },
  },
  {
    method: 'elec16.save',
    bad: [
      ['nope', 'p', bytes(8)],
      ['nope', 123, 'x'],
    ],
    refused: { resolves: false },
  },
  {
    method: 'elec16.card',
    bad: [
      ['nope', 'p', { op: 'dir' }],
      ['nope', 123, 'x'],
    ],
    refused: { resolves: { status: CARD_STATUS.noCard } },
  },
  {
    method: 'elec16.link',
    bad: [
      ['nope', 'p', {}],
      [123, 'p', 'x'],
    ],
    refused: {
      resolves: { status: LINK_STATUS.failed, note: 'this pane does not run that unit' },
    },
  },
  {
    method: 'elec16.linkDrop',
    bad: [
      ['nope', 'p', 1],
      [123, 456, 'x'],
    ],
    refused: { ignored: true },
  },
  {
    method: 'elec16.files',
    bad: [['nope'], [UP]],
    refused: { resolves: [] },
  },
  {
    method: 'elec16.import',
    // An unknown unit is refused before main's picker opens (the spec catches any picker).
    bad: [['nope'], [123]],
    refused: { resolves: null },
  },
  {
    method: 'elec16.export',
    bad: [
      ['nope', 'A.BAS'],
      ['nope', UP],
    ],
    refused: { resolves: false },
  },
  {
    // Refused before main's save dialog opens (the spec catches any dialog).
    method: 'elec16.savePng',
    bad: [
      ['x', 'pocket-48'],
      [bytes(64), 'pocket-48'],
      [png(64), 'pocket-99'],
      [png(64), UP],
      [png(64), 123],
    ],
    refused: { resolves: 'failed' },
  },
  {
    method: 'elec16.readFile',
    bad: [
      ['nope', 'A.BAS'],
      ['nope', UP],
      ['nope', 123],
    ],
    refused: { resolves: null },
  },
  {
    method: 'elec16.writeFile',
    bad: [
      [123, 'A.TS', bytes(4)],
      ['nope', UP, bytes(4)],
      ['nope', 'A.EXE', bytes(4)],
    ],
    refused: { resolves: CARD_STATUS.badName },
  },
  {
    method: 'elec16.writeFile',
    bad: [
      ['nope', 'A.TS', 'not bytes'],
      ['nope', 'A.TS', bytes(CARD_FILE_MAX + 1)],
    ],
    refused: { resolves: CARD_STATUS.full },
  },
  {
    method: 'elec16.writeFile',
    bad: [['nope', 'A.TS', bytes(4)]],
    refused: { resolves: CARD_STATUS.noCard },
  },
  {
    method: 'elec16.removeGame',
    bad: [['nope'], [UP], [123]],
    refused: { resolves: false },
    probe: { call: 'elec16.games' },
  },
  {
    method: 'elec16.insertGame',
    bad: [
      ['nope', 'p', 'nope'],
      ['nope', 123, null],
      ['nope', 'p', UP],
    ],
    refused: { resolves: null },
  },
  {
    method: 'elec16.gameImage',
    bad: [
      ['nope', 'p'],
      [123, 456],
    ],
    refused: { resolves: null },
  },
  {
    method: 'elec16.devOpen',
    // Only a pane id that is not one: a real one would open main's picker.
    bad: [[123], [''], [big(1000)]],
    refused: { resolves: null },
  },
  {
    method: 'elec16.devNew',
    bad: [[123], [''], [big(1000)]],
    refused: { resolves: null },
  },
  {
    method: 'elec16.devState',
    bad: [[123], ['p'], [big(1000)]],
    refused: { resolves: null },
  },
  {
    method: 'elec16.devRead',
    bad: [
      ['p', 1],
      [123, 'x'],
    ],
    refused: { resolves: NOT_OPEN },
  },
  {
    method: 'elec16.devWrite',
    bad: [
      ['p', 1, 'a', 'b'],
      [123, 'x', 1, 2],
    ],
    refused: { resolves: false },
  },
  {
    method: 'elec16.devInstall',
    bad: [
      ['p', 1, bytes(16)],
      [123, 'x', 'y'],
    ],
    refused: { resolves: NOT_OPEN },
    probe: { call: 'elec16.games' },
  },
  {
    // Nothing is asked of a provider: a request main does not take is refused before any is chosen.
    method: 'elec16.write',
    bad: [
      [123, {}],
      ['p', null],
      ['p', { serial: 1, provider: 'nope', model: 'm', words: '', code: '', file: 'MAIN.TS' }],
      [
        'p',
        { serial: 1, provider: 'nope', model: 'm', words: big(5000), code: '', file: 'MAIN.TS' },
      ],
      ['p', { serial: -1, provider: 'nope', model: 'm', words: 'x', code: '', file: UP }],
    ],
    refused: { matches: { ok: false, stop: 'refused' } },
    probe: { call: 'elec16.writing' },
  },
  {
    method: 'elec16.writeFix',
    bad: [
      [123, {}],
      ['p', 'x'],
      ['p', { serial: 1, errors: [] }],
      ['p', { serial: 1, errors: [{ file: 'MAIN.TS', line: 1, column: 1, message: 'x' }] }],
    ],
    refused: { matches: { ok: false, stop: 'refused' } },
    probe: { call: 'elec16.writing' },
  },
  {
    method: 'elec16.writeStop',
    bad: [[123], ['p'], [big(100)]],
    refused: { ignored: true },
    probe: { call: 'elec16.writing' },
  },
  {
    method: 'elec16.devClose',
    bad: [[123], ['p']],
    refused: { resolves: undefined },
  },
  {
    method: 'elec16.devWatch',
    bad: [
      [123, true],
      ['p', true],
    ],
    refused: { ignored: true },
    probe: { call: 'elec16.devWatching' },
  },

  /* ---- git ---- */
  {
    method: 'git.diff',
    bad: [['x'], [{ repoId: REPO_NONE, path: UP }], [{ repoId: WIN_PATH }]],
    refused: { resolves: null },
  },
  {
    method: 'git.commit',
    bad: [
      [REPO_NONE, 'HEAD'],
      [WIN_PATH, 'deadbeef'],
      [123, 456],
    ],
    refused: { resolves: null },
  },
  {
    method: 'git.log',
    bad: [['x'], [{ repoId: REPO_NONE }], [{ repoId: WIN_PATH, count: 1e9 }]],
    refused: { resolves: null },
  },
  {
    // Not subscribed to any of these keys: nothing is read, opened or refreshed for it.
    method: 'github.refresh',
    bad: [['x'], [123], [big(10_000)]],
    refused: { resolves: 0 },
    probe: { call: 'github.watching' },
  },
  {
    method: 'github.detail',
    bad: [
      ['x', 'octo/tern'],
      [123, 456],
      ['x', UP],
    ],
    refused: { resolves: null },
    probe: { call: 'github.watching' },
  },
  {
    method: 'github.open',
    bad: [
      ['x', 'repo:octo/tern'],
      [123, 456],
      ['x', 'https://example.com'],
    ],
    refused: { resolves: false },
  },
  {
    // Not subscribed to any of these keys: nothing is read, opened, answered or set for it.
    method: 'aws.refresh',
    bad: [['x'], [123], [big(10_000)]],
    refused: { resolves: 0 },
    probe: { call: 'aws.watching' },
  },
  {
    method: 'aws.drill',
    bad: [
      ['x', 'ec2'],
      [123, 456],
      ['x', UP],
    ],
    refused: { resolves: null },
    probe: { call: 'aws.watching' },
  },
  {
    method: 'aws.item',
    bad: [
      ['x', 'ec2', 'i-0'],
      [123, 456, 789],
      ['x', 'ec2', UP],
    ],
    refused: { resolves: null },
  },
  {
    method: 'aws.history',
    bad: [
      ['x', 'ec2', 'i-0'],
      [123, 456, 789],
      ['x', 's3', WIN_PATH],
    ],
    refused: { resolves: null },
    probe: { call: 'aws.watching' },
  },
  {
    method: 'aws.open',
    bad: [
      ['x', 'account:billing'],
      [123, 456],
      ['x', 'https://example.com'],
    ],
    refused: { resolves: false },
  },
  {
    method: 'aws.costExplorer',
    bad: [
      ['x', { state: 'on' }],
      [123, null],
      ['x', { state: 'on', cap: 1e9 }],
    ],
    refused: { resolves: false },
  },
  {
    method: 'aws.quota',
    bad: [
      ['x', { usd: 100, steps: '100' }],
      [123, null],
      ['x', { usd: -1, steps: '100' }],
    ],
    refused: { resolves: false },
  },
  {
    // Not subscribed: nothing is kept, swept or turned on for these keys.
    method: 'aws.keep',
    bad: [
      ['x', 'ec2:ap-northeast-1:i-0', true],
      [123, 456, 'yes'],
      ['x', big(10_000), false],
    ],
    refused: { resolves: false },
    probe: { call: 'aws.watching' },
  },
  {
    method: 'aws.sweep',
    bad: [['x'], [123, 'now'], ['x', 'everywhere'], [big(10_000), 'on']],
    refused: { resolves: 0 },
    probe: { call: 'aws.watching' },
  },
  {
    method: 'aws.metricData',
    bad: [
      ['x', { on: true }],
      [123, null],
      ['x', { on: true, cap: 1e9 }],
    ],
    refused: { resolves: false },
  },
  {
    method: 'cloud.open',
    bad: [['x'], [123], ['https://example.com'], [UP]],
    refused: { resolves: false },
  },
  {
    method: 'git.open',
    bad: [
      [REPO_NONE, 'README.md', 1],
      [REPO_NONE, UP, 1],
      [WIN_PATH, WIN_PATH, null],
      [123, 456, 'x'],
    ],
    refused: { matches: { ok: false } },
  },
  {
    method: 'git.reveal',
    bad: [
      [REPO_NONE, 'README.md'],
      [REPO_NONE, UP],
      [WIN_PATH, WIN_PATH],
    ],
    refused: { resolves: false },
  },
  {
    method: 'git.sync',
    // Not a repository this page shows: refused before anything runs.
    bad: [
      [REPO_NONE, 'push'],
      [REPO_NONE, 'reset'],
      [WIN_PATH, 'fetch'],
    ],
    refused: { resolves: null },
  },

  /* ---- LOG WATCH ---- */
  {
    method: 'logwatch.describe',
    bad: [[WIN_PATH], [UP], [123]],
    refused: { resolves: null },
  },
  {
    method: 'logwatch.setFormat',
    bad: [
      ['nope', 'jsonl'],
      [WIN_PATH, 'evil'],
      [123, null],
    ],
    refused: { resolves: false },
  },
  {
    method: 'logwatch.preview',
    bad: [['x'], [{ id: WIN_PATH, encoding: 'utf-8', seqs: [1] }]],
    refused: { resolves: null },
  },
  {
    method: 'logwatch.explain',
    bad: [['x'], [{ id: 123 }]],
    refused: { resolves: { problem: 'not a line this pane shows' } },
  },
  {
    method: 'logwatch.cancelExplain',
    bad: [['nope'], [123]],
    refused: { ignored: true },
  },

  /* ---- DISK MAP: roots are main's ids, nodes names from the root; never a path ---- */
  {
    method: 'diskmap.hold',
    bad: [['x'], [UP], [WIN_PATH], [123]],
    refused: { ignored: true },
    probe: { call: 'diskmap.watching' },
  },
  {
    method: 'diskmap.subscribe',
    bad: [['x'], [UP], [WIN_PATH], [123]],
    refused: { ignored: true },
    probe: { call: 'diskmap.watching' },
    subscribes: true,
  },
  {
    method: 'diskmap.scan',
    bad: [
      ['x', null],
      [WIN_PATH, null],
      [REPO_NONE, [UP]],
      [REPO_NONE, ['..']],
      [REPO_NONE, WIN_PATH],
      [123, null],
    ],
    refused: { resolves: { problem: 'invalid' } },
    probe: { call: 'diskmap.watching' },
  },
  {
    method: 'diskmap.pause',
    bad: [['x'], [UP], [123]],
    refused: { ignored: true },
    probe: { call: 'diskmap.watching' },
  },
  {
    method: 'diskmap.resume',
    bad: [['x'], [UP], [123]],
    refused: { ignored: true },
    probe: { call: 'diskmap.watching' },
  },
  {
    method: 'diskmap.stop',
    bad: [['x'], [UP], [123]],
    refused: { ignored: true },
    probe: { call: 'diskmap.watching' },
  },
  {
    method: 'diskmap.view',
    bad: [
      ['x', [], 1],
      [WIN_PATH, [], 1],
      [REPO_NONE, [UP], 1],
      [REPO_NONE, ['a\\b'], 1],
      [REPO_NONE, [], 0],
      [REPO_NONE, [], 99],
      [REPO_NONE, [], 'all'],
    ],
    refused: { resolves: null },
  },
  {
    method: 'diskmap.reveal',
    bad: [
      [REPO_NONE, ['Users']],
      [REPO_NONE, [UP]],
      [WIN_PATH, []],
      ['x', WIN_PATH],
    ],
    refused: { resolves: false },
  },
  {
    method: 'diskmap.copyPath',
    bad: [
      [REPO_NONE, ['Users']],
      [REPO_NONE, [UP]],
      [WIN_PATH, []],
      ['x', WIN_PATH],
    ],
    refused: { resolves: false },
  },
  {
    method: 'diskmap.forget',
    bad: [['x'], [REPO_NONE], [UP], [WIN_PATH], [123]],
    refused: { resolves: false },
  },

  /* ---- AI AGENT, AI chat, ELEC ---- */
  {
    method: 'agents.diff',
    bad: [['x'], [{ session: UP, path: WIN_PATH }]],
    refused: { resolves: null },
  },
  {
    method: 'ai.setKey',
    // No provider of these ids: no key is kept.
    bad: [
      ['nope', 'sk-test'],
      [123, 'sk-test'],
      ['nope', 123],
    ],
    refused: { resolves: null },
    probe: { call: 'ai.providers' },
  },
  {
    method: 'ai.removeKey',
    bad: [[123], [UP]],
    refused: { resolves: undefined },
    probe: { call: 'ai.providers' },
  },
  {
    method: 'ai.models',
    // An id that is not one: refused before any provider is asked.
    bad: [[123], [UP]],
    refused: { resolves: { models: [], error: 'no such provider' } },
  },
  {
    method: 'ai.remove',
    bad: [[NOT_UUID], [UP], [123]],
    refused: { resolves: false },
  },
  {
    method: 'ai.export',
    bad: [[NOT_UUID], [UUID_NONE], [123]],
    refused: { resolves: null },
  },
  {
    method: 'ai.subscribe',
    bad: [[NOT_UUID], [UP], [123]],
    refused: { ignored: true },
    probe: { call: 'ai.active' },
    subscribes: true,
  },
  {
    method: 'ai.send',
    bad: [
      [NOT_UUID, { text: '' }],
      [UUID_NONE, 'x'],
      [123, null],
    ],
    refused: { resolves: { ok: false, error: 'not a valid request' } },
    probe: { call: 'ai.active' },
  },
  {
    method: 'ai.stop',
    bad: [[NOT_UUID], [123]],
    refused: { ignored: true },
  },
  {
    method: 'ai.attach',
    bad: [
      [NOT_UUID, { name: 'a.txt', bytes: bytes(4) }],
      [UUID_NONE, { name: WIN_PATH }],
      [UUID_NONE, { name: big(5000), bytes: bytes(4) }],
    ],
    refused: { matches: { ok: false, code: 'unreadable' } },
  },
  {
    method: 'ai.pending',
    bad: [[NOT_UUID], [123]],
    refused: { resolves: [] },
  },
  {
    method: 'ai.detach',
    bad: [
      [NOT_UUID, 'x'],
      [UUID_NONE, 123],
    ],
    refused: { resolves: [] },
  },
  {
    method: 'ai.discard',
    bad: [[NOT_UUID], [123]],
    refused: { resolves: undefined },
  },
  {
    method: 'ai.thumbs',
    bad: [[NOT_UUID], [UUID_NONE], [123]],
    refused: { resolves: {} },
  },
  {
    // SKY's ASK: a provider that is not listed, no words, and a request that is not one. A
    // listed provider with words in it would be a question sent to a model, so none is here.
    method: 'ai.askSky',
    bad: [
      [{ providerId: 'nothing-here', model: 'm', question: 'q', place: 'p', when: 'w' }],
      [{ providerId: 'local', model: 'm', question: '   ', place: 'p', when: 'w' }],
      [{ providerId: 123 }],
      [null],
      ['ask'],
    ],
    refused: { matches: { ok: false } },
  },
  {
    method: 'elec.submit',
    // No words: a motion with any would be put to the council.
    bad: [[123], [null], [{}]],
    refused: { resolves: { ok: false, error: 'there is no motion to put' } },
    probe: { call: 'elec.active' },
  },
  {
    method: 'elec.remove',
    bad: [[NOT_UUID], [UUID_NONE], [123]],
    refused: { resolves: false },
  },
  {
    method: 'elec.export',
    bad: [[NOT_UUID], [UUID_NONE], [123]],
    refused: { resolves: null },
  },
  {
    method: 'elec.subscribe',
    bad: [[NOT_UUID], [123]],
    refused: { ignored: true },
    probe: { call: 'elec.active' },
    subscribes: true,
  },
  {
    method: 'elec.stop',
    bad: [[NOT_UUID], [123]],
    refused: { ignored: true },
  },

  /* ---- desk ---- */
  {
    method: 'notes.save',
    bad: [
      ['nope', 'x'],
      [123, 'x'],
      ['nope', big(2_000_000)],
      ['nope', 123],
    ],
    refused: { resolves: null },
    probe: { call: 'notes.list' },
  },
  {
    method: 'notes.remove',
    bad: [['nope'], [123]],
    refused: { resolves: false },
    probe: { call: 'notes.list' },
  },
  {
    method: 'notes.export',
    bad: [['nope'], [123]],
    refused: { resolves: null },
  },
  {
    method: 'tasks.add',
    bad: [['x'], [{ title: 123 }], [{ listId: 'nope', title: big(100_000) }]],
    refused: { resolves: null },
    probe: { call: 'tasks.list' },
  },
  {
    method: 'tasks.update',
    bad: [
      ['nope', { title: 'x' }],
      [123, {}],
      ['nope', 'x'],
    ],
    refused: { resolves: null },
    probe: { call: 'tasks.list' },
  },
  {
    method: 'tasks.remove',
    bad: [['nope'], [123]],
    refused: { resolves: false },
  },
  {
    method: 'tasks.clearCompleted',
    bad: [[123], ['nope']],
    refused: { resolves: 0 },
    probe: { call: 'tasks.list' },
  },
  {
    method: 'tasks.addList',
    bad: [[123], ['   ']],
    refused: { resolves: null },
    probe: { call: 'tasks.list' },
  },
  {
    method: 'tasks.renameList',
    bad: [
      ['nope', 'x'],
      [123, 456],
    ],
    refused: { resolves: false },
  },
  {
    method: 'tasks.removeList',
    bad: [['nope'], [123]],
    refused: { resolves: false },
    probe: { call: 'tasks.list' },
  },
  {
    method: 'alarms.add',
    bad: [['x'], [{ hour: 99, minute: 0 }], [{ hour: 'seven' }]],
    refused: { resolves: null },
    probe: { call: 'alarms.list' },
  },
  {
    method: 'alarms.update',
    bad: [
      ['nope', { hour: 1 }],
      [123, {}],
    ],
    refused: { resolves: null },
  },
  {
    method: 'alarms.remove',
    bad: [['nope'], [123]],
    refused: { resolves: false },
  },

  /* ---- sound ---- */
  {
    method: 'audio.mixerCommand',
    // Not subscribed to the mixer: nothing is set, valid or not.
    bad: [['x'], [{ channel: 'master', volume: 9999 }]],
    refused: { ignored: true },
  },

  /* ---- plugins ---- */
  {
    method: 'plugins.fetch',
    bad: [
      [123, 'x', undefined],
      ['nope', big(3000), undefined],
    ],
    refused: { resolves: { ok: false, error: 'invalid request' } },
  },
  {
    method: 'plugins.fetch',
    // A plugin that is not granted anything: refused before any request (a closed local port anyway).
    bad: [['nope', 'http://127.0.0.1:9/', { cookie: 'x' }]],
    refused: { matches: { ok: false } },
  },
  {
    method: 'plugins.storageLoad',
    bad: [['nope'], [UP], [123]],
    refused: { resolves: {} },
  },
  {
    method: 'plugins.storageSet',
    bad: [
      ['nope', 'k', 1, false],
      [UP, UP, 1, false],
    ],
    refused: { resolves: false },
  },
  {
    method: 'plugins.signIn',
    // Not granted: no sign-in window opens.
    bad: [
      ['nope', '127.0.0.1'],
      [123, 456],
    ],
    refused: { resolves: undefined },
  },
  {
    method: 'plugins.signOut',
    bad: [[123], [UP]],
    refused: { resolves: undefined },
  },
  {
    method: 'plugins.closeSignIn',
    bad: [[123], [UP]],
    refused: { ignored: true },
  },
  {
    method: 'plugins.notify',
    bad: [
      ['nope', { title: 'x' }],
      [123, 'x'],
    ],
    refused: { ignored: true },
  },
  {
    method: 'plugins.forget',
    bad: [[123], [UP]],
    refused: { resolves: undefined },
  },

  /* ---- web panes ---- */
  {
    method: 'web.open',
    // An id or claim that is not one, or a widget that is no preset: no view is made.
    bad: [
      [123, 'c', 'youtube', null],
      ['p', 123, 'youtube', null],
      ['p', 'c', 'nope', 'file:///C:/Windows/win.ini'],
      ['p', 'c', 'web:nope', null],
    ],
    refused: { resolves: null },
    probe: { call: 'web.list' },
  },
  {
    method: 'web.show',
    bad: [
      [123, 'c', {}],
      ['nope', 'c', 'x'],
    ],
    refused: { ignored: true },
    probe: { call: 'web.list' },
  },
  {
    method: 'web.hide',
    bad: [
      [123, 'c', true],
      ['p', 123, true],
    ],
    refused: { resolves: null },
  },
  {
    method: 'web.command',
    bad: [
      [123, 'x'],
      ['nope', { t: 'navigate', url: 'file:///C:/' }],
    ],
    refused: { ignored: true },
    probe: { call: 'web.list' },
  },
  {
    method: 'web.close',
    bad: [
      [123, null],
      ['nope', 123],
    ],
    refused: { ignored: true },
    probe: { call: 'web.list' },
  },
  {
    method: 'web.setAppearance',
    bad: [['x'], [{ colorScheme: 123 }]],
    refused: { ignored: true },
  },
  {
    method: 'web.focus',
    bad: [[123], ['nope']],
    refused: { ignored: true },
  },
  {
    method: 'web.leaveToPage',
    bad: [['x'], [[123]]],
    refused: { ignored: true },
  },
]
