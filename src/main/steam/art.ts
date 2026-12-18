import path from 'node:path'
import type { SteamLook } from '@shared/steam/types'
import { type SteamFs, statOrNull } from './fs.js'

/**
 * A game's picture (docs/steam.md §6): looked for in Steam's librarycache, in both layouts (flat
 * `<appid>_icon.jpg`; per appid `<appid>/…`, sometimes one hashed folder deeper), and on Linux in
 * the hicolor icons Steam leaves for desktop shortcuts. None of it is a published format: every
 * place is a guess to be checked on real machines (§12).
 *
 * Every path is built from the checked appid and fixed names; the file's real path must stay
 * inside the folder it was looked for in (a link leads nowhere else). The bytes go to the page as
 * they are, as a data URL typed by their first bytes, never by the name: nothing is decoded or
 * scaled in main (§6.3).
 */

/** Largest picture read: an icon is a few kilobytes, a 600x900 cover about 100 KB. */
export const MAX_ART_BYTES: Readonly<Record<SteamLook, number>> = {
  icon: 256 * 1024,
  cover: 1024 * 1024,
  logo: 1024 * 1024,
}

/** The hicolor sizes looked for, largest first. */
const HICOLOR_SIZES = [256, 128, 96, 64, 48, 32]

/** A square icon is small: anything larger is some other picture with a hashed name. */
const MAX_ICON_SIDE = 256

const HASHED_JPEG = /^[0-9a-f]{40}\.jpg$/i

export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** The picture's type from its first bytes: JPEG, PNG, or null for anything else. */
export function sniffMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg'
  if (bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return 'image/png'
  return null
}

/** Start-of-frame markers, which carry the size (not DHT, JPG or DAC, which share the range). */
const isFrameMarker = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc

/** Markers with no length: fill, start of image, TEM and the restarts. */
const bare = (marker: number) =>
  marker === 0xff || marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)

const word = (bytes: Uint8Array, at: number) =>
  ((bytes[at] as number) << 8) | (bytes[at + 1] as number)

/** The size a start-of-frame segment at `i` carries. */
function frameSize(bytes: Uint8Array, i: number): { width: number; height: number } | null {
  if (i + 9 > bytes.length) return null
  const height = word(bytes, i + 5)
  const width = word(bytes, i + 7)
  return width > 0 && height > 0 ? { width, height } : null
}

/** A JPEG's width and height from its header, without decoding it; null for a broken one. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (sniffMime(bytes) !== 'image/jpeg') return null
  let i = 2
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return null
    const marker = bytes[i + 1] as number
    if (bare(marker)) {
      i += marker === 0xff ? 1 : 2
      continue
    }
    const length = word(bytes, i + 2)
    if (length < 2) return null
    if (isFrameMarker(marker)) return frameSize(bytes, i)
    i += 2 + length
  }
  return null
}

export interface ArtPlace {
  /** `<root>/appcache/librarycache` of the game's Steam (its real path, or as built). */
  librarycache: string
  /** The platform's other folders (Linux's hicolor). */
  artDirs: readonly string[]
  ignoreCase: boolean
}

/** What a found picture is: a logo shows the game's title itself, so the page drops the name. */
export type ArtKind = 'icon' | 'cover' | 'logo'

export interface FoundArt {
  file: string
  /** The folder it must stay inside. */
  within: string
  kind: ArtKind
}

/** A language as an acf names it (`japanese`, `schinese`): a plain word, never part of a path. */
const LANGUAGE = /^[a-z]+$/

/**
 * A picture Steam names, in each of its names (the cover was `library_600x900`, now also
 * `library_capsule`), each also as `<name>_<language>` for a game with pictures by language.
 */
interface NamedArt {
  kind: ArtKind
  bases: readonly string[]
  ext: 'png' | 'jpg'
}

const COVER: NamedArt = { kind: 'cover', bases: ['library_600x900', 'library_capsule'], ext: 'jpg' }
const LOGO: NamedArt = { kind: 'logo', bases: ['logo'], ext: 'png' }

async function isFile(fs: SteamFs, file: string): Promise<boolean> {
  return (await statOrNull(fs, file))?.isFile === true
}

/** A folder's entries, or none. */
async function list(fs: SteamFs, dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir)
  } catch {
    return []
  }
}

const inside = (dir: string, file: string, ignoreCase: boolean): boolean => {
  const [d, f] = ignoreCase ? [dir.toLowerCase(), file.toLowerCase()] : [dir, file]
  return f.startsWith(d.endsWith(path.sep) ? d : d + path.sep)
}

/**
 * A path's real path when it stays inside `dir` (by its real path too), else null: a link in
 * Steam's folders leads nowhere else, whether the file is read for the page or only looked into.
 */
async function realInside(
  fs: SteamFs,
  file: string,
  dir: string,
  ignoreCase: boolean,
): Promise<string | null> {
  try {
    const [real, within] = await Promise.all([fs.realpath(file), fs.realpath(dir)])
    return inside(within, real, ignoreCase) ? real : null
  } catch {
    return null
  }
}

/** `<appid>/` and the folders one level under it, where the per-appid layout keeps its files. */
async function appFolders(fs: SteamFs, place: ArtPlace, appid: number): Promise<string[]> {
  const top = path.join(place.librarycache, String(appid))
  if (!(await statOrNull(fs, top))?.isDirectory) return []
  if ((await realInside(fs, top, place.librarycache, place.ignoreCase)) === null) return []
  const folders = [top]
  for (const name of await list(fs, top)) {
    const dir = path.join(top, name)
    if (!(await statOrNull(fs, dir))?.isDirectory) continue
    if ((await realInside(fs, dir, place.librarycache, place.ignoreCase)) !== null)
      folders.push(dir)
  }
  return folders
}

/**
 * A named picture, as Steam would show it: in the game's language, then with none, then in any
 * other language (a picture in another language is better than none). Each name is looked for
 * flat (`<appid>_<name>`) and in every per-appid folder; another language only in the folders,
 * as listing the flat librarycache would mean thousands of names.
 */
async function named(
  fs: SteamFs,
  place: ArtPlace,
  appid: number,
  art: NamedArt,
  language: string | null,
  accept: Accept,
): Promise<FoundArt | null> {
  const folders = await appFolders(fs, place, appid)
  const own =
    language !== null && LANGUAGE.test(language)
      ? art.bases.map((base) => `${base}_${language}.${art.ext}`)
      : []
  const take = async (file: string): Promise<FoundArt | null> => {
    const found: FoundArt = { file, within: place.librarycache, kind: art.kind }
    return (await isFile(fs, file)) && (await accept(found)) ? found : null
  }
  for (const name of [...own, ...art.bases.map((base) => `${base}.${art.ext}`)]) {
    for (const file of whereNamed(place, appid, folders, name)) {
      const found = await take(file)
      if (found !== null) return found
    }
  }
  const other = new RegExp(`^(?:${art.bases.join('|')})_[a-z]+\\.${art.ext}$`)
  for (const dir of folders) {
    for (const name of (await list(fs, dir)).filter((n) => other.test(n)).sort()) {
      const found = await take(path.join(dir, name))
      if (found !== null) return found
    }
  }
  return null
}

/** Where `name` may be: flat (`<appid>_<name>`), then in each per-appid folder. */
const whereNamed = (
  place: ArtPlace,
  appid: number,
  folders: readonly string[],
  name: string,
): string[] => [
  path.join(place.librarycache, `${appid}_${name}`),
  ...folders.map((dir) => path.join(dir, name)),
]

/** The square icon: the flat `<appid>_icon.jpg`, or the smallest square hashed JPEG. */
async function squareIcon(
  fs: SteamFs,
  place: ArtPlace,
  appid: number,
  accept: Accept,
): Promise<FoundArt | null> {
  const icon = (file: string): FoundArt => ({ file, within: place.librarycache, kind: 'icon' })
  const flatFile = path.join(place.librarycache, `${appid}_icon.jpg`)
  if ((await isFile(fs, flatFile)) && (await accept(icon(flatFile)))) return icon(flatFile)
  const squares: { file: string; side: number }[] = []
  for (const dir of await appFolders(fs, place, appid)) {
    for (const name of (await list(fs, dir)).filter((n) => HASHED_JPEG.test(n))) {
      const file = await realInside(fs, path.join(dir, name), place.librarycache, place.ignoreCase)
      if (file === null) continue
      const side = await squareSide(fs, file)
      if (side !== null) squares.push({ file, side })
    }
  }
  for (const { file } of squares.sort((a, b) => a.side - b.side))
    if (await accept(icon(file))) return icon(file)
  return null
}

/** A small square JPEG's side, or null for anything else (several hashed JPEGs may be there). */
async function squareSide(fs: SteamFs, file: string): Promise<number | null> {
  const stat = await statOrNull(fs, file)
  if (!stat?.isFile || stat.size > MAX_ART_BYTES.icon) return null
  const size = jpegSize(await fs.readFile(file).catch(() => Buffer.alloc(0)))
  if (size === null || size.width !== size.height || size.width > MAX_ICON_SIDE) return null
  return size.width
}

/** Linux's hicolor icon, largest first. */
async function hicolorIcon(
  fs: SteamFs,
  place: ArtPlace,
  appid: number,
  accept: Accept,
): Promise<FoundArt | null> {
  for (const dir of place.artDirs) {
    for (const side of HICOLOR_SIZES) {
      const file = path.join(dir, `${side}x${side}`, 'apps', `steam_icon_${appid}.png`)
      const found: FoundArt = { file, within: dir, kind: 'icon' }
      if ((await isFile(fs, file)) && (await accept(found))) return found
    }
  }
  return null
}

const icon = async (fs: SteamFs, place: ArtPlace, appid: number, accept: Accept) =>
  (await hicolorIcon(fs, place, appid, accept)) ?? (await squareIcon(fs, place, appid, accept))

/**
 * Whether a picture found can be shown. The reader passes one that reads it, so a picture too big,
 * not a picture, or held lets the next be tried rather than leave the tile with none.
 */
export type Accept = (found: FoundArt) => Promise<boolean>
const ANY: Accept = async () => true

/**
 * Where the picture for a look is, in the order of §7.3, or null. `language` is the one the game
 * runs in (its acf's `UserConfig`), for pictures Steam keeps by language.
 */
export async function findArt(
  fs: SteamFs,
  place: ArtPlace,
  appid: number,
  look: SteamLook,
  language: string | null = null,
  accept: Accept = ANY,
): Promise<FoundArt | null> {
  if (look === 'cover') return named(fs, place, appid, COVER, language, accept)
  if (look === 'logo')
    return (await named(fs, place, appid, LOGO, language, accept)) ?? icon(fs, place, appid, accept)
  return (await icon(fs, place, appid, accept)) ?? named(fs, place, appid, LOGO, language, accept)
}

/**
 * The found picture as a data URL: inside its folder by real path, within the look's size, and a
 * JPEG or a PNG by its bytes. Null otherwise.
 */
export async function readArt(
  fs: SteamFs,
  found: Pick<FoundArt, 'file' | 'within'>,
  look: SteamLook,
  ignoreCase: boolean,
): Promise<string | null> {
  const real = await realInside(fs, found.file, found.within, ignoreCase)
  if (real === null) return null
  try {
    const stat = await fs.stat(real)
    if (!stat.isFile || stat.size > MAX_ART_BYTES[look]) return null
    const bytes = await fs.readFile(real)
    const mime = sniffMime(bytes)
    return mime === null ? null : `data:${mime};base64,${bytes.toString('base64')}`
  } catch {
    return null
  }
}

/** How a game's pictures are laid out, for the diagnostics (§8.1). */
export async function artLayout(
  fs: SteamFs,
  place: ArtPlace,
  appid: number,
): Promise<{ flat: boolean; folder: boolean; hashed: boolean; found: boolean }> {
  const folders = await appFolders(fs, place, appid)
  const flat =
    (await isFile(fs, path.join(place.librarycache, `${appid}_icon.jpg`))) ||
    (await isFile(fs, path.join(place.librarycache, `${appid}_library_600x900.jpg`)))
  return {
    flat,
    folder: folders.length > 0,
    hashed: folders.length > 1,
    found: (await icon(fs, place, appid, ANY)) !== null,
  }
}
