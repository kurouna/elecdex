import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, type Page } from '@playwright/test'
import { test } from '../support/shared.js'
import {
  addGame,
  addIcon,
  addLogo,
  fakeSteam,
  launches,
  listings,
  pngOf,
  steamStub,
} from '../support/steam.js'
import { beside, launch, pickerAnswers, quietFor, single, tabbed, watching } from '../support.js'

/**
 * The STEAM pane on main's stand-in (ELECDEX_STEAM_STUB=1, set for every test): Steam is looked
 * for only in a made-up folder a test makes and names in settings.json, nothing of this machine's
 * is read, and a launch is only noted (docs/steam.md §15). Every game here is invented.
 */

const GAMES = [
  { appid: 10, name: 'Hollow Lantern', lastPlayed: 1_700_000_300 },
  { appid: 20, name: 'Orbit Drift', lastPlayed: 1_700_000_100 },
  { appid: 30, name: 'Paper Kites' },
]

const tiles = (page: Page) => page.getByTestId('steam-game')
const names = (page: Page) =>
  tiles(page).evaluateAll((all) =>
    all.map((tile) => tile.querySelector('.name')?.textContent?.trim()),
  )

test('lists the games, sorts and filters them, and starts the first with Enter', async () => {
  const steam = fakeSteam(GAMES.slice(0, 2), [{ games: GAMES.slice(2) }])
  const { app, page, close } = await launch(undefined, {
    layout: single('steam', { id: 's' }),
    settings: { steam: { root: steam.root } },
  })
  try {
    await expect(tiles(page)).toHaveCount(3)
    // Played last first; never played after, by name.
    expect(await names(page)).toEqual(['Hollow Lantern', 'Orbit Drift', 'Paper Kites'])
    await expect(page.getByTestId('steam-info')).toContainText('2 libraries · 0 hidden')
    await expect(page.locator('[data-testid=pane][data-widget=steam]')).toContainText('3 games')

    await page.getByTestId('steam-sort-az').click({ delay: 20 })
    await expect.poll(() => names(page)).toEqual(['Hollow Lantern', 'Orbit Drift', 'Paper Kites'])
    await page.getByTestId('steam-sort-recent').click({ delay: 20 })

    await page.getByTestId('steam-filter').fill('kit')
    await expect(tiles(page)).toHaveCount(1)
    await page.getByTestId('steam-filter').press('Enter')
    await expect(page.getByTestId('steam-status')).toContainText('sent to Steam: Paper Kites')
    // Started through Steam's own command, the appid the only thing taken from the page.
    expect(await launches(app)).toEqual([
      {
        kind: 'spawn',
        argv: ['steam', 'steam://rungameid/30'],
        fallbacks: ['/usr/games/steam', '/usr/bin/steam'],
      },
    ])

    // A failure is said in the status line.
    await steamStub(app, { fail: 'flatpak: command not found' })
    await page.getByTestId('steam-filter').fill('')
    await tiles(page).first().click({ delay: 20 })
    await expect(page.getByTestId('steam-status')).toContainText(
      'Hollow Lantern: flatpak: command not found',
    )

    // Only an appid of the list is started, whatever the page sends.
    await steamStub(app, { fail: '' })
    const refused = await page.evaluate(async () => [
      await window.elecdex.steam.launch('99'),
      await window.elecdex.steam.launch('steam://uninstall/10'),
    ])
    expect(refused).toEqual([
      { ok: false, error: 'not in the steam library' },
      { ok: false, error: 'invalid id' },
    ])
    expect(await launches(app)).toHaveLength(2)
    // ...and only a picture of an appid in a look of three.
    const pictures = await page.evaluate(async () => [
      await window.elecdex.steam.art('10/../1', 'icon'),
      await window.elecdex.steam.art('10', 'poster' as never),
      await window.elecdex.steam.art('10', 123 as never),
    ])
    expect(pictures).toEqual([null, null, null])

    // Resting on a tile opens its card: what the tile has no room for.
    await tiles(page).nth(1).hover()
    await expect(page.getByTestId('steam-card')).toContainText('appid')
    await expect(page.getByTestId('steam-card')).toContainText('20')
  } finally {
    await close()
  }
})

test('shows a game whose install ends while the pane is open, and not before', async () => {
  const steam = fakeSteam(GAMES.slice(0, 1))
  const { app, page, close } = await launch(undefined, {
    layout: single('steam', { id: 's' }),
    settings: { steam: { root: steam.root } },
  })
  try {
    await expect(tiles(page)).toHaveCount(1)
    const watched = await watching(page, 'steam')
    // A first install, still downloading: not a game yet.
    addGame(steam.root, { appid: 40, name: 'Rust Bloom', flags: 1026, depots: false })
    await expect(page.getByTestId('steam-info')).toContainText('1 hidden', { timeout: 10_000 })
    await expect(tiles(page)).toHaveCount(1)
    // What Steam writes while downloading is not a list file: nothing is read for it, past
    // the 2 s a change is gathered for.
    const before = await listings(app)
    mkdirSync(path.join(steam.root, 'steamapps', 'downloading', '40'), { recursive: true })
    writeFileSync(path.join(steam.root, 'steamapps', 'downloading', '40', 'chunk'), 'x')
    await quietFor(3000, () => listings(app), 'the listings of steamapps')
    expect(await listings(app)).toBe(before)
    // Done: the tile comes.
    addGame(steam.root, { appid: 40, name: 'Rust Bloom' })
    await expect(tiles(page)).toHaveCount(2, { timeout: 10_000 })
    await expect(page.getByTestId('steam-info')).toContainText('0 hidden')
    expect(await watching(page, 'steam')).toEqual(watched)
  } finally {
    await close()
  }
})

test('with no Steam, the pane is the diagnostics, which copy', async () => {
  const { page, close } = await launch(undefined, { layout: single('steam', { id: 's' }) })
  try {
    const text = page.getByTestId('steam-diagnostics-text')
    await expect(text).toContainText('steam not found: choose its folder in settings')
    // Launches here run Steam's command (the stand-in is Linux's), so which app takes steam:// is
    // asked only when copied: the call may wait on xdg-mime.
    await expect(text).toContainText('steam://  → (asked when copied)')
    await expect(text).toContainText('steam → /usr/games/steam (fixed path; not on PATH)')
    await page.evaluate(() => {
      const copied: string[] = []
      ;(window as unknown as { __copied: string[] }).__copied = copied
      Object.defineProperty(navigator.clipboard, 'writeText', {
        value: async (value: string) => {
          copied.push(value)
        },
      })
    })
    await page.getByTestId('steam-diagnostics-copy').click({ delay: 20 })
    await expect(page.getByTestId('steam-diagnostics-copy')).toHaveText('copied')
    const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)
    expect(copied[0]).toContain('steam pane')
    // What the stand-in answers, never what this machine has registered.
    expect(copied[0]).toContain('steam://  → Steam (stub)')
    await expect(text).toContainText('steam://  → Steam (stub)')
  } finally {
    await close()
  }
})

test('the shortcut pops it up; a game started closes it, and one Escape puts it away typed or not', async () => {
  const steam = fakeSteam(GAMES)
  const { app, page, close } = await launch(undefined, {
    layout: single('clock', { id: 'c' }),
    settings: { steam: { root: steam.root } },
  })
  try {
    await page.keyboard.press('Control+Shift+KeyJ')
    const popup = page.getByTestId('popup-pane')
    await expect(popup).toHaveAttribute('data-widget', 'steam')
    await expect(popup.getByTestId('steam-filter')).toBeFocused()
    await expect(popup.getByTestId('steam-game')).toHaveCount(3)
    await page.keyboard.type('orbit')
    await page.keyboard.press('Enter')
    await expect(popup).toHaveCount(0)
    await expect.poll(async () => (await launches(app)).length).toBe(1)

    // A failure known only once the popup went is a toast.
    await steamStub(app, { fail: 'steam ended with 1', answerAfterMs: 1500 })
    await page.keyboard.press('Control+Shift+KeyJ')
    await expect(popup.getByTestId('steam-game')).toHaveCount(3)
    await page.keyboard.type('paper')
    await page.keyboard.press('Enter')
    await expect(popup).toHaveCount(0)
    await expect(
      page.getByTestId('toast').filter({ hasText: 'steam: launch failed' }),
    ).toContainText('Paper Kites: steam ended with 1')
    await steamStub(app, { fail: '', answerAfterMs: 0 })

    await page.keyboard.press('Control+Shift+KeyJ')
    await expect(popup.getByTestId('steam-filter')).toBeFocused()
    // The diagnostics over the list take the first Escape, and hand the keyboard back.
    await popup.getByTestId('steam-info').click({ delay: 20 })
    await expect(popup.getByTestId('steam-diagnostics')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(popup.getByTestId('steam-diagnostics')).toHaveCount(0)
    await expect(popup.getByTestId('steam-filter')).toBeFocused()
    await page.keyboard.type('zzz')
    await page.keyboard.press('Escape')
    await expect(popup).toHaveCount(0)
    // Gone, it holds nothing.
    await expect.poll(() => watching(page, 'steam')).toEqual([])
  } finally {
    await close()
  }
})

test('while a launch waits on Steam another game starts, the same one twice starts once, and the line says the last', async () => {
  const steam = fakeSteam(GAMES)
  const { app, page, close } = await launch(undefined, {
    layout: single('steam', { id: 's' }),
    settings: { steam: { root: steam.root } },
  })
  try {
    await expect(tiles(page)).toHaveCount(3)
    // Every text the status line shows, as it shows it.
    await page.evaluate(() => {
      const seen: string[] = []
      ;(window as unknown as { __said: string[] }).__said = seen
      const line = document.querySelector('[data-testid=steam-status]') as HTMLElement
      new MutationObserver(() => seen.push(line.textContent ?? '')).observe(line, {
        childList: true,
        characterData: true,
        subtree: true,
      })
    })
    await steamStub(app, { answerAfterMs: 1500 })
    const hollow = page.locator('[data-testid=steam-game][data-id="10"]')
    const orbit = page.locator('[data-testid=steam-game][data-id="20"]')
    await hollow.click({ delay: 20 })
    await hollow.click({ delay: 20 })
    await orbit.click({ delay: 20 })
    await expect(page.getByTestId('steam-status')).toHaveText('sent to Steam: Orbit Drift')
    const argv = (await launches(app)).map((l) => (l as { argv: string[] }).argv[1])
    expect(argv).toEqual(['steam://rungameid/10', 'steam://rungameid/20'])
    // Hollow Lantern's answer came while Orbit Drift was the one pressed last: never said.
    const said = await page.evaluate(() => (window as unknown as { __said: string[] }).__said)
    expect(said).not.toContain('sent to Steam: Hollow Lantern')
  } finally {
    await close()
  }
})

test('popped up, it goes only after the blink of the game pressed last', async () => {
  const steam = fakeSteam(GAMES)
  const { app, page, close } = await launch(undefined, {
    layout: single('clock', { id: 'c' }),
    settings: { steam: { root: steam.root } },
  })
  try {
    await steamStub(app, { answerAfterMs: 1500 })
    await page.keyboard.press('Control+Shift+KeyJ')
    const popup = page.getByTestId('popup-pane')
    await expect(popup.getByTestId('steam-game')).toHaveCount(3)
    await popup.locator('[data-testid=steam-game][data-id="10"]').click({ delay: 20 })
    const orbit = popup.locator('[data-testid=steam-game][data-id="20"]')
    const pressed = Date.now()
    await orbit.click({ delay: 20 })
    await expect(popup).toHaveCount(0)
    // Gone no sooner than Orbit Drift's whole blink (0.6 s, then the power-off): Hollow Lantern's,
    // cut short by it, closed the popup at once before (found in review).
    expect(Date.now() - pressed).toBeGreaterThanOrEqual(600)
    await expect.poll(async () => (await launches(app)).length).toBe(2)
  } finally {
    await close()
  }
})

test('with no Steam, the shortcut gives the keyboard to LOOK AGAIN, which finds Steam installed since', async () => {
  const { app, page, close } = await launch(undefined, { layout: single('shell', { id: 't' }) })
  try {
    await page.keyboard.press('Control+Shift+KeyJ')
    const popup = page.getByTestId('popup-pane')
    await expect(popup).toHaveAttribute('data-widget', 'steam')
    await expect(popup.getByTestId('steam-diagnostics-text')).toContainText('steam not found')
    // Never the shell behind: what is typed next stays in the popup.
    await expect(popup.getByTestId('steam-look-again')).toBeFocused()

    // Installed while the pane is open: no folder is watched, so it is found when asked.
    const steam = fakeSteam(GAMES)
    await steamStub(app, { root: steam.root })
    await page.keyboard.press('Enter')
    await expect(popup.getByTestId('steam-game')).toHaveCount(3)
  } finally {
    await close()
  }
})

test('a STEAM pane behind a tab reads nothing; brought forward, it shows the pictures Steam got meanwhile', async () => {
  const steam = fakeSteam(GAMES.slice(0, 1))
  const { page, close } = await launch(undefined, {
    layout: tabbed(['steam', 'clock']),
    settings: { steam: { root: steam.root } },
  })
  try {
    await expect(tiles(page)).toHaveCount(1)
    await expect(page.getByTestId('steam-icon')).toHaveCount(0)
    await expect.poll(() => watching(page, 'steam')).toEqual(['board'])
    await page.locator('[data-testid=tab][data-pane-id=clock]').click({ delay: 20 })
    await expect.poll(() => watching(page, 'steam')).toEqual([])
    // Steam fetches the picture while the pane is away.
    addIcon(steam.root, 10)
    await quietFor(500, () => watching(page, 'steam'), 'the steam watch')
    await page.locator('[data-testid=tab][data-pane-id=steam]').click({ delay: 20 })
    await expect(page.getByTestId('steam-icon')).toHaveCount(1)
  } finally {
    await close()
  }
})

test('two panes on one page share the board: closing one keeps the other current', async () => {
  const steam = fakeSteam(GAMES.slice(0, 1))
  // One allowed by the picker, but a layout from disk may hold two.
  const { page, close } = await launch(undefined, {
    layout: beside('steam', { id: 'a', other: 'steam' }),
    settings: { steam: { root: steam.root } },
  })
  try {
    await expect(tiles(page)).toHaveCount(2)
    const second = page.locator('[data-testid=pane][data-pane-id=steam]')
    await second.hover()
    await second.getByTestId('pane-close').click({ delay: 20 })
    await expect(page.locator('[data-testid=pane][data-widget=steam]')).toHaveCount(1)
    expect(await watching(page, 'steam')).toEqual(['board'])
    addGame(steam.root, { appid: 50, name: 'Velvet Signal' })
    await expect(tiles(page)).toHaveCount(2, { timeout: 10_000 })
  } finally {
    await close()
  }
})

test('the logo look draws a logo kept by language, with no name under it, and the icon standing in with one', async () => {
  const steam = fakeSteam([
    { appid: 10, name: 'Hollow Lantern', language: 'japanese' },
    { appid: 20, name: 'Orbit Drift' },
  ])
  addLogo(steam.root, 10, 'japanese')
  addIcon(steam.root, 20)
  const { page, close } = await launch(undefined, {
    layout: single('steam', { id: 's' }),
    settings: { steam: { root: steam.root, look: 'logo' } },
  })
  try {
    const hollow = page.locator('[data-testid=steam-game][data-id="10"]')
    const orbit = page.locator('[data-testid=steam-game][data-id="20"]')
    await expect(hollow.locator('img')).toHaveAttribute('src', /^data:image\/png/)
    await expect(hollow.locator('.name')).toHaveCount(0)
    await expect(hollow).toHaveAccessibleName('Hollow Lantern')
    await expect(orbit.locator('img')).toHaveAttribute('src', /^data:image/)
    await expect(orbit.locator('.name')).toHaveText('Orbit Drift')
  } finally {
    await close()
  }
})

test('the UPDATE badge is drawn over the icon where they meet, on a tile whose name takes two lines', async () => {
  // Found on a real Steam in a narrow pane: the icon was drawn over the badge, leaving "DATE".
  const steam = fakeSteam([{ appid: 10, name: 'Little Lantern, Big Harbor Deluxe', flags: 6 }])
  addIcon(steam.root, 10)
  const { page, close } = await launch(undefined, {
    layout: single('steam', { id: 's' }),
    settings: { steam: { root: steam.root, look: 'icon' } },
  })
  try {
    const tile = page.locator('[data-testid=steam-game][data-id="10"]')
    await expect(tile.locator('img')).toHaveAttribute('src', /^data:image/)
    const badge = tile.locator('.badge')
    await expect(badge).toHaveText(/update/i)
    // Where the badge and the icon overlap, what is painted on top: the badge, or the icon's
    // picture. Asked of the paint order itself, so the test holds whatever the fonts make of the
    // layout, and fails on a layout where the two do not meet.
    const order = await tile.evaluate((t) => {
      const badge = t.querySelector('.badge')
      const icon = t.querySelector('.icon')
      if (badge === null || icon === null) return 'missing'
      const b = badge.getBoundingClientRect()
      const i = icon.getBoundingClientRect()
      const left = Math.max(b.left, i.left)
      const right = Math.min(b.right, i.right)
      const top = Math.max(b.top, i.top)
      const bottom = Math.min(b.bottom, i.bottom)
      if (right - left < 1 || bottom - top < 1) return 'apart'
      // elementsFromPoint skips what has pointer-events: none; neither the badge nor the icon sets it.
      const stack = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2)
      const first = stack.find((e) => badge.contains(e) || icon.contains(e))
      if (first === undefined) return 'nothing'
      return badge.contains(first) ? 'badge' : 'icon'
    })
    expect(order).toBe('badge')
    // The case found: a name of two lines pushes the icon up under the badge.
    const lines = await tile.locator('.name').evaluate((name) => {
      const range = document.createRange()
      range.selectNodeContents(name)
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size
    })
    expect(lines).toBe(2)
  } finally {
    await close()
  }
})

test('a logo that is not wide stays inside its tile, taking the room the name would have', async () => {
  const steam = fakeSteam([{ appid: 10, name: 'Hollow Lantern' }])
  // Nearly square, as many logos are (found by hand: one spilled out of its tile's frame).
  addLogo(steam.root, 10, undefined, pngOf(400, 360))
  const { page, close } = await launch(undefined, {
    layout: single('steam', { id: 's' }),
    settings: { steam: { root: steam.root, look: 'logo' } },
  })
  try {
    const tile = page.locator('[data-testid=steam-game][data-id="10"]')
    await expect(tile.locator('img')).toHaveAttribute('src', /^data:image\/png/)
    const [frame, picture] = await Promise.all([
      tile.evaluate((e) => e.getBoundingClientRect().toJSON()),
      tile.locator('img').evaluate((e) => e.getBoundingClientRect().toJSON()),
    ])
    expect(picture.top).toBeGreaterThanOrEqual(frame.top)
    expect(picture.bottom).toBeLessThanOrEqual(frame.bottom)
    expect(picture.left).toBeGreaterThanOrEqual(frame.left)
    expect(picture.right).toBeLessThanOrEqual(frame.right)
    // With no name under it, the logo has more than the name's line of height.
    expect(picture.height).toBeGreaterThan(frame.height * 0.6)
  } finally {
    await close()
  }
})

test('settings: the folder is chosen in the OS dialog and checked by main; the look changes the tiles', async () => {
  const steam = fakeSteam(GAMES.slice(0, 2))
  const { app, page, close } = await launch(undefined, { layout: single('steam', { id: 's' }) })
  const settings = async (change: () => Promise<void>) => {
    await page.keyboard.press('Control+Shift+Period')
    await expect(page.getByTestId('settings-dialog')).toBeVisible()
    await page.getByTestId('settings-steam').scrollIntoViewIfNeeded()
    await change()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('settings-dialog')).toHaveCount(0)
  }
  try {
    await expect(page.getByTestId('steam-diagnostics')).toBeVisible()
    await settings(async () => {
      // A folder with no Steam in it is refused, and nothing is written.
      await pickerAnswers(app, mkdtempSync(path.join(tmpdir(), 'elecdex-not-steam-')))
      await page.getByTestId('settings-steam-choose').click({ delay: 20 })
      await expect(page.getByTestId('settings-steam-note')).toContainText('No Steam library there')
      await expect(page.getByTestId('settings-steam-root')).toContainText('found by itself')

      await pickerAnswers(app, steam.root)
      await page.getByTestId('settings-steam-choose').click({ delay: 20 })
      await expect(page.getByTestId('settings-steam-root')).toContainText('Steam')
      await expect(page.getByTestId('settings-steam-clear')).toBeEnabled()
    })
    await expect(tiles(page)).toHaveCount(2)

    await settings(() =>
      page
        .getByTestId('settings-steam-look')
        .selectOption('cover')
        .then(() => {}),
    )
    await expect(page.getByTestId('steam')).toHaveAttribute('data-look', 'cover')
    await expect(tiles(page).first()).toHaveAttribute('data-aspect', 'portrait')

    await settings(async () => {
      await page.getByTestId('settings-steam-clear').click({ delay: 20 })
      await expect(page.getByTestId('settings-steam-root')).toContainText('found by itself')
    })
    await expect(page.getByTestId('steam-diagnostics')).toBeVisible()
  } finally {
    await close()
  }
})
