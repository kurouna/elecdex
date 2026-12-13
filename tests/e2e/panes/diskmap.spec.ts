import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, type Page } from '@playwright/test'
import { single } from '../support/layouts.js'
import { pickerAnswers } from '../support/os.js'
import { test } from '../support/shared.js'
import { clipboardText } from '../support/stub-hooks.js'
import { beside, closePane, reloadWorkspace, removeDir, tabbed, watching } from '../support.js'

/**
 * The DISK MAP pane against the made-up drives of `ELECDEX_DISKMAP_STUB` (docs/diskmap.md §11):
 * the real scan in its own process, over a C: and a D: held in memory - this machine's disks are
 * never read. What only the running app shows: that a press starts the scan and the map fills,
 * that the scan goes on behind a tab and is followed again when the pane is seen, that PAUSE and
 * STOP reach the worker, and what the pane says when the root cannot be read or the worker dies.
 */

const layout = () => single('diskmap', { id: 'd' })
const notice = (page: Page) => page.getByTestId('diskmap-notice')
const action = (page: Page) => page.getByTestId('diskmap-action')
const subtitle = (page: Page) => page.getByTestId('pane-subtitle')
const cells = async (page: Page): Promise<number> =>
  Number(await page.getByTestId('diskmap-map').getAttribute('data-cells'))

const scanning = async (page: Page): Promise<boolean> =>
  (await watching(page, 'diskmap')).some((w) => w.startsWith('scan '))

async function scanned(page: Page): Promise<void> {
  await expect(notice(page)).toContainText('NOT SCANNED YET')
  await page.getByTestId('diskmap-notice-button').click()
  await expect(subtitle(page)).toContainText('SCANNED TODAY', { timeout: 15_000 })
  await expect.poll(() => cells(page)).toBeGreaterThan(5)
}

test('not scanned yet, then SCAN: the map, the side and the volume fill', async ({ shared }) => {
  const { page, close } = await shared({ layout: layout() })
  try {
    await expect(subtitle(page)).toContainText('C: · 14.0 GB FREE OF 298 GB')
    await expect(notice(page)).toContainText('ONE CPU CORE')
    // Nothing scans before the press: main follows the root's board, no more.
    expect((await watching(page, 'diskmap')).every((w) => w.startsWith('seen '))).toBe(true)
    await scanned(page)
    await expect(page.getByTestId('diskmap-selected')).toContainText('THIS FOLDER')
    await expect(page.getByTestId('diskmap-largest')).toContainText('docker_data.vhdx')
    await expect(page.getByTestId('diskmap-hints')).toContainText('PACKAGE CACHE')
    await expect(page.getByTestId('diskmap-volume')).toContainText('NOT SEEN BY THE SCAN')
    await expect(page.getByTestId('diskmap-volume')).toContainText('1 FOLDER DENIED')
    await expect(action(page)).toHaveText('RESCAN')
    expect(await watching(page, 'diskmap')).toEqual([expect.stringMatching(/^seen [0-9a-f]{16}$/)])
  } finally {
    await close()
  }
})

test('a row of the side opens its folder; Backspace goes up; COPY PATH goes through main', async ({
  shared,
}) => {
  const { app, page, close } = await shared({ layout: layout() })
  try {
    await scanned(page)
    await page.getByTestId('diskmap-largest').getByText('docker_data.vhdx').click()
    const crumbs = page.getByTestId('diskmap-crumbs')
    await expect(crumbs).toContainText('disk')
    await expect(page.getByTestId('diskmap-selected')).toContainText('SELECTED')
    await expect(page.getByTestId('diskmap-selected')).toContainText('docker_data.vhdx')
    await page.getByTestId('diskmap-copy').click()
    await expect(page.getByTestId('diskmap-copy')).toHaveText('COPIED')
    await expect.poll(() => clipboardText(app)).toContain('docker_data.vhdx')
    const depth = await crumbs.locator('button').count()
    await page.locator('[data-testid=diskmap-map] canvas').focus()
    await page.keyboard.press('Backspace')
    await expect(crumbs.locator('button')).toHaveCount(depth - 1)
    // Gone up, the folder it came from is the one selected.
    await expect(page.getByTestId('diskmap-selected')).toContainText('disk')
  } finally {
    await close()
  }
})

test('the map: double-click opens, right-click goes up, Enter opens the selection, a rest tells more', async ({
  shared,
}) => {
  const { page, close } = await shared({ layout: layout() })
  try {
    await scanned(page)
    const canvas = page.locator('[data-testid=diskmap-map] canvas')
    const box = await canvas.boundingBox()
    if (box === null) throw new Error('no map')
    const crumbs = page.getByTestId('diskmap-crumbs').locator('button')
    // Users is the largest top folder, drawn from the top left; its header is the first line.
    const usersHeader = { x: box.x + 30, y: box.y + 7 }
    // A rest on a cell opens its card: what the cell has no room to say.
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.4)
    await expect(page.getByTestId('diskmap-tip')).toContainText('OF ITS FOLDER')
    await page.mouse.dblclick(usersHeader.x, usersHeader.y)
    await expect(crumbs).toHaveCount(2)
    await expect(crumbs.last()).toHaveText('Users')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
    await expect(crumbs).toHaveCount(1)
    // Gone up, the folder it came from is selected: Enter opens it again.
    await expect(page.getByTestId('diskmap-selected')).toContainText('Users')
    await page.mouse.click(box.x + box.width * 0.75, box.y + 7)
    await expect(page.getByTestId('diskmap-selected')).toContainText('SELECTED')
    await expect(page.getByTestId('diskmap-selected')).not.toContainText('Users')
    await page.mouse.click(usersHeader.x, usersHeader.y)
    await expect(page.getByTestId('diskmap-selected')).toContainText('Users')
    await page.keyboard.press('Enter')
    await expect(crumbs).toHaveCount(2)
    await crumbs.first().click()
    await expect(crumbs).toHaveCount(1)
    await expect(page.getByTestId('diskmap-selected')).toContainText('THIS FOLDER')
  } finally {
    await close()
  }
})

test('GROWTH: a second scan lights and lists what grew since the first', async ({ shared }) => {
  const { page, close } = await shared({ layout: layout(), env: { ELECDEX_DISKMAP_STUB: 'grow' } })
  try {
    await scanned(page)
    await expect(page.getByTestId('diskmap-grew')).toHaveCount(0)
    await action(page).click()
    await expect.poll(() => scanning(page), { timeout: 15_000 }).toBe(false)
    const grew = page.getByTestId('diskmap-grew')
    await expect(grew).toContainText('checkpoints')
    await expect(grew).toContainText('3.5 GB')
    await page.getByRole('button', { name: 'GROWTH' }).click()
    await expect(page.getByRole('button', { name: 'GROWTH' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // A row of GREW SINCE opens the folder that grew and selects it.
    await grew.getByText('checkpoints').click()
    await expect(page.getByTestId('diskmap-selected')).toContainText('checkpoints')
    await expect(page.getByTestId('diskmap-selected')).toContainText('SINCE')
  } finally {
    await close()
  }
})

test('two panes: one scan across the app, shared by panes of the same root', async ({ shared }) => {
  const { page, close } = await shared({
    layout: beside('diskmap', { id: 'a', other: 'diskmap' }),
    env: { ELECDEX_DISKMAP_STUB: 'slow' },
  })
  const a = page.locator('[data-testid=pane][data-pane-id=a]')
  const b = page.locator('[data-testid=pane][data-pane-id=diskmap]')
  try {
    await b.getByTestId('diskmap-root').filter({ hasText: 'D:' }).click()
    await expect(b.getByTestId('pane-subtitle')).toContainText('D:')
    await a.getByTestId('diskmap-notice-button').click()
    await expect(a.getByTestId('diskmap-scanline')).toBeVisible()
    // Another root waits: it offers no press while the scan runs, and says why.
    await expect(b.getByTestId('diskmap-notice')).toContainText('C: SCANNING IN ANOTHER PANE')
    await expect(b.getByTestId('diskmap-notice-button')).toHaveCount(0)
    await expect(b.getByTestId('diskmap-action')).toBeDisabled()
    // The same root follows the one scan under way, and can stop it.
    await b.getByTestId('diskmap-root').filter({ hasText: 'C:' }).click()
    await expect(b.getByTestId('diskmap-scanline')).toBeVisible()
    await b.getByTestId('diskmap-scanline').getByRole('button', { name: 'STOP' }).click()
    await expect(a.getByTestId('diskmap-scanline')).toBeHidden()
    await expect(b.getByTestId('diskmap-scanline')).toBeHidden()
    expect(await scanning(page)).toBe(false)
  } finally {
    await close()
  }
})

test('closing the only pane of the root stops its scan', async ({ shared }) => {
  const { page, close } = await shared({ layout: layout(), env: { ELECDEX_DISKMAP_STUB: 'slow' } })
  try {
    await page.getByTestId('diskmap-notice-button').click()
    await expect.poll(() => scanning(page)).toBe(true)
    await closePane(page.locator('[data-testid=pane][data-pane-id=d]'))
    await expect.poll(() => watching(page, 'diskmap'), { timeout: 10_000 }).toEqual([])
  } finally {
    await close()
  }
})

test('RESCAN HERE scans the folder alone, and at the root the whole root', async ({ shared }) => {
  const { page, close } = await shared({ layout: layout() })
  try {
    await scanned(page)
    const crumbs = page.getByTestId('diskmap-crumbs')
    await page.getByTestId('diskmap-largest').getByText('docker_data.vhdx').click()
    await page.locator('[data-testid=diskmap-map] canvas').focus()
    await page.keyboard.press('Backspace')
    await expect(page.getByTestId('diskmap-selected')).toContainText('SELECTED')
    const here = page.getByTestId('diskmap-rescan-here')
    const depth = await crumbs.locator('button').count()
    await here.click()
    await expect.poll(() => scanning(page), { timeout: 15_000 }).toBe(false)
    // The pane stays where it was, with no word of a folder gone, and the map is drawn again.
    await expect(crumbs.locator('button')).toHaveCount(depth)
    await expect(page.getByTestId('diskmap-selected')).toContainText('SELECTED')
    await expect(notice(page)).toHaveCount(0)
    await expect.poll(() => cells(page)).toBeGreaterThan(0)
    // At the root with nothing selected, THIS FOLDER's RESCAN HERE is the whole scan.
    await crumbs.locator('button').first().click()
    await expect(page.getByTestId('diskmap-selected')).toContainText('THIS FOLDER')
    await here.click()
    await expect.poll(() => scanning(page), { timeout: 15_000 }).toBe(false)
    await expect(subtitle(page)).toContainText('SCANNED TODAY')
    await expect(notice(page)).toHaveCount(0)
    await expect.poll(() => cells(page)).toBeGreaterThan(5)
  } finally {
    await close()
  }
})

test('the colour and size switches take, and stay with the pane', async ({ shared }) => {
  const { page, close } = await shared({ layout: layout() })
  try {
    await scanned(page)
    // One scan has nothing to grow from: GROWTH waits for the second.
    await expect(page.getByRole('button', { name: 'GROWTH' })).toBeDisabled()
    await action(page).click()
    await expect
      .poll(async () => (await watching(page, 'diskmap')).some((w) => w.startsWith('scan ')), {
        timeout: 15_000,
      })
      .toBe(false)
    await expect(page.getByRole('button', { name: 'GROWTH' })).toBeEnabled()
    await page.getByRole('button', { name: 'GROWTH' }).click()
    await expect(page.getByRole('button', { name: 'GROWTH' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.getByRole('button', { name: 'APPARENT' }).click()
    await expect(page.getByRole('button', { name: 'APPARENT' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // APPARENT counts the online-only files the disk does not hold: the other size is ON DISK.
    await expect(page.getByTestId('diskmap-selected')).toContainText('ON DISK')
    // Reloaded, the pane keeps its choices and draws the kept scan, scanning nothing.
    await reloadWorkspace(page)
    await expect(page.getByRole('button', { name: 'APPARENT' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('button', { name: 'GROWTH' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect.poll(() => cells(page)).toBeGreaterThan(5)
    await expect(notice(page)).toHaveCount(0)
    expect(await scanning(page)).toBe(false)
  } finally {
    await close()
  }
})

test('a scan goes on behind a tab, and the pane follows it again when shown', async ({
  shared,
}) => {
  const { page, close } = await shared({
    layout: tabbed(['diskmap', 'clock']),
    env: { ELECDEX_DISKMAP_STUB: 'slow' },
  })
  const show = (id: string) => page.locator(`[data-testid=tab][data-pane-id=${id}]`).click()
  try {
    await page.getByTestId('diskmap-notice-button').click()
    await expect(page.getByTestId('diskmap-scanline')).toBeVisible()
    await expect(action(page)).toBeDisabled()
    await show('clock')
    // Not seen: main no longer sends it the board, but the scan it pressed for goes on.
    await expect.poll(() => watching(page, 'diskmap')).toEqual([expect.stringMatching(/^scan /)])
    await show('diskmap')
    await expect(page.getByTestId('group-subtitle')).toContainText('SCANNED TODAY', {
      timeout: 30_000,
    })
  } finally {
    await close()
  }
})

test('PAUSE holds the scan, STOP ends it and keeps nothing of it', async ({ shared }) => {
  const { page, close } = await shared({ layout: layout(), env: { ELECDEX_DISKMAP_STUB: 'slow' } })
  try {
    await page.getByTestId('diskmap-notice-button').click()
    const line = page.getByTestId('diskmap-scanline')
    await expect(line).toContainText('SCANNING')
    await line.getByRole('button', { name: 'PAUSE' }).click()
    await expect(line).toContainText('PAUSED')
    await expect(subtitle(page)).toContainText('PAUSED')
    await line.getByRole('button', { name: 'RESUME' }).click()
    await expect(line).toContainText('SCANNING')
    await line.getByRole('button', { name: 'STOP' }).click()
    await expect(line).toBeHidden()
    await expect(notice(page)).toContainText('NOT SCANNED YET')
    await expect(page.getByTestId('diskmap-notice-button')).toBeEnabled()
  } finally {
    await close()
  }
})

test('a root that cannot be read says so and offers another', async ({ shared }) => {
  const { page, close } = await shared({
    layout: layout(),
    env: { ELECDEX_DISKMAP_STUB: 'denied' },
  })
  try {
    await page.getByTestId('diskmap-notice-button').click()
    await expect(notice(page)).toContainText('ACCESS DENIED')
    await expect(page.getByTestId('diskmap-notice-button')).toHaveText('PICK ANOTHER ROOT')
    await expect(subtitle(page)).toContainText('C: · ACCESS DENIED')
  } finally {
    await close()
  }
})

test('a worker that dies is SCAN FAILED with RETRY', async ({ shared }) => {
  const { page, close } = await shared({ layout: layout(), env: { ELECDEX_DISKMAP_STUB: 'crash' } })
  try {
    await page.getByTestId('diskmap-notice-button').click()
    await expect(notice(page)).toContainText('SCAN FAILED', { timeout: 15_000 })
    await expect(page.getByTestId('diskmap-notice-button')).toHaveText('RETRY')
    // The header says the same as the notice, though no scan was ever kept.
    await expect(action(page)).toHaveText('RETRY')
    expect(await watching(page, 'diskmap')).toEqual([expect.stringMatching(/^seen /)])
  } finally {
    await close()
  }
})

test('small, a pane keeps its notice and its button', async ({ shared }) => {
  const { page, close } = await shared({ layout: beside('diskmap', { id: 'd', sizes: [12, 88] }) })
  try {
    await expect(page.getByTestId('diskmap')).toHaveAttribute('data-shape', 'small')
    await expect(notice(page)).toContainText('NOT SCANNED YET')
    await page.getByTestId('diskmap-notice-button').click()
    await expect(page.getByTestId('diskmap-smalllist')).toBeVisible({ timeout: 15_000 })
    await expect(action(page)).toHaveText('RESCAN')
  } finally {
    await close()
  }
})

test('FOLDER… maps a folder picked in main, and FORGET lets it go', async ({ shared }) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'elecdex-diskmap-'))
  const { app, page, close } = await shared({ layout: layout() })
  try {
    await pickerAnswers(app, dir)
    await page.getByTestId('diskmap-pick').click()
    const folder = page.getByTestId('diskmap-root').filter({ hasText: path.basename(dir) })
    await expect(folder).toHaveAttribute('aria-pressed', 'true')
    // A folder's size is not known before its scan: no estimate of the time.
    await expect(notice(page)).not.toContainText('MINUTE')
    await page.getByTestId('diskmap-notice-button').click()
    await expect(page.getByTestId('diskmap-largest')).toContainText('video.mp4', {
      timeout: 15_000,
    })
    await page.getByTestId('diskmap-forget').click()
    await expect(folder).toHaveCount(0)
    await expect(page.getByTestId('diskmap-root').first()).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await close()
    removeDir(dir)
  }
})
