/**
 * What the introduction tours share (demo-tour.mjs, landscape; demo-tour-shorts.mjs, vertical):
 * the council's stand-in model, and the beats themselves - the ISS's card, a container stopped,
 * copies landing, a QR code typed, KEYSTREAM played, the CLUSTER pane read card by card, ELECLANCE on a PLAY-320, an ELECFIGHTER bout or an ELECAIRCOMBAT sortie on a second PLAY-320, a CHIP-8 program loaded, a motion put to the council, the themes in
 * turn - and the music the media beat plays: two of KEYSTREAM's own tracks, rendered to WAV
 * files (keystream-wav.mjs) and played by the spectrum's stand-in, so the spectrum moves with
 * what is heard and nothing of this machine's sound is captured. A tour lays
 * out its own layouts and chooses its beats; the beats do not care which frame they are in, so
 * a release that changes a pane changes its beat here, once, for both.
 */
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { PROJECT } from './demo-fixtures.mjs'
import { autoplay, KEYS, keystreamMenu, trackPlan } from './demo-keystream-kit.mjs'
import { airDogfight, airTakeOff, letGoAll } from './demo-play-kit.mjs'
import { say } from './demo-take.mjs'
import { cachedTrackWav } from './keystream-wav.mjs'

/* ---- The ELEC-16 units: the pocket computer, and PLAY-320s with ELECLANCE and ELECFIGHTER ---- */

/** The pane state of a PLAY-320's pane in a tour: the second unit, its coral body, no panel. */
export const PLAY_PANE = { unit: 'u2', playBody: 'tall', playSkin: 'coral', panel: false }
/** The third unit's pane, ELECFIGHTER or ELECAIRCOMBAT in its slot: the screen alone, filling it. */
export const FIGHT_PANE = { unit: 'u3', playBody: 'screen', playSkin: 'graphite', panel: false }

/** The fourth unit's pane: an SCI-128 calculator in its slate body, no panel. */
export const SCI_PANE = { unit: 'u4', sciSkin: 'slate', panel: false }

/** Written into the take's profile (`prepare`): the units the retro layout's two machines run. */
export function playUnits(profile, { third = 'ELECFIGHTER' } = {}) {
  mkdirSync(path.join(profile, 'elec16'), { recursive: true })
  const unit = { clock: 4, autoOff: 10, created: 0 }
  const units = [
    { ...unit, id: 'u1', name: 'UNIT 1', model: 'pocket-48' },
    { ...unit, id: 'u2', name: 'UNIT 2', model: 'play-320', xram: 512, cart: 'ELECLANCE' },
    { ...unit, id: 'u3', name: 'UNIT 3', model: 'play-320', xram: 512, cart: third },
    { ...unit, id: 'u4', name: 'SCI 1', model: 'sci-128', xram: 0 },
  ]
  writeFileSync(path.join(profile, 'elec16', 'units.json'), JSON.stringify({ version: 1, units }))
}

/* ---- The captions both cuts put at the bottom (demo-take.mjs `caption`), in English ---- */

/** What elecdex is, over the boot (`openTake`'s `opening`); the presets follow. */
export const OPENING = {
  log: 'elecdex — a sci-fi terminal emulator and system monitor',
  title: 'A modern rewrite of eDEX-UI, free and open source',
  shell: 'Shells, the machine and the world, on one screen',
}

/** A caption for each beat, by name. The vertical cut's own layouts have a few of their own. */
export const CAPTIONS = {
  presets: 'Eleven layout presets to start from',
  palette: 'Ctrl+Shift+P: find any action by typing',
  network: 'network — Wi-Fi and the cable, segment by segment',
  earth: 'earth — satellites, earthquakes and the weather',
  orbit: 'Bring a pane forward: the ISS on the ORBIT map',
  sky: 'Behind it, the sky over the same place - computed here, nothing asked of anyone',
  dev: 'dev — coding agents at work, Docker and git',
  container: 'Stop a container with two presses',
  commit: 'Every commit has its card',
  logwatch: 'LOG WATCH: logs as they grow, error bursts lit',
  cloud: 'cloud — an AWS account and GitHub, read through your own CLIs',
  queue: 'GITHUB STATUS: what waits on you, broken first',
  media: 'media — what is playing, and the sound as a spectrum',
  rss: 'RSS — your feeds in one list, each with its mark; an article a click away',
  desk: 'desk — notes, tasks and what you copied',
  qr: 'A QR code from what you type',
  keystream: 'Plugins: KEYSTREAM, a rhythm game',
  cockpit: 'cockpit — the whole machine on one pane',
  diskmap: 'DISK MAP: what fills a drive, scanned when you ask',
  steam: 'STEAM: your installed games, a click away',
  retro: 'retro — ELEC-16, a pocket computer of its own',
  skins: 'Thirteen skins, from brushed metal to clear glass',
  play: 'PLAY-320: the same machine as a game console',
  sci: 'SCI-128: a scientific calculator, its answers exact',
  chip8: 'CHIP-8, with a library of programs',
  council: 'ELEC — three AI units vote on a motion',
  themes: 'Themes, light and dark',
  outro: 'elecdex — free and open source, GPL-3.0',
  // The vertical cut: layouts of its own rather than the presets, the agents apart from Docker.
  layouts: 'Layouts of your own, a key away',
  agents: 'Coding agents at work, and git',
  copies: 'Docker, and what you copied',
  tasks: 'Tasks, and a QR code from what you type',
}

/* ---- The council's stand-in: answers as a local model streams them, no model and no key ---- */

export const MOTION = 'Should we move the team to a four-day working week next quarter?'
const VOTES = {
  'UNIT-1':
    'The trials we have point one way: output per hour rose and costs fell with the office days. The risk is in customer hours, which a rota can cover.\nVERDICT: APPROVE\nCONFIDENCE: 78',
  'UNIT-2':
    'Those on hourly contracts would lose pay unless the change protects them, and **nothing in the motion does**. Fairness first, then the long weekend.\nVERDICT: REJECT\nCONFIDENCE: 64',
  'UNIT-3':
    'People are tired. A long weekend is the kind of promise that makes a team want to stay - it feels right, and it would be felt.\nVERDICT: APPROVE\nCONFIDENCE: 85',
}

/**
 * The stand-in, listening: `settings` names it as the AI provider the council sits on. A
 * request that is not a unit's (an AI chat's) is given `chat`, when a take has one.
 */
export async function startCouncil({ chat } = {}) {
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (piece) => {
      raw += piece
    })
    req.on('end', () => {
      const first = JSON.parse(raw).messages?.[0]?.content
      const unit = /UNIT-\d/.exec(typeof first === 'string' ? first : '')?.[0]
      const answer = unit === undefined && chat !== undefined ? chat : VOTES[unit ?? 'UNIT-1']
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const pieces = answer.match(/.{1,10}/gs) ?? []
      const step = () => {
        const piece = pieces.shift()
        if (piece === undefined) {
          const usage = { prompt_tokens: 214, completion_tokens: 71 }
          res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`)
          res.end('data: [DONE]\n\n')
          return
        }
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)
        setTimeout(step, 70)
      }
      setTimeout(step, 600)
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const provider = {
    id: 'ollama',
    name: 'Ollama',
    kind: 'openai',
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    model: 'qwen3:14b',
  }
  return { settings: { ai: { providers: [provider] } }, close: () => server.close() }
}

/* ---- KEYSTREAM: the sample plugin, installed in the take's profile and played ---- */

/** The plugin's volume in the tours; the guide's notes are told apart by it. */
export const KEYSTREAM_VOLUME = 80
/** The track the tours play, on NORMAL, and the instrument it is played in (the number row's). */
const TRACK = trackPlan({
  song: 'boot-sequence',
  level: 'normal',
  volume: KEYSTREAM_VOLUME,
  jitter: 8,
})
const TRACK_INSTRUMENT = '2'

/* ---- The media beat's music: KEYSTREAM's originals, as a player would list them ---- */

/** The tracks, in the order next steps through them, and the voice each melody is played in. */
const MUSIC = [
  { id: 'boot-sequence', title: 'BOOT SEQUENCE', lead: 'lead' },
  { id: 'fever-call', title: 'FEVER CALL', lead: 'lead' },
]

/**
 * The music rendered (once; kept in the temp folder), and what a take needs for it: the
 * environment that makes the spectrum's stand-in play those files, and the tracks as the
 * media session's stand-in lists them - Windows' Media Player playing KEYSTREAM's tracks.
 */
export function prepareMusic() {
  const files = MUSIC.map((track) => cachedTrackWav(track.id, track.lead))
  return {
    env: { ELECDEX_AUDIO_STUB: 'tracks', ELECDEX_AUDIO_TRACKS: files.join(path.delimiter) },
    tracks: MUSIC.map((track, i) => ({
      app: 'Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic',
      title: track.title,
      artist: 'elecdex',
      album: 'KEYSTREAM',
      // A WAV's length: 16-bit stereo at 48 kHz after its 44-byte header.
      end: Math.floor((statSync(files[i]).size - 44) / 4 / 48000),
    })),
  }
}

/* ---- The beats ---- */

/** The built-in themes the tours end on, in turn, before the one they began in. */
const THEMES = [
  'tron',
  'amber',
  'phosphor',
  'white',
  'black',
  'business-dark',
  'business-light',
  'paper',
]

/**
 * The beats on an open take (demo-take.mjs `openTake`); `theme` is the one it began in, and
 * `music` what `prepareMusic` gave, when the take plays it.
 */
export function beats({ app, page, wait, settled, theme, music = null }) {
  /** The page's own size in CSS pixels, which a zoomed window makes larger than the window. */
  const size = () => page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  const paneOf = (widget) => page.locator(`[data-testid=pane][data-widget=${widget}]`)
  /** Presses the way a hand does: held for a moment (CLAUDE.md, test craft). */
  const press = (locator) => locator.click({ delay: 20 })
  /** The pointer out of the way: off the panes' cards and the status bar's edge. */
  const away = async () => page.mouse.move((await size()).width / 2, 4)
  /** Nothing with the keyboard: a field typed into keeps a layout's number key for itself. */
  const letGo = () => page.evaluate(() => document.activeElement?.blur())

  /** A saved layout by its number key, then the arrangement's power-on. */
  async function toLayout(slot, name) {
    say(`layout: ${name}`)
    await letGo()
    await page.keyboard.press(`Control+Shift+Digit${slot}`)
    await wait(300)
    await settled()
  }

  /** The tab named `label` brought to the front of its group, as a hand does. */
  async function toTab(label) {
    say(`tab: ${label}`)
    await press(page.getByTestId('tab').filter({ hasText: label }))
    await wait(300)
    await settled()
    await away()
  }

  /** The layouts dialog: from the row of the layout in use one row down, Enter. */
  async function throughTheDialog(name) {
    say(`dialog: down to ${name}`)
    await letGo()
    await page.keyboard.press('Control+Shift+KeyG')
    await page.getByTestId('layouts-dialog').waitFor()
    await wait(800)
    // Down the list to the row named, as a hand would: not a fixed count of rows - the vertical
    // cut's network moved to the tenth row (8d95497f) while this went on pressing ↓ once, and
    // the take landed on the next layout instead.
    const selected = () =>
      page
        .locator('[data-testid=layouts-item][aria-selected=true]')
        .getAttribute('data-name', { timeout: 2000 })
        .catch(() => null)
    for (let step = 0; step < 16 && (await selected()) !== name; step++) {
      await page.keyboard.press('ArrowDown')
      await wait(step === 0 ? 400 : 110)
    }
    if ((await selected()) !== name) throw new Error(`the layouts dialog has no row ${name}`)
    await wait(300)
    await page.keyboard.press('Enter')
    await wait(300)
    await settled()
    await away()
  }

  /**
   * The action palette (Ctrl+Shift+P): a word typed as a person would, the rows it finds held to
   * be read, then Enter on the first - a preset, a theme, an action - or Escape.
   */
  async function palette(query, { hold = 1400, enter = true } = {}) {
    say(`palette: ${query}`)
    await letGo()
    await page.keyboard.press('Control+Shift+KeyP')
    await page.getByTestId('action-palette-filter').waitFor()
    await wait(500)
    await page.keyboard.type(query, { delay: 90 })
    await page.locator('[data-testid=action-palette-row]').first().waitFor()
    await wait(hold)
    await page.keyboard.press(enter ? 'Enter' : 'Escape')
    await wait(300)
    await settled()
    await away()
  }

  /** Something in the shell a switch has just started. */
  async function shellTypes() {
    say('shell: types')
    await page
      .locator('[data-testid=pane-subtitle], [data-testid=group-subtitle]')
      .filter({ hasText: /[\\/]/ })
      .first()
      .waitFor({ timeout: 20_000 })
      .catch(() => {})
    await wait(800)
    await page
      .locator('[data-testid=pane][data-widget=terminal]:not(.hidden) .xterm-screen')
      .first()
      .click()
    await page.keyboard.type(`cd "${PROJECT}"; Get-ChildItem -Name`, { delay: 18 })
    await page.keyboard.press('Enter')
    await wait(900)
  }

  /** A pane brought forward, and put back. */
  async function forward(widget, hold = 3000, { during = null } = {}) {
    say(`${widget}: forward and back`)
    await paneOf(widget).click({ position: { x: 40, y: 60 } })
    await wait(400)
    await page.keyboard.press('Control+Shift+KeyZ')
    await wait(hold)
    // Something shown on the pane while it is forward (the ISS's card on ORBIT's map).
    if (during !== null) await during()
    await page.keyboard.press('Control+Shift+KeyZ')
    await wait(1200)
  }

  /** The pointer on the ISS on the ORBIT map, for its card. */
  async function issCard(hold = 2600) {
    const map = page.getByTestId('orbit-map')
    const box = await map.boundingBox()
    const marks = JSON.parse((await map.getAttribute('data-stations').catch(() => null)) ?? '{}')
    if (box === null || !marks.ISS) return
    say('orbit: the ISS')
    await page.mouse.move(box.x + marks.ISS[0], box.y + marks.ISS[1], { steps: 12 })
    await wait(hold)
    await away()
  }

  /**
   * The SKY tab behind ORBIT: the chart of the night over the observer, with a planet picked
   * out of the panel so the view turns to it.
   */
  async function skyChart(hold = 3200) {
    say('sky: the chart')
    await toTab('SKY')
    const pane = paneOf('sky')
    if ((await pane.count()) === 0) return
    await pane.getByTestId('sky-canvas').waitFor()
    await wait(hold)
    const planet = pane.getByTestId('sky-planet').filter({ hasText: 'Jupiter' })
    if ((await planet.count()) > 0) {
      await press(planet.first())
      await wait(1600)
    }
    await away()
  }

  /** The pointer on the Ethernet pane's LINK station, for its card: the speed, duplex and best. */
  async function etherCard(hold = 2200) {
    const link = paneOf('ethernet').locator('[data-testid=ether-station][data-station=link]')
    if ((await link.count()) === 0) return
    say('ethernet: the link card')
    await link.first().hover()
    await wait(hold)
    await away()
  }

  /** A running container stopped from its row: asked twice. */
  async function stopContainer(name = 'shop-api-1') {
    say(`docker: stop ${name}`)
    const row = page.locator(`[data-testid=docker-row][data-name="${name}"]`)
    await row.hover()
    await wait(300)
    await press(row.getByTestId('docker-stop'))
    await wait(600)
    await press(row.getByTestId('docker-stop'))
    await wait(1400)
  }

  /** The card of the demo repository's merged commit. */
  async function commitCard(hold = 2600) {
    say('git: a commit card')
    await page
      .locator('[data-testid=git-commit]', { hasText: 'bright in sunlight' })
      .hover({ position: { x: 120, y: 10 } })
    await wait(hold)
    await away()
  }

  /**
   * The LOG WATCH pane behind its tab, brought to the front on the made-up log as errors come
   * fast: `burst` set them coming a few seconds before, so ERROR BURST lights as it arrives.
   */
  async function logWatch(hold = 3000) {
    await toTab('LOG WATCH')
    await page
      .getByTestId('logwatch-lamp')
      .filter({ hasText: 'ERROR BURST' })
      .waitFor({ timeout: 6000 })
      .catch(() => {})
    await wait(hold)
  }

  /**
   * AWS STATUS and GITHUB STATUS on main's stand-in CLIs (demo-take.mjs): RESOURCES' cards with a
   * forgotten row's card read - what it bills and why it looks forgotten - then GITHUB STATUS
   * from REPOS to its QUEUE. `queued` runs as the QUEUE comes (its caption).
   */
  async function cloud(hold = 1800, { card = 2400, queue = 2200, queued = null } = {}) {
    say('aws: RESOURCES')
    const rows = page.getByTestId('aws-forgotten-row')
    await rows
      .first()
      .waitFor({ timeout: 20_000 })
      .catch(() => {})
    await wait(hold)
    if ((await rows.count()) > 1) {
      say('aws: a forgotten row')
      await rows.nth(1).hover()
      await wait(card)
      await away()
    }
    if (queued !== null) await queued()
    say('github: QUEUE')
    await press(page.getByTestId('github-tab-queue'))
    await page
      .getByTestId('github-queue-row')
      .first()
      .waitFor({ timeout: 10_000 })
      .catch(() => {})
    await away()
    await wait(queue)
  }

  /** Copies made elsewhere, landing in the clipboard history one after another. */
  async function copies(
    texts = ['https://github.com/kurouna/elecdex', '#00E5FF', 'npm run build'],
  ) {
    say('clipboard: copies land')
    for (const text of texts) {
      await app.evaluate((_electron, what) => globalThis.__elecdexClipboard.copy(what), text)
      await wait(600)
    }
  }

  /**
   * The music on, from the first track's start: the media session lists KEYSTREAM's tracks
   * and the spectrum's stand-in plays the first aloud. Called as the media layout arrives,
   * which opens the spectrum's capture window.
   */
  async function musicPlays() {
    if (music === null) return
    say('music: BOOT SEQUENCE')
    await app.evaluate((_electron, tracks) => {
      globalThis.__elecdexNowPlaying.playlist(tracks)
      globalThis.__elecdexAudio.play(0, true)
    }, music.tracks)
  }

  /** The next track, with its cover, and its music. */
  async function nextTrack(hold = 3000) {
    say('now playing: the next track')
    await press(page.getByTestId('np-next'))
    if (music !== null) await app.evaluate(() => globalThis.__elecdexAudio.play(1, true))
    await wait(hold)
  }

  /**
   * The music off as the media beat ends. The stand-in keeps the track it was told and plays
   * it to every spectrum that opens: left on, FEVER CALL came back under the retro layout's
   * spectrum, over the machines.
   */
  async function musicStops() {
    if (music !== null) await app.evaluate(() => globalThis.__elecdexAudio.play(null))
  }

  /**
   * The RSS pane behind its group's tab (v0.0.66): brought forward, its marked headlines, one
   * opened as the article view for `hold`, then closed. The feeds are the stand-in's.
   */
  async function rss(hold = 2600, { list = 1800 } = {}) {
    say('rss')
    await press(page.getByTestId('tab').filter({ hasText: /^\s*rss\s*$/i }))
    await wait(300)
    await settled()
    await away()
    const pane = paneOf('rss')
    const items = pane.getByTestId('rss-item')
    await items.first().waitFor({ timeout: 15_000 })
    await wait(list)
    await press(items.nth(1))
    await pane.getByTestId('rss-article').waitFor({ timeout: 5_000 })
    await wait(hold)
    await page.keyboard.press('Escape')
    await wait(500)
    await away()
  }

  /** An address typed into the utility pane's QR module (open on URL). */
  async function qrCode(hold = 2200) {
    say('utility: a QR code')
    await page.getByTestId('qr-url').click()
    await page.keyboard.type('https://github.com/kurouna/elecdex', { delay: 18 })
    await away()
    await wait(hold)
  }

  /**
   * KEYSTREAM: the catch laid before `arrive` brings its pane (the worker is made as it mounts),
   * the menu previewing a track or two (`previews`), then the first stretch of a track typed on
   * time (`play` ms). The catch is disarmed at the end: what the game plays after is the band's.
   */
  async function keystream(arrive, { previews = ['pixel-rush'], play = 14_000 } = {}) {
    await page.evaluate(autoplay, KEYS)
    await arrive()
    const pane = page.locator('[data-testid=plugin-pane][data-plugin=keystream]')
    await pane.and(page.locator('[data-status=ready]')).waitFor({ timeout: 20_000 })
    say('keystream: the pane takes the keys')
    await press(pane.getByTestId('plugin-canvas'))
    await wait(1800)
    const menu = keystreamMenu(page, wait)
    for (const id of previews) {
      say(`keystream: ${id}`)
      await menu.toTrack(id)
      await wait(2600)
    }
    await menu.toTrack('boot-sequence')
    await wait(900)
    say('keystream: plays')
    await menu.start('normal', TRACK_INSTRUMENT, TRACK.plan)
    // `play` counts from the first note typed, not from START: the track's count-in comes
    // first, and a hold from START once left before anything was played.
    await page
      .waitForFunction(() => window.__keystreamDemo.pressed > 0, null, { timeout: 15_000 })
      .catch(() => {})
    await wait(play)
    await page.evaluate(() => {
      window.__keystreamDemo.armed = false
    })
  }

  /**
   * CHIP-8: the library with its chosen program playing by itself, LOAD (the row's blink, the
   * view powering over), a moment of the program running, then paused - on MEM when the
   * panel is there (`mem`). `library` and `paused` are the rests on the first and the last.
   */
  async function chip8(hold = 2600, { mem = true, library = 2200, paused = 2200 } = {}) {
    const pane = paneOf('chip8')
    say('chip8: the library')
    await pane.getByTestId('chip8-detail').waitFor({ timeout: 20_000 })
    await wait(library)
    say('chip8: load')
    await press(pane.getByTestId('chip8-load'))
    await pane.getByTestId('chip8-run').waitFor()
    await away()
    await wait(hold)
    say(mem ? 'chip8: paused on MEM' : 'chip8: paused')
    await page.keyboard.press('KeyP')
    if (mem) await press(pane.locator('[data-testid=chip8-tab][data-tab=mem]'))
    await away()
    await wait(paused)
  }

  /**
   * ELEC-16: asleep at BASIC's prompt, SINEWAVE from its SOFT CARD typed in as a person would
   * (LOAD, then RUN), the waves drawn and held on screen; BRK puts it back at the prompt.
   */
  async function elec16(hold = 4500, { during = null } = {}) {
    // The first: a tour may put a PLAY-320 behind the next tab (play).
    const pane = paneOf('elec16').first()
    const machine = pane.getByTestId('elec16')
    await machine.and(page.locator('[data-asleep=true]')).waitFor({ timeout: 20_000 })
    say('elec16: LOAD "SINEWAVE", RUN')
    await press(machine)
    await page.keyboard.type('load "sinewave"', { delay: 45 })
    await page.keyboard.press('Enter')
    await wait(700)
    await page.keyboard.type('run', { delay: 45 })
    await page.keyboard.press('Enter')
    await away()
    const until = Date.now() + hold
    // Something shown while the waves run (the skins changing), then the rest of the hold.
    if (during !== null) await during(pane)
    await wait(Math.max(0, until - Date.now()))
    await machine.focus()
    await page.keyboard.press('Pause')
    await wait(600)
  }

  /**
   * The ELEC-16's skins in turn, through TUNE: the panel opened, each skin's chip pressed and
   * held, the panel folded again. A pane without room for its panel shows nothing new.
   */
  async function elec16Skins(pane, skins, each = 1400) {
    const toggle = pane.getByTestId('elec16-panel-toggle')
    await press(toggle)
    const tune = pane.getByTestId('elec16-tab').and(page.locator('[data-tab=tune]'))
    const shown = await tune.waitFor({ timeout: 2500 }).then(
      () => true,
      () => false,
    )
    if (!shown) {
      await press(toggle)
      return
    }
    await press(tune)
    await wait(500)
    for (const skin of skins) {
      say(`elec16: the ${skin} skin`)
      await press(pane.locator(`[data-testid=elec16-skin][data-skin="${skin}"]`))
      await wait(each)
    }
    await press(toggle)
    await away()
    await wait(600)
  }

  /**
   * The PLAY-320 behind the retro layout's second tab, ▶ pressed: START at the start screen loads
   * ELECLANCE, A on its title, then the ship weaving and shooting in taps and the lance held.
   * Keys are held for a few frames, as a hand would: the machine looks at the pad once a frame.
   */
  /** A key held for a few frames, as a hand would: the machine looks at the pad once a frame. */
  async function tap(key, ms = 120) {
    await page.keyboard.down(key)
    await wait(ms)
    await page.keyboard.up(key)
  }

  /**
   * The `nth` ELEC-16 tab of the retro layout brought forward, its machine resumed - started
   * behind its tab, it waits paused: coming into sight does not resume a machine - and focused.
   */
  async function toMachine(nth, settle = 1500) {
    await press(page.getByTestId('tab').filter({ hasText: 'ELEC-16' }).nth(nth))
    await wait(300)
    await settled()
    const pane = paneOf('elec16').nth(nth)
    const machine = pane.getByTestId('elec16')
    await machine.waitFor()
    const resume = pane.locator('[data-testid=elec16-pause][aria-label=resume]')
    if (await resume.isVisible()) await press(resume)
    await wait(settle)
    await machine.focus()
  }

  async function play(hold = 9000) {
    say('play-320: ELECLANCE')
    await toMachine(1)
    await tap('Enter')
    await wait(1800)
    await tap('KeyZ')
    const until = Date.now() + hold
    for (let k = 0; Date.now() < until - 1500; k++) {
      const side = k % 8 < 4 ? 'ArrowLeft' : 'ArrowRight'
      await page.keyboard.down(side)
      await tap('KeyZ')
      await wait(100)
      await page.keyboard.up(side)
    }
    await page.keyboard.down('KeyZ')
    await wait(1500)
    await page.keyboard.up('KeyZ')
    await away()
  }

  /**
   * The PLAY-320 behind the retro layout's `nth` ELEC-16 tab, ELECAIRCOMBAT in its slot (`playUnits`
   * with `third`): START, its title, controls and briefing, then the first sortie flown from
   * what its screen shows (demo-play-kit.mjs) for `hold` ms - head-on with the gun and a missile,
   * then the dogfight. Brought forward, the screen alone at its largest, and put back after.
   */
  async function aircombat(
    hold = 6000,
    { nth = 2, title = 2600, controls = 1300, briefing = 1300 } = {},
  ) {
    say('play-320: ELECAIRCOMBAT')
    await toMachine(nth, 600)
    await page.keyboard.press('Control+Shift+KeyZ')
    await wait(900)
    const pane = paneOf('elec16').nth(nth)
    await pane.getByTestId('elec16').focus()
    await airTakeOff(page, wait, { title, controls, briefing })
    say('elecaircombat: the sortie')
    await page.keyboard.down('KeyZ')
    await wait(700)
    await page.keyboard.press('KeyX')
    await wait(1600)
    await page.keyboard.up('KeyZ')
    await airDogfight(page, wait, hold, { screen: pane.getByTestId('elec16-play-screen') })
    await letGoAll(page)
    await page.keyboard.press('Control+Shift+KeyZ')
    await wait(1000)
    await away()
  }

  /**
   * The PLAY-320 behind the retro layout's `nth` ELEC-16 tab, ELECFIGHTER in its slot: START
   * loads it, START past the boot log, the title held a moment, START for the menu, A for
   * VERSUS CPU, START past the controls (shown on a unit's first bout), S4 OUTBOX chosen, A
   * past the match's introduction; then walking in and blows against the first program for
   * `hold` ms. The keys as gen-screenshots.mjs plays it (docs/elec16-elecfighter.md 3). The
   * pane is brought forward for it, the screen alone at its largest, and put back after.
   */
  async function fight(hold = 9000, { title = 1800, nth = 2 } = {}) {
    say('play-320: ELECFIGHTER')
    await toMachine(nth, 600)
    await page.keyboard.press('Control+Shift+KeyZ')
    await wait(900)
    await paneOf('elec16').nth(nth).getByTestId('elec16').focus()
    for (const [key, ms] of [
      ['Enter', 1200],
      ['Enter', title],
      ['Enter', 500],
      ['KeyZ', 800],
      ['Enter', 900],
      ['ArrowLeft', 700],
      ['KeyZ', 1700],
      ['KeyZ', 2200],
    ]) {
      await tap(key)
      await wait(ms)
    }
    say('elecfighter: the bout')
    // Walk in, a light punch, a heavy kick; walk in, a heavy punch, back, a light kick, a heavy
    // kick - one key at a time.
    const moves = [
      ['ArrowRight', 420],
      ['KeyA', 90],
      ['KeyZ', 90],
      ['ArrowRight', 260],
      ['KeyS', 90],
      ['ArrowLeft', 300],
      ['KeyX', 90],
      ['KeyZ', 90],
    ]
    const until = Date.now() + hold
    for (let k = 0; Date.now() < until; k++) {
      const [key, ms] = moves[k % moves.length]
      await tap(key, ms)
      await wait(140)
    }
    await page.keyboard.press('Control+Shift+KeyZ')
    await wait(1000)
    await away()
  }

  /**
   * The SCI-128 behind the retro layout's `nth` ELEC-16 tab: sin(45)+1/2 typed on the PC's keys
   * (s for SIN, f for a/b) a key at a time, the fraction set in 2D as it is typed, and = giving
   * (1+√2)/2, held for `hold` ms.
   */
  async function sci(hold = 2500, { nth = 3 } = {}) {
    say('sci-128: sin(45)+1/2')
    await toMachine(nth, 600)
    for (const key of ['s', '4', '5', ')', '+', '1', 'f', '2']) {
      await page.keyboard.press(key)
      await wait(220)
    }
    await wait(400)
    await page.keyboard.press('Enter')
    await away()
    await wait(hold)
  }

  /** Rests the pointer on a CLUSTER figure long enough for its card to open and be read. */
  async function clusterCard(testid, label, hold) {
    const target = page.getByTestId(testid).first()
    if ((await target.count()) === 0) return
    say(`cluster: ${label}`)
    await target.hover()
    await wait(hold)
  }

  /**
   * The CLUSTER pane, the machine on one pane: a moment for the whole of it, then the cards of
   * the CPU lane, the cores and what the machine is.
   */
  async function cluster(hold = 2000, { cards = 1800, which = ['cpu', 'cores', 'spec'] } = {}) {
    say('cluster: the machine on one pane')
    await page.getByTestId('cluster').waitFor()
    await away()
    await wait(hold)
    const CARDS = {
      cpu: ['cluster-figure-cpu', 'the CPU lane'],
      cores: ['cluster-cores-figure', 'every core'],
      spec: ['cluster-spec', 'what the machine is'],
    }
    for (const key of which) await clusterCard(...CARDS[key], cards)
    await away()
    await wait(800)
  }

  /**
   * DISK MAP on the stand-in's C:, SCAN pressed and the map filled; the pointer rested on a large
   * file for its card (`card` ms), then the map coloured by AGE (`age` ms) where the pane is
   * wide enough for its switches. 0 leaves either out.
   */
  async function diskMap(hold = 1800, { card = 1800, age = 1800 } = {}) {
    say('disk map: SCAN')
    const pane = paneOf('diskmap')
    await press(pane.getByTestId('diskmap-notice-button'))
    const map = pane.locator('[data-testid=diskmap-map] canvas')
    await map.waitFor({ timeout: 30_000 })
    await away()
    await wait(hold)
    const box = await map.boundingBox()
    if (card > 0 && box !== null) {
      say('disk map: a file, its card')
      await page.mouse.move(box.x + box.width * 0.47, box.y + box.height * 0.2, { steps: 12 })
      await wait(card)
      await away()
    }
    const byAge = pane.getByRole('button', { name: 'AGE', exact: true })
    if (age === 0 || !(await byAge.isVisible())) return
    say('disk map: by age')
    await press(byAge)
    await away()
    await wait(age)
  }

  /**
   * STEAM on the made-up library (`steamLibrary`): a tile's card read, then a game found by typing
   * and started with Enter. The stand-in only notes the launch.
   */
  async function steam(hold = 1800, { card = 1800 } = {}) {
    say('steam: the library')
    const pane = paneOf('steam')
    const games = pane.getByTestId('steam-game')
    await games.first().waitFor({ timeout: 15_000 })
    if (card > 0) {
      // The first: its card opens left of the caption at the bottom centre, all but its corner.
      await games.first().hover()
      await wait(card)
      await away()
      await wait(300)
    }
    say('steam: Glacier Line')
    await press(pane.getByTestId('steam-filter'))
    await page.keyboard.type('glacier', { delay: 80 })
    await wait(300)
    await page.keyboard.press('Enter')
    await pane
      .getByTestId('steam-status')
      .filter({ hasText: 'sent to Steam' })
      .waitFor({ timeout: 5000 })
    await away()
    await wait(hold)
  }

  /** A motion put to the council, the vote, and the resolution held on screen. */
  async function councilSits(hold = 5000) {
    say('council: a motion')
    const elec = paneOf('elec')
    await elec.getByTestId('elec-input').click()
    await page.keyboard.type(MOTION, { delay: 28 })
    await wait(400)
    await page.keyboard.press('Enter')
    await away()
    await elec.getByTestId('elec-outcome').waitFor({ timeout: 90_000 })
    say('council: resolved')
    await wait(hold)
  }

  /** Every built-in theme in turn from the status bar, back to the one the take began in. */
  async function themes(each = 1900) {
    say('themes')
    const { width, height } = await size()
    await page.mouse.move(width / 2, height - 2)
    await page.getByTestId('status-bar').and(page.locator('[data-shown=true]')).waitFor()
    await wait(600)
    const select = page.getByTestId('theme-select')
    for (const next of [...THEMES.filter((t) => t !== theme), theme]) {
      await select.selectOption(next)
      await wait(each)
    }
    await away()
  }

  return {
    paneOf,
    press,
    away,
    letGo,
    toLayout,
    toTab,
    throughTheDialog,
    palette,
    shellTypes,
    forward,
    issCard,
    skyChart,
    etherCard,
    stopContainer,
    commitCard,
    logWatch,
    cloud,
    copies,
    musicPlays,
    nextTrack,
    musicStops,
    rss,
    qrCode,
    keystream,
    chip8,
    elec16,
    elec16Skins,
    play,
    fight,
    aircombat,
    sci,
    cluster,
    clusterCard,
    diskMap,
    steam,
    councilSits,
    themes,
  }
}
