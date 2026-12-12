import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { type ElectronApplication, expect, test } from '@playwright/test'
import type { Settings } from '../../../src/shared/settings.js'
import {
  clickThen,
  LEAVING,
  launch,
  openSettings,
  SINGLE_CLOCK,
  SINGLE_TERMINAL,
  savedSettings as savedFile,
  terminalPane,
} from '../support.js'

/** The settings dialog: appearance, shortcuts and the update check. */

/** settings.json as main last wrote it (empty before its first write), to read a setting from. */
const savedSettings = (userData: string) => (savedFile(userData) ?? {}) as Partial<Settings>

test('settings open from the shortcut, apply at once and are saved', async () => {
  const { page, userData, close } = await launch(undefined, { layout: SINGLE_CLOCK })
  try {
    const dialog = await openSettings(page)

    await page.getByTestId('settings-theme').selectOption('amber')
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
      .toBe('amber')
    await page.getByTestId('settings-launcher-system').uncheck()
    await expect.poll(() => savedSettings(userData).launcher?.showSystem).toBe(false)
    expect(savedSettings(userData).theme).toBe('amber')

    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  } finally {
    await close()
  }
})

test('a shortcut can be rebound, cleared and reset, and conflicts are shown', async () => {
  const { page, userData, close } = await launch(undefined, { layout: SINGLE_CLOCK })
  try {
    await openSettings(page, 'keyboard')
    const addPane = page.locator('[data-testid=keybinding][data-action="pane.add"]')
    await expect(addPane.getByTestId('keybinding-chord')).toHaveText('Ctrl+Shift+A')

    // A plain key is refused: the shell needs it.
    await addPane.getByTestId('keybinding-chord').click()
    await page.keyboard.press('KeyP')
    await expect(addPane).toContainText(/use ctrl, alt or a function key/i)
    await page.keyboard.press('Alt+KeyP')
    await expect(addPane.getByTestId('keybinding-chord')).toHaveText('Alt+P')
    await expect.poll(() => savedSettings(userData).keybindings).toEqual({ 'pane.add': 'Alt+KeyP' })

    // Another action on a chord already in use is flagged.
    const quit = page.locator('[data-testid=keybinding][data-action="app.quit"]')
    await quit.getByTestId('keybinding-chord').click()
    await page.keyboard.press('Control+Shift+KeyE')
    await expect(quit.getByTestId('keybinding-conflict')).toHaveText(/in use by split right/i)
    await quit.getByTestId('keybinding-reset').click()
    await expect(quit.getByTestId('keybinding-conflict')).toHaveCount(0)

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('settings-dialog')).toHaveCount(0)

    // The new chord works and the old one no longer does.
    await page.keyboard.press('Control+Shift+KeyA')
    await expect(page.getByTestId('pane-picker')).toHaveCount(0)
    await page.keyboard.press('Alt+KeyP')
    await expect(page.getByTestId('pane-picker')).toBeVisible()
    await page.keyboard.press('Escape')

    // Cleared, then back to the default.
    await openSettings(page, 'keyboard')
    await addPane.getByTestId('keybinding-clear').click()
    await expect(addPane.getByTestId('keybinding-chord')).toHaveText('none')
    await addPane.getByTestId('keybinding-reset').click()
    await expect(addPane.getByTestId('keybinding-chord')).toHaveText('Ctrl+Shift+A')
    await expect.poll(() => savedSettings(userData).keybindings).toEqual({})
  } finally {
    await close()
  }
})

test.describe('update check', () => {
  let server: Server
  let stubUrl = ''
  let requests = 0

  test.beforeAll(async () => {
    server = createServer((_req, res) => {
      requests += 1
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          tag_name: 'v99.0.0',
          html_url: 'https://github.com/kurouna/elecdex/releases/tag/v99.0.0',
          draft: false,
          prerelease: false,
        }),
      )
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    stubUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/releases/latest`
  })

  test.afterAll(async () => {
    await new Promise((resolve) => server.close(resolve))
  })

  test('a newer release is announced and links to its page; the daily check can be turned off', async () => {
    const { app, page, userData, close } = await launch(undefined, {
      layout: SINGLE_CLOCK,
      env: { ELECDEX_UPDATES_URL: stubUrl },
    })
    try {
      await app.evaluate(({ shell }) => {
        const opened: string[] = []
        ;(globalThis as { __opened?: string[] }).__opened = opened
        shell.openExternal = async (url: string) => {
          opened.push(url)
        }
      })
      await openSettings(page, 'updates')
      await page.getByTestId('settings-updates-now').click()
      await expect(page.getByTestId('settings-updates-status')).toHaveAttribute(
        'data-state',
        'available',
      )
      await expect(page.getByTestId('settings-updates-status')).toContainText('99.0.0')
      expect(requests).toBeGreaterThanOrEqual(1)

      await page.getByTestId('settings-updates-check').uncheck()
      await expect.poll(() => savedSettings(userData).updates?.check).toBe(false)
      await page.keyboard.press('Escape')

      const notice = page.getByTestId('update-notice')
      await expect(notice).toContainText('99.0.0')
      await notice.getByRole('button', { name: /available/i }).click()
      await expect
        .poll(() => app.evaluate(() => (globalThis as { __opened?: string[] }).__opened))
        .toEqual(['https://github.com/kurouna/elecdex/releases/tag/v99.0.0'])
      // Dismissed, it powers off before it goes.
      const noticeSel = '[data-testid=update-notice]'
      expect(await clickThen(page, '[data-testid=update-notice-dismiss]', [noticeSel])).toEqual({
        [noticeSel]: LEAVING,
      })
      await expect(notice).toHaveCount(0)
    } finally {
      await close()
    }
  })
})

test('a shell starts in the home folder by default, and in the folder chosen in settings', async () => {
  const { page, userData, close } = await launch(undefined, { layout: SINGLE_TERMINAL })
  // Paths as the shells report them may differ in case, separators and a trailing one.
  const same = (a: string) => a.trim().replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
  const cwdOf = (pane: ReturnType<typeof terminalPane>) =>
    expect.poll(async () => same(await pane.getByTestId('pane-subtitle').innerText()), {
      timeout: 40_000,
      intervals: [300],
    })
  try {
    // Not the folder the app was started from: home.
    await cwdOf(terminalPane(page).first()).toBe(same(os.homedir()))

    await openSettings(page)
    const input = page.getByTestId('settings-start-directory')
    const note = page.getByTestId('settings-start-directory-note')
    await expect(input).toHaveValue('')
    await expect(input).toHaveAttribute('placeholder', `home (${os.homedir()})`)

    // A folder that is not there: kept as typed, and the dialog says shells start at home.
    await input.fill(path.join(userData, 'no-such-folder'))
    await input.press('Enter')
    await expect
      .poll(() => savedSettings(userData).terminal?.startDirectory)
      .toBe(path.join(userData, 'no-such-folder'))
    await expect(note).toHaveClass(/problem/)
    await expect(note).toContainText('Not a folder')

    await input.fill(userData)
    await input.press('Enter')
    await expect.poll(() => savedSettings(userData).terminal?.startDirectory).toBe(userData)
    await expect(note).not.toHaveClass(/problem/)
    await page.keyboard.press('Escape')

    // A new shell starts there; the one already open stays where it is.
    await page.keyboard.press('Control+Shift+KeyA')
    await page.locator('[data-testid=pane-picker-item][data-widget=terminal]').click()
    const panes = page.locator('[data-testid=pane][data-widget=terminal]')
    await expect(panes).toHaveCount(2)
    await cwdOf(panes.nth(1)).toBe(same(userData))
    await cwdOf(panes.nth(0)).toBe(same(os.homedir()))

    // "home" clears the setting.
    await openSettings(page)
    await page.getByTestId('settings-start-directory-home').click()
    await expect.poll(() => savedSettings(userData).terminal?.startDirectory).toBe('')
    await expect(input).toHaveValue('')
  } finally {
    await close()
  }
})

test('the window section offers what this machine can actually do', async () => {
  test.skip(process.platform === 'win32', 'all of it is offered here: background.spec.ts covers it')
  const { page, close } = await launch(undefined, { layout: SINGLE_CLOCK })
  try {
    await openSettings(page, 'window')

    if (process.platform === 'darwin') {
      // macOS keeps the app running with no window, so closing and minimising
      // are the platform's and are not offered; the menu bar icon, the shortcut
      // and the login item are.
      await expect(page.getByTestId('settings-close-to-tray')).toHaveCount(0)
      await expect(page.getByTestId('settings-minimize-to-tray')).toHaveCount(0)
      await expect(page.getByTestId('settings-stays-note')).toBeVisible()
      await expect(page.getByTestId('settings-tray-icon')).toBeVisible()
      await expect(page.getByTestId('settings-launch-at-login')).toBeVisible()
      // The login item is the app itself: no arguments, so no "start hidden".
      await expect(page.getByTestId('settings-start-in-background')).toHaveCount(0)
      return
    }

    // Linux: the sign-in entry is always on offer, and the rest depends on the
    // desktop this run happens to have - a tray to put the window in, and a
    // session that lets an app hold keys.
    await expect(page.getByTestId('settings-launch-at-login')).toBeVisible()
    const trayRows = await page.getByTestId('settings-close-to-tray').count()
    const trayNote = await page.getByTestId('settings-no-tray-note').count()
    expect(trayRows + trayNote, 'either the option or the reason it is missing').toBeGreaterThan(0)
    const shortcut = await page.getByTestId('settings-global-shortcut').isDisabled()
    const shortcutNote = await page.getByTestId('settings-no-shortcut-note').count()
    expect(shortcut ? shortcutNote : 0, 'a disabled shortcut says why').toBe(shortcut ? 1 : 0)
  } finally {
    await close()
  }
})

/**
 * Where the window is and which display that is, counted from the left from 1 as the setting
 * counts them (shared/display.ts): the display holding most of it.
 */
const placement = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win === undefined) throw new Error('no window')
    const bounds = win.getBounds()
    const on = screen.getDisplayMatching(bounds)
    const ordered = [...screen.getAllDisplays()].sort(
      (a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y,
    )
    return {
      bounds,
      number: ordered.findIndex((d) => d.id === on.id) + 1,
      primary: on.id === screen.getPrimaryDisplay().id,
    }
  })

// Issue #48. The runners have one display, so this holds the choice where there is nothing to
// choose: a display that is not there opens on the primary one, and a choice waits for the next
// launch. With two displays here, it opens on the leftmost after the restart.
test('the display to open on: one not connected opens on the primary display, and a choice waits for the next launch', async () => {
  const launched = await launch(undefined, {
    layout: SINGLE_CLOCK,
    settings: { window: { display: 7 } },
    args: ['--monitor=9'],
  })
  let current = launched
  try {
    const { page, app, userData } = launched
    const before = await placement(app)
    expect(before.primary, '--monitor=9 and display 7 are not there').toBe(true)

    const list = await page.evaluate(() => window.elecdex.system.displays())
    expect(list.displays.length).toBeGreaterThan(0)
    expect(list.displays.map((d) => d.number)).toEqual(list.displays.map((_, i) => i + 1))
    expect(list.displays.filter((d) => d.primary)).toHaveLength(1)

    await openSettings(page, 'window')
    if (!list.placeable) {
      await expect(page.getByTestId('settings-display-note')).toContainText('Wayland')
      return
    }
    const choice = page.getByTestId('settings-display')
    await expect(choice).toHaveValue('7')
    await expect(page.getByTestId('settings-display-note')).toContainText('not connected')

    await choice.selectOption('1')
    await expect.poll(() => savedSettings(userData).window?.display).toBe(1)
    await expect(page.getByTestId('settings-display-note')).toContainText(
      'next time elecdex starts',
    )
    // Not moved while it runs.
    expect((await placement(app)).bounds).toEqual(before.bounds)

    // --monitor=9 is still given, and still not there: the setting decides.
    current = await launched.relaunch()
    expect((await placement(current.app)).number).toBe(1)
  } finally {
    await current.close()
  }
})
