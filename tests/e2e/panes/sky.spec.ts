import { expect, type Page } from '@playwright/test'
import { test } from '../support/shared.js'
import { beside, launch, single } from '../support.js'

/**
 * The SKY pane in the running app: that it reads the bundled catalogue over app://, draws a
 * sky with stars in it, draws a different one when a layer is switched off, and draws it
 * again in another theme. Where each star lands is held by the unit tests
 * (tests/unit/sky-*.test.ts) - pixels cannot tell an arcminute.
 *
 * The pane is opened on a fixed moment over Tokyo, so the sky is the same night on every
 * machine and every run.
 */

const TOKYO = {
  name: 'Tokyo',
  country: 'JP',
  lat: 35.6895,
  lon: 139.6917,
  timeZone: 'Asia/Tokyo',
}
/** 2026-11-29 21:00 in Tokyo: a dark sky, with Orion rising and the Milky Way across it. */
const AT = Date.parse('2026-11-29T12:00:00Z')

const openSky = () =>
  launch(undefined, {
    layout: single('sky', { id: 'sky', state: { observer: TOKYO, at: AT } }),
  })

/** How much ink is on the chart: the share of sampled pixels that are not the sky's own. */
async function inked(page: Page): Promise<number> {
  return await page.getByTestId('sky-canvas').evaluate((el) => {
    const canvas = el as HTMLCanvasElement
    const ctx = canvas.getContext('2d')
    if (ctx === null) return 0
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    // The middle of the chart, where the sky is, rather than the corners outside the circle.
    const counts = new Map<string, number>()
    let samples = 0
    for (let y = Math.round(height * 0.2); y < height * 0.8; y += 2) {
      for (let x = Math.round(width * 0.2); x < width * 0.8; x += 2) {
        const i = (y * width + x) * 4
        const key = `${data[i]},${data[i + 1]},${data[i + 2]}`
        counts.set(key, (counts.get(key) ?? 0) + 1)
        samples++
      }
    }
    // The commonest colour is the empty sky; everything else is something drawn on it.
    const commonest = Math.max(...counts.values())
    return (samples - commonest) / samples
  })
}

/**
 * Where three bright stars stand on that sky, worked out with astronomy-engine apart from
 * the pane (apparent altitude and azimuth, Tokyo, 2026-11-29 21:00 JST). The chart has to
 * put something bright there: this is what tells a chart of the right sky from a chart of
 * any sky at all.
 */
const BRIGHT = [
  { name: 'Capella', alt: 50.38, az: 58.541 },
  { name: 'Vega', alt: 9.504, az: 311.54 },
  { name: 'Sirius', alt: 3.247, az: 113.146 },
]

/** The brightest pixel within `reach` CSS px of a direction, as ALL SKY places it. */
async function brightnessAt(page: Page, alt: number, az: number, reach = 7): Promise<number> {
  return await page.evaluate(
    (place) => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid=sky-canvas]')
      const ctx = canvas?.getContext('2d')
      if (canvas == null || ctx == null) return 0
      const ratio = canvas.width / canvas.clientWidth
      // The same geometry as projection.ts's ALL SKY: the zenith in the middle, the angle
      // from it as the radius, north up and east left.
      const cx = canvas.clientWidth / 2
      const cy = canvas.clientHeight / 2
      const r = Math.min(canvas.clientWidth, canvas.clientHeight) / 2 - 6 - 12
      const rad = Math.PI / 180
      const away = ((90 - place.alt) / 90) * r
      const x = (cx - away * Math.sin(place.az * rad)) * ratio
      const y = (cy - away * Math.cos(place.az * rad)) * ratio
      const span = Math.max(2, Math.round(place.reach * ratio))
      const box = ctx.getImageData(Math.round(x) - span, Math.round(y) - span, span * 2, span * 2)
      let best = 0
      for (let i = 0; i < box.data.length; i += 4) {
        best = Math.max(best, (box.data[i] ?? 0) + (box.data[i + 1] ?? 0) + (box.data[i + 2] ?? 0))
      }
      return best
    },
    { alt, az, reach },
  )
}

test.describe('the sky chart', () => {
  test('draws the bundled sky over the place the pane chose', async () => {
    const { page, close } = await openSky()
    try {
      const pane = page.locator('[data-testid=pane][data-widget=sky]')
      await expect(pane.getByTestId('sky-canvas')).toBeVisible()
      await expect(pane).toContainText('TOKYO')

      // Something was drawn, and it is not a flat rectangle.
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.02)

      // And it is THIS sky: three bright stars are where an ephemeris says they are. A
      // chart with no stars, a transposed matrix or the wrong hour fails here, which the
      // ink alone cannot see (the grid passes that on its own).
      for (const star of BRIGHT) {
        const there = await brightnessAt(page, star.alt, star.az)
        const elsewhere = await brightnessAt(page, star.alt, (star.az + 90) % 360, 2)
        expect(there, star.name).toBeGreaterThan(400)
        expect(there, star.name).toBeGreaterThan(elsewhere)
      }
    } finally {
      await close()
    }
  })

  test('draws less when a layer is switched off, and more when it is back', async () => {
    const { page, close } = await openSky()
    try {
      const pane = page.locator('[data-testid=pane][data-widget=sky]')
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.02)
      const whole = await inked(page)

      await pane.getByRole('button', { name: 'LINES' }).click()
      await pane.getByRole('button', { name: 'MILKY WAY' }).click()
      await pane.getByRole('button', { name: 'NAMES' }).click()
      await expect.poll(() => inked(page)).toBeLessThan(whole)

      const bare = await inked(page)
      await pane.getByRole('button', { name: 'LINES' }).click()
      await expect.poll(() => inked(page)).toBeGreaterThan(bare)
    } finally {
      await close()
    }
  })

  test('draws the chart again when the theme changes', async () => {
    const { page, close } = await openSky()
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.02)
      const dark = await page
        .getByTestId('sky-canvas')
        .evaluate((el) => (el as HTMLCanvasElement).toDataURL().slice(0, 2000))

      // Paper: the chart turns into a printed one, black on white (docs/sky.md section 5.2).
      await page.evaluate(() => window.elecdex.settings.patch({ theme: 'paper' }))
      await expect
        .poll(
          () =>
            page
              .getByTestId('sky-canvas')
              .evaluate((el) => (el as HTMLCanvasElement).toDataURL().slice(0, 2000)),
          { timeout: 15_000 },
        )
        .not.toBe(dark)
      await expect.poll(() => inked(page)).toBeGreaterThan(0.01)
    } finally {
      await close()
    }
  })
})

/**
 * Pointing at the sky: the card that opens over it, and the view that follows the hand.
 *
 * The numbers on the card are held by the unit tests; what only the running app can show is
 * that the thing under the pointer is the thing the card is about, that a click keeps it,
 * that Escape lets it go, and that a drag turns the view and writes it to pane state.
 */

/** Where ALL SKY puts a direction, in page coordinates. */
async function pointAt(page: Page, alt: number, az: number): Promise<{ x: number; y: number }> {
  return await page.evaluate(
    (place) => {
      const el = document.querySelector<HTMLCanvasElement>('[data-testid=sky-canvas]')
      if (el === null) return { x: 0, y: 0 }
      const box = el.getBoundingClientRect()
      const r = Math.min(el.clientWidth, el.clientHeight) / 2 - 6 - 12
      const rad = Math.PI / 180
      const away = ((90 - place.alt) / 90) * r
      return {
        x: box.left + el.clientWidth / 2 - away * Math.sin(place.az * rad),
        y: box.top + el.clientHeight / 2 - away * Math.cos(place.az * rad),
      }
    },
    { alt, az },
  )
}

test.describe('pointing at the sky', () => {
  test('opens a card for the star under the pointer, keeps it on a click, drops it on Escape', async () => {
    const { page, close } = await openSky()
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.02)
      const card = page.getByTestId('sky-card')
      await expect(card).toHaveCount(0)

      // Capella, high in the north-east on this sky.
      const at = await pointAt(page, 50.38, 58.541)
      await page.mouse.move(at.x, at.y)
      await expect(card).toContainText('Capella', { timeout: 10_000 })
      // Said with the frame it is in, which is what makes the figure usable at all.
      await expect(card).toContainText('EQ (J2000)')
      await expect(card).toContainText('(apparent)')
      await expect(card).toContainText('AIRMASS')
      await expect(page.getByTestId('sky-curve')).toBeVisible()

      // Moving off the star closes it; clicking it keeps it through the move.
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
      await page.mouse.up()
      await expect(card).toHaveAttribute('data-pinned', '')
      await page.mouse.move(at.x + 200, at.y + 120)
      await expect(card).toContainText('Capella')

      // Escape lets go of what was kept. The pointer is over the sky, so a card may open
      // again for whatever is under it - what Escape ends is the holding.
      await page.keyboard.press('Escape')
      await expect(page.locator('[data-testid=sky-card][data-pinned]')).toHaveCount(0)
    } finally {
      await close()
    }
  })

  test('turns the view with the hand, and remembers where it was left', async () => {
    const { page, close } = await launch(undefined, {
      layout: single('sky', {
        id: 'sky',
        state: { observer: TOKYO, at: AT, mode: 'view', az0: 120, alt0: 45, fov: 45 },
      }),
    })
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.01)
      const canvas = page.getByTestId('sky-canvas')
      const box = (await canvas.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
      const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      await page.mouse.move(middle.x, middle.y)
      await page.mouse.down()
      await page.mouse.move(middle.x + 180, middle.y, { steps: 8 })
      await page.mouse.up()

      // The sky went with the hand, and where it was left is written to pane state once the
      // hand lets go - not on every event of the drag (docs/sky.md section 5.4).
      const azimuth = async (): Promise<number | null> =>
        await page.evaluate(async () => {
          const tree = await window.elecdex.layout.load()
          const root = tree.root as { state?: { az0?: unknown } }
          return typeof root.state?.az0 === 'number' ? root.state.az0 : null
        })
      // It is written when the hand stops, so the first reading is still the old one.
      await expect.poll(azimuth, { timeout: 8000 }).not.toBe(120)
      const az = (await azimuth()) ?? 0
      // Dragged 180 px to the right across a 45-degree field on a wide pane: a few degrees,
      // and the sky went with the hand rather than against it.
      const turned = ((az - 120 + 540) % 360) - 180
      expect(turned).toBeLessThan(-2)
      expect(turned).toBeGreaterThan(-20)
    } finally {
      await close()
    }
  })

  test('still answers a click in ALL SKY after the view was dragged', async () => {
    // One moved drag in VIEW used to leave the pane thinking every later press was the end
    // of that drag, and nothing in ALL SKY could be picked again (phase 2 review).
    const { page, close } = await launch(undefined, {
      layout: single('sky', {
        id: 'sky',
        state: { observer: TOKYO, at: AT, mode: 'view', az0: 120, alt0: 45, fov: 45 },
      }),
    })
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.01)
      const box = (await page.getByTestId('sky-canvas').boundingBox()) ?? {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      }
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 6 })
      await page.mouse.up()

      const pane = page.locator('[data-testid=pane][data-widget=sky]')
      await pane.getByRole('button', { name: 'ALL SKY' }).click()
      await expect.poll(() => inked(page), { timeout: 10_000 }).toBeGreaterThan(0.02)
      const at = await pointAt(page, 50.38, 58.541)
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
      await page.mouse.up()
      await expect(page.locator('[data-testid=sky-card][data-pinned]')).toHaveCount(1)
    } finally {
      await close()
    }
  })
})

/**
 * The side panel, the clock along the bottom and the place the chart is drawn for. The
 * figures themselves are held by the unit tests (tests/unit/sky-night.test.ts); what only
 * the running app can show is that they arrive, that time moves when it is asked to, and
 * that choosing another place redraws everything for it.
 */
test.describe('the panel beside the chart', () => {
  test('reads the night out: the Sun, the Moon, the planets and what is coming', async () => {
    const { page, close } = await openSky()
    try {
      const panel = page.getByTestId('sky-panel')
      await expect(panel).toContainText('SUN', { timeout: 20_000 })
      await expect(panel).toContainText('MOON')
      await expect(panel).toContainText('PLANETS')
      await expect(panel).toContainText('EVENTS')
      // Tokyo in late November: the Sun is up for about ten hours.
      await expect(panel).toContainText(/RISE\s*0[5-7]:\d\d/)
      await expect(page.getByTestId('sky-dark')).toContainText(/\d\d:\d\d–\d\d:\d\d|no dark sky/)
      // Every planet is listed whatever the magnitude slider says: Neptune is 7.8.
      await expect(page.getByTestId('sky-planet')).toHaveCount(7)
      // The eclipses come after the first frame, since finding one is slow.
      await expect(page.getByTestId('sky-lunar-eclipse')).toContainText(/lunar eclipse/, {
        timeout: 20_000,
      })
    } finally {
      await close()
    }
  })

  test('moves the sky in time, and comes back to now', async () => {
    const { page, close } = await openSky()
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.02)
      const strip = page.getByTestId('sky-time')
      const shown = async () => (await strip.getByTestId('sky-when').textContent()) ?? ''
      const before = await shown()
      await strip.getByRole('button', { name: '+1d' }).click()
      await expect.poll(shown).not.toBe(before)
      // A day on and the sky is another one: the stars have moved four minutes of arc.
      await expect(page.getByTestId('sky-when')).toContainText('1440m')
      await strip.getByTestId('sky-now').click()
      await expect(page.getByTestId('sky-when')).not.toContainText('1440m')
    } finally {
      await close()
    }
  })

  test('runs time, and still has the eclipses when it stops', async () => {
    const { page, close } = await openSky()
    try {
      const strip = page.getByTestId('sky-time')
      await expect(page.getByTestId('sky-lunar-eclipse')).toContainText(/eclipse/, {
        timeout: 20_000,
      })
      const when = async () => (await page.getByTestId('sky-when').textContent()) ?? ''
      const before = await when()
      // Play: x60, and the sky moves on its own.
      await strip.getByTestId('sky-play').click()
      await expect.poll(when, { timeout: 8000 }).not.toBe(before)
      // wait: time running has no signal of its own - it is the 10 fps loop moving the
      // clock, and the point is to let several frames of it go by.
      await page.waitForTimeout(600)
      await strip.getByTestId('sky-now').click()
      // Stopped, and back to now.
      const stopped = await when()
      // wait: proving that nothing happens - the clock must not move once it is stopped.
      await page.waitForTimeout(600)
      expect(await when()).toBe(stopped)
      // The eclipse lines are still there: their lookup used to be cancelled for good by
      // anything that touched the panel inside its 400 ms (phase 3 review).
      await expect(page.getByTestId('sky-lunar-eclipse')).toContainText(/eclipse/)
      await expect(page.getByTestId('sky-solar-eclipse')).toContainText(/eclipse/)
    } finally {
      await close()
    }
  })

  test('settles at a width where the panel has to choose a side', async () => {
    // Deciding "narrow" from the canvas made the two layouts imply each other for any pane
    // of about 630 to 890 px: the class flipped on every delivery of the observer and the
    // chart redrew at frame rate for ever (phase 3 review). Half of this window is in that
    // band.
    const { page, close } = await launch(undefined, {
      layout: beside('sky', { id: 'sky', state: { observer: TOKYO, at: AT } }),
    })
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.01)
      const drawn = async () => await page.getByTestId('sky-canvas').getAttribute('data-draw-ms')
      // wait: the layout has to come to rest first, and a flip-flop has no signal - the
      // pane would simply keep redrawing.
      await page.waitForTimeout(800)
      const settled = await drawn()
      // wait: proving that nothing happens - a chart that is still redrawing writes a new
      // figure into the attribute, and a minute's boundary is further off than this.
      await page.waitForTimeout(1200)
      // A chart that is redrawing has a new figure in it; a settled one has the same.
      expect(await drawn()).toBe(settled)
    } finally {
      await close()
    }
  })

  test('draws another place when one is chosen, without asking anyone where we are', async () => {
    const { page, close } = await openSky()
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.02)
      const pane = page.locator('[data-testid=pane][data-widget=sky]')
      await pane.getByTestId('sky-observer').click()
      const picker = page.getByTestId('sky-picker')
      await expect(picker).toBeVisible()
      // The observatories a city list cannot give (docs/sky.md section 10.1).
      await expect(picker).toContainText('Mauna Kea')
      await picker.getByTestId('sky-picker-input').fill('Sydney')
      await picker.getByTestId('sky-picker-city').first().click()
      await expect(pane.getByTestId('sky-observer')).toContainText('SYDNEY', { timeout: 10_000 })
      // The southern sky: Canopus is up from Sydney at this hour and the Sun's day differs.
      await expect(page.getByTestId('sky-panel')).toContainText('SUN')
      // And nothing was asked of the operating system on the way.
      const granted = await page.evaluate(
        async () => (await navigator.permissions.query({ name: 'geolocation' })).state,
      )
      expect(granted).toBe('denied')
    } finally {
      await close()
    }
  })
})
