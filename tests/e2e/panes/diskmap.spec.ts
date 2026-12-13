import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, type Page } from '@playwright/test'
import { single } from '../support/layouts.js'
import { pickerAnswers } from '../support/os.js'
import { test } from '../support/shared.js'
import { clipboardText } from '../support/stub-hooks.js'
import { beside, removeDir, tabbed, watching } from '../support.js'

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

test('RESCAN HERE scans the folder alone, and at the root the whole root', async ({ shared }) => {
  const { page, close } = await shared({ layout: layout() })
  const scanning = async () => (await watching(page, 'diskmap')).some((w) => w.startsWith('scan '))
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
    await expect.poll(scanning, { timeout: 15_000 }).toBe(false)
    // The pane stays where it was, with no word of a folder gone, and the map is drawn again.
    await expect(crumbs.locator('button')).toHaveCount(depth)
    await expect(page.getByTestId('diskmap-selected')).toContainText('SELECTED')
    await expect(notice(page)).toHaveCount(0)
    await expect.poll(() => cells(page)).toBeGreaterThan(0)
    // At the root with nothing selected, THIS FOLDER's RESCAN HERE is the whole scan.
    await crumbs.locator('button').first().click()
    await expect(page.getByTestId('diskmap-selected')).toContainText('THIS FOLDER')
    await here.click()
    await expect.poll(scanning, { timeout: 15_000 }).toBe(false)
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
