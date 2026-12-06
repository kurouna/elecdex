/**
 * The SKY pane on its own, for a short landscape video (X, the release notes): the whole sky
 * over one place, with English captions at the bottom.
 *
 * The take:
 *   OPEN   ALL SKY over Tokyo on a fixed November night - the catalogue, the constellations,
 *          the Milky Way and the planets, with the panel reading the night out beside it
 *   CARD   the pointer rests on Capella: both coordinate systems, the airmass, the next
 *          transit, and the night's altitude curve under it
 *   APART  Saturn Shift-clicked: the angle between the two, to a hundredth of a degree
 *   TIME   the strip runs time at x60 and x600 - the sky turns and the Moon comes up
 *   VIEW   VIEW dragged by the hand, then the wheel zooming toward the pointer
 *   MOON   FIND Moon at a three-degree field: the real size, the terminator a curve
 *   TRACK  FIND Jupiter: its path against the stars, 45 days either side, dated
 *   NIGHT  night vision, the whole pane in shades of red
 *   ASK    the fields run from the catalogue itself: the six that get highest while it is dark
 *
 * Nothing is fetched and no location is asked for - the pane computes every position from the
 * bundled catalogue and an ephemeris that runs in the page, and the observer is Tokyo, chosen
 * in the take's own layout. The moment is fixed (2026-11-29 21:00 JST) so the sky is the same
 * sky in every take; the time strip moves from there. ASK is answered by the pane's own fields,
 * with no AI provider anywhere.
 *
 * Windows only, like the other takes. Run `npm run build` first, then `npm run demo:sky`. The
 * window is 1600x900, a 16:9 frame; record the window. The take starts after the lead
 * (`--lead`, 8 s) and ends by itself in about 70 s; pass `--exit` to close the window when it
 * is over, and `--record` to record it from inside the app (scripts/demo-record.mjs; the file
 * lands in recordings/). The options are demo-take.mjs's (`takeOptions`): `--pace`, `--theme`,
 * `--shots=<dir>`, `--no-captions`.
 */
import { openTake, prepareData, say, takeOptions } from './demo-take.mjs'

const options = takeOptions({ width: 1600, height: 900, lead: 8 })

/** The observer: a city from the bundled list, as the pane's own picker offers it. */
const TOKYO = {
  name: 'Tokyo',
  country: 'JP',
  lat: 35.6895,
  lon: 139.6917,
  timeZone: 'Asia/Tokyo',
}

/** 2026-11-29 21:00 in Tokyo: a dark sky with Orion rising and the Milky Way across it. */
const AT = Date.parse('2026-11-29T12:00:00Z')

/** Where two things are at that moment, for the pointer: Capella high in the north-east, Saturn south-west. */
const CAPELLA = { alt: 50.38, az: 58.54 }
const SATURN = { alt: 51, az: 212 }

const tree = {
  version: 1,
  root: {
    kind: 'pane',
    id: 'p-sky',
    widget: 'sky',
    state: { observer: TOKYO, at: AT, mode: 'all', grid: 'horizon' },
  },
}

const { standIn } = await prepareData()
const { page, wait, settled, run, caption } = await openTake({
  items: [{ id: 'sky', name: 'sky', tree }],
  options,
  standIn,
  // No shell in this layout, so there is nothing to type into first.
  typeFirst: false,
  // The pane's own time strip is along the bottom: the caption sits above it.
  captionPlace: { bottom: '64px' },
})

const pane = page.locator('[data-testid=pane][data-widget=sky]')
const canvas = pane.getByTestId('sky-canvas')
const card = pane.getByTestId('sky-card')

/** Presses a button the way a hand does: held for a moment (CLAUDE.md, test craft). */
const press = (locator) => locator.click({ delay: 20 })

/** Where ALL SKY puts a direction, in page coordinates (the same arithmetic the pane draws with). */
const at = (place) =>
  page.evaluate((where) => {
    const el = document.querySelector('[data-testid=sky-canvas]')
    if (el === null) return { x: 0, y: 0 }
    const box = el.getBoundingClientRect()
    const r = Math.min(el.clientWidth, el.clientHeight) / 2 - 6 - 12
    const rad = Math.PI / 180
    const away = ((90 - where.alt) / 90) * r
    return {
      x: box.left + el.clientWidth / 2 - away * Math.sin(where.az * rad),
      y: box.top + el.clientHeight / 2 - away * Math.cos(where.az * rad),
    }
  }, place)

/** The middle of the chart, where the wheel and the hand take hold of the sky. */
async function middle() {
  const box = (await canvas.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The pointer off the chart, where it opens no card: the bar along the top of the pane. */
const away = async () => {
  const box = (await pane.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  await page.mouse.move(box.x + box.width / 2, box.y + 10)
}

/** One of the bar's buttons, by what it says. */
const bar = (name) => pane.getByRole('button', { name, exact: true })

/** One of the time strip's steps, by what it says. */
const step = (label) =>
  pane.getByTestId('sky-time').getByRole('button', { name: label, exact: true })

/** FIND: a name typed in and entered, which chooses the thing and says where it is. */
async function find(name) {
  const box = pane.getByTestId('sky-find')
  await box.click()
  await box.fill('')
  await page.keyboard.type(name, { delay: 60 })
  await page.keyboard.press('Enter')
}

/* ---- The take ---- */

/**
 * Two captions, not three: what the pane is, and what is in it. The take is for a feed, and
 * the chart has to be doing something within a few seconds (the lesson of demo:clock, user
 * request 2026-11-22) - what it does not fetch is said at the end instead.
 */
async function open() {
  await caption('SKY: the whole sky over one place, drawn by your own computer')
  await wait(3400)
  await caption(
    '8,920 stars from a bundled catalogue, the constellations, the Milky Way, 131 deep-sky objects',
  )
  await wait(3400)
}

async function cardOnCapella() {
  await caption(
    'Rest the pointer on something: all four coordinate systems, the airmass, the next transit',
  )
  const place = await at(CAPELLA)
  await page.mouse.move(place.x, place.y, { steps: 24 })
  await card.waitFor({ timeout: 8000 }).catch(() => {})
  await wait(3600)
  await caption('And its altitude through the night, with the dark hours shaded')
  await wait(3200)
}

async function apart() {
  await caption('Click to keep the card; Shift-click a second thing for the angle between them')
  const capella = await at(CAPELLA)
  await page.mouse.move(capella.x, capella.y)
  await page.mouse.click(capella.x, capella.y, { delay: 20 })
  await wait(1200)
  const saturn = await at(SATURN)
  await page.mouse.move(saturn.x, saturn.y, { steps: 20 })
  await page.keyboard.down('Shift')
  await page.mouse.click(saturn.x, saturn.y, { delay: 20 })
  await page.keyboard.up('Shift')
  await wait(3600)
  await page.keyboard.press('Escape')
  await away()
  await wait(600)
}

async function time() {
  await caption('The strip at the foot runs time: x60, x600, or a day a second')
  const play = pane.getByTestId('sky-play')
  await press(play)
  await wait(2600)
  await caption('At x600 the whole sky turns, and the planets walk against the stars')
  await press(play)
  await wait(6000)
  // Stopped by the strip's own buttons rather than by cycling past a day a second, which
  // runs on while the next press is found and would leave the take in daylight: every one
  // of them stops the run (TimeStrip's onoffset) and puts the moment exactly here.
  await caption('NOW brings it back; the steps move it ten minutes, an hour or a day')
  await press(pane.getByTestId('sky-now'))
  await wait(1600)
  await press(step('+1h'))
  await wait(500)
  await press(step('+1h'))
  await wait(1400)
}

async function view() {
  await caption('VIEW is a window on part of it, turned by dragging - the sky stays under the hand')
  await press(bar('VIEW'))
  await wait(1200)
  const from = await middle()
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x - 260, from.y + 60, { steps: 30 })
  await page.mouse.up()
  await wait(1800)
}

async function moon() {
  await caption('FIND takes a name, a Bayer letter, a Messier or NGC number, or a planet')
  await find('Moon')
  await wait(2600)
  await caption(
    'The wheel zooms by a fifth of the field a notch, toward whatever the pointer is on',
  )
  const here = await middle()
  await page.mouse.move(here.x, here.y)
  for (let notch = 0; notch < 16; notch++) {
    await page.mouse.wheel(0, -100)
    await wait(110)
  }
  await wait(1200)
  await caption('At three degrees the Moon is drawn at its true size, its terminator a curve')
  await wait(3600)
}

async function track() {
  await caption('Choose a planet and its path against the stars is drawn: 45 days either side')
  await find('Saturn')
  await wait(1500)
  // Back out to a field the whole path fits in.
  const here = await middle()
  await page.mouse.move(here.x, here.y)
  for (let notch = 0; notch < 13; notch++) {
    await page.mouse.wheel(0, 100)
    await wait(110)
  }
  await wait(3600)
  await caption('A station and a retrograde loop are one picture rather than a page of words')
  await wait(2800)
}

async function night() {
  // The held card let go of first: the last beats are about the whole chart.
  await page.keyboard.press('Escape')
  await away()
  await press(bar('ALL SKY'))
  await wait(1200)
  await caption(
    'Night vision: the whole pane in shades of red, so an hour of dark adaptation holds',
  )
  await press(pane.getByTestId('sky-night'))
  await wait(4200)
  await press(pane.getByTestId('sky-night'))
  await wait(800)
}

async function ask() {
  await caption('ASK answers from the catalogue itself - no model anywhere, no network')
  await press(pane.getByTestId('sky-ask-run'))
  await pane
    .getByTestId('sky-ask-row')
    .first()
    .waitFor({ timeout: 10_000 })
    .catch(() => {})
  await wait(3600)
  await caption('The six that get highest while the sky is dark tonight, and when they peak')
  await wait(3200)
  await caption('Nothing was fetched, and no location was asked for, the whole way through')
  await wait(3400)
  await caption('SKY - one of 44 panes. github.com/kurouna/elecdex')
  await wait(3600)
  await caption(null)
}

await run(async () => {
  await settled()
  await canvas.waitFor({ timeout: 20_000 })
  // The catalogue is read as the pane first opens: the sky is drawn before the first caption.
  await wait(2500)
  const started = Date.now()
  await open()
  await cardOnCapella()
  await apart()
  await time()
  await view()
  await moon()
  await track()
  await night()
  await ask()
  say(`take: ${((Date.now() - started) / 1000).toFixed(1)} s`)
})
