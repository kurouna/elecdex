import { expect, type Page } from '@playwright/test'
import { idleCpu, sizeWindow } from '../support/measure.js'
import { test } from '../support/shared.js'
import {
  type AiRequest,
  type AiStub,
  aiSettings,
  aiStub,
  firstOf,
  isChat,
  openaiProvider,
} from '../support/stubs/ai.js'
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

  test('a held card stays with the thing, and parks when the thing is not on the chart', async () => {
    // A held card used to fall back to the pointer when what it was about could not be
    // drawn - turned away from, or under the horizon - so it followed the mouse about the
    // sky and looked like a card that would not go away (docs/sky.md section 17.26).
    const { page, close } = await launch(undefined, {
      layout: single('sky', {
        id: 'sky',
        state: { observer: TOKYO, at: AT, mode: 'view', az0: 120, alt0: 45, fov: 60 },
      }),
    })
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.01)
      const pane = page.locator('[data-testid=pane][data-widget=sky]')
      const canvas = pane.getByTestId('sky-canvas')
      const card = page.getByTestId('sky-card')
      await pane.getByTestId('sky-find').fill('Vega')
      await pane.getByTestId('sky-find').press('Enter')
      await expect(card).toContainText('Vega', { timeout: 10_000 })
      await expect(page.getByTestId('sky-card-off')).toHaveCount(0)

      // Turn the view right away from it: a hundred and eighty degrees.
      await canvas.focus()
      for (let turn = 0; turn < 18; turn++) await page.keyboard.press('ArrowRight')
      await expect(page.getByTestId('sky-card-off')).toHaveCount(1)
      const box = (await canvas.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
      // Where it parked, and how far it has moved since: a card that follows the pointer
      // moves as far as the pointer does - hundreds of pixels here - while a row growing a
      // digit as the minute turns moves it a few.
      const parked = (await card.boundingBox()) ?? { x: 0, y: 0 }
      const moved = async (): Promise<number> => {
        const now = (await card.boundingBox()) ?? { x: 0, y: 0 }
        return Math.hypot(now.x - parked.x, now.y - parked.y)
      }
      await page.mouse.move(box.x + 200, box.y + 180)
      await expect(card).toContainText('Vega')
      expect(await moved()).toBeLessThan(20)
      await page.mouse.move(box.x + box.width - 120, box.y + box.height - 120)
      await expect(card).toContainText('Vega')
      expect(await moved()).toBeLessThan(20)
    } finally {
      await close()
    }
  })

  test('a line that crosses the narrowest field is drawn right across it', async () => {
    // Walked in two-degree steps, and at three degrees two degrees is most of the canvas:
    // dropping the step that lands outside drew the meridian between the two steps nearest
    // the middle and stopped. Measured, it started 22% down the canvas; the grid tests hold
    // the geometry (tests/unit/sky-grids.test.ts, docs/sky.md section 17.27).
    const { app, page, close } = await launch(undefined, {
      layout: single('sky', {
        id: 'sky',
        state: {
          observer: TOKYO,
          at: AT,
          mode: 'view',
          fov: 3,
          az0: 180,
          alt0: 40,
          grid: 'horizon',
        },
      }),
    })
    try {
      await sizeWindow(app, 1500, 900)
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.001)
      // How far down the canvas the ink in the middle strip starts: the meridian runs down it.
      const from = await page.getByTestId('sky-canvas').evaluate((el) => {
        const canvas = el as HTMLCanvasElement
        const ctx = canvas.getContext('2d')
        if (ctx === null) return 1
        const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const sky = `${data[0]},${data[1]},${data[2]}`
        const middle = Math.round(width / 2)
        for (let y = 0; y < height; y++)
          for (let x = middle - 3; x <= middle + 3; x++) {
            const i = (y * width + x) * 4
            if (`${data[i]},${data[i + 1]},${data[i + 2]}` !== sky) return y / height
          }
        return 1
      })
      expect(from).toBeLessThan(0.05)
    } finally {
      await close()
    }
  })

  test('a view that looks into the ground draws nothing at all', async () => {
    // The chart draws the sky above the horizon. Looking down used to show the whole
    // southern wireframe - constellation lines and names, star names, deep sky marks -
    // with no stars among them, because only the stars were cut at the skyline
    // (docs/sky.md section 17.28).
    const { app, page, close } = await launch(undefined, {
      layout: single('sky', {
        id: 'sky',
        state: {
          observer: TOKYO,
          at: AT,
          mode: 'view',
          fov: 60,
          az0: 180,
          alt0: -45,
          grid: 'equatorial',
          show: { lines: true, names: true, mw: true, dso: true, ecliptic: true },
        },
      }),
    })
    try {
      await sizeWindow(app, 1500, 900)
      await expect(page.getByTestId('sky-canvas')).toBeVisible()
      // Nothing but the sky's own colour, anywhere but the corners the credit and the
      // field readout are written in.
      await expect
        .poll(
          () =>
            page.getByTestId('sky-canvas').evaluate((el) => {
              const canvas = el as HTMLCanvasElement
              const ctx = canvas.getContext('2d')
              if (ctx === null) return 1
              const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
              const sky = `${data[0]},${data[1]},${data[2]}`
              let drawn = 0
              for (let y = Math.round(height * 0.08); y < height * 0.92; y += 2)
                for (let x = Math.round(width * 0.04); x < width * 0.96; x += 2) {
                  const i = (y * width + x) * 4
                  if (`${data[i]},${data[i + 1]},${data[i + 2]}` !== sky) drawn++
                }
              return drawn
            }),
          { timeout: 20_000 },
        )
        .toBe(0)
    } finally {
      await close()
    }
  })

  test('the wheel changes the field by a ratio, and zooms toward the pointer', async () => {
    const { page, close } = await launch(undefined, {
      layout: single('sky', {
        id: 'sky',
        state: { observer: TOKYO, at: AT, mode: 'view', az0: 120, alt0: 45, fov: 60 },
      }),
    })
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.01)
      const canvas = page.getByTestId('sky-canvas')
      const box = (await canvas.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
      const view = async (): Promise<{ fov: number; az0: number }> =>
        await page.evaluate(async () => {
          const tree = await window.elecdex.layout.load()
          const state = (tree.root as { state?: { fov?: number; az0?: number } }).state ?? {}
          return { fov: state.fov ?? 0, az0: state.az0 ?? 0 }
        })

      // Three notches in, on a point to the right of the middle.
      const at = { x: box.x + box.width * 0.75, y: box.y + box.height / 2 }
      await page.mouse.move(at.x, at.y)
      for (let notch = 0; notch < 3; notch++) await page.mouse.wheel(0, -100)
      // A fifth of the field a notch, not ten degrees a notch: 60 / 1.2^3.
      await expect.poll(async () => Math.round((await view()).fov), { timeout: 8000 }).toBe(35)
      // And the view went toward what the pointer was on, as the hand takes the sky with it.
      expect((await view()).az0).toBeGreaterThan(121)

      // All the way in: one degree, where the Moon fills half the long side.
      for (let notch = 0; notch < 24; notch++) await page.mouse.wheel(0, -100)
      await expect.poll(async () => (await view()).fov, { timeout: 8000 }).toBe(1)
      // And all the way out again: a hemisphere, the whole sky above the horizon.
      for (let notch = 0; notch < 36; notch++) await page.mouse.wheel(0, 100)
      await expect.poll(async () => (await view()).fov, { timeout: 8000 }).toBe(180)
    } finally {
      await close()
    }
  })

  test("draws a planet's path against the stars while it is the one chosen", async () => {
    const { page, close } = await openSky()
    try {
      const pane = page.locator('[data-testid=pane][data-widget=sky]')
      const canvas = pane.getByTestId('sky-canvas')
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.02)
      // Nothing chosen, no path (docs/sky.md section 8).
      await expect(canvas).toHaveAttribute('data-track', '')

      // FIND a planet, which pins it: 45 days either way, dated every fifteenth.
      await pane.getByTestId('sky-find').fill('Mars')
      await pane.getByTestId('sky-find').press('Enter')
      await expect(pane.getByTestId('sky-find-said')).toContainText('Mars')
      await expect(canvas).toHaveAttribute('data-track', 'Mars')

      // A star is not a planet: nothing walks against the stars, so there is no path.
      await pane.getByTestId('sky-find').fill('Vega')
      await pane.getByTestId('sky-find').press('Enter')
      await expect(pane.getByTestId('sky-find-said')).toContainText('Vega')
      await expect(canvas).toHaveAttribute('data-track', '')

      // And it goes with the selection.
      await pane.getByTestId('sky-find').fill('Jupiter')
      await pane.getByTestId('sky-find').press('Enter')
      await expect(canvas).toHaveAttribute('data-track', 'Jupiter')
      await canvas.click({ position: { x: 4, y: 4 } })
      await page.keyboard.press('Escape')
      await expect(canvas).toHaveAttribute('data-track', '')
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

  test('the strip reads the sky under the hand, and no card rides along, while it drags', async () => {
    // Two things found by dragging the built app (docs/sky.md section 17.29): the readout was
    // worked out before the view moved, so it showed the sky that had been under the hand one
    // move ago - two degrees at a sixty-degree field - and a card opened by resting before the
    // press hung on the pointer for the whole drag.
    const { page, close } = await launch(undefined, {
      layout: single('sky', {
        id: 'sky',
        // Aimed at Capella, so it is in the middle of the chart and the hand grabs it there.
        state: { observer: TOKYO, at: AT, mode: 'view', az0: 58.541, alt0: 50.38, fov: 60 },
      }),
    })
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.01)
      const canvas = page.getByTestId('sky-canvas')
      const box = (await canvas.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
      const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      /** The altitude and azimuth the strip says the pointer is over. */
      const under = async (): Promise<{ alt: number; az: number }> => {
        const text = await page.getByTestId('sky-pointer').innerText()
        const [alt, az] = [...text.matchAll(/(-?[0-9.]+)°/g)].map((m) => Number(m[1]))
        return { alt: alt ?? Number.NaN, az: az ?? Number.NaN }
      }

      // Rest on the chart until a card opens, then drag: the card goes, and the sky the strip
      // reads out stays the sky that was grabbed.
      await page.mouse.move(middle.x, middle.y)
      await expect(page.getByTestId('sky-card')).toContainText('Capella', { timeout: 10_000 })
      const grabbed = await under()
      await page.mouse.down()
      for (let step = 1; step <= 6; step++) {
        await page.mouse.move(middle.x + step * 40, middle.y + step * 25)
        // wait: the strip is written as the chart is drawn again, on the shared ten-frames-a-second
        // loop, and nothing in the page says which frame carried this move.
        await page.waitForTimeout(120)
        const now = await under()
        expect(Math.abs(now.alt - grabbed.alt), `alt at step ${step}`).toBeLessThan(0.6)
        expect(Math.abs(now.az - grabbed.az), `az at step ${step}`).toBeLessThan(0.6)
      }
      await expect(page.getByTestId('sky-card')).toHaveCount(0)
      await page.mouse.up()
    } finally {
      await close()
    }
  })

  test('a hand dragged off the chart goes on dragging, rather than sending the sky home', async () => {
    // The pointer keeps its capture outside the canvas and goes on sending moves; the view
    // answered for a point off the drawing used to be the view the drag STARTED from, so the
    // sky jumped home in the middle of a drag (docs/sky.md section 17.29).
    const { page, close } = await launch(undefined, {
      layout: single('sky', {
        id: 'sky',
        state: { observer: TOKYO, at: AT, mode: 'view', az0: 120, alt0: 40, fov: 60 },
      }),
    })
    try {
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.01)
      const canvas = page.getByTestId('sky-canvas')
      const box = (await canvas.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
      const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      await page.mouse.move(middle.x, middle.y)
      await page.mouse.down()
      // Down to the middle of the chart's lower half, then on past its bottom edge.
      await page.mouse.move(middle.x, box.y + box.height - 8, { steps: 10 })
      await page.mouse.move(middle.x, box.y + box.height + 220, { steps: 10 })
      await page.mouse.up()
      const altitude = async (): Promise<number | null> =>
        await page.evaluate(async () => {
          const tree = await window.elecdex.layout.load()
          const root = tree.root as { state?: { alt0?: unknown } }
          return typeof root.state?.alt0 === 'number' ? root.state.alt0 : null
        })
      // The sky went up with the hand and stayed there: well past where the drag began.
      await expect.poll(altitude, { timeout: 8000 }).toBeGreaterThan(50)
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
      // Every figure on the strip says which frame it is in: the Julian day is counted
      // from a UTC clock, and a bare `JD` could be any of three (docs/sky.md section 8).
      await expect(strip).toContainText('JD (UTC)')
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

/**
 * ASK (docs/sky.md section 10.5): the fields and the words lead to the same search, and
 * every number in the answer is the pane's own. The provider here is a stand-in served from
 * this machine, as the chat pane's tests do it - no test asks a real model.
 */
test.describe('asking the pane what to look at', () => {
  let stub: AiStub
  let origin: string

  test.beforeAll(async () => {
    stub = await aiStub({
      openai: (entry) => {
        const asked = firstOf(entry, 'user')
        // The one thing the model does: read the sentence. The condition it cannot express
        // comes back in `ignored`, which the pane has to say out loud.
        if (asked.includes('Jupiter')) {
          return {
            pieces: [
              '{"kinds":["planet"],"maxMag":12,"minAlt":0,"moonSep":0,',
              '"find":"Jupiter","days":2,"ignored":[]}',
            ],
          }
        }
        if (asked.includes('galaxies')) {
          return {
            pieces: [
              '```json\n{"kinds":["galaxy"],"maxMag":12,"minAlt":25,"moonSep":0,',
              '"find":"","days":0,"ignored":["bigger than 30 arcminutes"]}\n```',
            ],
          }
        }
        return { pieces: ['I am afraid I cannot help with that.'] }
      },
      models: { '/v1/models': ['tiny'] },
    })
    origin = stub.origin
  })

  test.afterAll(async () => {
    await stub.close()
  })

  test.beforeEach(() => {
    stub.seen.length = 0
  })

  const askSky = (settings?: object) =>
    launch(undefined, {
      layout: single('sky', { id: 'sky', state: { observer: TOKYO, at: AT } }),
      ...(settings === undefined ? {} : { settings }),
    })

  test('answers from its own fields with no model anywhere', async () => {
    const { page, close } = await askSky()
    try {
      const ask = page.getByTestId('sky-ask')
      await expect(ask).toBeVisible({ timeout: 20_000 })
      // With no provider configured the words cannot be used - and the fields still can.
      await expect(ask.getByTestId('sky-ask-sends')).toContainText('nothing leaves this computer')
      await expect(ask.getByTestId('sky-ask-words')).toBeDisabled()

      await ask.locator('[data-kind=cluster]').click()
      await ask.getByTestId('sky-ask-alt').fill('20')
      await ask.getByTestId('sky-ask-run').click()

      // First line always: the conditions the search actually ran with.
      await expect(ask.getByTestId('sky-ask-reading')).toHaveText('CLUSTER · ALT ≥ 20°', {
        timeout: 10_000,
      })
      // Open clusters high over Tokyo that night, highest first (tests/unit/sky-plan.test.ts
      // holds the numbers; this holds that the pane found them and offered them).
      const rows = ask.getByTestId('sky-ask-row')
      await expect(rows.first()).toContainText('M38')
      expect(await rows.count()).toBeGreaterThan(3)

      // Pressing one goes to the moment it is highest and points at it.
      const when = async () => (await page.getByTestId('sky-when').textContent()) ?? ''
      const before = await when()
      await rows.first().click()
      await expect.poll(when, { timeout: 10_000 }).not.toBe(before)
      await expect(page.getByTestId('sky-card')).toContainText('M38')

      // A number typed past what the sky allows is held to it, in the search and in the
      // line that says what the search was: a field cannot ask for 500 degrees of altitude.
      await ask.getByTestId('sky-ask-alt').fill('500')
      await ask.getByTestId('sky-ask-run').click()
      await expect(ask.getByTestId('sky-ask-reading')).toHaveText('CLUSTER · ALT ≥ 89°')
      expect(stub.seen).toEqual([])
    } finally {
      await close()
    }
  })

  test('reads a sentence into the same search, and says what it could not use', async () => {
    const { page, close } = await askSky(aiSettings([openaiProvider(origin)]))
    try {
      const ask = page.getByTestId('sky-ask')
      await expect(ask.getByTestId('sky-ask-words')).toBeEnabled({ timeout: 20_000 })
      await expect(ask.getByTestId('sky-ask-sends')).toContainText('never the catalogue')

      await ask
        .getByTestId('sky-ask-words')
        .fill('which galaxies get high tonight, bigger than 30 arcminutes?')
      await ask.getByTestId('sky-ask-send').click()

      await expect(ask.getByTestId('sky-ask-reading')).toHaveText('GALAXY · ALT ≥ 25°', {
        timeout: 20_000,
      })
      // A condition the search cannot express is named, never dropped in silence.
      await expect(ask.getByTestId('sky-ask-ignored')).toContainText('bigger than 30 arcminutes')
      // The rows are the pane's own work, from the catalogue it has here.
      await expect(ask.getByTestId('sky-ask-row').first()).toContainText('M33')
      // And the fields now show what the model made of it, so the next RUN starts there.
      await expect(ask.getByTestId('sky-ask-alt')).toHaveValue('25')
      await expect(ask.locator('[data-kind=galaxy]')).toHaveClass(/on/)

      // What went out: the prompt main holds, the words, the place and the moment - and no
      // catalogue, no chart, nothing of this machine.
      const sent = stub.seen.filter(isChat)
      expect(sent).toHaveLength(1)
      expect(firstOf(sent[0] as AiRequest, 'system')).toContain('You never answer the question')
      const words = firstOf(sent[0] as AiRequest, 'user')
      expect(words).toContain('The observer is at Tokyo')
      expect(words).toContain('bigger than 30 arcminutes')
      expect(words).not.toContain('M33')
    } finally {
      await close()
    }
  })

  test('points at a planet, moves the day, and forgets the sentence on the next RUN', async () => {
    const { page, close } = await askSky(aiSettings([openaiProvider(origin)]))
    try {
      const ask = page.getByTestId('sky-ask')
      await expect(ask.getByTestId('sky-ask-words')).toBeEnabled({ timeout: 20_000 })
      await ask.getByTestId('sky-ask-words').fill('where is Jupiter the day after tomorrow?')
      await ask.getByTestId('sky-ask-send').click()

      // A planet is pointed at by name - the catalogue has no Jupiter, and 'mars' in it is
      // the star Marsic (docs/sky.md section 17.18).
      await expect(ask.getByTestId('sky-ask-said')).toContainText('Jupiter', { timeout: 20_000 })
      await expect(ask.getByTestId('sky-ask-reading')).toContainText('FIND JUPITER')
      // Two days on, counted from today: the chart is where the words asked for.
      await expect(page.getByTestId('sky-when')).toContainText('2880m')
      // How high it is then, from the pane's own ephemeris - and whether it is up at all.
      // Up: how high. Down: when it next rises, asked of the ephemeris (section 17.21).
      await expect(ask.getByTestId('sky-ask-said')).toHaveText(
        /^Jupiter · (\d+° up|rises \d\d:\d\d|does not rise today)$/,
      )

      // Sending it again lands on the same night rather than two days further on.
      await ask.getByTestId('sky-ask-send').click()
      await expect(ask.getByTestId('sky-ask-reading')).toContainText('+2 d')
      await expect(page.getByTestId('sky-when')).toContainText('2880m')
    } finally {
      await close()
    }
  })

  test('drops what an earlier sentence could not express when the fields are run', async () => {
    const { page, close } = await askSky(aiSettings([openaiProvider(origin)]))
    try {
      const ask = page.getByTestId('sky-ask')
      await expect(ask.getByTestId('sky-ask-words')).toBeEnabled({ timeout: 20_000 })
      await ask
        .getByTestId('sky-ask-words')
        .fill('which galaxies get high tonight, bigger than 30 arcminutes?')
      await ask.getByTestId('sky-ask-send').click()
      await expect(ask.getByTestId('sky-ask-ignored')).toContainText('30 arcminutes', {
        timeout: 20_000,
      })

      // The fields are the search now, and they never asked for anything of the sort.
      await ask.getByTestId('sky-ask-run').click()
      await expect(ask.getByTestId('sky-ask-reading')).toBeVisible()
      await expect(ask.getByTestId('sky-ask-ignored')).toHaveCount(0)
    } finally {
      await close()
    }
  })

  test('says so when the model does not answer with a search', async () => {
    const { page, close } = await askSky(aiSettings([openaiProvider(origin)]))
    try {
      const ask = page.getByTestId('sky-ask')
      await expect(ask.getByTestId('sky-ask-words')).toBeEnabled({ timeout: 20_000 })
      await ask.getByTestId('sky-ask-words').fill('tell me a story about the sky')
      await ask.getByTestId('sky-ask-send').click()

      // The model's prose is not run as though it had been understood.
      await expect(ask.getByTestId('sky-ask-reading')).toHaveText('COULD NOT BE READ', {
        timeout: 20_000,
      })
      await expect(ask.getByTestId('sky-ask-note')).toContainText('did not answer with a search')
      await expect(ask.getByTestId('sky-ask-row')).toHaveCount(0)
    } finally {
      await close()
    }
  })
})

/**
 * What phase 4 added: the settings panel and its account of the pane's accuracy, NIGHT
 * VISION, and the three widths of section 2.2. The light themes are held by the themes
 * contract; what is here is what only this pane does.
 */
test.describe('the chrome around the chart', () => {
  test('says what it can and cannot promise, and turns refraction off', async () => {
    const { page, close } = await openSky()
    try {
      await expect(page.getByTestId('sky-panel')).toBeVisible({ timeout: 20_000 })
      await page.getByTestId('sky-settings-toggle').click()
      const settings = page.getByTestId('sky-settings')
      await expect(settings).toBeVisible()
      // The account a student checks first (docs/sky.md sections 4.6 and 4.7).
      await expect(settings).toContainText('astronomy-engine')
      await expect(settings).toContainText('not a substitute for astrometry')
      await expect(settings).toContainText('refraction model')

      // Refraction off: the chart says so rather than quietly showing other numbers, and
      // the panel is worked out again - the Sun's rise moves four or five minutes.
      const sunRise = async () =>
        ((await page.getByTestId('sky-panel').textContent()) ?? '').match(/RISE\s*(\d\d:\d\d)/)?.[1]
      const refracted = await sunRise()
      await settings.getByTestId('sky-refraction').uncheck()
      await expect(page.getByTestId('sky-no-refraction')).toBeVisible()
      await expect.poll(sunRise).not.toBe(refracted)
      await settings.getByTestId('sky-refraction').check()
      await expect(page.getByTestId('sky-no-refraction')).toHaveCount(0)
      await expect.poll(sunRise).toBe(refracted)

      // Escape is the panel's while it is open, and closes it alone - pressed from where the
      // keyboard actually is after opening it, which is the sliders button outside the panel.
      await page.getByTestId('sky-settings-toggle').focus()
      await page.keyboard.press('Escape')
      await expect(settings).toHaveCount(0)
      await expect(page.getByTestId('sky-panel')).toBeVisible()
    } finally {
      await close()
    }
  })

  test('turns the whole pane red for night vision, panel and all', async () => {
    const { page, close } = await openSky()
    try {
      await expect(page.getByTestId('sky-panel')).toBeVisible({ timeout: 20_000 })
      const pane = page.locator('[data-testid=pane][data-widget=sky] .sky')
      expect(await pane.evaluate((el) => getComputedStyle(el).filter)).toBe('none')
      await page.getByTestId('sky-night').click()
      // One filter over the pane, so the chart and the panel go together (section 5.8).
      expect(await pane.evaluate((el) => getComputedStyle(el).filter)).toMatch(/url\(/)
      await page.getByTestId('sky-night').click()
      expect(await pane.evaluate((el) => getComputedStyle(el).filter)).toBe('none')

      // On a light theme the luminance is inverted first: a printed chart taken through the
      // plain matrix is a sheet of bright red, which is what night vision exists to avoid.
      const matrix = () =>
        page.locator('[data-testid=pane][data-widget=sky] feColorMatrix').getAttribute('values')
      const slope = () =>
        page.locator('[data-testid=pane][data-widget=sky] feFuncR').getAttribute('slope')
      await page.getByTestId('sky-night').click()
      expect(await matrix()).toMatch(/^0.213 /)
      // And the straight line over what came out, which is what makes it readable at all
      // (night-vision.ts, and tests/unit/sky-night-vision.test.ts for the numbers).
      expect(Number(await slope())).toBeGreaterThan(1)
      await page.evaluate(() => window.elecdex.settings.patch({ theme: 'business-light' }))
      await expect.poll(matrix).toMatch(/^-0.213 /)

      // And the canvas is drawn again as the button is pressed: the quiet text is held
      // nearer the bright text while the filter is on, and the chart's own labels read
      // that token, so a canvas left as it was keeps the unreadable one until the next
      // boundary a minute later (docs/sky.md section 17.27).
      const shot = () =>
        page.getByTestId('sky-canvas').evaluate((el) => {
          const canvas = el as HTMLCanvasElement
          const ctx = canvas.getContext('2d')
          if (ctx === null) return ''
          const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
          let sum = 0
          for (let i = 0; i < data.length; i += 97) sum = (sum + (data[i] ?? 0) * i) % 2 ** 31
          return String(sum)
        })
      const before = await shot()
      await page.getByTestId('sky-night').click()
      await expect.poll(shot, { timeout: 2000 }).not.toBe(before)
      const off = await shot()
      await page.getByTestId('sky-night').click()
      await expect.poll(shot, { timeout: 2000 }).not.toBe(off)
    } finally {
      await close()
    }
  })

  test('puts the panel where there is room for it, and drops what there is not', async () => {
    const { app, page, close } = await openSky()
    try {
      const panel = page.getByTestId('sky-panel')
      await expect(panel).toBeVisible({ timeout: 20_000 })
      await sizeWindow(app, 1600, 1000)
      await expect(panel).toHaveAttribute('data-room', 'wide')
      await expect(page.getByTestId('sky-panel')).toContainText('EVENTS')

      // Narrower: the panel keeps its side, the two layers people set once go away.
      await sizeWindow(app, 820, 1000)
      await expect(panel).toHaveAttribute('data-room', 'medium')
      await expect(page.getByRole('button', { name: 'ECLIPTIC' })).toBeHidden()
      await expect(page.getByText('MAG', { exact: false }).first()).toBeVisible()

      // Narrower still: the panel becomes the band under the chart, without EVENTS.
      await sizeWindow(app, 560, 1000)
      await expect(panel).toHaveAttribute('data-room', 'band')
      await expect(panel).not.toContainText('EVENTS')
      await expect(panel).toContainText('SUN')
      // ASK is still there to be used, with room of its own in the band.
      await expect(page.getByTestId('sky-ask')).toBeVisible()
    } finally {
      await close()
    }
  })

  test('a chart on its own stays cheap when idle', { tag: '@perf' }, async () => {
    // The chart redraws on the minute boundary and nothing else moves (docs/sky.md 13). The
    // side panel is the thing that could cost: it is worked out once per place and local day.
    test.setTimeout(120_000)
    const { app, page, close } = await openSky()
    try {
      await sizeWindow(app, 1920, 1080)
      await expect(page.getByTestId('sky-panel')).toBeVisible({ timeout: 20_000 })
      // With night vision ON: the pane is then drawn through an SVG colour matrix, which is
      // the one thing here that could cost at every paint (docs/sky.md 17.20).
      await page.getByTestId('sky-night').click()
      const { percentOfOneCore: percent, power } = await idleCpu(app, page, {
        warmupMs: 20_000,
        windowMs: 20_000,
      })
      const drawMs = await page.getByTestId('sky-canvas').getAttribute('data-draw-ms')
      console.log(`sky idle: ${percent.toFixed(1)}% of one core, last draw ${drawMs} ms, ${power}`)
      // As metrics.spec.ts: on CI the number says more about the runner than about elecdex.
      expect(percent).toBeLessThan(process.env.CI ? 300 : 25)
    } finally {
      await close()
    }
  })
})
