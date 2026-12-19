import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import type { ElectronApplication } from '@playwright/test'

/**
 * A made-up Steam for the STEAM pane's tests (docs/steam.md §15): a folder in the temp directory
 * with its libraryfolders.vdf, its games' manifests and their pictures, found by main's stand-in
 * (ELECDEX_STEAM_STUB, set for every test) only where a test points it. Every game is invented.
 */

/** A 1x1 PNG: a picture in the bytes main sniffs. */
export const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)

export interface FakeGame {
  appid: number
  name: string
  lastPlayed?: number
  /** The manifest's StateFlags: 4 installed, 1026 downloading. */
  flags?: number
  /** False for a first install still downloading: no depots yet. */
  depots?: boolean
  /** The language it runs in (`UserConfig`), for pictures kept by language. */
  language?: string
}

export function manifest({
  appid,
  name,
  lastPlayed = 0,
  flags = 4,
  depots = true,
  language,
}: FakeGame): string {
  const installed = depots ? `\t\t"${appid + 1}"\n\t\t{\n\t\t\t"manifest"\t\t"1"\n\t\t}\n` : ''
  const config = language ? `\t"UserConfig"\n\t{\n\t\t"language"\t\t"${language}"\n\t}\n` : ''
  return `"AppState"\n{\n\t"appid"\t\t"${appid}"\n\t"name"\t\t"${name}"\n\t"StateFlags"\t\t"${flags}"\n\t"installdir"\t\t"game${appid}"\n\t"LastPlayed"\t\t"${lastPlayed}"\n\t"SizeOnDisk"\t\t"${appid * 1000}"\n${config}\t"InstalledDepots"\n\t{\n${installed}\t}\n}\n`
}

const escaped = (folder: string) => folder.replaceAll('\\', '\\\\')

/** A Steam root with its own library, and more libraries listed beside it. */
export function fakeSteam(
  games: FakeGame[],
  more: { games: FakeGame[] }[] = [],
): { root: string; libraries: string[] } {
  const base = mkdtempSync(path.join(tmpdir(), 'elecdex-steam-'))
  const root = path.join(base, 'Steam')
  const libraries = more.map((_, i) => path.join(base, `Library${i + 1}`))
  const entries = [root, ...libraries]
    .map(
      (folder, i) =>
        `\t"${i}"\n\t{\n\t\t"path"\t\t"${escaped(folder)}"\n\t\t"apps"\n\t\t{\n\t\t}\n\t}`,
    )
    .join('\n')
  mkdirSync(path.join(root, 'steamapps'), { recursive: true })
  writeFileSync(
    path.join(root, 'steamapps', 'libraryfolders.vdf'),
    `"libraryfolders"\n{\n${entries}\n}\n`,
  )
  for (const game of games) addGame(root, game)
  more.forEach((library, i) => {
    for (const game of library.games) addGame(libraries[i] ?? root, game)
  })
  return { root, libraries }
}

export function addGame(library: string, game: FakeGame): void {
  mkdirSync(path.join(library, 'steamapps'), { recursive: true })
  writeFileSync(path.join(library, 'steamapps', `appmanifest_${game.appid}.acf`), manifest(game))
}

/** A game's icon in the flat librarycache layout. */
export function addIcon(root: string, appid: number): void {
  const cache = path.join(root, 'appcache', 'librarycache')
  mkdirSync(cache, { recursive: true })
  writeFileSync(path.join(cache, `${appid}_icon.jpg`), PNG_1X1)
}

/**
 * A game's logo as Steam keeps it now: in a hashed folder under the appid's, named by language
 * (`logo_japanese.png`) when the game has one per language.
 */
export function addLogo(
  root: string,
  appid: number,
  language?: string,
  picture: Buffer = PNG_1X1,
): void {
  const folder = path.join(root, 'appcache', 'librarycache', String(appid), '1'.repeat(40))
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, language ? `logo_${language}.png` : 'logo.png'), picture)
}

/** A plain opaque PNG of a given size, drawn here: a logo that is not wide, as many are. */
export function pngOf(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x80)])
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** What main's stand-in was asked to start, as the plans it was handed. */
export const launches = (app: ElectronApplication): Promise<unknown[]> =>
  app.evaluate(
    () =>
      (globalThis as { __elecdexSteam?: { launches?: unknown[] } }).__elecdexSteam?.launches ?? [],
  )

/** Folder listings main has made of the made-up Steam so far. */
export const listings = (app: ElectronApplication): Promise<number> =>
  app.evaluate(
    () => (globalThis as { __elecdexSteam?: { listings?: number } }).__elecdexSteam?.listings ?? 0,
  )

/**
 * Changes main's stand-in: a launch that fails or answers late, the app said to take steam://,
 * the made-up folder Steam is found in.
 */
export const steamStub = (
  app: ElectronApplication,
  change: { fail?: string; protocol?: string; answerAfterMs?: number; root?: string },
): Promise<void> =>
  app.evaluate((_e, next) => {
    const g = globalThis as { __elecdexSteam?: Record<string, unknown> }
    g.__elecdexSteam = { ...(g.__elecdexSteam ?? {}), ...next }
  }, change)
