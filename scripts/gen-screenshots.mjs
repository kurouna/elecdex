/**
 * README screenshots (docs/screenshots/*.jpg): the layout presets
 * (shared/layout-presets.ts), each in a theme of its own, in a clean demo profile, so
 * no personal paths, Start Menu entries or files appear. Live data (markets, weather,
 * quakes, the stations' orbits) comes from the real services; what would show someone
 * else's pages or this machine - the web panes, feeds, sockets, sound, agents, notes -
 * is made up.
 *
 * Windows only, as written: the demo home is under C:/Users/Public. Run
 * `npm run build` first, then `npm run gen:screenshots`; name shots to take only those
 * (`npm run gen:screenshots -- elecdex-media`).
 *
 * The calculator (elecdex-sci) is an SCI-128 unit answering a line typed on the PC's keys.
 * The PLAY-320's games (elecdex-play, -play-air, -play-drill, -play-fighter) are played by
 * a scripted pad (demo-play-kit.mjs's, and elecfighter below), with no gamepad of this machine
 * reaching the page.
 *
 * Shots for posting (`social-elec-sitting`, `social-elec-approved`, `social-ethernet-popup`,
 * `social-paper-cockpit`, `social-paper-earth`, `social-black-translate`, `social-aws-forward`,
 * `social-github-forward`, `social-markets-forward` and `social-black-battery`, the last four each with an `-alone`,
 * and `social-light-steam` with an `-alone`) are taken only when named,
 * as PNG into release/social, which is not committed: the ELEC system pane alone,
 * so nothing of the machine is in them.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron as electron } from '@playwright/test'
import { startCouncil } from './demo-beats.mjs'
import {
  claudeFolder,
  demoRepository,
  dropFolder,
  gitRepos,
  HOME,
  keepOrbits,
  PROJECT,
  prepareHome,
  REMOTE,
  REPO_ID,
  remoteBehind,
  SESSION,
  seedOrbits,
} from './demo-fixtures.mjs'
import {
  DEADLOCK as DEADLOCK_LINE,
  history,
  LOG_ID,
  live,
  logFiles,
  PAYMENT_FAILED as PAYMENT_LINE,
} from './demo-logfeed.mjs'
import {
  airTakeOff,
  drillDig,
  drillStart,
  lanceStart,
  lanceWeave,
  noGamepads,
  padOf,
} from './demo-play-kit.mjs'
import { STEAM_SHOT_GAMES } from './gen-steam-art.mjs'
import { starHistory } from './github-stars.mjs'
import { deskFiles, mediaStandIn, presetTrees, withState } from './preset-shots.mjs'

const OUT = path.resolve('docs/screenshots')
const SOCIAL = path.resolve('release/social')
const MAIN = path.resolve('out/main/index.js')
/** The shots named on the command line, or every shot. */
const only = process.argv.slice(2)
const W = 1600
const H = 900

mkdirSync(OUT, { recursive: true })

prepareHome()

const launcherItems = [
  { name: 'Terminal', target: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' },
  { name: 'Command Prompt', target: 'C:\\Windows\\System32\\cmd.exe' },
  { name: 'Explorer', target: 'C:\\Windows\\explorer.exe' },
  { name: 'Notepad', target: 'C:\\Windows\\System32\\notepad.exe' },
  { name: 'Calculator', target: 'C:\\Windows\\System32\\calc.exe' },
  { name: 'Task Manager', target: 'C:\\Windows\\System32\\taskmgr.exe' },
  { name: 'elecdex on GitHub', target: 'https://github.com/kurouna/elecdex' },
]

/*
 * Trees for the shots that are not presets (the AI chat and ELEC panes). The presets'
 * own come from the built app (preset-shots.mjs), since a script cannot import the
 * TypeScript source.
 */
let nextId = 0
const pane = (widget) => ({ kind: 'pane', id: `p${nextId++}`, widget })
const split = (direction, children, sizes) => ({
  kind: 'split',
  id: `s${nextId++}`,
  direction,
  children,
  sizes,
})

/*
 * The ai preset: two AI chat panes and the council, all talking to one stand-in served from this
 * machine: no model, no key and no service is involved, and what is "said" is written here. It
 * speaks the OpenAI dialect the way Ollama does. A unit of the council is told by the name in its
 * system prompt; a chat answers by the question asked, the top pane's second answer slowly, so
 * the shot catches it arriving.
 */
const CHAT = [
  {
    ask: 'How do I watch a folder for changes in Node.js?',
    answer: [
      'Use `fs.watch` on the folder, and keep a poll on the modification time as a fallback - some editors save by renaming a temporary file over the original, which a watcher on the file itself never sees.',
      '',
      '```js',
      "import { watch } from 'node:fs'",
      '',
      'const watcher = watch(dir, { persistent: false }, (event, name) => {',
      "  if (name === 'settings.json') reload()",
      '})',
      '```',
      '',
      '- **Watch the folder**, not the file.',
      '- **Debounce**: one save is often several events.',
    ].join('\n'),
  },
  {
    ask: 'And how do I debounce those events?',
    answer: [
      'Keep one timer per key and start it again on every event, so only the last of a burst runs:',
      '',
      '```js',
      'const timers = new Map()',
      '',
      'function debounced(key, fn, ms = 150) {',
      '  clearTimeout(timers.get(key))',
      '  timers.set(key, setTimeout(fn, ms))',
      '}',
      '```',
      '',
      'A hundred and fifty milliseconds is enough for an editor that writes a file in two steps, and short enough that the reload still feels immediate.',
    ].join('\n'),
  },
]

/** The text of a request's last user message. */
function lastAsk(body) {
  const messages = body.messages ?? []
  const last = messages.filter((m) => m.role === 'user').at(-1)?.content
  return typeof last === 'string' ? last : ''
}

function aiStandIn(pace = 25) {
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (piece) => {
      raw += piece
    })
    req.on('end', () => {
      const body = JSON.parse(raw)
      const system = String(body.messages?.[0]?.content ?? '')
      const unit = /UNIT-\d/.exec(system)?.[0]
      const ask = lastAsk(body)
      const chat = CHAT.find((turn) => turn.ask === ask) ?? CHAT[0]
      const answer = unit !== undefined ? VOTES[unit] : chat.answer
      const wait = unit === undefined && chat === CHAT[1] ? 110 : pace
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const pieces = answer.match(/.{1,12}/gs) ?? []
      const step = () => {
        const piece = pieces.shift()
        if (piece === undefined) {
          const usage =
            unit !== undefined
              ? { prompt_tokens: 214, completion_tokens: 71 }
              : { prompt_tokens: 38, completion_tokens: 212 }
          res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`)
          res.end('data: [DONE]\n\n')
          return
        }
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)
        setTimeout(step, wait)
      }
      step()
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

/** The chats of a layout, each on a provider of its own, in order (the last one for any more). */
function chatsOn(tree, providers) {
  let at = 0
  const visit = (node) => {
    if (node.kind !== 'pane') return { ...node, children: node.children.map(visit) }
    if (node.widget !== 'aichat') return node
    const provider = providers[Math.min(at++, providers.length - 1)]
    return { ...node, state: { ...node.state, provider } }
  }
  return { ...tree, root: visit(tree.root) }
}

/*
 * The ELEC system pane, alone in the middle column so the council has the room it is drawn for,
 * its three units voting through the same kind of stand-in: each answers
 * by the unit its system prompt names, as Ollama would stream it, and the council approves 2-1.
 */
const elecLayout = {
  version: 1,
  root: split(
    'row',
    [
      split(
        'column',
        ['clock', 'sysinfo', 'cpu', 'memory', 'disk', 'toplist', 'netstat', 'throughput'].map(pane),
        [0.04, 0.125, 0.19, 0.12, 0.116, 0.189, 0.055, 0.165],
      ),
      pane('elec'),
      split(
        'column',
        ['globe', 'markets', 'weather', 'calendar'].map(pane),
        [0.3, 0.25, 0.22, 0.23],
      ),
    ],
    [0.18, 0.64, 0.18],
  ),
}

/*
 * The CHIP-8 pane in the middle column, running T8NKS from chip8Archive (CC0): an XO-CHIP
 * title screen in four shades of the theme's accent, with the keypad and CORE beside it.
 */
const chip8Layout = {
  version: 1,
  root: split(
    'row',
    [
      split(
        'column',
        ['clock', 'sysinfo', 'cpu', 'memory', 'disk', 'toplist', 'netstat', 'throughput'].map(pane),
        [0.04, 0.125, 0.19, 0.12, 0.116, 0.189, 0.055, 0.165],
      ),
      { ...pane('chip8'), state: { view: 'run', program: 'archive/t8nks' } },
      split(
        'column',
        ['globe', 'markets', 'weather', 'calendar'].map(pane),
        [0.3, 0.25, 0.22, 0.23],
      ),
    ],
    [0.18, 0.64, 0.18],
  ),
}

const LOGWATCH_ANSWER = [
  '**Two separate problems, one likely cause.**',
  '',
  '1. `ECONNRESET` from **payments**: the payment service closed the connection mid-request. Bursts like this usually mean it restarted, or its load balancer dropped idle sockets.',
  '2. The **deadlock on `stock`**: two transactions lock rows in a different order - likely charge retries overlapping with stock updates.',
  '',
  '**Check** the payment service’s restarts at that time; retry with backoff, and lock `stock` rows in one order (by id) in both paths.',
].join('\n')

/**
 * Errors coming fast, then a deadlock and a failed charge chosen (a click, Ctrl+click) and
 * EXPLAINed; the shot is taken once the answer is in, the burst still lit.
 */
async function explaining(page) {
  // Off the stream: a pointer resting on it holds the stream where it is (NEW below).
  await page.mouse.move(W / 2, 4)
  live.burst(14_000)
  await page.waitForTimeout(4500)
  live.queue.push(DEADLOCK_LINE(), PAYMENT_LINE())
  await page.waitForTimeout(800)
  const rows = page.getByTestId('logwatch-row')
  await rows.filter({ hasText: 'deadlock' }).last().click()
  await rows
    .filter({ hasText: 'ECONNRESET' })
    .last()
    .click({ modifiers: ['Control'] })
  await page.getByTestId('logwatch-explain-open').click()
  await page.getByTestId('logwatch-explain-send').click()
  await page.mouse.move(W / 2, 4)
  await page
    .getByTestId('logwatch-explain-answer')
    .filter({ hasText: 'one order' })
    .waitFor({ timeout: 20_000 })
  await page.getByTestId('logwatch-lamp').filter({ hasText: 'ERROR BURST' }).waitFor()
  await page.waitForTimeout(600)
}

/*
 * The ELEC-16 pane in the middle column in the CLASSIC skin, with CORE beside it: SINEWAVE
 * from its SOFT CARD (the machine's own program), typed in as a person would.
 */
const elec16Layout = {
  version: 1,
  root: split(
    'row',
    [
      split(
        'column',
        ['clock', 'sysinfo', 'cpu', 'memory', 'disk', 'toplist', 'netstat', 'throughput'].map(pane),
        [0.04, 0.125, 0.19, 0.12, 0.116, 0.189, 0.055, 0.165],
      ),
      { ...pane('elec16'), state: { skin: 'classic', tab: 'core' } },
      split(
        'column',
        ['globe', 'markets', 'weather', 'calendar'].map(pane),
        [0.3, 0.25, 0.22, 0.23],
      ),
    ],
    [0.18, 0.64, 0.18],
  ),
}

/** Switched on and asleep at BASIC's prompt, SINEWAVE loaded and run, a still frame of it. */
async function sinewave(page) {
  // The first: a layout may have a calculator beside it, the same widget.
  const device = page.getByTestId('elec16').first()
  await device.waitFor()
  await page.waitForFunction(
    () => document.querySelector('[data-testid=elec16]')?.getAttribute('data-asleep') === 'true',
    null,
    { timeout: 20_000 },
  )
  await device.focus()
  await page.keyboard.type('load "sinewave"', { delay: 30 })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  await page.keyboard.type('run', { delay: 30 })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(4000)
  await page.mouse.move(W / 2, H / 6)
}

/*
 * ELEC-16 PLAY: a PLAY-320 unit with a game in its slot in the middle column, the panel beside it
 * on the tab named; the game started and played for a while. Each game's shot has a body, a
 * colour and a theme of its own, so the README shows the range.
 */
const playLayout = (state) => ({
  version: 1,
  root: split(
    'row',
    [
      split(
        'column',
        ['clock', 'sysinfo', 'cpu', 'memory', 'disk', 'toplist', 'netstat', 'throughput'].map(pane),
        [0.04, 0.125, 0.19, 0.12, 0.116, 0.189, 0.055, 0.165],
      ),
      { ...pane('elec16'), state: { unit: 'u1', ...state } },
      split(
        'column',
        ['globe', 'markets', 'weather', 'calendar'].map(pane),
        [0.3, 0.25, 0.22, 0.23],
      ),
    ],
    [0.18, 0.64, 0.18],
  ),
})

/** The profile's unit: a PLAY-320 with the bundled `cart` in its slot. */
const playUnit = (cart) => (dir) => {
  mkdirSync(path.join(dir, 'elec16'), { recursive: true })
  const unit = { id: 'u1', name: 'UNIT 1', clock: 4, model: 'play-320', autoOff: 10, xram: 512 }
  writeFileSync(
    path.join(dir, 'elec16', 'units.json'),
    JSON.stringify({ version: 1, units: [{ ...unit, cart, created: 0 }] }),
  )
}

/** The profile's unit: an SCI-128 calculator, its RAM new. */
const sciUnit = (dir) => {
  mkdirSync(path.join(dir, 'elec16'), { recursive: true })
  const unit = { id: 'u1', name: 'SCI 1', clock: 4, model: 'sci-128', autoOff: 10, xram: 0 }
  writeFileSync(
    path.join(dir, 'elec16', 'units.json'),
    JSON.stringify({ version: 1, units: [{ ...unit, created: 0 }] }),
  )
}

/**
 * The calculator answering sin(45)+1/2 in 2D with its exact form, (1+√2)/2: typed on the PC's
 * keys (s for SIN, f for a/b) as a person would, a key a moment.
 */
async function sciAnswer(page) {
  await atStartScreen(page)
  await typeSciAnswer(page)
}

/** sin(45)+1/2 typed into the focused calculator, a key a moment, the pointer out of the way. */
async function typeSciAnswer(page) {
  for (const key of ['s', '4', '5', ')', '+', '1', 'f', '2', 'Enter']) {
    await page.keyboard.press(key)
    await page.waitForTimeout(150)
  }
  await page.waitForTimeout(600)
  await page.mouse.move(W / 2, H / 6)
}

/** The preset's SCI-128 pane, the pocket ELEC-16 beside it being the same widget. */
const sciTab = (pane) => pane.widget === 'elec16' && pane.state?.fresh === 'sci-128'

/** A preset's calculator, its new unit asleep at its line, answering sin(45)+1/2. */
async function sciInPreset(page) {
  const sci = page.locator('[data-testid=elec16]', { has: page.getByTestId('elec16-sci-device') })
  await sci.waitFor()
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid=elec16-sci-device]')
        ?.closest('[data-testid=elec16]')
        ?.getAttribute('data-asleep') === 'true',
    null,
    { timeout: 20_000 },
  )
  await sci.focus()
  await typeSciAnswer(page)
}

/** The machine focused, a moment after it has come up at its start screen. */
async function atStartScreen(page) {
  const device = page.getByTestId('elec16')
  await device.waitFor()
  await page.waitForTimeout(2000)
  await device.focus()
  return (ms) => page.waitForTimeout(ms)
}

/** The LANCE on screen: a column of the play area lit pale blue for most of its height. */
function lanceBurning(canvas) {
  const data = canvas.getContext('2d').getImageData(48, 16, 224, 272).data
  const lit = new Array(224).fill(0)
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] > 150 && data[i + 1] > 190 && data[i + 2] > 230) lit[(i / 4) % 224]++
  }
  return Math.max(...lit) > 90
}

/**
 * ELECLANCE on EASY: the ship weaving and shooting through the first enemies, then the LANCE
 * held - still held as the shot is taken, the moment it burns up the screen.
 */
async function eleclance(page) {
  const wait = await atStartScreen(page)
  await lanceStart(page, wait)
  await wait(3500)
  await lanceWeave(page, wait, 8_000, { lanceEvery: 1000 })
  const pad = padOf(page, wait)
  await pad.down('KeyZ')
  await pad.hold('ArrowRight', 250)
  // The LANCE takes a moment to charge after the last shots, then burns up to the first enemy.
  const screen = page.getByTestId('elec16-play-screen')
  for (let k = 0; k < 60 && !(await screen.evaluate(lanceBurning)); k++) await wait(50)
  await wait(150)
  await page.mouse.move(W / 2, H / 6)
}

/**
 * ELECAIRCOMBAT: from the title to the first sortie, the ace ahead and closing head-on; the gun
 * held, and a missile away once it is locked - the shot taken as it flies, the box red.
 */
async function airCombat(page) {
  const wait = await atStartScreen(page)
  await airTakeOff(page, wait)
  const pad = padOf(page, wait)
  await wait(100)
  await pad.down('KeyZ')
  await wait(700)
  await pad.hold('KeyX', 100)
  await wait(220)
  await page.mouse.move(W / 2, H / 6)
}

/** The well's flash: a group lit gold before it goes (a chain), in the colours it cycles. */
function flashing(canvas) {
  const data = canvas.getContext('2d').getImageData(88, 0, 144, 288).data
  let lit = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] >= 231 && data[i + 1] === 222 && data[i + 2] >= 140) lit++
  }
  return lit > 250
}

/**
 * ELECDRILL on EASY: digging down through the first strata, side digs now and then; the shot
 * taken as a group lights up to go, after fifteen seconds of it.
 */
async function elecdrill(page) {
  const wait = await atStartScreen(page)
  await drillStart(page, wait)
  await drillDig(page, wait, 15_000)
  const screen = page.getByTestId('elec16-play-screen')
  const pad = padOf(page, wait)
  for (let k = 0; k < 60 && !(await screen.evaluate(flashing)); k++) {
    await pad.hold(k % 6 === 5 ? 'KeyZ' : 'KeyX', 160)
    for (let t = 0; t < 4 && !(await screen.evaluate(flashing)); t++) await wait(60)
  }
  await page.mouse.move(W / 2, H / 6)
}

/** A blow landing: the one struck flashes white (wire and fill), as the spark bursts. */
function striking(canvas) {
  const data = canvas.getContext('2d').getImageData(0, 40, 320, 210).data
  let lit = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) lit++
  }
  return lit > 40
}

/**
 * ELECFIGHTER: from the boot log through the title, the controls and the select (S4 OUTBOX) to
 * the first fight; walking in and blows against the first program - the shot taken as a blow
 * lands, after about eight seconds of it.
 */
async function elecfighter(page) {
  const wait = await atStartScreen(page)
  const pad = padOf(page, wait)
  // START: the boot log, START past it to the title, START for the menu, A for VERSUS CPU, the
  // controls the first time (START past them), the select.
  for (const [key, ms] of [
    ['Enter', 1500],
    ['Enter', 1500],
    ['Enter', 600],
    ['KeyZ', 900],
    ['Enter', 1200],
    ['ArrowLeft', 900],
    ['KeyZ', 2200],
    ['KeyZ', 2600],
  ])
    await pad.hold(key, 120).then(() => wait(ms))
  const screen = page.getByTestId('elec16-play-screen')
  // Walk in, a light punch, a heavy kick; walk in, a heavy punch, back, a light kick, a heavy
  // kick (one key at a time: the pad holds one).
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
  const start = Date.now()
  for (let k = 0; Date.now() - start < 30_000; k++) {
    if (Date.now() - start > 8_000 && (await screen.evaluate(striking))) break
    const [key, ms] = moves[k % moves.length]
    await pad.hold(key, ms)
    for (let t = 0; t < 3 && !(await screen.evaluate(striking)); t++) await wait(50)
    if (Date.now() - start > 8_000 && (await screen.evaluate(striking))) break
  }
  await page.mouse.move(W / 2, H / 6)
}

/** A program brought back after a start waits paused: P runs it, for its title screen to draw. */
async function playing(page) {
  await page.getByTestId('chip8-run').waitFor()
  await page.getByTestId('chip8').focus()
  await page.keyboard.press('KeyP')
  await page.waitForTimeout(7000)
  await page.mouse.move(W / 2, H / 3)
}

const MOTION = 'Should we move the team to a four-day working week next quarter?'
const VOTES = {
  'UNIT-1':
    'The trials we have point one way: output per hour rose and costs fell with the office days. The risk is in customer hours, which a rota can cover.\nVERDICT: APPROVE\nCONFIDENCE: 78',
  'UNIT-2':
    'Those on hourly contracts would lose pay unless the change protects them, and **nothing in the motion does**. Fairness first, then the long weekend.\nVERDICT: REJECT\nCONFIDENCE: 64',
  'UNIT-3':
    'People are tired. A long weekend is the kind of promise that makes a team want to stay - it feels right, and it would be felt.\nVERDICT: APPROVE\nCONFIDENCE: 85',
}

function elecStandIn(pace = 25) {
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (piece) => {
      raw += piece
    })
    req.on('end', () => {
      const system = JSON.parse(raw).messages?.[0]?.content ?? ''
      const answer = VOTES[/UNIT-\d/.exec(system)?.[0] ?? 'UNIT-1']
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const pieces = answer.match(/.{1,12}/gs) ?? []
      const step = () => {
        const piece = pieces.shift()
        if (piece === undefined) {
          const usage = { prompt_tokens: 214, completion_tokens: 71 }
          res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`)
          res.end('data: [DONE]\n\n')
          return
        }
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)
        setTimeout(step, pace)
      }
      step()
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

async function deliberating(page) {
  const elec = page.locator('[data-testid=pane][data-widget=elec]')
  const input = elec.getByTestId('elec-input')
  await input.fill(MOTION)
  await input.press('Enter')
  await elec.getByTestId('elec-outcome').waitFor()
  // The resolution has powered on, and the stamps have landed.
  await page.waitForTimeout(1500)
}

/** The council sitting: one vote each way is in, ETHOS's still landing, and PATHOS, which decides it, is answering. */
async function sitting(page) {
  const elec = page.locator('[data-testid=pane][data-widget=elec]')
  const input = elec.getByTestId('elec-input')
  await input.fill(MOTION)
  await input.press('Enter')
  await elec.locator('[data-testid=elec-unit][data-unit="2"][data-state=rx]').waitFor()
  await page.waitForTimeout(600)
}

/** Asks a question in one chat pane and waits for the answer to be whole. */
async function ask(chat, question) {
  const input = chat.getByTestId('aichat-input')
  await input.fill(question)
  await input.press('Enter')
  await chat.getByTestId('aichat-usage').last().waitFor()
}

/** Made-up release notes, translated in the TRANSLATE shots by the stand-in engine. */
const RELEASE_NOTES = [
  'Release notes',
  'The metrics collector now runs in its own process, so a slow disk never holds up the window.',
  'Panes behind a tab stop reading what they do not chart, and take it up again as soon as they are shown.',
  'Translation runs on this PC: nothing you translate leaves this machine.',
].join('\n\n')

/** TRANSLATE through the tests' stand-in llama-server at =demo, with a model file in place. */
const TRANSLATE_STAND_IN = {
  env: {
    ELECDEX_LLAMA_SERVER: path.resolve('tests/e2e/support/llama-stub.mjs'),
    ELECDEX_LLAMA_STUB_MODE: 'demo',
    ELECDEX_HF_BASE_URL: 'http://127.0.0.1:9',
    ELECDEX_LLAMA_RELEASES_URL: 'http://127.0.0.1:9',
  },
  prepare: (dir) => {
    const models = path.join(dir, 'translate', 'models', 'plamo3-2b-q4km')
    mkdirSync(models, { recursive: true })
    writeFileSync(path.join(models, 'plamo-3-translate-2b-Q4_K_M.gguf'), 'x')
  },
}

/** The release notes translated, and their round trips scored. */
async function translating(page) {
  const source = page.locator('[data-testid=translate-source]')
  await source.fill(RELEASE_NOTES)
  await source.press('Control+Enter')
  await page.locator('[data-testid=translate-trip-score]').nth(3).waitFor({ timeout: 30_000 })
}

/** The council decided, the release notes translated, and the chat's second answer arriving. */
async function conversing(page) {
  const chats = page.locator('[data-testid=pane][data-widget=aichat]')
  await deliberating(page)
  await translating(page)
  await ask(chats.nth(0), CHAT[0].ask)
  const input = chats.nth(0).getByTestId('aichat-input')
  await input.fill(CHAT[1].ask)
  await input.press('Enter')
  // Far enough into the second answer for its code to be on screen, not so far that it is over.
  await page.waitForTimeout(3000)
  // Over the title strip: a pointer resting on a pane would show its buttons.
  await page.mouse.move(W / 2, 4)
}

/**
 * The window as JPEG, web panes included. A web pane is a view of its own laid over the
 * page (architecture.md §5.4), so the page's screenshot has a hole where it is: main
 * takes each view's picture, and the page lays them over its own on a canvas.
 */
async function withWebViews(app, page, clip = undefined) {
  const views = await app.evaluate(async ({ BrowserWindow }) => {
    const out = []
    for (const win of BrowserWindow.getAllWindows()) {
      for (const view of win.contentView.children) {
        if (!('webContents' in view) || !view.getVisible()) continue
        const image = await view.webContents.capturePage()
        out.push({ bounds: view.getBounds(), png: image.toPNG().toString('base64') })
      }
    }
    return out
  })
  if (views.length === 0) return page.screenshot({ type: 'jpeg', quality: 88, clip })
  const shot = (await page.screenshot({ type: 'png', clip })).toString('base64')
  const jpeg = await page.evaluate(
    async ({ shot, views, at }) => {
      const load = (png) =>
        new Promise((resolve, reject) => {
          const image = new Image()
          image.onload = () => resolve(image)
          image.onerror = reject
          image.src = `data:image/png;base64,${png}`
        })
      const base = await load(shot)
      const canvas = document.createElement('canvas')
      canvas.width = base.naturalWidth
      canvas.height = base.naturalHeight
      const scale = base.naturalWidth / (at?.width ?? window.innerWidth)
      const context = canvas.getContext('2d')
      context.drawImage(base, 0, 0)
      for (const { bounds, png } of views) {
        const image = await load(png)
        const { x, y, width, height } = bounds
        const dx = x - (at?.x ?? 0)
        const dy = y - (at?.y ?? 0)
        context.drawImage(image, dx * scale, dy * scale, width * scale, height * scale)
      }
      return canvas.toDataURL('image/jpeg', 0.88).split(',')[1]
    },
    { shot, views, at: clip ?? null },
  )
  return Buffer.from(jpeg, 'base64')
}

async function shoot(
  theme,
  name,
  {
    extra,
    layout,
    env,
    settings,
    social,
    prepare,
    save = true,
    paneOnly = null,
    fullscreen = false,
    claude = false,
  } = {},
) {
  const named = only.includes(name) || (name.startsWith('pane-') && only.includes('panes'))
  if (only.length > 0 && !named) return
  const dir = mkdtempSync(path.join(tmpdir(), 'elecdex-readme-'))
  const agents = agentsFolder(claude)
  if (layout) writeFileSync(path.join(dir, 'layout.json'), JSON.stringify(layout))
  prepare?.(dir)
  seedOrbits(dir)
  writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({
      theme,
      sound: { enabled: false },
      updates: { check: false },
      launcher: { showSystem: false, items: launcherItems },
      ...settings,
    }),
  )
  // Full screen (a preset whose calculator shows only its LCD in a smaller window): the app as
  // it starts, on this display; else a window of W x H.
  const windowed = fullscreen ? [] : ['--windowed']
  const app = await electron.launch({
    args: [MAIN, ...windowed, '--no-intro', `--user-data-dir=${dir}`, '--lang=en-US'],
    // Run from the demo home: PowerShell writes a module cache relative to it.
    cwd: HOME,
    env: {
      ...process.env,
      USERPROFILE: HOME,
      HOMEPATH: '\\Users\\Public\\Documents\\elecdex-demo',
      HOME,
      // A made-up Wi-Fi link in every shot: never this machine's network or addresses.
      ELECDEX_WIFI_STUB: 'demo',
      // And a made-up wired link: never this machine's adapters or addresses.
      ELECDEX_ETHER_STUB: 'demo',
      // A made-up clipboard history (the desk shot): never what this machine has copied.
      ELECDEX_CLIPBOARD_STUB: 'demo',
      ELECDEX_NOWPLAYING_STUB: 'demo',
      // A made-up Docker engine (the dev layout): never this machine's containers.
      ELECDEX_DOCKER_STUB: 'demo',
      // A stand-in gh and aws (the cloud panes): never this machine's CLIs, accounts or the network.
      ELECDEX_CLOUD_STUB: 'demo',
      // Their public status stays off the network too: a closed port, no incident band.
      ELECDEX_AWS_STATUS_URL: 'http://127.0.0.1:9/aws',
      ELECDEX_GITHUB_STATUS_URL: 'http://127.0.0.1:9/github',
      // A made-up GPU: never this machine's adapter or its load.
      ELECDEX_GPU_STUB: 'demo',
      ELECDEX_BATTERY_STUB: 'demo',
      // Made-up drives scanned in memory (DISK MAP): never this machine's disks or folder names.
      ELECDEX_DISKMAP_STUB: 'demo',
      // Steam is looked for only in the made-up folder a shot names: never this machine's games.
      ELECDEX_STEAM_STUB: '1',
      // A stand-in power-save blocker: a shot never keeps this machine awake.
      ELECDEX_AWAKE_STUB: '1',
      ...agents.env,
      ...env,
    },
  })
  const page = await app.firstWindow()
  await noGamepads(page)
  if (!fullscreen) {
    await app.evaluate(
      ({ BrowserWindow }, [w, h]) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.setContentSize(w, h)
        win.center()
      },
      [W, H],
    )
  }
  await page.waitForTimeout(4000)
  const terminal = page
    .locator('[data-testid=pane][data-widget=terminal]:not(.hidden) .xterm-helper-textarea')
    .first()
  // A layout may have no shell at all (the ELEC shot gives the middle column to its pane).
  if ((await terminal.count()) > 0) {
    await terminal.focus()
    await page.keyboard.type(`cd "${PROJECT}"; Get-ChildItem -Name`)
    await page.keyboard.press('Enter')
  }
  // Long enough for markets, weather and the globe to fill in.
  await page.waitForTimeout(25000)
  await page.mouse.move(W / 2, H / 3)
  // The status bar hides half a second after the pointer leaves the bottom edge,
  // where a real pointer over the window may have left it.
  await page.waitForTimeout(1000)
  if (extra) await extra(page)
  if (!save) {
    // The shot's own pictures were written by `extra` (the skins' crops).
  } else if (paneOnly !== null) {
    const box = await page
      .locator(`[data-testid=pane][data-pane-id=${paneOnly}]`)
      .first()
      .boundingBox()
    const clip = { x: box.x, y: box.y, width: box.width, height: box.height }
    writeFileSync(path.join(OUT, `${name}.jpg`), await withWebViews(app, page, clip))
  } else if (social) {
    mkdirSync(SOCIAL, { recursive: true })
    await page.screenshot({ path: path.join(SOCIAL, `${name}.png`), type: 'png' })
  } else {
    writeFileSync(path.join(OUT, `${name}.jpg`), await withWebViews(app, page))
  }
  await app.close()
  keepOrbits(dir)
  dropFolder(dir)
  agents.drop()
}

/**
 * The made-up Claude Code folder the AI AGENT pane reads, for a shot that asks for it
 * (`claude`): made only for a shot taken, and taken away after it.
 */
function agentsFolder(wanted) {
  const dir = wanted ? claudeFolder() : null
  return {
    env: dir === null ? {} : { ELECDEX_CLAUDE_DIR: dir },
    drop: () => {
      if (dir !== null) dropFolder(dir)
    },
  }
}

const PRESETS = await presetTrees(MAIN)
const preset = (id) => {
  const tree = PRESETS.get(id)
  if (tree === undefined) throw new Error(`no preset ${id} in the built app`)
  return tree
}

// Each preset in a theme of its own, so the README shows every theme at work: standard is
// the default layout, which a profile without layout.json opens with.
await shoot('tron', 'elecdex-tron')
// The Wi-Fi and Ethernet timelines on their one-minute span: a shot is taken half a minute after
// the start, and five minutes of timeline would be mostly the time before it (NOT WATCHED).
await shoot('white', 'elecdex-network', {
  layout: withState(preset('network'), { wifi: { window: '1m' }, ethernet: { window: '1m' } }),
  env: { ELECDEX_SOCKETS_STUB: 'demo' },
})
await shoot('tron', 'elecdex-earth', {
  layout: withState(preset('earth'), { orbit: { starlink: true } }),
})
// Development: a coding agent at work and what it has changed, all of it made up for the shot.
if (only.length === 0 || only.includes('elecdex-dev')) {
  demoRepository()
  await shoot('phosphor', 'elecdex-dev', {
    layout: withState(preset('dev'), {
      agents: { open: SESSION },
      git: { repo: REPO_ID, graph: 'all', listWidth: 0.46 },
    }),
    claude: true,
    prepare: gitRepos,
    // A rest on the merged branch's commit: the card with the whole of it.
    extra: async (page) => {
      await page
        .locator('[data-testid=git-commit]', { hasText: 'bright in sunlight' })
        .hover({ position: { x: 120, y: 10 } })
      await page.getByTestId('git-card').waitFor()
      await page.waitForTimeout(900)
    },
  })
}
// The Paper theme at work: the same development shot, with the shell printing the demo history
// and changes in colour, so the terminal's ladder of greys shows.
if (only.length === 0 || only.includes('elecdex-paper')) {
  demoRepository()
  await shoot('paper', 'elecdex-paper', {
    layout: withState(preset('dev'), {
      agents: { open: SESSION },
      git: { repo: REPO_ID, graph: 'all', listWidth: 0.46 },
    }),
    claude: true,
    prepare: gitRepos,
    extra: async (page) => {
      // The preset keeps its shell behind the containers: bring that tab forward.
      const shell = await page.evaluate(() => {
        const hosts = [...document.querySelectorAll('[data-testid=tabs-host]')]
        const host = hosts.find((h) => h.querySelector('[data-widget=docker]'))
        return host?.querySelector('[data-testid=pane][data-widget=terminal]')?.dataset.paneId
      })
      await page.locator(`[data-testid=tab][data-pane-id="${shell}"]`).click({ delay: 20 })
      await page.waitForTimeout(1500)
      await page
        .locator(`[data-testid=pane][data-pane-id="${shell}"] .xterm-helper-textarea`)
        .focus()
      await page.keyboard.type(
        `cd "${PROJECT}"; Clear-Host; git -c color.ui=always log --graph --oneline --decorate -6; git -c color.ui=always status -s`,
      )
      await page.keyboard.press('Enter')
      await page.mouse.move(W / 2, 4)
      await page.waitForTimeout(2500)
    },
  })
}
// Media: stand-ins for YouTube and X, a made-up feed behind, the demo sound on the spectrum.
if (only.length === 0 || only.includes('elecdex-media')) {
  const standIn = await mediaStandIn()
  await shoot('white', 'elecdex-media', {
    // X in front, as the preset has it; sixteen bands on the spectrum.
    layout: withState(preset('media'), {
      rss: { feeds: [standIn.feedUrl] },
      spectrum: { bands: 16 },
    }),
    env: { ELECDEX_AUDIO_STUB: 'demo', ELECDEX_WEB_HOMES: standIn.homes },
  })
  standIn.server.close()
}
// desk: its calculator in front of the utility pane, answering in its exact form.
await shoot('paper', 'elecdex-desk', {
  layout: withState(preset('desk'), {}, sciTab),
  prepare: deskFiles,
  extra: sciInPreset,
  fullscreen: true,
})
// cockpit: the CLUSTER pane where the system column would be, given a full minute so its
// lanes run edge to edge, the pointer over the shell so no figure's card is open.
const cockpit = {
  layout: withState(preset('cockpit'), { wifi: { window: '1m' }, ethernet: { window: '1m' } }),
  extra: async (page) => {
    await page.mouse.move(W * 0.35, H * 0.9)
    await page.waitForTimeout(35_000)
    // Off the second, so the clock's digits are not caught rolling in.
    await page.waitForTimeout(1000 - (Date.now() % 1000) + 450)
  },
}
await shoot('black', 'elecdex-cockpit', cockpit)
// The layouts dialog on a first start: every preset on the shelf, the first ten on the number keys.
await shoot('tron', 'elecdex-layouts', {
  env: { ELECDEX_SEED_LAYOUTS: '1' },
  extra: async (page) => {
    await page.keyboard.press('Control+Shift+KeyG')
    await page.getByTestId('layouts-preset').first().waitFor()
    await page.waitForTimeout(900)
  },
})
await shoot('tron', 'elecdex-settings', {
  extra: async (page) => {
    await page.keyboard.press('Control+Shift+Period')
    await page.locator('[data-testid=settings-section][data-section=keyboard]').click()
    await page.waitForTimeout(600)
  },
})
// The action palette over the standard layout, found by a word that reaches several kinds of
// row: the saved layouts from a first start, the presets and the actions about layouts.
await shoot('tron', 'elecdex-palette', {
  env: { ELECDEX_SEED_LAYOUTS: '1' },
  extra: async (page) => {
    await page.keyboard.press('Control+Shift+KeyP')
    await page.getByTestId('action-palette-filter').fill('layout')
    await page.locator('[data-testid=action-palette-row]').first().waitFor()
    await page.waitForTimeout(900)
  },
})
// The ai preset: a chat on a local server, TRANSLATE on the stand-in engine, and the council,
// all answered by stand-ins.
if (only.length === 0 || only.includes('elecdex-ai')) {
  const standIn = await aiStandIn()
  const baseUrl = `http://127.0.0.1:${standIn.address().port}/v1`
  const providers = [{ id: 'ollama', name: 'Ollama', kind: 'openai', baseUrl, model: 'qwen3:14b' }]
  await shoot('business-dark', 'elecdex-ai', {
    layout: withState(chatsOn(preset('ai'), ['ollama']), {
      translate: { srcLang: 'en', tgtLang: 'ja', form: 'polite', roundTrip: true },
    }),
    settings: { ai: { providers }, translate: { live: false } },
    ...TRANSLATE_STAND_IN,
    extra: conversing,
  })
  standIn.close()
}
if (only.length === 0 || only.includes('elecdex-elec')) {
  const standIn = await elecStandIn()
  const provider = {
    id: 'ollama',
    name: 'Ollama',
    kind: 'openai',
    baseUrl: `http://127.0.0.1:${standIn.address().port}/v1`,
    model: 'qwen3:14b',
  }
  await shoot('tron', 'elecdex-elec', {
    layout: elecLayout,
    settings: { ai: { providers: [provider] } },
    extra: deliberating,
  })
  standIn.close()
}
// retro: its calculator in front of the pocket ELEC-16 and the CHIP-8, answering in its exact
// form with its panel open (CORE: the ROM running), the demo sound on the spectrum's sixteen
// bands under them.
await shoot('tron', 'elecdex-retro', {
  layout: withState(preset('retro'), { elec16: { panel: true } }, sciTab),
  env: { ELECDEX_AUDIO_STUB: 'demo' },
  extra: sciInPreset,
  fullscreen: true,
})
// cloud: AWS STATUS and GITHUB STATUS on their stand-ins (a made-up account, a made-up gh user),
// in Business Light, so the light ground's legibility is in the gallery too.
await shoot('business-light', 'elecdex-cloud', {
  layout: withState(preset('cloud'), { aws: { regions: ['ap-northeast-1', 'us-east-1'] } }),
  // A month of stars, so the REPOS tiles draw their line (github-stars.mjs).
  prepare: starHistory,
  extra: async (page) => {
    await page.getByTestId('aws-forgotten-row').first().waitFor()
    await page.mouse.move(W / 2, 4)
    await page.waitForTimeout(900)
  },
})
// blank: no pane at all, the add-pane picker open over it for the first one.
await shoot('amber', 'elecdex-blank', {
  layout: preset('blank'),
  extra: async (page) => {
    await page.getByTestId('workspace-empty-add').click()
    await page.getByTestId('pane-picker-item').first().waitFor()
    await page.mouse.move(W / 2, 4)
    await page.waitForTimeout(900)
  },
})
await shoot('amber', 'elecdex-chip8', { layout: chip8Layout, extra: playing })
await shoot('tron', 'elecdex-elec16', { layout: elec16Layout, extra: sinewave })
/*
 * CODE's WRITE (docs/elec16-write.md): the pocket's CODE view filling the window, words sent to a
 * stand-in speaking the OpenAI dialect as Ollama does - no model, no key, its program written
 * here. Its first answer has an error e16c refuses, so the shot shows the fix taken and READY.
 */
const WRITE_GAME = `// ONE KEY: press SPACE when the star is inside the brackets. Q or BRK quits.
const COLS: u16 = 40

let x: u16 = 0
let hits: u16 = 0
let miss: u16 = 0

function waitTicks(n: u16): void {
  const start = peek16(0xff30)
  while (wrap16(peek16(0xff30) - start) < n) {}
}

function put(col: u16, c: u16): void {
  locate(col, 3)
  putc(c)
}

function status(): void {
  locate(0, 5)
  puts(str('HIT '))
  putnum(hits)
  puts(str('  MISS '))
  putnum(miss)
}

export function main(): void {
  poke16(0xff2c, 0)
  cls()
  puts(str('ONE KEY  SPACE:HIT  Q:QUIT'))
  status()
  for (;;) {
    if (keyWaiting()) {
      const k = getkey()
      if (k === 0x03 || k === 0x51 || k === 0x71) break
      if (k === 0x20) {
        if (x >= 18 && x <= 21) hits++
        else miss++
        status()
        if (miss >= 3) break
      }
    }
    put(x, 0x20)
    x = x >= COLS - 1 ? 0 : x + 1
    put(17, 0x5b)
    put(22, 0x5d)
    put(x, 0x2a)
    waitTicks(60)
  }
  locate(0, 1)
  puts(str('GAME OVER'))
  poke16(0xff2c, 5)
}`

function writeStandIn() {
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (piece) => {
      raw += piece
    })
    req.on('end', () => {
      const body = JSON.parse(raw)
      const fixing = lastAsk(body).includes('did not compile')
      // The first answer divides with `/`, which e16c refuses; the fix is the program as it is.
      const code = fixing ? WRITE_GAME : WRITE_GAME.replace('waitTicks(60)', 'waitTicks(120 / 2)')
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const pieces = `\`\`\`ts\n${code}\n\`\`\``.match(/.{1,24}/gs) ?? []
      const step = () => {
        const piece = pieces.shift()
        if (piece === undefined) {
          const usage = { prompt_tokens: 2611, completion_tokens: 402 }
          res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`)
          res.end('data: [DONE]\n\n')
          return
        }
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)
        setTimeout(step, 15)
      }
      step()
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

if (only.length === 0 || only.includes('elecdex-elec16-write')) {
  const standIn = await writeStandIn()
  const baseUrl = `http://127.0.0.1:${standIn.address().port}/v1`
  await shoot('business-light', 'elecdex-elec16-write', {
    layout: { version: 1, root: { ...pane('elec16'), state: { skin: 'classic', panel: false } } },
    settings: {
      ai: {
        providers: [{ id: 'ollama', name: 'Ollama', kind: 'openai', baseUrl, model: 'qwen3:14b' }],
      },
    },
    extra: async (page) => {
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid=elec16]')?.getAttribute('data-asleep') === 'true',
        null,
        { timeout: 20_000 },
      )
      await page.getByTestId('elec16-view-toggle').click()
      await page.getByTestId('elec16-source').waitFor()
      await page.waitForTimeout(800)
      await page
        .getByTestId('elec16-write-words')
        .fill('a one-key game: press SPACE when the star is in the brackets')
      await page.getByTestId('elec16-write-send').click()
      await page.getByTestId('elec16-write-result').waitFor({ timeout: 60_000 })
      await page.mouse.move(W / 2, 5)
      await page.waitForTimeout(1200)
    },
  })
  standIn.close()
}
/*
 * The ELEC-16's five skins modelled in light, each a crop of the body alone with a margin of
 * the pane round it (nothing of the system column or this machine), SINEWAVE running: the five
 * on a dark theme, then GLASS again on a light one, as it follows the theme's mode.
 */
const skinLayout = {
  version: 1,
  root: { ...pane('elec16'), state: { skin: 'classic', panel: false, tab: 'tune' } },
}
async function skinCrops(page, skins, suffix = '') {
  const toggle = page.getByTestId('elec16-panel-toggle')
  for (const skin of skins) {
    await toggle.click()
    await page.locator(`[data-testid=elec16-skin][data-skin="${skin}"]`).click()
    await toggle.click()
    await page.mouse.move(W / 2, 4)
    await page.waitForTimeout(1500)
    const box = await page.getByTestId('elec16-device').boundingBox()
    const m = 28
    const clip = {
      x: box.x - m,
      y: box.y - m,
      width: box.width + 2 * m,
      height: box.height + 2 * m,
    }
    const picture = await page.screenshot({ type: 'jpeg', quality: 90, clip })
    writeFileSync(path.join(OUT, `elecdex-skin-${skin}${suffix}.jpg`), picture)
  }
}
if (only.length === 0 || only.includes('elecdex-skins')) {
  await shoot('tron', 'elecdex-skins', {
    layout: skinLayout,
    save: false,
    extra: async (page) => {
      await sinewave(page)
      await skinCrops(page, ['alloy', 'graphite', 'neo', 'mochi', 'glass'])
    },
  })
  await shoot('business-light', 'elecdex-skins', {
    layout: skinLayout,
    save: false,
    extra: async (page) => {
      await sinewave(page)
      await skinCrops(page, ['glass'], '-light')
    },
  })
}
// ELEC-16 PLAY: one shot a game, each in a body, a colour and a theme of its own.
await shoot('business-dark', 'elecdex-play', {
  layout: playLayout({ tab: 'games', playBody: 'tall', playSkin: 'coral' }),
  prepare: playUnit('ELECLANCE'),
  extra: eleclance,
})
await shoot('phosphor', 'elecdex-play-air', {
  layout: playLayout({ tab: 'core', playBody: 'wide', playSkin: 'graphite' }),
  prepare: playUnit('ELECAIRCOMBAT'),
  extra: airCombat,
})
await shoot('business-light', 'elecdex-play-drill', {
  layout: playLayout({ tab: 'mem', playBody: 'screen', playSkin: 'ivory' }),
  prepare: playUnit('ELECDRILL'),
  extra: elecdrill,
})
await shoot('business-light', 'elecdex-sci', {
  layout: playLayout({ tab: 'core', sciSkin: 'chalk' }),
  prepare: sciUnit,
  extra: sciAnswer,
})
await shoot('tron', 'elecdex-play-fighter', {
  layout: playLayout({ tab: 'games', playBody: 'screen', playSkin: 'graphite' }),
  prepare: playUnit('ELECFIGHTER'),
  extra: elecfighter,
})
/*
 * Each pane alone, for the README's Panes section (`npm run gen:screenshots -- panes`, or one
 * by its name, `pane-git`): the pane given a fixed share of the 1600x900 window - wide, medium
 * or small, as it is used - in the Tron theme, and only its own box saved. The rest of the
 * window is the calendar, never in the picture. The pane's data is the other shots' stand-ins:
 * the demo home, the made-up repository, sockets, links, Docker, clipboard, media and GPU, the
 * stand-in models; markets, weather, quakes and the stations' orbits are live.
 */
const PANE_SIZES = {
  wide: [0.62, 0.72],
  short: [0.62, 0.42],
  medium: [0.46, 0.58],
  low: [0.46, 0.36],
  band: [0.46, 0.24],
  small: [0.3, 0.5],
  little: [0.3, 0.28],
}
function aloneLayout(widget, size, state = {}) {
  const [w, h] = PANE_SIZES[size]
  const target = { ...pane(widget), state }
  return {
    target: target.id,
    layout: {
      version: 1,
      root: split(
        'column',
        [split('row', [target, pane('calendar')], [w, 1 - w]), pane('calendar')],
        [h, 1 - h],
      ),
    },
  }
}
/** A pane's state as a preset gives it (the desk's notes and tasks, the dev's agents). */
function stateIn(presetId, widget) {
  let found = {}
  const visit = (node) => {
    if (node.kind === 'pane') {
      if (node.widget === widget && Object.keys(found).length === 0) found = node.state ?? {}
      return
    }
    for (const child of node.children) visit(child)
  }
  visit(preset(presetId).root)
  return found
}
async function shootPane(widget, size, { state, name, theme = 'tron', ...options } = {}) {
  const file = `pane-${name ?? widget}`
  if (only.length > 0 && !only.includes(file) && !only.includes('panes')) return
  const { target, layout } = aloneLayout(widget, size, state)
  await shoot(theme, file, { ...options, layout, paneOnly: target })
}
/**
 * A made-up Steam for the STEAM pane's shot: the made-up games of gen-steam-art.mjs with their
 * icons, played at made-up times, one with an update waiting, in a folder of its own.
 */
function shotSteam() {
  const root = path.join(mkdtempSync(path.join(tmpdir(), 'elecdex-steam-shot-')), 'Steam')
  const apps = path.join(root, 'steamapps')
  const cache = path.join(root, 'appcache', 'librarycache')
  mkdirSync(apps, { recursive: true })
  mkdirSync(cache, { recursive: true })
  const escaped = root.replaceAll('\\', '\\\\')
  writeFileSync(
    path.join(apps, 'libraryfolders.vdf'),
    `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"${escaped}"\n\t}\n}\n`,
  )
  STEAM_SHOT_GAMES.forEach((game, i) => {
    const flags = i === 3 ? 6 : 4
    const played = i < 7 ? 1_765_000_000 - i * 86_400 : 0
    writeFileSync(
      path.join(apps, `appmanifest_${game.appid}.acf`),
      `"AppState"\n{\n\t"appid"\t\t"${game.appid}"\n\t"name"\t\t"${game.name}"\n\t"StateFlags"\t\t"${flags}"\n\t"installdir"\t\t"g${game.appid}"\n\t"LastPlayed"\t\t"${played}"\n\t"SizeOnDisk"\t\t"${(i + 2) * 1_300_000_000}"\n\t"InstalledDepots"\n\t{\n\t\t"${game.appid + 1}"\n\t\t{\n\t\t}\n\t}\n}\n`,
    )
    copyFileSync(
      path.resolve('tests/fixtures/steam', `${game.appid}_icon.png`),
      path.join(cache, `${game.appid}_icon.jpg`),
    )
  })
  return root
}
async function calculating(page) {
  const input = page.getByTestId('calc-input')
  for (const line of ['1280 * 1.1', '365 * 24 * 60', 'sqrt(2) * 100', '0xff + 0b1010', '2 ^ 16']) {
    await input.fill(line)
    await input.press('Enter')
    await page.waitForTimeout(250)
  }
  await page.mouse.move(W / 2, 4)
}
/** A link's timeline watched for its whole minute (the shot comes 30 s after the start). */
const aMinute = async (page) => {
  await page.mouse.move(W / 2, 4)
  await page.waitForTimeout(34_000)
}
const offCards = async (page) => {
  await page.mouse.move(W / 2, 4)
  await page.waitForTimeout(800)
}
if (only.length === 0 || only.includes('panes') || only.some((n) => n.startsWith('pane-'))) {
  await shootPane('terminal', 'wide')
  await shootPane('sysinfo', 'band')
  await shootPane('cpu', 'medium')
  await shootPane('memory', 'small')
  await shootPane('gpu', 'small')
  await shootPane('battery', 'medium', { extra: offCards })
  await shootPane('disk', 'little')
  // DISK MAP scans only on a press: the shot presses SCAN on the stand-in's C: and waits for it.
  await shootPane('diskmap', 'wide', {
    extra: async (page) => {
      const pane = page.locator('[data-testid=pane][data-widget=diskmap]').first()
      await pane.getByTestId('diskmap-notice-button').click()
      await pane.getByTestId('diskmap-largest').waitFor({ timeout: 30_000 })
      await page.mouse.move(W / 2, 4)
      await page.waitForTimeout(800)
    },
  })
  await shootPane('cluster', 'wide', {
    extra: async (page) => {
      await page.mouse.move(W / 2, 4)
      await page.waitForTimeout(35_000)
    },
  })
  await shootPane('launcher', 'band', { extra: offCards })
  await shootPane('filesystem', 'band', { extra: offCards })
  await shootPane('globe', 'medium', { env: { ELECDEX_SOCKETS_STUB: 'demo' }, extra: offCards })
  await shootPane('connections', 'wide', { env: { ELECDEX_SOCKETS_STUB: 'demo' }, extra: offCards })
  await shootPane('wifi', 'wide', { state: { window: '1m' }, extra: aMinute })
  await shootPane('ethernet', 'wide', { state: { window: '1m' }, extra: aMinute })
  if (only.length === 0 || only.includes('panes') || only.includes('pane-agents')) {
    await shootPane('agents', 'short', {
      state: { open: SESSION },
      claude: true,
      extra: offCards,
    })
  }
  await shootPane('orbit', 'wide', { state: { starlink: true }, extra: offCards })
  // A fixed night over Tokyo: taken at whatever hour the shots are made, the chart would be
  // a blue daylit circle as often as not.
  await shootPane('sky', 'wide', {
    state: {
      at: Date.parse('2026-11-29T12:00:00Z'),
      observer: {
        name: 'Tokyo',
        country: 'JP',
        lat: 35.6895,
        lon: 139.6917,
        timeZone: 'Asia/Tokyo',
      },
    },
    extra: offCards,
  })
  if (only.length === 0 || only.includes('panes') || only.includes('pane-git')) {
    demoRepository()
    await shootPane('git', 'wide', {
      state: { repo: REPO_ID, graph: 'all', listWidth: 0.46 },
      prepare: gitRepos,
      extra: offCards,
    })
  }
  await shootPane('docker', 'medium', { extra: offCards })
  await shootPane('steam', 'low', {
    settings: { steam: { root: shotSteam() } },
    extra: offCards,
  })
  await shootPane('github', 'wide', { prepare: starHistory, extra: offCards })
  await shootPane('aws', 'wide', {
    state: { regions: ['ap-northeast-1', 'us-east-1'] },
    extra: async (page) => {
      await page.getByTestId('aws-forgotten-row').first().waitFor()
      await offCards(page)
    },
  })
  if (only.length === 0 || only.includes('panes') || only.includes('pane-logwatch')) {
    const council = await startCouncil({ chat: LOGWATCH_ANSWER })
    history()
    live.start()
    await shootPane('logwatch', 'wide', {
      state: { file: LOG_ID },
      settings: council.settings,
      prepare: logFiles,
      extra: explaining,
    })
    live.stop()
    council.close()
  }
  await shootPane('markets', 'medium', { extra: offCards })
  await shootPane('weather', 'small', { extra: offCards })
  if (only.length === 0 || only.includes('panes') || only.includes('pane-aichat')) {
    const standIn = await aiStandIn()
    const provider = {
      id: 'ollama',
      name: 'Ollama',
      kind: 'openai',
      baseUrl: `http://127.0.0.1:${standIn.address().port}/v1`,
      model: 'qwen3:14b',
    }
    await shootPane('aichat', 'wide', {
      state: { provider: 'ollama' },
      settings: { ai: { providers: [provider] } },
      extra: async (page) => {
        await ask(page.locator('[data-testid=pane][data-widget=aichat]').first(), CHAT[0].ask)
        await page.mouse.move(W / 2, 4)
      },
    })
    standIn.close()
  }
  if (only.length === 0 || only.includes('panes') || only.includes('pane-elec')) {
    const standIn = await elecStandIn()
    const provider = {
      id: 'ollama',
      name: 'Ollama',
      kind: 'openai',
      baseUrl: `http://127.0.0.1:${standIn.address().port}/v1`,
      model: 'qwen3:14b',
    }
    await shootPane('elec', 'wide', {
      settings: { ai: { providers: [provider] } },
      extra: deliberating,
    })
    standIn.close()
  }
  if (
    only.length === 0 ||
    only.includes('panes') ||
    only.includes('pane-rss') ||
    only.includes('pane-web')
  ) {
    const standIn = await mediaStandIn()
    await shootPane('rss', 'low', { state: { feeds: standIn.feedUrls }, extra: offCards })
    await shootPane('web.x', 'wide', {
      name: 'web',
      env: { ELECDEX_WEB_HOMES: standIn.homes },
      extra: offCards,
    })
    standIn.server.close()
  }
  await shootPane('quakes', 'medium', { extra: offCards })
  // TRANSLATE through the tests' stand-in llama-server at =demo: real Japanese for made-up
  // release notes, their round trips scored; no model is fetched or run.
  await shootPane('translate', 'wide', {
    state: { srcLang: 'en', tgtLang: 'ja', form: 'polite', roundTrip: true },
    settings: { translate: { live: false } },
    ...TRANSLATE_STAND_IN,
    extra: async (page) => {
      await translating(page)
      await page.mouse.move(W / 2, 4)
      await page.waitForTimeout(3500)
    },
  })
  await shootPane('calc', 'small', { extra: calculating })
  await shootPane('notes', 'medium', {
    state: stateIn('desk', 'notes'),
    prepare: deskFiles,
    extra: offCards,
  })
  await shootPane('todo', 'medium', {
    state: stateIn('desk', 'todo'),
    prepare: deskFiles,
    extra: offCards,
  })
  await shootPane('timer', 'small', { extra: offCards })
  await shootPane('clipboard', 'medium', { extra: offCards })
  await shootPane('calendar', 'small', { extra: offCards })
  await shootPane('spectrum', 'medium', {
    state: { bands: 16 },
    env: { ELECDEX_AUDIO_STUB: 'demo' },
    extra: offCards,
  })
  await shootPane('mixer', 'small', { env: { ELECDEX_AUDIO_STUB: 'demo' }, extra: offCards })
  await shootPane('nowplaying', 'low', { extra: offCards })
  await shootPane('utility', 'medium', {
    state: { module: 'qr', qrKind: 'url', qrUrl: 'https://github.com/kurouna/elecdex' },
    extra: offCards,
  })
  await shootPane('chip8', 'wide', {
    state: { view: 'run', program: 'archive/t8nks' },
    extra: playing,
  })
  await shootPane('elec16', 'wide', { state: { skin: 'alloy', panel: false }, extra: sinewave })
}
// For posting: the pane alone, the council sitting and the council decided. Only when named.
for (const [name, extra, pace] of [
  ['social-elec-sitting', sitting, 110],
  ['social-elec-approved', deliberating, 25],
]) {
  if (!only.includes(name)) continue
  const standIn = await elecStandIn(pace)
  const provider = {
    id: 'ollama',
    name: 'Ollama',
    kind: 'openai',
    baseUrl: `http://127.0.0.1:${standIn.address().port}/v1`,
    model: 'qwen3:14b',
  }
  await shoot('tron', name, {
    layout: { version: 1, root: pane('elec') },
    settings: { ai: { providers: [provider] } },
    extra,
    social: true,
  })
  standIn.close()
}
/*
 * docs/elec16.md's picture (elecdex-elec16-pair), in Tron: what v0.0.48 fixed. The pocket ELEC-16 and an SCI-128 side by side in
 * the middle column, both in the Tron skin, the pocket over a shell, the system and the world on either
 * side: the pocket prints the BASIC expressions that came out wrong before, the calculator
 * works the cube root that now comes out exact.
 */
const whatsNew48Layout = {
  version: 1,
  root: split(
    'row',
    [
      split(
        'column',
        ['clock', 'sysinfo', 'cpu', 'memory', 'toplist', 'throughput'].map(pane),
        [0.05, 0.14, 0.24, 0.14, 0.23, 0.2],
      ),
      split(
        'row',
        [
          split(
            'column',
            [{ ...pane('elec16'), state: { skin: 'tron', panel: false } }, pane('terminal')],
            [0.56, 0.44],
          ),
          { ...pane('elec16'), state: { fresh: 'sci-128', skin: 'tron', panel: false } },
        ],
        [0.64, 0.36],
      ),
      split('column', ['globe', 'markets', 'weather'].map(pane), [0.4, 0.32, 0.28]),
    ],
    [0.17, 0.66, 0.17],
  ),
}

/** The pocket printing the fixed BASIC expressions, then the calculator's ∛(1000)-10. */
async function whatsNew48(page) {
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid=elec16]')].length === 2 &&
      [...document.querySelectorAll('[data-testid=elec16]')].every(
        (d) => d.getAttribute('data-asleep') === 'true',
      ),
    null,
    { timeout: 30_000 },
  )
  const sciDevice = page.getByTestId('elec16-sci-device')
  const pocket = page.locator('[data-testid=elec16]', { hasNot: sciDevice })
  const sci = page.locator('[data-testid=elec16]', { has: sciDevice })
  await pocket.focus()
  for (const line of ['PRINT INT(2.5)^2;LEN("ABC")^2', 'PRINT +-2;(-1)^1000']) {
    await page.keyboard.type(line, { delay: 30 })
    await page.keyboard.press('Enter')
    await page.waitForTimeout(500)
  }
  await sci.focus()
  // Shift+R is ∛, R's SHIFT face.
  for (const key of ['Shift+R', '1', '0', '0', '0', ')', '-', '1', '0', 'Enter']) {
    await page.keyboard.press(key)
    await page.waitForTimeout(150)
  }
  await page.waitForTimeout(800)
  await page.mouse.move(W / 2, H / 6)
}

await shoot('tron', 'elecdex-elec16-pair', { layout: whatsNew48Layout, extra: whatsNew48 })

/*
 * The README's first picture (elecdex-hero), in Tron: the dev preset at work - a coding agent's
 * session, the repository it changes, the system column beside - with two toasts in the corner:
 * a task's reminder come due, and the git pane's PUSH to a bare remote in the demo home, never a
 * real one.
 */
const DUE_TASK = 'Review the pull request for the orbit map'

/** The desk's tasks, the first due 40 s after the profile is written: its reminder lands in the shot. */
function dueSoon(dir) {
  deskFiles(dir)
  const file = path.join(dir, 'tasks.json')
  const tasks = JSON.parse(readFileSync(file, 'utf8'))
  for (const task of tasks.tasks) if (task.title === DUE_TASK) task.due = Date.now() + 40_000
  writeFileSync(file, JSON.stringify(tasks))
}

/** The reminder up, then the commit ahead of origin pushed (two presses): both toasts on screen. */
async function dueAndPushed(page) {
  const toast = page.getByTestId('toast')
  await toast.filter({ hasText: DUE_TASK }).waitFor({ timeout: 40_000 })
  const repo = page.locator('[data-testid=pane][data-widget=git]')
  await repo.getByTestId('git-head').filter({ hasText: '↑1' }).waitFor({ timeout: 20_000 })
  const push = repo.getByTestId('git-push')
  await push.click()
  await page.waitForTimeout(1200)
  await push.click()
  await toast.filter({ hasText: 'PUSHED' }).waitFor({ timeout: 30_000 })
  // Off the stack and the panes: a pointer resting on a pane would show its buttons.
  await page.mouse.move(W / 2, 4)
  await page.waitForTimeout(900)
}

if (only.length === 0 || only.includes('elecdex-hero')) {
  demoRepository()
  const remote = await remoteBehind()
  await shoot('tron', 'elecdex-hero', {
    layout: withState(preset('dev'), {
      agents: { open: SESSION },
      git: { repo: REPO_ID, graph: 'all', listWidth: 0.46 },
    }),
    claude: true,
    prepare: (dir) => {
      gitRepos(dir)
      dueSoon(dir)
    },
    extra: dueAndPushed,
  })
  remote.close()
  rmSync(path.dirname(REMOTE), { recursive: true, force: true })
}
// For posting: the cockpit and earth presets in the Paper theme, as their README shots are
// taken. Only when named.
if (only.includes('social-paper-cockpit')) {
  await shoot('paper', 'social-paper-cockpit', { ...cockpit, social: true })
}
if (only.includes('social-paper-earth')) {
  await shoot('paper', 'social-paper-earth', {
    layout: withState(preset('earth'), { orbit: { starlink: true } }),
    social: true,
  })
}
// For posting: the Ethernet pane popped up over the standard layout, on a made-up cable taking
// CRC errors, its timeline on one minute. Only when named.
if (only.includes('social-ethernet-popup')) {
  await shoot('tron', 'social-ethernet-popup', {
    env: { ELECDEX_ETHER_STUB: 'crc' },
    social: true,
    extra: async (page) => {
      await page.keyboard.press('Control+Shift+KeyA')
      const picker = page.getByTestId('pane-picker')
      await picker.locator('[data-testid=pane-picker-placement][data-placement=popup]').click()
      await picker.locator('[data-testid=pane-picker-item][data-widget=ethernet]').click()
      const popup = page.getByTestId('popup-pane')
      await popup.getByTestId('ether-name').waitFor()
      await popup.locator('[data-testid=ether-window][data-window="1m"]').click()
      // A minute of readings, so the timeline runs edge to edge.
      await page.waitForTimeout(62_000)
      await page.mouse.move(W / 2, 5)
      await page.waitForTimeout(800)
    },
  })
}
// For posting: AWS STATUS and GITHUB STATUS each brought forward (Ctrl+Shift+Z) in the cloud
// preset, in Business Light, on their stand-ins (a made-up account, a made-up gh user) and a month
// of made-up stars. Beside the whole window, `-alone` is the pane's own box, nothing of the
// machine's column in it. Only when named.
for (const [widget, ready, tab] of [
  ['aws', 'aws-rcard', null],
  ['github', 'github-tile', null],
]) {
  const name = `social-${widget}-forward`
  if (!only.includes(name)) continue
  await shoot('business-light', name, {
    layout: withState(preset('cloud'), { aws: { regions: ['ap-northeast-1', 'us-east-1'] } }),
    prepare: starHistory,
    social: true,
    extra: async (page) => {
      const pane = page.locator(`[data-testid=pane][data-widget=${widget}]`).first()
      await pane.getByTestId(ready).first().waitFor({ timeout: 30_000 })
      await pane.getByTestId('pane-zoom').click()
      await page.waitForTimeout(1500)
      if (tab !== null) {
        await pane.getByTestId(tab).click()
        await page.waitForTimeout(1200)
      }
      await page.mouse.move(W / 2, 5)
      await page.waitForTimeout(800)
      mkdirSync(SOCIAL, { recursive: true })
      await pane.screenshot({ path: path.join(SOCIAL, `${name}-alone.png`) })
    },
  })
}
// For posting: MARKETS brought forward in the default layout, in Business Light, the S&P 500's
// chart on 5D, its dividers and day labels on the trading sessions (v0.1.2). `-alone` is the
// pane's own box. Live quotes, as in the README's shots. Only when named.
if (only.includes('social-markets-forward')) {
  const name = 'social-markets-forward'
  await shoot('business-light', name, {
    social: true,
    extra: async (page) => {
      const pane = page.locator('[data-testid=pane][data-widget=markets]').first()
      await pane.locator('[data-testid=market-row][data-symbol="^GSPC"]').first().waitFor()
      await pane.getByTestId('pane-zoom').click()
      await page.waitForTimeout(1500)
      await pane
        .locator('[data-testid=market-row][data-symbol="^GSPC"] [data-testid=market-open]')
        .click()
      await pane.locator('[data-testid=markets-ranges] [data-range="5d"]').click()
      await pane.getByTestId('market-detail-chart').waitFor()
      await page.waitForTimeout(5000)
      await page.mouse.move(W / 2, 5)
      await page.waitForTimeout(800)
      mkdirSync(SOCIAL, { recursive: true })
      await pane.screenshot({ path: path.join(SOCIAL, `${name}-alone.png`) })
    },
  })
}
// For posting: BATTERY brought forward in the cockpit preset, in Black (v0.1.11), on the demo
// battery's stand-in report and live line. `-alone` is the pane's own box. Only when named.
if (only.includes('social-black-battery')) {
  const name = 'social-black-battery'
  await shoot('black', name, {
    layout: preset('cockpit'),
    social: true,
    extra: async (page) => {
      await page
        .locator('[data-testid=tab]', { hasText: /battery/i })
        .first()
        .click()
      const pane = page.locator('[data-testid=pane][data-widget=battery]').first()
      await pane.getByTestId('battery-health').waitFor({ timeout: 30_000 })
      // A pane in a tab group has no zoom button of its own: the pointer on it and the key.
      await pane.hover()
      await page.keyboard.press('Control+Shift+KeyZ')
      await page.waitForTimeout(3000)
      await page.mouse.move(W / 2, 5)
      await page.waitForTimeout(800)
      mkdirSync(SOCIAL, { recursive: true })
      await pane.screenshot({ path: path.join(SOCIAL, `${name}-alone.png`) })
    },
  })
}
// For posting: TRANSLATE in the room the standard layout gives everything but its system
// column, in the Black theme, the stand-in engine's notes translated and one paragraph of the
// translation selected, the pointer resting on it so its source and its link on the spine light
// up. Only when named.
if (only.includes('social-black-translate')) {
  const standard = preset('standard')
  const [column] = standard.root.children
  const share = standard.root.sizes[0]
  const translate = {
    kind: 'pane',
    id: 'social-translate',
    widget: 'translate',
    state: { srcLang: 'en', tgtLang: 'ja', form: 'polite', roundTrip: true },
  }
  const notes = [
    RELEASE_NOTES,
    'The TRANSLATE pane translates between 53 languages and Easy Japanese, block by block.',
    'Each block is joined to its translation on the spine, so you can see where every sentence went.',
    'Round trip puts each translation back into the source language and scores how close it comes.',
    'A glossary keeps your terms the same from one block to the next.',
  ].join('\n\n')
  await shoot('black', 'social-black-translate', {
    layout: {
      ...standard,
      root: { ...standard.root, children: [column, translate], sizes: [share, 1 - share] },
    },
    settings: { translate: { live: false } },
    ...TRANSLATE_STAND_IN,
    social: true,
    extra: async (page) => {
      const source = page.locator('[data-testid=translate-source]')
      await source.fill(notes)
      await source.press('Control+Enter')
      await page.locator('[data-testid=translate-trip-score]').nth(7).waitFor({ timeout: 60_000 })
      // The paragraph on the spine: pressed three times near its start, clear of its buttons.
      await page
        .getByTestId('translate-block')
        .nth(5)
        .click({ clickCount: 3, position: { x: 40, y: 14 } })
      await page.waitForTimeout(800)
    },
  })
}
// For posting: the STEAM pane as a tab of the standard layout's shells, brought forward, on the
// made-up Steam of the pane's own shot, in Business Light. Only when named.
if (only.includes('social-light-steam')) {
  const steam = { kind: 'pane', id: 'social-steam', widget: 'steam' }
  const standard = preset('standard')
  const addSteam = (node) => {
    if (node.kind === 'split') return { ...node, children: node.children.map(addSteam) }
    if (node.kind === 'tabs' && node.children.some((c) => c.widget === 'terminal'))
      return { ...node, children: [...node.children, steam], activeIndex: node.children.length }
    return node
  }
  await shoot('business-light', 'social-light-steam', {
    layout: { ...standard, root: addSteam(standard.root) },
    settings: { steam: { root: shotSteam() } },
    social: true,
    // `-alone` is the pane's own box at 2x, for a phone: the page drawn at twice its size, as a
    // high-density screen would, so the tiles are legible and wrap into rows. Set after the
    // whole-window shot is planned, and only for this crop.
    extra: async (page) => {
      await offCards(page)
      const pane = page.locator('[data-testid=pane][data-widget=steam]').first()
      await pane.locator('[data-testid=steam-game] img').first().waitFor()
      await page.evaluate(() => {
        document.documentElement.style.zoom = '2'
      })
      await page.waitForTimeout(1500)
      await page.mouse.move(W / 2, 5)
      mkdirSync(SOCIAL, { recursive: true })
      await pane.screenshot({ path: path.join(SOCIAL, 'social-light-steam-alone.png') })
      await page.evaluate(() => {
        document.documentElement.style.zoom = ''
      })
      await page.waitForTimeout(1500)
    },
  })
}
console.log(`wrote ${OUT}`)
