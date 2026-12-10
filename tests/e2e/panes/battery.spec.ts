import { type ElectronApplication, expect, type Page } from '@playwright/test'
import { test } from '../support/shared.js'
import { atDesignSize, launch, reloadWorkspace } from '../support.js'

/**
 * The BATTERY pane (docs/battery.md §5), on the made-up battery of
 * `ELECDEX_BATTERY_STUB`: never powercfg, sysfs or ioreg. A laptop at 72 % on
 * battery with two weeks of record on Windows; a desk machine (`none`); a report
 * that cannot be read (`failed`); Linux's capacities only (`linux`).
 */

const layout = (sizes: [number, number] = [0.7, 0.3]) =>
  ({
    version: 1,
    root: {
      kind: 'split',
      id: 's',
      direction: 'row',
      sizes,
      children: [
        { kind: 'pane', id: 'b', widget: 'battery' },
        { kind: 'pane', id: 't', widget: 'terminal' },
      ],
    },
  }) as const

/**
 * A window of 960x540 at zoom 1, mounted afresh there (the type at its smallest), then the same
 * window at zoom 0.5: exactly 1920x1080 in CSS pixels on any screen. atDesignSize is no use here:
 * on a screen wider than 16:9 (macOS on CI) its zoom leaves more than 1920 CSS pixels across.
 */
async function smallThenDesign(
  app: ElectronApplication,
  page: Page,
  mounted: () => Promise<void>,
): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win?.webContents.setZoomFactor(1)
    win?.setContentSize(960, 540)
  })
  await reloadWorkspace(page)
  await mounted()
  await exactDesignSize(app, page)
}

/** 960x540 at zoom 0.5: exactly 1920x1080 in CSS pixels, whatever the screen's shape. */
async function exactDesignSize(app: ElectronApplication, page: Page): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win?.setContentSize(960, 540)
    win?.webContents.setZoomFactor(0.5)
  })
  await expect
    .poll(() => page.evaluate(() => [window.innerWidth, window.innerHeight].join('x')))
    .toBe('1920x1080')
  // The observers answer in the next rendering step: two frames, so an attribute read after this
  // is the one the new size gave, not the one left from before it.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
}

const SHOTS = process.env.ELECDEX_BATTERY_SHOTS

/** The cards' values that do not fit their row and are cut with an ellipsis. */
const cutValues = (page: Page): Promise<(string | null)[]> =>
  page
    .getByTestId('battery')
    .evaluate((el) =>
      [...el.querySelectorAll('.row > span:last-child')]
        .filter((v) => v.scrollWidth > v.clientWidth)
        .map((v) => v.textContent),
    )

test('the pane shows the charge now, the record and what it says about the battery', async () => {
  const { app, page, close } = await launch(undefined, { layout: layout() })
  try {
    await atDesignSize(app, page)
    const pane = page.locator('[data-testid=pane][data-widget=battery]')
    await expect(page.getByTestId('battery-percent')).toHaveText(/^72\s*%$/, { timeout: 20_000 })
    await expect(page.getByTestId('battery-state')).toHaveText('DISCHARGING')
    await expect(page.getByTestId('battery-left')).toHaveText('3H 10M LEFT')
    await expect(pane).toContainText('72% · ON BATTERY · 3H 10M LEFT')
    // The report: its time, the health, the charges, the cards.
    await expect(page.getByTestId('battery-report-label')).toHaveText(/^report \d\d:\d\d$/i, {
      timeout: 20_000,
    })
    await expect(page.getByTestId('battery-loading')).toHaveCount(0)
    const health = page.getByTestId('battery-health')
    await expect(health).toContainText('86%')
    await expect(health.locator('[data-row=cycles]')).toContainText('45')
    await expect(health.locator('[data-row=charges]')).toHaveText(/14d\s*(2[6-9]|30)$/i)
    await expect(page.getByTestId('battery-runtime')).toContainText('3H 47M')
    await expect(page.getByTestId('battery-power')).toContainText(/w avg/i)
    await expect(page.getByTestId('battery-recent')).toContainText(/last full/i)
    await expect(page.getByTestId('battery-recent')).toContainText(/unplugged/i)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/wide-7d.png` })

    // The range is the pane's: it changes the axis and is kept.
    await expect(page.getByTestId('battery-range-7d')).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('battery-range-14d').click()
    await expect(page.getByTestId('battery-range-14d')).toHaveAttribute('aria-pressed', 'true')
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/wide-14d.png` })
    await page.getByTestId('battery-range-24h').click()
    await expect(page.getByTestId('battery-range-24h')).toHaveAttribute('aria-pressed', 'true')
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/wide-24h.png` })

    // The pointer reads the charge at its moment.
    const chart = page.getByTestId('battery-chart')
    const box = await chart.boundingBox()
    if (box === null) throw new Error('no chart')
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4)
    await expect(page.getByTestId('battery-readout')).toHaveText(
      /\d\d:\d\d\s+~?\d+%\s+(AC|BATTERY|STANDBY|OFF)/,
    )

    // CHARGES tells what it counts, in a detail card.
    await health.locator('[data-row=charges]').hover()
    await expect(page.getByTestId('battery-card')).toContainText(/5 points or more/)
  } finally {
    await close()
  }
})

test('a narrow pane stacks the figures and writes them short', async () => {
  const { app, page, close } = await launch(undefined, { layout: layout([0.3, 0.7]) })
  try {
    // At design size exactly: atDesignSize leaves more than 1920 across on a wide screen
    // (macOS on CI), where 30 % of it is no longer narrow.
    await exactDesignSize(app, page)
    await expect(page.getByTestId('battery')).toHaveAttribute('data-shape', 'narrow', {
      timeout: 20_000,
    })
    await expect(page.getByTestId('battery-health').locator('[data-row=capacity]')).toContainText(
      /^capacity\s*43\.0 \/ 50\.0 Wh$/i,
      { timeout: 20_000 },
    )
    expect(await cutValues(page)).toEqual([])
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/narrow.png` })
  } finally {
    await close()
  }
})

test('the shape follows the type when the window grows', async () => {
  // Found on CI: the root font was read once, at mount. Mounted in a smaller window, whose type
  // is smaller, the pane kept that size of type and called a narrow pane at 1920x1080 wide.
  const { app, page, close } = await launch(undefined, { layout: layout([0.3, 0.7]) })
  try {
    const battery = page.getByTestId('battery')
    await smallThenDesign(app, page, () =>
      expect(battery).toHaveAttribute('data-shape', 'narrow', { timeout: 20_000 }),
    )
    // 576 px is 36 rem of 16 px (narrow); read in the small window's 11 px it was 52 (wide).
    await expect(battery).toHaveAttribute('data-shape', 'narrow')
  } finally {
    await close()
  }
})

test('the chart is not drawn again while the window is minimised', async () => {
  // A launch, a reading's wait and the way back: longer than the default.
  test.setTimeout(90_000)
  // Found in review: the charted reading goes on in a minimised window, and each one redrew the
  // canvas. Its clears are counted from the page; a reading comes every 30 s.
  const { app, page, close } = await launch(undefined, { layout: layout() })
  try {
    await expect(page.getByTestId('battery-report-label')).toHaveText(/report/i, {
      timeout: 20_000,
    })
    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        '[data-testid=battery-chart] canvas, canvas[data-testid=battery-chart]',
      )
      const ctx = canvas?.getContext('2d')
      if (!ctx) throw new Error('no chart')
      const g = globalThis as { __draws?: number }
      g.__draws = 0
      const clear = ctx.clearRect.bind(ctx)
      ctx.clearRect = (...args) => {
        g.__draws = (g.__draws ?? 0) + 1
        clear(...args)
      }
    })
    const draws = () => page.evaluate(() => (globalThis as { __draws?: number }).__draws ?? 0)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.minimize())
    // Counted from once the page knows it is out of sight: a draw on the way there is fine.
    await expect(page.locator('html')).toHaveAttribute('data-offscreen', '')
    await page.evaluate(() => {
      ;(globalThis as { __draws?: number }).__draws = 0
    })
    // wait: what is checked is that nothing happens while a reading comes (every 30 s).
    await page.waitForTimeout(35_000)
    expect(await draws()).toBe(0)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.restore())
    await expect.poll(draws, { timeout: 10_000 }).toBeGreaterThan(0)
  } finally {
    await close()
  }
})

// The narrowest narrow pane, the narrowest wide one, and a wide one with room. The stub's
// battery came into use half a year before today, so its month moves (found in review).
// Each on battery and on AC, whose RECENT card starts with ON AC SINCE (found in the ninth review).
for (const [share, shape, form, stub] of [
  [0.174, 'narrow', /^[A-Z]{3} \d{4} · 4\/MO$/, '1'],
  [0.174, 'narrow', /^[A-Z]{3} \d{4} · 4\/MO$/, 'charging'],
  [0.38, 'wide', /^[A-Z]{3} \d{4} · 4\/MO$/, '1'],
  [0.38, 'wide', /^[A-Z]{3} \d{4} · 4\/MO$/, 'charging'],
  [0.62, 'wide', /^[A-Z]{3} \d{4} · 4 CYC\/MO$/, '1'],
] as const) {
  const on = stub === 'charging' ? ' on AC' : ''
  test(`the cards write every figure whole in a ${shape} pane ${share * 100}% across${on}`, async () => {
    // Found in review: in the narrowest wide panes (45 rem across here, the README's shot) IN
    // USE and the capacity were cut ("SINCE JUN 2026 · 4 CYC...").
    const { app, page, close } = await launch(undefined, {
      layout: layout([share, 1 - share]),
      env: { ELECDEX_BATTERY_STUB: stub },
    })
    try {
      await exactDesignSize(app, page)
      const battery = page.getByTestId('battery')
      await expect(battery).toHaveAttribute('data-shape', shape, { timeout: 20_000 })
      const since = page.getByTestId('battery-health').locator('[data-row=since]')
      await expect(since.locator('span').last()).toHaveText(form, { timeout: 20_000 })
      if (stub === 'charging') {
        await expect(page.getByTestId('battery-recent')).toContainText(/on ac since/i)
      }
      expect(await cutValues(page)).toEqual([])
    } finally {
      await close()
    }
  })
}

test('a pane under 20 rem shows the charge and the chart alone', async () => {
  // Found in the sixth review: nothing held the threshold where two cards cut even short figures.
  const { app, page, close } = await launch(undefined, { layout: layout([0.165, 0.835]) })
  try {
    await exactDesignSize(app, page)
    await expect(page.getByTestId('battery')).toHaveAttribute('data-shape', 'small', {
      timeout: 20_000,
    })
    await expect(page.getByTestId('battery-health')).toBeHidden()
  } finally {
    await close()
  }
})

test('a small pane keeps the note of a report it could not read again, over its chart', async () => {
  // Found in the seventh review: nothing showed the failure in a small pane, and a line for it
  // would have pushed the chart past a pane at its smallest. `stale` reads once, then times out.
  const { app, page, close } = await launch(undefined, {
    layout: {
      version: 1,
      root: {
        kind: 'split',
        id: 's',
        direction: 'column',
        sizes: [0.115, 0.885],
        children: [
          { kind: 'pane', id: 'b', widget: 'battery' },
          { kind: 'pane', id: 't', widget: 'terminal' },
        ],
      },
    },
    env: { ELECDEX_BATTERY_STUB: 'stale' },
  })
  try {
    await exactDesignSize(app, page)
    const battery = page.getByTestId('battery')
    await expect(battery).toHaveAttribute('data-shape', 'small', { timeout: 20_000 })
    const label = page.getByTestId('battery-report-label')
    await expect(label).toHaveText(/^\d\d:\d\d · timeout$/, { timeout: 20_000 })
    await expect(label).toBeVisible()
    await expect(page.getByTestId('battery-range-7d')).toBeHidden()
    const [chart, pane] = await Promise.all([
      page.getByTestId('battery-chart').boundingBox(),
      page.locator('[data-testid=pane][data-widget=battery]').boundingBox(),
    ])
    if (chart === null || pane === null) throw new Error('no box')
    expect(chart.y + chart.height).toBeLessThanOrEqual(pane.y + pane.height + 0.5)
    // Past the axis gutter, never over the 100 label (found in the eighth review).
    const [note, font] = await Promise.all([
      label.boundingBox(),
      page
        .getByTestId('battery-chart')
        .evaluate((c) => Number.parseFloat(getComputedStyle(c).fontSize)),
    ])
    if (note === null) throw new Error('no note')
    expect(note.x).toBeGreaterThanOrEqual(chart.x + font * 2.4 - 0.5)
    // The readout the pointer asks for draws over the note: both take no pointer, so their
    // stacking is read (one context, neither parent makes its own).
    await page.mouse.move(chart.x + chart.width * 0.6, chart.y + chart.height / 2)
    const readout = page.getByTestId('battery-readout')
    await expect(readout).toBeVisible()
    const [over, under] = await Promise.all([
      readout.evaluate((el) => Number(getComputedStyle(el).zIndex) || 0),
      label.evaluate((el) => Number(getComputedStyle(el.parentElement as Element).zIndex) || 0),
    ])
    expect(under).toBeGreaterThan(0)
    expect(over).toBeGreaterThan(under)
  } finally {
    await close()
  }
})

test('a desk machine says it has no battery', async () => {
  const { page, close } = await launch(undefined, {
    layout: layout(),
    env: { ELECDEX_BATTERY_STUB: 'none' },
  })
  try {
    await expect(page.getByTestId('battery-none')).toContainText('NO BATTERY', { timeout: 20_000 })
    await expect(page.getByTestId('battery-chart')).toHaveCount(0)
  } finally {
    await close()
  }
})

test('a report that cannot be read is said, with the charge now still shown', async () => {
  const { app, page, close } = await launch(undefined, {
    layout: layout(),
    env: { ELECDEX_BATTERY_STUB: 'failed' },
  })
  try {
    await atDesignSize(app, page)
    await expect(page.getByTestId('battery-unavailable')).toContainText(/history unavailable/i, {
      timeout: 20_000,
    })
    await expect(page.getByTestId('battery-unavailable')).toContainText(
      /exit · next read \d\d:\d\d/i,
    )
    await expect(page.getByTestId('battery-percent')).toHaveText(/^72\s*%$/)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/failed.png` })
  } finally {
    await close()
  }
})

test('on Linux the line is what the pane has read, with the capacities only', async () => {
  const { app, page, close } = await launch(undefined, {
    layout: layout(),
    env: { ELECDEX_BATTERY_STUB: 'linux' },
  })
  try {
    await atDesignSize(app, page)
    await expect(page.getByTestId('battery-report-label')).toHaveText(
      /^since \d\d:\d\d · while open$/i,
      {
        timeout: 20_000,
      },
    )
    await expect(page.getByTestId('battery-range-7d')).toHaveCount(0)
    await expect(page.getByTestId('battery-runtime')).toHaveCount(0)
    await expect(page.getByTestId('battery-health')).toContainText('86%')
    await expect(page.getByTestId('battery-health').locator('[data-row=charges]')).toHaveCount(0)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/linux.png` })
  } finally {
    await close()
  }
})
