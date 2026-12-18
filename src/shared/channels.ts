/**
 * Every IPC channel name used by the app, in one place.
 *
 * `main`, `preload` and `renderer` all import from here so a renamed channel is
 * a compile error rather than a silent no-op.
 */
export const CH = {
  system: {
    info: 'system:info',
    /** Facts about the machine for the boot log (MachineFacts); slower than info. */
    machine: 'system:machine',
    /** The displays, counted from the left, for the settings dialog's choice (shared/display.ts). */
    displays: 'system:displays',
    openExternal: 'system:open-external',
    toggleDevTools: 'system:toggle-devtools',
    setFullscreen: 'system:set-fullscreen',
    toggleFullscreen: 'system:toggle-fullscreen',
    quit: 'system:quit',
    closeWindow: 'system:close-window',
    minimize: 'system:minimize',
    windowState: 'system:window-state',
    windowStateChanged: 'system:window-state-changed',
    setTitleBarColors: 'system:set-title-bar-colors',
    /** The user's files main could not read and is reading again (store/unreadable-files.ts). */
    unreadableFiles: 'system:unreadable-files',
    /** main -> renderer: that list, after it changed. */
    unreadableFilesChanged: 'system:unreadable-files-changed',
  },
  /** Running in the background (Windows): sign-in launch, the system-wide shortcut. */
  background: {
    state: 'background:state',
    /** main -> renderer: the state changed (BackgroundState). */
    changed: 'background:changed',
    setLaunchAtLogin: 'background:set-launch-at-login',
    /** renderer -> main: hold the system-wide shortcut while the settings record new keys. */
    suspendShortcut: 'background:suspend-shortcut',
    /** main -> renderer: the notification-area menu asked for the settings. */
    openSettings: 'background:open-settings',
  },
  layout: {
    load: 'layout:load',
    save: 'layout:save',
    reset: 'layout:reset',
    revealFile: 'layout:reveal-file',
    /** Saved layouts (shared/layouts.ts): the list, and the four ways it changes. */
    savedList: 'layout:saved-list',
    savedSave: 'layout:saved-save',
    savedApply: 'layout:saved-apply',
    savedRemove: 'layout:saved-remove',
    savedRename: 'layout:saved-rename',
    savedMove: 'layout:saved-move',
    savedReveal: 'layout:saved-reveal',
    /** Presets (shared/layout-presets.ts): made into a saved layout, or one put back. */
    savedAddPreset: 'layout:saved-add-preset',
    savedRestorePreset: 'layout:saved-restore-preset',
  },
  metrics: {
    /** renderer -> main, fire and forget: start receiving a source. */
    subscribe: 'metrics:subscribe',
    unsubscribe: 'metrics:unsubscribe',
    /** main -> renderer: a MetricSample. */
    sample: 'metrics:sample',
    stats: 'metrics:stats',
  },
  settings: {
    get: 'settings:get',
    patch: 'settings:patch',
    openFile: 'settings:open-file',
    /** The folder a new shell starts in, as main resolves the setting now. */
    startDirectory: 'settings:start-directory',
    /** Opens the system's folder picker for the start directory. */
    chooseStartDirectory: 'settings:choose-start-directory',
    /** main -> renderer: the whole Settings object after any change. */
    changed: 'settings:changed',
  },
  themes: {
    list: 'themes:list',
    reveal: 'themes:reveal',
    /** main -> renderer: the theme catalog after a theme file changed. */
    changed: 'themes:changed',
  },
  updates: {
    status: 'updates:status',
    check: 'updates:check',
    /** main -> renderer: an UpdateStatus. */
    changed: 'updates:changed',
  },
  markets: {
    /** renderer -> main, fire and forget: keep a chart (chartKey: symbol and range) current. */
    subscribe: 'markets:subscribe',
    unsubscribe: 'markets:unsubscribe',
    /** main -> renderer: a MarketUpdate. */
    update: 'markets:update',
    watching: 'markets:watching',
    charts: 'markets:charts',
  },
  feeds: {
    /** renderer -> main, fire and forget: keep a feed's items current. */
    subscribe: 'feeds:subscribe',
    unsubscribe: 'feeds:unsubscribe',
    /** main -> renderer: a FeedUpdate. */
    update: 'feeds:update',
    watching: 'feeds:watching',
    /** Finds the feeds a site, feed, github: or youtube: name gives (ADD). */
    discover: 'feeds:discover',
    /** An item's picture as a data URL, only for a watched feed's items. */
    image: 'feeds:image',
    /** Marks an item read or unread, in every pane. */
    markRead: 'feeds:mark-read',
    /** Marks several items read at once (MARK ALL READ), in every pane. */
    markAllRead: 'feeds:mark-all-read',
    /** Main's own picker, then the OPML file's feeds. */
    importOpml: 'feeds:import-opml',
    /** Main's own save dialog for the pane's feeds as OPML. */
    exportOpml: 'feeds:export-opml',
  },
  /** The clipboard pane (shared/clipboard.ts): one history, read only while a pane is seen. */
  clipboard: {
    /** renderer -> main, fire and forget: keep the history current. */
    subscribe: 'clipboard:subscribe',
    unsubscribe: 'clipboard:unsubscribe',
    /** main -> renderer: a ClipBoard. */
    update: 'clipboard:update',
    restore: 'clipboard:restore',
    remove: 'clipboard:remove',
    clear: 'clipboard:clear',
    pause: 'clipboard:pause',
    watching: 'clipboard:watching',
  },
  /** The clipboard pane's snippets (shared/snippets.ts): snippets.json, kept by main. */
  snippets: {
    /** The previews, in their order. */
    list: 'snippets:list',
    /** Keeps a history entry, by its id. */
    fromClip: 'snippets:from-clip',
    /** Keeps a text written by hand. */
    create: 'snippets:create',
    /** A snippet's name and whole text, for the editor. */
    read: 'snippets:read',
    update: 'snippets:update',
    move: 'snippets:move',
    remove: 'snippets:remove',
    /** Puts a snippet on the clipboard, its formatting with it. */
    copy: 'snippets:copy',
    /** main -> renderer: the previews after any change, including a hand edit. */
    changed: 'snippets:changed',
  },
  /** The NOW PLAYING pane (shared/now-playing.ts): one session, read only while a pane is seen. */
  nowPlaying: {
    /** renderer -> main, fire and forget: keep the session current. */
    subscribe: 'now-playing:subscribe',
    unsubscribe: 'now-playing:unsubscribe',
    /** main -> renderer: a NowPlaying. */
    update: 'now-playing:update',
    control: 'now-playing:control',
    seek: 'now-playing:seek',
    art: 'now-playing:art',
    watching: 'now-playing:watching',
  },
  /** GITHUB STATUS (docs/github.md): boards by key, read through gh only while a pane is seen. */
  github: {
    /** renderer -> main, fire and forget: a board key (shared/github/board.ts). */
    subscribe: 'github:subscribe',
    unsubscribe: 'github:unsubscribe',
    /** main -> renderer: a GithubBoard. */
    update: 'github:update',
    refresh: 'github:refresh',
    detail: 'github:detail',
    open: 'github:open',
    watching: 'github:watching',
  },
  /** AWS STATUS (docs/aws.md): boards by key, read only while a pane is seen. */
  aws: {
    /** renderer -> main, fire and forget: a board key (shared/aws/board.ts). */
    subscribe: 'aws:subscribe',
    unsubscribe: 'aws:unsubscribe',
    /** main -> renderer: an AwsBoard. */
    update: 'aws:update',
    refresh: 'aws:refresh',
    drill: 'aws:drill',
    item: 'aws:item',
    history: 'aws:history',
    open: 'aws:open',
    costExplorer: 'aws:cost-explorer',
    quota: 'aws:quota',
    /** RESOURCES (aws.md §14): KEEP a forgotten row, the sweep, GetMetricData's setting. */
    keep: 'aws:keep',
    sweep: 'aws:sweep',
    metricData: 'aws:metric-data',
    profiles: 'aws:profiles',
    watching: 'aws:watching',
  },
  /** What both CLI panes share: the public status's toasts and the cost QUOTA's (cloud-cli.md §12). */
  cloud: {
    /** main -> renderer: a CloudAlert to toast. */
    alert: 'cloud:alert',
    /** renderer -> main: open the status page a toast named. */
    open: 'cloud:open',
    watching: 'cloud:watching',
  },
  /** The DOCKER pane (shared/docker.ts): one engine, followed only while a pane is seen. */
  docker: {
    /** renderer -> main, fire and forget: keep the list current. */
    subscribe: 'docker:subscribe',
    unsubscribe: 'docker:unsubscribe',
    /** main -> renderer: a DockerBoard. */
    update: 'docker:update',
    control: 'docker:control',
    watching: 'docker:watching',
  },
  /**
   * The TRANSLATE pane (docs/translate.md §8.3): PLaMo 3 Translate through llama-server, which
   * only main starts and talks to. Where the engine comes from is changed only here (a picker,
   * a TEST), never through settings.
   */
  translate: {
    /** renderer -> main, fire and forget: follow the board (engine, models, fetch). */
    subscribe: 'translate:subscribe',
    unsubscribe: 'translate:unsubscribe',
    /** main -> renderer: a TranslateBoard. */
    board: 'translate:board',
    engineStart: 'translate:engine-start',
    engineStop: 'translate:engine-stop',
    engineRestart: 'translate:engine-restart',
    setSource: 'translate:set-source',
    /** Main opens a file picker for the user's own llama-server; the page never hands over a path. */
    pickOwn: 'translate:pick-own',
    testExternal: 'translate:test-external',
    consent: 'translate:consent',
    fetch: 'translate:fetch',
    pause: 'translate:pause',
    cancelFetch: 'translate:cancel-fetch',
    removeModel: 'translate:remove-model',
    logs: 'translate:logs',
    selfTest: 'translate:self-test',
    /** ENGINE opened: ask for newer commits of the models in place, at most once a day. */
    checkUpdates: 'translate:check-updates',
    openLicence: 'translate:open-licence',
    /** A translation for a pane (§8.5): main holds it; the answer is its version. */
    run: 'translate:run',
    /** renderer -> main, fire and forget: follow a pane's run; a snapshot comes first. */
    follow: 'translate:follow',
    unfollow: 'translate:unfollow',
    /** main -> renderer: a RunEvent, a snapshot or the patches of the last 100 ms. */
    runEvent: 'translate:run-event',
    /** renderer -> main, fire and forget: STOP a pane's run. */
    stop: 'translate:stop',
    /** renderer -> main, fire and forget: CLEAR puts the pane's run away. */
    clear: 'translate:clear',
    /** renderer -> main, fire and forget: a pane went out of sight while LIVE wrote (§8.5). */
    cancelLive: 'translate:cancel-live',
    /** A block's translation changed by hand (EDIT), or written again (RETRY) (§6.1). */
    editBlock: 'translate:edit-block',
    retryBlock: 'translate:retry-block',
    /** ROUND TRIP (§6.4): every written block back into a language, scored. */
    roundTrip: 'translate:round-trip',
    /** Ctrl+Shift+Y: the clipboard's text, read once by main (its stand-in in the tests). */
    clipboardText: 'translate:clipboard-text',
    /** The glossaries (§6.3): the list, one saved whole, one removed. */
    glossaries: 'translate:glossaries',
    glossarySave: 'translate:glossary-save',
    glossaryRemove: 'translate:glossary-remove',
    /** The history (§7): its rows, an entry removed, all cleared, an entry put on a pane. */
    history: 'translate:history',
    historyRemove: 'translate:history-remove',
    historyClear: 'translate:history-clear',
    historyOpen: 'translate:history-open',
    watching: 'translate:watching',
  },
  /** The CHIP-8 pane (shared/chip8-library.ts): the library, a program's bytes, its saves. */
  chip8: {
    list: 'chip8:list',
    rom: 'chip8:rom',
    tune: 'chip8:tune',
    favourite: 'chip8:favourite',
    import: 'chip8:import',
    update: 'chip8:update',
    remove: 'chip8:remove',
    slots: 'chip8:slots',
    save: 'chip8:save',
    load: 'chip8:load',
    /** main -> renderer: the library after a change (Chip8Program[]). */
    changed: 'chip8:changed',
  },
  /** The ELEC-16 pane (shared/elec16-units.ts): units, who runs them, battery and card. */
  elec16: {
    board: 'elec16:board',
    create: 'elec16:create',
    update: 'elec16:update',
    remove: 'elec16:remove',
    claim: 'elec16:claim',
    moveHere: 'elec16:move-here',
    release: 'elec16:release',
    save: 'elec16:save',
    card: 'elec16:card',
    link: 'elec16:link',
    linkDrop: 'elec16:link-drop',
    files: 'elec16:files',
    soft: 'elec16:soft',
    import: 'elec16:import',
    export: 'elec16:export',
    /** SAVE PNG: the screen's picture, saved where the user picks (main names it). */
    savePng: 'elec16:save-png',
    /** CODE: a card file's bytes, and a .TS or .BIN written to the card. */
    readFile: 'elec16:read-file',
    writeFile: 'elec16:write-file',
    /** main -> renderer: the units and who holds them, after any change (Elec16Board). */
    changed: 'elec16:changed',
    /** main -> renderer: a unit's card changed (its id). */
    filesChanged: 'elec16:files-changed',
    /** main -> renderer: give this unit back, with its machine (MOVE HERE elsewhere). */
    giveBack: 'elec16:give-back',
    /** ELEC-16 PLAY's game shelf (docs/elec16-play.md section 7), apart from CHIP-8's. */
    games: 'elec16:games',
    gamesImport: 'elec16:games-import',
    gamesRemove: 'elec16:games-remove',
    /** A game put in the unit's slot, or taken out. */
    gamesInsert: 'elec16:games-insert',
    /** The image of the game in the unit's slot, for a machine restored mid-game. */
    gamesImage: 'elec16:games-image',
    /** main -> renderer: the shelf changed. */
    gamesChanged: 'elec16:games-changed',
    /** A game's development folder (docs/elec16-play.md section 11): opened, made from the template. */
    devOpen: 'elec16:dev-open',
    devNew: 'elec16:dev-new',
    /** The pane's open folder, for a pane mounted again (a moved pane keeps its folder). */
    devState: 'elec16:dev-state',
    /** Its files for a build in the page; the build's two files back; the cartridge onto the shelf. */
    devRead: 'elec16:dev-read',
    devWrite: 'elec16:dev-write',
    devInstall: 'elec16:dev-install',
    devClose: 'elec16:dev-close',
    /** renderer -> main: watch the folder (true) or stop. */
    devWatch: 'elec16:dev-watch',
    /** main -> renderer: the folder's files changed (the pane's id). */
    devChanged: 'elec16:dev-changed',
    /** For tests: the panes whose folders are watched. */
    devWatching: 'elec16:dev-watching',
    /** CODE's WRITE (docs/elec16-write.md): a SEND, a fix of its last answer, STOP. */
    write: 'elec16:write',
    writeFix: 'elec16:write-fix',
    writeStop: 'elec16:write-stop',
    /** main -> renderer: more of an answer, a batch at a time (Elec16WritePiece). */
    writeText: 'elec16:write-text',
    /** For tests: the panes with a WRITE request under way. */
    writing: 'elec16:writing',
  },
  /** The UTILITY pane (shared/utility.ts): AWAKE's hold, sealed secrets and copies. */
  utility: {
    awakeState: 'utility:awake-state',
    awakeSet: 'utility:awake-set',
    awakeExtend: 'utility:awake-extend',
    /** main -> renderer: the hold changed (AwakeState). */
    awakeChanged: 'utility:awake-changed',
    seal: 'utility:seal',
    unseal: 'utility:unseal',
    copy: 'utility:copy',
  },
  /** The AI AGENT pane (shared/agents.ts): one board, from the sources settings turn on. */
  agents: {
    /** renderer -> main, fire and forget: keep the board current. */
    subscribe: 'agents:subscribe',
    unsubscribe: 'agents:unsubscribe',
    /** main -> renderer: an AgentBoard. */
    update: 'agents:update',
    diff: 'agents:diff',
    watching: 'agents:watching',
  },
  /** The ORBIT pane's orbital elements (shared/orbits.ts), by set. */
  orbits: {
    /** renderer -> main, fire and forget: keep a set of elements. */
    subscribe: 'orbits:subscribe',
    unsubscribe: 'orbits:unsubscribe',
    /** main -> renderer: an OrbitUpdate. */
    update: 'orbits:update',
    watching: 'orbits:watching',
  },
  /** The git pane (shared/git.ts): reads, and fetches or pulls on a press, by repository id. */
  git: {
    /** renderer -> main, fire and forget: keep a repository's state current. */
    subscribe: 'git:subscribe',
    unsubscribe: 'git:unsubscribe',
    /** main -> renderer: a GitState. */
    update: 'git:update',
    /** Main opens a folder picker; the page never hands over a path. */
    pick: 'git:pick',
    recent: 'git:recent',
    diff: 'git:diff',
    commit: 'git:commit',
    log: 'git:log',
    open: 'git:open',
    reveal: 'git:reveal',
    watching: 'git:watching',
    /** A fetch or a fast-forward pull (shared/git-sync.ts). */
    sync: 'git:sync',
  },
  /** The LOG WATCH pane (shared/logwatch/): log files followed by id, read only where they grew. */
  logwatch: {
    /** renderer -> main, fire and forget: follow a file in an encoding (LogSubscribeRequest). */
    subscribe: 'logwatch:subscribe',
    unsubscribe: 'logwatch:unsubscribe',
    /** main -> renderer: a LogWatchEvent. */
    event: 'logwatch:event',
    /** Main opens a file picker; the page never hands over a path. */
    pick: 'logwatch:pick',
    describe: 'logwatch:describe',
    recent: 'logwatch:recent',
    /** The dialect a file is read in, or null for detection. */
    setFormat: 'logwatch:set-format',
    /** What EXPLAIN would send, put together in main. */
    preview: 'logwatch:preview',
    explain: 'logwatch:explain',
    cancelExplain: 'logwatch:cancel-explain',
    /** main -> renderer: a LogExplainEvent. */
    explained: 'logwatch:explained',
    watching: 'logwatch:watching',
  },
  /**
   * The DISK MAP pane (shared/diskmap/, docs/diskmap.md §8): roots by main's id, nodes by names
   * from the root; a scan only on a press, one at a time across the app.
   */
  diskmap: {
    roots: 'diskmap:roots',
    /** Main opens a folder picker; the page never hands over a path. */
    pickFolder: 'diskmap:pick-folder',
    /** renderer -> main, fire and forget: a pane of the root is open, or closed. */
    hold: 'diskmap:hold',
    release: 'diskmap:release',
    /** renderer -> main, fire and forget: follow the board while a pane of the root is seen. */
    subscribe: 'diskmap:subscribe',
    unsubscribe: 'diskmap:unsubscribe',
    /** main -> renderer: a DiskMapBoard. */
    board: 'diskmap:board',
    scan: 'diskmap:scan',
    pause: 'diskmap:pause',
    resume: 'diskmap:resume',
    stop: 'diskmap:stop',
    view: 'diskmap:view',
    reveal: 'diskmap:reveal',
    copyPath: 'diskmap:copy-path',
    forget: 'diskmap:forget',
    watching: 'diskmap:watching',
  },
  /** The AI chat pane (shared/ai.ts). A key goes to main and never comes back. */
  ai: {
    /** What the page may know of each provider's key (AiProviderStatus[]). */
    providers: 'ai:providers',
    /** main -> renderer: the same, after a key was set or removed. */
    providersChanged: 'ai:providers-changed',
    setKey: 'ai:set-key',
    removeKey: 'ai:remove-key',
    /** Asks a provider which models it has (AiModelsResult). */
    models: 'ai:models',
    /** The conversations, newest first (ChatSummary[]). */
    chats: 'ai:chats',
    /** main -> renderer: the list after any change. */
    chatsChanged: 'ai:chats-changed',
    create: 'ai:create',
    remove: 'ai:remove',
    /** Opens the system's save dialog and writes the conversation as markdown. */
    export: 'ai:export',
    /** renderer -> main, fire and forget: a pane is showing this conversation. */
    subscribe: 'ai:subscribe',
    unsubscribe: 'ai:unsubscribe',
    /** The conversation and its run as they stand, for a second pane on the same page. */
    snapshot: 'ai:snapshot',
    /** main -> renderer: a ChatEvent, to the pages showing that conversation. */
    event: 'ai:event',
    /** Adds a message (or asks again) and starts the answer. */
    send: 'ai:send',
    /** renderer -> main, fire and forget: end the answer being written. */
    stop: 'ai:stop',
    /** Diagnostics: the conversations an answer is being written for. */
    active: 'ai:active',
    /** A file's bytes into a draft (AttachResult): never a path. */
    attach: 'ai:attach',
    /** The files waiting in a draft (AttachmentView[]). */
    pending: 'ai:pending',
    /** Takes one file out of a draft; answers the rest. */
    detach: 'ai:detach',
    /** Empties a draft. */
    discard: 'ai:discard',
    /** The small pictures of a conversation's images, by attachment id. */
    thumbs: 'ai:thumbs',
    /**
     * SKY's ASK: one sentence read into a search, no conversation kept (AiAskResult).
     * The only channel of this pane's, and only when the user presses SEND.
     */
    askSky: 'ai:ask-sky',
  },
  /** The ELEC system pane (shared/elec.ts): deliberations put to the providers of `ai`. */
  elec: {
    /** The deliberations, newest first (SessionSummary[]). */
    sessions: 'elec:sessions',
    /** main -> renderer: the list after any change. */
    sessionsChanged: 'elec:sessions-changed',
    /** Puts a motion to the council as the settings seat it; answers the new deliberation's id. */
    submit: 'elec:submit',
    remove: 'elec:remove',
    /** Opens the system's save dialog and writes the deliberation as markdown. */
    export: 'elec:export',
    /** renderer -> main, fire and forget: a pane is showing this deliberation. */
    subscribe: 'elec:subscribe',
    unsubscribe: 'elec:unsubscribe',
    /** The deliberation and its answers as they stand, for a second pane on the same page. */
    snapshot: 'elec:snapshot',
    /** main -> renderer: an ElecEvent, to the pages showing that deliberation. */
    event: 'elec:event',
    /** renderer -> main, fire and forget: end the deliberation, keeping what was written. */
    stop: 'elec:stop',
    /** Diagnostics: the deliberations being voted. */
    active: 'elec:active',
  },
  quakes: {
    /** renderer -> main, fire and forget: a quakes pane wants the list kept current. */
    subscribe: 'quakes:subscribe',
    unsubscribe: 'quakes:unsubscribe',
    /** The current QuakeState, without keeping anything alive. */
    state: 'quakes:state',
    /** main -> renderer: a QuakeState, whenever it changes. */
    update: 'quakes:update',
    /** main -> renderer: earthquakes and a tsunami to announce (QuakeAlert). */
    alert: 'quakes:alert',
  },
  audio: {
    /** renderer -> main, fire and forget: a spectrum pane is showing. */
    spectrumSubscribe: 'audio:spectrum-subscribe',
    spectrumUnsubscribe: 'audio:spectrum-unsubscribe',
    /** main -> renderer: a SpectrumUpdate, to subscribers only. */
    spectrum: 'audio:spectrum',
    /** renderer -> main, fire and forget: restore the muted monitor the spectrum records. */
    restoreMonitor: 'audio:restore-monitor',
    /** renderer -> main, fire and forget: a mixer pane is showing. */
    mixerSubscribe: 'audio:mixer-subscribe',
    mixerUnsubscribe: 'audio:mixer-unsubscribe',
    /** main -> renderer: a MixerUpdate, to subscribers only. */
    mixer: 'audio:mixer',
    /** renderer -> main, fire and forget: a MixerCommand, validated in main. */
    mixerCommand: 'audio:mixer-command',
  },
  /** The hidden audio capture window -> main; heard from that window's contents only. */
  audioCapture: {
    frame: 'audio-capture:frame',
    status: 'audio-capture:status',
    /** main -> the capture window, with the `tracks` stand-in only: the WAV to play, or null. */
    track: 'audio-capture:track',
  },
  plugins: {
    /** The plugins folder and every plugin found in it (PluginCatalog). */
    catalog: 'plugins:catalog',
    /** main -> renderer: the catalog after a change in the folder. */
    changed: 'plugins:changed',
    openFolder: 'plugins:open-folder',
    /** Picks a folder and copies the plugin in it into the plugins folder. */
    install: 'plugins:install',
    /** A plugin's ctx.fetch, checked against its grant in main. */
    fetch: 'plugins:fetch',
    storageLoad: 'plugins:storage-load',
    /** One ctx.storage change; answers false when it would pass the limit. */
    storageSet: 'plugins:storage-set',
    signIn: 'plugins:sign-in',
    signOut: 'plugins:sign-out',
    /** renderer -> main, fire and forget: a plugin's sign-in worked; close its window. */
    closeSignIn: 'plugins:close-sign-in',
    /** main -> renderer: a plugin's sign-in session changed (its id). */
    session: 'plugins:session',
    /** renderer -> main, fire and forget: a system notification for a plugin. */
    notify: 'plugins:notify',
    /** Deletes a plugin's stored data and session. */
    forget: 'plugins:forget',
  },
  /** Web panes (docs/architecture.md section 5.4), addressed by pane id. */
  web: {
    /** Creates or takes over the pane's view and answers its WebState. */
    open: 'web:open',
    /** renderer -> main, fire and forget: show the view at a rectangle. */
    show: 'web:show',
    /** Hides the view; answers a snapshot of it when asked for one. */
    hide: 'web:hide',
    /** renderer -> main, fire and forget: a WebCommand. */
    command: 'web:command',
    /** renderer -> main, fire and forget: the pane is gone; destroy its view. */
    close: 'web:close',
    /** The pane ids main holds views for, for the workspace's reaper. */
    list: 'web:list',
    /** renderer -> main, fire and forget: a WebAppearance for every view. */
    appearance: 'web:appearance',
    /** renderer -> main, fire and forget: put the keyboard in the pane's page. */
    focus: 'web:focus',
    /** renderer -> main, fire and forget: take the keyboard back from any page. */
    focusWorkspace: 'web:focus-workspace',
    /**
     * renderer -> main, fire and forget: the shortcut action ids that do nothing now, whose keys
     * a focused web page keeps (shared/shortcut-applies.ts). Forgotten when the page goes.
     */
    leaveToPage: 'web:leave-to-page',
    /** Deletes the web panes' cookies, storage and cache. */
    clearData: 'web:clear-data',
    /** main -> renderer: a WebState. */
    state: 'web:state',
    /** main -> renderer: a shortcut pressed in a page (its action id). */
    shortcut: 'web:shortcut',
    /** main -> renderer: a fresh picture of a hidden view, which has changed under its pane. */
    snapshot: 'web:snapshot',
    /** main -> renderer: a page took the keyboard (its pane id). */
    focused: 'web:focused',
  },
  /** Notes (notes.json); main owns the text, a pane holds only which note it shows. */
  notes: {
    /** The whole file. */
    list: 'notes:list',
    create: 'notes:create',
    /** Replaces a note's body; answers the stored note, with its new revision. */
    save: 'notes:save',
    remove: 'notes:remove',
    /** Opens the system's save dialog and writes the note as markdown. */
    export: 'notes:export',
    /** main -> renderer: the whole file after any change, including a hand edit. */
    changed: 'notes:changed',
  },
  /** Tasks (tasks.json) and their reminders. */
  tasks: {
    list: 'tasks:list',
    add: 'tasks:add',
    update: 'tasks:update',
    remove: 'tasks:remove',
    /** Removes every completed task in a list; answers how many went. */
    clearCompleted: 'tasks:clear-completed',
    addList: 'tasks:add-list',
    renameList: 'tasks:rename-list',
    removeList: 'tasks:remove-list',
    /** main -> renderer: the whole file after any change. */
    changed: 'tasks:changed',
    /** main -> renderer: a TaskReminder, when one comes due. */
    remind: 'tasks:remind',
  },
  /** Alarms (alarms.json): a time of day announced whether or not a pane is open. */
  alarms: {
    list: 'alarms:list',
    add: 'alarms:add',
    update: 'alarms:update',
    remove: 'alarms:remove',
    /** main -> renderer: the whole file after any change. */
    changed: 'alarms:changed',
    /** main -> renderer: an AlarmRing, when one goes off. */
    ring: 'alarms:ring',
  },
  launcher: {
    list: 'launcher:list',
    icon: 'launcher:icon',
    launch: 'launcher:launch',
    /** main -> renderer: a background rescan found a different application list. */
    changed: 'launcher:changed',
  },
  /** The STEAM pane (docs/steam.md §11.3): one board, read only while a pane is seen. */
  steam: {
    /** renderer -> main, fire and forget: keep the board current. */
    subscribe: 'steam:subscribe',
    unsubscribe: 'steam:unsubscribe',
    /** main -> renderer: a SteamBoard. */
    update: 'steam:update',
    art: 'steam:art',
    launch: 'steam:launch',
    diagnostics: 'steam:diagnostics',
    watching: 'steam:watching',
    pickRoot: 'steam:pick-root',
    clearRoot: 'steam:clear-root',
    lookAgain: 'steam:look-again',
  },
  fs: {
    readDir: 'fs:read-dir',
    drives: 'fs:drives',
    /** renderer -> main, fire and forget: report changes to a directory. */
    watch: 'fs:watch',
    unwatch: 'fs:unwatch',
    /** main -> renderer: a watched directory changed. */
    changed: 'fs:changed',
  },
  weather: {
    /** renderer -> main, fire and forget: keep an office's forecast up to date. */
    subscribe: 'weather:subscribe',
    unsubscribe: 'weather:unsubscribe',
    /** main -> renderer: a WeatherUpdate. */
    update: 'weather:update',
    offices: 'weather:offices',
    watching: 'weather:watching',
  },
  pty: {
    create: 'pty:create',
    /** Renderer asks for the MessagePort of a session; main replies on `port`. */
    attach: 'pty:attach',
    /** main -> preload, carrying the transferred MessagePort. */
    port: 'pty:port',
    dispose: 'pty:dispose',
    list: 'pty:list',
  },
} as const

/**
 * Messages sent over a session's MessagePort.
 *
 * Output travels as `Uint8Array` in a `data` message rather than a string, so
 * nothing re-encodes the stream on the way through. Everything else is small
 * and infrequent.
 */
export type PtyPortMessage =
  | { t: 'data'; chunk: Uint8Array }
  | { t: 'exit'; code: number; signal: number | undefined }
  | { t: 'cwd'; cwd: string | null }
  | { t: 'commandEnd'; exitCode: number | null; durationMs: number }
  | { t: 'integrationUnavailable' }

/** Messages the renderer sends back up the same port. */
export type PtyPortRequest =
  | { t: 'write'; data: string }
  | { t: 'resize'; cols: number; rows: number }
  /** The scrollback cleared (Ctrl+Shift+K): main's copy too, or an attach would bring it back. */
  | { t: 'clear' }
