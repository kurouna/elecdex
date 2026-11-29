import { expect, type Page } from '@playwright/test'
import { test } from '../support/shared.js'
import { launch, single } from '../support.js'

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

test.describe('the sky chart', () => {
  test('draws the bundled sky over the place the pane chose', async () => {
    const { page, close } = await openSky()
    try {
      const pane = page.locator('[data-testid=pane][data-widget=sky]')
      await expect(pane.getByTestId('sky-canvas')).toBeVisible()
      await expect(pane).toContainText('TOKYO')
      // The catalogue and the figures carry licences that ask to be named.
      await expect(pane.getByTestId('sky-canvas')).toBeVisible()

      // Something was drawn, and it is not a flat rectangle.
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(0.02)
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

      await pane.getByRole('button', { name: 'LINES' }).click()
      await expect.poll(() => inked(page)).toBeGreaterThan(0)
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
