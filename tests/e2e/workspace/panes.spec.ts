import { expect } from '@playwright/test'
import { test } from '../support/shared.js'
import {
  closePane,
  launch,
  paneById,
  paneOf,
  quietFor,
  savedLayout,
  selectedRow,
  settleLayout,
  showStatusBar,
  terminalPane,
} from '../support.js'

/**
 * Closing any pane and bringing it back. eDEX-UI's modules were fixed; here a
 * closed widget must never be gone for good.
 */

const pane = paneOf

test('a closed pane can be brought back from the picker', async ({ shared }) => {
  const { page, close } = await shared()
  try {
    // Close the clock with its own button.
    await closePane(pane(page, 'clock'))

    // Bring it back from the keyboard, with a terminal focused - the shortcut and
    // the typing in the picker must not reach the shell.
    await terminalPane(page).locator('.xterm-helper-textarea').first().focus()
    await page.keyboard.press('Control+Shift+KeyA')
    const picker = page.getByTestId('pane-picker')
    await expect(picker).toBeVisible()
    await page.keyboard.type('clock')
    // The clock comes first; other panes that keep time (orbit's world clocks) may follow it.
    await expect(picker.getByTestId('pane-picker-item').first()).toContainText('clock')
    await page.keyboard.press('Enter')

    await expect(picker).toHaveCount(0)
    await expect(pane(page, 'clock')).toHaveCount(1)
    await expect(pane(page, 'clock')).toHaveClass(/focused/)
  } finally {
    await close()
  }
})

test('placement puts the new pane right, below or in a tab', async ({ shared }) => {
  const { page, close } = await shared()
  try {
    const cpu = pane(page, 'cpu')
    await cpu.dispatchEvent('pointerdown') // focus it

    await showStatusBar(page)
    await page.getByTestId('add-pane').click()
    const picker = page.getByTestId('pane-picker')
    await picker.locator('[data-testid=pane-picker-placement][data-placement=tab]').click()
    await picker.locator('[data-testid=pane-picker-item][data-widget=terminal]').click()

    // CPU and the new terminal now share a tab group.
    const group = page.getByTestId('tabs-host').filter({ has: page.locator('[data-widget=cpu]') })
    await expect(group.getByTestId('tab')).toHaveCount(2)

    // The last placement is remembered, and Tab cycles it from the keyboard.
    await page.keyboard.press('Control+Shift+KeyA')
    await expect(picker.locator('[aria-checked=true]')).toHaveAttribute('data-placement', 'tab')
    await page.keyboard.press('Tab')
    await expect(picker.locator('[aria-checked=true]')).toHaveAttribute('data-placement', 'popup')
    await page.keyboard.press('Tab')
    await expect(picker.locator('[aria-checked=true]')).toHaveAttribute('data-placement', 'right')
    await page.keyboard.press('Escape')
    await expect(picker).toHaveCount(0)
  } finally {
    await close()
  }
})

test('a widget popped up from the picker stays out of the layout', async () => {
  const { page, userData, close } = await launch()
  try {
    // What is on disk once the start has settled (a save of the tree as loaded may land first).
    // wait: whether such a save comes, and when, the page does not say.
    await page.waitForTimeout(1000)
    const before = savedLayout(userData)
    const panes = await page.getByTestId('pane').count()

    await page.keyboard.press('Control+Shift+KeyA')
    const picker = page.getByTestId('pane-picker')
    await picker.locator('[data-testid=pane-picker-placement][data-placement=popup]').click()
    // A widget that cannot pop up says so, and choosing it does nothing.
    const terminal = picker.locator('[data-testid=pane-picker-item][data-widget=terminal]')
    await expect(terminal).toContainText(/pane only/i)
    await terminal.click()
    await expect(picker).toBeVisible()
    // One already in the layout is focused there, as from any placement.
    await expect(
      picker.locator('[data-testid=pane-picker-item][data-widget=memory]'),
    ).toContainText(/on screen/i)

    const mixer = picker.locator('[data-testid=pane-picker-item][data-widget=mixer]')
    await expect(mixer).toContainText(/pop up/i)
    await mixer.click()
    await expect(picker).toHaveCount(0)
    const popup = page.getByTestId('popup-pane')
    await expect(popup).toHaveAttribute('data-widget', 'mixer')
    await expect(popup.getByTestId('mixer')).toBeVisible()
    await expect(page.getByTestId('pane')).toHaveCount(panes)
    // With no field to type in, the keyboard is on the frame: not on a pane behind it.
    await expect(popup).toBeFocused()

    await popup.getByTestId('popup-close').click()
    await expect(popup).toHaveCount(0)

    // Another dialog takes the screen from it, as dialogs do from each other: here
    // the one the quakes list opens for its alerts. (The app's shortcuts stand down
    // behind a popup, as behind any dialog.)
    await page.keyboard.press('Control+Shift+KeyA')
    await picker.locator('[data-testid=pane-picker-item][data-widget=quakes]').click()
    await expect(popup).toHaveAttribute('data-widget', 'quakes')
    await popup.getByTestId('quakes-settings-toggle').click()
    await expect(page.getByTestId('settings-dialog')).toBeVisible()
    await expect(popup).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('settings-dialog')).toHaveCount(0)

    await quietFor(1000, async () => savedLayout(userData), 'layout.json')
    expect(savedLayout(userData)).toBe(before)
  } finally {
    await close()
  }
})

test('every pane has a way to close it', async ({ shared }) => {
  const { page, close } = await shared()
  try {
    // Every pane of its own has the × in its corner; a tab group has one that
    // closes the whole group, and each of its tabs closes from its tab as well.
    const own = page.locator('[data-testid=pane]:not([data-chrome=bare])')
    const count = await own.count()
    expect(count).toBeGreaterThan(5)
    await expect(own.getByTestId('pane-close')).toHaveCount(count)
    const groups = page.getByTestId('tabs-host')
    await expect(groups.getByTestId('group-close')).toHaveCount(await groups.count())
    const tabbed = page.locator('[data-testid=pane][data-chrome=bare]')
    await expect(groups.getByTestId('tab-close')).toHaveCount(await tabbed.count())
    await expect(tabbed.getByTestId('pane-close')).toHaveCount(0)

    // The group's × says what it takes, and every tab dims while it is aimed.
    const group = groups.first()
    const tabsOf = group.getByTestId('tab')
    await expect(group.getByTestId('group-close')).toHaveAttribute(
      'aria-label',
      `close all ${await tabsOf.count()} tabs`,
    )
    await group.hover()
    await group.getByTestId('group-close').hover()
    await expect(group.locator('.tab.doomed')).toHaveCount(await tabsOf.count())
    await group.getByTestId('tab-new').hover()
    await expect(group.locator('.tab.doomed')).toHaveCount(0)
  } finally {
    await close()
  }
})

test('tabs crowding a narrow strip keep their label and their ×, and the strip follows the tab in front', async () => {
  // The tabs used to share the strip whatever their number: measured, twenty-four
  // in a 588px strip left each 24px - less than the × and the label's padding
  // need - so the × spilled onto the next tab, which draws above it, and not
  // one of them could be pressed. They now stop at --tab-min and the strip
  // scrolls (TabStrip.svelte, tab-scroll.ts).
  const { page, app, close } = await launch(undefined, {
    layout: {
      version: 1,
      root: {
        kind: 'tabs',
        id: 'crowd',
        activeIndex: 0,
        children: Array.from({ length: 24 }, (_, i) => ({
          kind: 'pane',
          id: `c-${i}`,
          widget: 'clock',
        })),
      },
    },
  })
  try {
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(600, 700)
    })
    await expect(page.getByTestId('tab')).toHaveCount(24)
    await settleLayout(page)
    const strip = () =>
      page.evaluate(() => {
        const el = document.querySelector('[data-testid=tab-strip]') as HTMLElement
        const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
        const plus = el.querySelector('li.new-tab') as HTMLElement
        const port = el.getBoundingClientRect()
        const outside: string[] = []
        const wrongClose: string[] = []
        const clipped: string[] = []
        let narrowest = Number.POSITIVE_INFINITY
        for (const li of Array.from(el.querySelectorAll('li.tab:not(.new-tab)'))) {
          const close = li.querySelector('[data-testid=tab-close]') as HTMLElement
          const label = li.querySelector('[data-testid=tab-label]') as HTMLElement
          const id = close.dataset.paneId ?? '?'
          narrowest = Math.min(narrowest, (li as HTMLElement).offsetWidth)
          if (label.scrollWidth > label.offsetWidth) clipped.push(id)
          // The × inside its own tab, measured unskewed: squeezed, it used to
          // hang over the tab beside it, which draws above it.
          if (close.offsetLeft + close.offsetWidth > (li as HTMLElement).offsetWidth)
            outside.push(id)
          const box = close.getBoundingClientRect()
          // Only the × that is on screen: one scrolled out is nobody's.
          if (box.left < port.left || box.right > port.right) continue
          const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          if (at?.closest('[data-pane-id]')?.getAttribute('data-pane-id') !== id)
            wrongClose.push(id)
        }
        const front = el.querySelector('li.active') as HTMLElement
        return {
          outside,
          scrolls: el.scrollWidth > el.clientWidth,
          scrollLeft: Math.round(el.scrollLeft),
          narrowest: narrowest / rem,
          wrongClose,
          clipped,
          // Where the + stands in the strip, the scroll taken off.
          plus: {
            left: Math.round(plus.offsetLeft - el.scrollLeft),
            right: Math.round(plus.offsetLeft + plus.offsetWidth - el.scrollLeft),
          },
          front: {
            id: (front.querySelector('[data-testid=tab]') as HTMLElement).dataset.paneId,
            left: Math.round(front.offsetLeft - el.scrollLeft),
            right: Math.round(front.offsetLeft + front.offsetWidth - el.scrollLeft),
          },
          client: el.clientWidth,
        }
      })

    const crowded = await strip()
    expect(crowded.outside, 'every × is inside its own tab').toEqual([])
    expect(crowded.wrongClose, 'every × in view answers for its own tab').toEqual([])
    expect(crowded.clipped, 'every tab in view says what it is').toEqual([])
    expect(crowded.narrowest, 'none squeezed below its least width').toBeGreaterThanOrEqual(5.4)
    expect(crowded.scrolls, 'the strip scrolls rather than squeeze the tabs').toBe(true)

    // A tab brought forward from the keyboard is scrolled to, whole.
    await page.keyboard.press('Control+Shift+Tab')
    await expect(page.locator('li.tab.active [data-testid=tab]')).toHaveAttribute(
      'data-pane-id',
      'c-23',
    )
    const last = await strip()
    expect(last.scrollLeft).toBeGreaterThan(0)
    expect(last.front.left).toBeGreaterThanOrEqual(0)
    expect(last.front.right).toBeLessThanOrEqual(last.client)
    // The + comes with it, rather than staying a wheel's turn beyond the edge.
    expect(last.plus.right, 'the + is in view at the end of the strip').toBeLessThanOrEqual(
      last.client,
    )
    expect(last.plus.left).toBeGreaterThanOrEqual(0)

    // And its × closes it, as every other tab's does.
    await page.locator('[data-testid=tab-close][data-pane-id="c-23"]').click()
    await expect(paneById(page, 'c-23')).toHaveCount(0)
    await expect(page.getByTestId('tab')).toHaveCount(23)
  } finally {
    await close()
  }
})

test('the layout can be reset from the status bar and from the picker, with confirmation', async ({
  shared,
}) => {
  const { page, close } = await shared()
  try {
    const panes = page.locator('[data-testid=pane]')
    const initial = await panes.count()
    await pane(page, 'clock').hover()
    await pane(page, 'clock').getByTestId('pane-close').click()
    await expect(panes).toHaveCount(initial - 1)

    // Status bar: one click only arms it.
    await showStatusBar(page)
    const reset = page.getByTestId('reset-layout')
    await reset.click()
    await expect(reset).toHaveText(/click again/i)
    await expect(panes).toHaveCount(initial - 1)
    await reset.click()
    await expect(panes).toHaveCount(initial)
    await expect(pane(page, 'clock')).toHaveCount(1)

    // The picker offers the same.
    await closePane(pane(page, 'memory'))
    await showStatusBar(page)
    await page.getByTestId('add-pane').click()
    const pickerReset = page.getByTestId('pane-picker-reset')
    await pickerReset.click()
    await expect(page.getByTestId('pane-picker')).toBeVisible()
    await pickerReset.click()
    await expect(page.getByTestId('pane-picker')).toHaveCount(0)
    await expect(pane(page, 'memory')).toHaveCount(1)
  } finally {
    await close()
  }
})

test('closing a pane gives its WebGL contexts back at once', async ({ shared }) => {
  const { page, close } = await shared()
  try {
    const warnings: string[] = []
    page.on('console', (message) => {
      if (/webgl/i.test(message.text())) warnings.push(message.text())
    })
    const shellTabs = page.getByTestId('tabs-host').getByTestId('tab')
    await expect(shellTabs).toHaveCount(3)
    // Wait until the globe and every shell have drawn with WebGL.
    const liveContexts = () =>
      page.evaluate(
        () =>
          [...document.querySelectorAll('canvas')].filter((canvas) => {
            const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
            return gl !== null && !gl.isContextLost()
          }).length,
      )
    // The globe and the shell in front; the shells behind their tabs take none until shown
    // (found in review: every tab took one, and a dozen shells pushed the shown one off WebGL).
    await expect.poll(liveContexts, { timeout: 20_000 }).toBeGreaterThanOrEqual(2)
    const hiddenShellContexts = () =>
      page.evaluate(
        () =>
          [...document.querySelectorAll('[data-testid=tabs-host] [data-testid=pane]')]
            .filter((paneEl) => (paneEl as HTMLElement).offsetParent === null)
            .flatMap((paneEl) => [...paneEl.querySelectorAll('canvas')])
            .filter((canvas) => canvas.getContext('webgl2') !== null).length,
      )
    expect(await hiddenShellContexts()).toBe(0)
    // The last tab shown takes its own, and keeps it once behind again.
    await shellTabs.last().click()
    await expect.poll(liveContexts, { timeout: 20_000 }).toBeGreaterThanOrEqual(3)

    // Keep hold of the contexts of the panes about to close, which leave the DOM.
    await page.evaluate(() => {
      const contextsIn = (selector: string) =>
        [...document.querySelectorAll(`${selector} canvas`)]
          .map((canvas) => (canvas as HTMLCanvasElement).getContext('webgl2'))
          .filter((gl) => gl !== null)
      const held = window as unknown as Record<string, WebGL2RenderingContext[]>
      held.__globe = contextsIn('[data-testid=pane][data-widget=globe]')
      const lastTab = document.querySelectorAll('[data-testid=tabs-host] [data-testid=tab]')[2]
      held.__shell = contextsIn(`[data-pane-id="${lastTab?.getAttribute('data-pane-id')}"]`)
    })
    const lostCounts = () =>
      page.evaluate(() => {
        const held = window as unknown as Record<string, WebGL2RenderingContext[]>
        const count = (list: WebGL2RenderingContext[] = []) => ({
          total: list.length,
          lost: list.filter((gl) => gl.isContextLost()).length,
        })
        return { globe: count(held.__globe), shell: count(held.__shell) }
      })
    const before = await lostCounts()
    expect(before.globe.total).toBeGreaterThan(0)
    expect(before.shell.total).toBeGreaterThan(0)
    expect(before.globe.lost + before.shell.lost).toBe(0)

    await pane(page, 'globe').hover()
    await pane(page, 'globe').getByTestId('pane-close').click()
    await page.getByTestId('tabs-host').getByTestId('tab-close').last().click()
    await expect(shellTabs).toHaveCount(2)

    // Lost straight away, not whenever the canvases are garbage collected.
    await expect.poll(lostCounts).toEqual({
      globe: { total: before.globe.total, lost: before.globe.total },
      shell: { total: before.shell.total, lost: before.shell.total },
    })
    // The panes still open keep theirs. Waited for, not read once: the tab that comes forward in
    // place of the closed one takes its own a frame or two later (seen once in a full run).
    await expect.poll(liveContexts, { timeout: 10_000 }).toBeGreaterThanOrEqual(2)
    expect(warnings).toEqual([])
  } finally {
    await close()
  }
})

test('the arrow keys keep the selected widget in view in the picker', async () => {
  const { app, page, close } = await launch()
  try {
    // A window short enough that the widget list cannot show every row at once.
    const window = await app.browserWindow(page)
    await window.evaluate((w) => {
      w.setFullScreen(false)
      w.setSize(1100, 560)
    })

    await page.keyboard.press('Control+Shift+KeyA')
    await expect(page.getByTestId('pane-picker')).toBeVisible()
    const rows = page.getByTestId('pane-picker-item')
    const count = await rows.count()
    expect(count).toBeGreaterThan(5)
    const list = '[data-testid=pane-picker] [role=listbox]'
    expect((await selectedRow(page, list))?.scrollable).toBe(true)

    // Walking down to the last row scrolls with the selection.
    await page.keyboard.press('ArrowDown', { delay: 10 })
    for (let i = 2; i < count; i++) await page.keyboard.press('ArrowDown', { delay: 10 })
    await expect
      .poll(() => selectedRow(page, list))
      .toEqual({
        index: count - 1,
        scrollable: true,
        inView: true,
      })

    // Down from the last row wraps to the first, which must be shown again.
    await page.keyboard.press('ArrowDown')
    await expect
      .poll(() => selectedRow(page, list))
      .toEqual({
        index: 0,
        scrollable: true,
        inView: true,
      })

    // And up from the first wraps back to the last.
    await page.keyboard.press('ArrowUp')
    await expect
      .poll(() => selectedRow(page, list))
      .toEqual({
        index: count - 1,
        scrollable: true,
        inView: true,
      })
  } finally {
    await close()
  }
})

test('a resting pointer does not steal the keyboard selection as the list scrolls', async () => {
  const { app, page, close } = await launch()
  try {
    const window = await app.browserWindow(page)
    await window.evaluate((w) => {
      w.setFullScreen(false)
      w.setSize(1100, 560)
    })

    await page.keyboard.press('Control+Shift+KeyA')
    await expect(page.getByTestId('pane-picker')).toBeVisible()
    const list = '[data-testid=pane-picker] [role=listbox]'

    // Point at a row, then leave the mouse where it is: the rows scroll under it,
    // and the row that arrives beneath the pointer must not take the selection.
    const third = page.getByTestId('pane-picker-item').nth(2)
    await third.hover()
    await expect.poll(() => selectedRow(page, list).then((r) => r?.index)).toBe(2)
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown', { delay: 30 })
    await expect
      .poll(() => selectedRow(page, list))
      .toEqual({
        index: 8,
        scrollable: true,
        inView: true,
      })
  } finally {
    await close()
  }
})

test('a widget popped up keeps its choices for the next time, and none of it reaches the layout', async () => {
  const { page, userData, close } = await launch(undefined, {
    layout: { version: 1, root: { kind: 'pane', id: 't', widget: 'terminal' } },
    settings: { launcher: { showSystem: false, items: [] } },
  })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    // wait: a save of the tree as loaded may land first; whether it comes the page does not say.
    await page.waitForTimeout(1000)
    const before = savedLayout(userData)
    const picker = page.getByTestId('pane-picker')
    const popup = page.getByTestId('popup-pane')

    // That every widget the registry lets pop up comes up is the mount contract's
    // (contracts/mount.spec.ts). A choice made in a popup is there when it is popped up again.
    await page.keyboard.press('Control+Shift+KeyA')
    await picker.locator('[data-testid=pane-picker-placement][data-placement=popup]').click()
    await picker.locator('[data-testid=pane-picker-item][data-widget=cpu]').click()
    await expect(popup.getByTestId('cpu')).toHaveAttribute('data-view', 'line')
    await popup.getByTestId('cpu-view').locator('[data-view=bars]').click()
    await expect(popup.getByTestId('cpu')).toHaveAttribute('data-view', 'bars')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+Shift+KeyA')
    await picker.locator('[data-testid=pane-picker-item][data-widget=cpu]').click()
    await expect(popup.getByTestId('cpu')).toHaveAttribute('data-view', 'bars')
    await page.keyboard.press('Escape')

    // None of it reached the layout.
    await expect(page.getByTestId('pane')).toHaveCount(1)
    await quietFor(1000, async () => savedLayout(userData), 'layout.json')
    expect(savedLayout(userData)).toBe(before)
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('the weather place picker opens over its popup, and Escape closes one at a time', async ({
  shared,
}) => {
  const { page, close } = await shared({
    layout: { version: 1, root: { kind: 'pane', id: 't', widget: 'terminal' } },
  })
  try {
    await page.keyboard.press('Control+Shift+KeyA')
    const picker = page.getByTestId('pane-picker')
    await picker.locator('[data-testid=pane-picker-placement][data-placement=popup]').click()
    await picker.locator('[data-testid=pane-picker-item][data-widget=weather]').click()
    const popup = page.getByTestId('popup-pane')
    await expect(popup).toHaveAttribute('data-widget', 'weather')

    if (!(await popup.getByTestId('weather-location').isVisible())) {
      await popup.getByTestId('weather-settings-toggle').click()
    }
    await popup.getByTestId('weather-location').click()
    const places = page.getByTestId('location-picker')
    await expect(places).toBeVisible()
    await expect(popup).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(places).toHaveCount(0)
    await expect(popup).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(popup).toHaveCount(0)
  } finally {
    await close()
  }
})

test('an exception nothing in the page caught is said as a toast, once', async ({ shared }) => {
  const { page, close } = await shared()
  try {
    await page.evaluate(() => {
      for (let i = 0; i < 2; i++)
        setTimeout(() => {
          throw new Error('a made-up fault')
        }, 0)
    })
    const toast = page.getByTestId('toast').filter({ hasText: 'a made-up fault' })
    await expect(toast).toContainText('elecdex: something failed')
    await quietFor(500, () => toast.count(), 'the toasts')
    await expect(toast).toHaveCount(1)
  } finally {
    await close()
  }
})

test('a closed shell can be put back from its toast, with its session, after the reaper has looked', async ({
  shared,
}) => {
  const layout = {
    version: 1,
    root: {
      kind: 'split',
      id: 's',
      direction: 'row',
      sizes: [0.5, 0.5],
      children: [
        { kind: 'pane', id: 'sh', widget: 'terminal' },
        { kind: 'pane', id: 'c', widget: 'clock' },
      ],
    },
  }
  const { page, userData, close } = await shared({ layout })
  try {
    const shell = terminalPane(page)
    await expect(shell.getByTestId('terminal-host')).toBeVisible()
    // The shell's own session, as the pane records it: the app may run others' too.
    const recorded = () => {
      const saved = JSON.parse(savedLayout(userData) ?? 'null') as {
        root?: { children?: Array<{ id: string; state?: { sessionId?: string } }> }
      } | null
      return saved?.root?.children?.find((child) => child.id === 'sh')?.state?.sessionId ?? null
    }
    await expect.poll(recorded).not.toBeNull()
    const session = recorded()
    const alive = async () =>
      (await page.evaluate(() => window.elecdex.pty.list())).some((s) => s.id === session)
    expect(await alive()).toBe(true)

    await closePane(shell)
    const toast = page.getByTestId('toast').filter({ hasText: 'terminal closed' })
    await expect(toast).toHaveCount(1)
    // Past the reaper's look (four seconds after the panes changed): the shell is kept.
    // wait: the reaper gives no sign that it has looked; only a shell it ended would show
    await page.waitForTimeout(4_500)
    expect(await alive()).toBe(true)

    await toast.getByTestId('toast-action').filter({ hasText: 'undo' }).click({ delay: 20 })
    await expect(toast).toHaveCount(0)
    await expect(page.getByTestId('pane')).toHaveCount(2)
    await expect(terminalPane(page)).toHaveAttribute('data-pane-id', 'sh')
    await expect(terminalPane(page).getByTestId('terminal-host')).toBeVisible()
    expect(await alive()).toBe(true)
    await expect.poll(recorded).toBe(session)
  } finally {
    await close()
  }
})
