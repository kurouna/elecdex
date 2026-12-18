import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { findArt, jpegSize, MAX_ART_BYTES, readArt, sniffMime } from '../../src/main/steam/art.js'
import { readHeldArt } from '../../src/main/steam/art-cache.js'
import { at, jpegOf, MemoryFs } from './steam-helpers.js'

/** A game's picture in Steam's librarycache and Linux's hicolor (docs/steam.md §6). Made-up bytes. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const lc = at('root', 'appcache', 'librarycache')
const place = (artDirs: string[] = []) => ({ librarycache: lc, artDirs, ignoreCase: false })
const HASH = 'a'.repeat(40)
const HASH2 = 'b'.repeat(40)

describe('the picture’s type and size, from its bytes', () => {
  it('knows a JPEG and a PNG by their first bytes, and nothing else', () => {
    expect(sniffMime(jpegOf(32, 32))).toBe('image/jpeg')
    expect(sniffMime(PNG)).toBe('image/png')
    expect(sniffMime(Buffer.from('GIF89a'))).toBeNull()
    expect(sniffMime(Buffer.alloc(0))).toBeNull()
  })

  it('reads a JPEG’s size from its frame header, and nothing from a broken or cut one', () => {
    expect(jpegSize(jpegOf(32, 32))).toEqual({ width: 32, height: 32 })
    expect(jpegSize(jpegOf(600, 900))).toEqual({ width: 600, height: 900 })
    expect(jpegSize(jpegOf(32, 32).subarray(0, 12))).toBeNull()
    expect(jpegSize(Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x00]))).toBeNull()
    expect(jpegSize(PNG)).toBeNull()
  })
})

describe('findArt', () => {
  it('finds the flat layout’s files', async () => {
    const fs = new MemoryFs()
      .file(`${lc}/10_icon.jpg`, jpegOf(32, 32))
      .file(`${lc}/10_library_600x900.jpg`, jpegOf(600, 900))
      .file(`${lc}/10_logo.png`, PNG)
    expect((await findArt(fs, place(), 10, 'icon'))?.file).toContain('10_icon.jpg')
    expect((await findArt(fs, place(), 10, 'cover'))?.file).toContain('10_library_600x900.jpg')
    expect((await findArt(fs, place(), 10, 'logo'))?.file).toContain('10_logo.png')
  })

  it('finds the per-appid layout’s, one hashed folder deeper too, and takes the small square JPEG for the icon', async () => {
    const fs = new MemoryFs()
      .file(`${lc}/10/${HASH}.jpg`, jpegOf(460, 215))
      .file(`${lc}/10/${HASH2}.jpg`, jpegOf(32, 32))
      .file(`${lc}/10/${'c'.repeat(32)}/library_600x900.jpg`, jpegOf(600, 900))
      .file(`${lc}/10/logo.png`, PNG)
    expect((await findArt(fs, place(), 10, 'icon'))?.file).toContain(HASH2)
    expect((await findArt(fs, place(), 10, 'cover'))?.file).toContain('library_600x900.jpg')
    expect((await findArt(fs, place(), 10, 'logo'))?.file).toContain('logo.png')
  })

  it('finds a logo and a cover by the names Steam gives them now: by language, and library_capsule', async () => {
    // The names seen on a real Steam (2026-12): one hashed folder each, the language in the name.
    const fs = new MemoryFs()
      .file(`${lc}/10/${'1'.repeat(40)}/logo_japanese.png`, PNG)
      .file(`${lc}/10/${'2'.repeat(40)}/library_capsule_japanese.jpg`, jpegOf(600, 900))
      .file(`${lc}/11/${'3'.repeat(40)}/library_capsule.jpg`, jpegOf(600, 900))
      .file(`${lc}/11/${'4'.repeat(40)}/logo.png`, PNG)
      .file(`${lc}/11/${'5'.repeat(40)}/logo_koreana.png`, PNG)
    expect((await findArt(fs, place(), 10, 'logo', 'japanese'))?.file).toContain(
      'logo_japanese.png',
    )
    expect((await findArt(fs, place(), 10, 'cover', 'japanese'))?.file).toContain(
      'library_capsule_japanese.jpg',
    )
    // The game's language unknown: another language's picture is better than none.
    expect((await findArt(fs, place(), 10, 'logo', null))?.file).toContain('logo_japanese.png')
    expect((await findArt(fs, place(), 11, 'cover', 'japanese'))?.file).toContain(
      'library_capsule.jpg',
    )
    // No picture in the game's language: the one without a language before another language's.
    expect((await findArt(fs, place(), 11, 'logo', 'japanese'))?.file).toMatch(/[\\/]logo\.png$/)
    expect((await findArt(fs, place(), 11, 'logo', 'koreana'))?.file).toContain('logo_koreana.png')
  })

  it('takes the language only as a plain word, never as part of a path', async () => {
    // Joined as it came, `logo_../../escape.png` would be `10/escape.png`.
    const fs = new MemoryFs().file(`${lc}/10/logo.png`, PNG).file(`${lc}/10/escape.png`, PNG)
    const found = await findArt(fs, place(), 10, 'logo', '../../escape')
    expect(found?.file).toContain('logo.png')
    expect(found?.file).not.toContain('escape')
  })

  it('says what it found: a logo, or the icon standing in for one', async () => {
    const fs = new MemoryFs()
      .file(`${lc}/10/${'1'.repeat(40)}/logo_japanese.png`, PNG)
      .file(`${lc}/11_icon.jpg`, jpegOf(32, 32))
    expect((await findArt(fs, place(), 10, 'logo', 'japanese'))?.kind).toBe('logo')
    expect((await findArt(fs, place(), 11, 'logo', 'japanese'))?.kind).toBe('icon')
    expect((await findArt(fs, place(), 11, 'icon', null))?.kind).toBe('icon')
  })

  it('prefers Linux’s hicolor icon for A, largest first, and falls back from a logo to the icon for C', async () => {
    const hicolor = at('share', 'icons', 'hicolor')
    const fs = new MemoryFs()
      .file(`${hicolor}/32x32/apps/steam_icon_10.png`, PNG)
      .file(`${hicolor}/128x128/apps/steam_icon_10.png`, PNG)
      .file(`${lc}/10_icon.jpg`, jpegOf(32, 32))
    expect((await findArt(fs, place([hicolor]), 10, 'icon'))?.file).toContain('128x128')
    expect((await findArt(fs, place([hicolor]), 10, 'logo'))?.file).toContain('128x128')
    expect(await findArt(fs, place([hicolor]), 10, 'cover')).toBeNull()
    expect(await findArt(fs, place(), 11, 'icon')).toBeNull()
  })

  it('never looks into a file or folder whose link leads out of the librarycache', async () => {
    const fs = new MemoryFs()
      .file(at('elsewhere', 'secret.jpg'), jpegOf(32, 32))
      .file(at('away', 'deep', `${HASH}.jpg`), jpegOf(16, 16))
      .link(`${lc}/10/${HASH2}.jpg`, at('elsewhere', 'secret.jpg'))
      .link(`${lc}/10/deep`, at('away', 'deep'))
      .file(`${lc}/10/logo.png`, PNG)
    // Neither linked JPEG is weighed as the icon: the logo beside them is the fallback.
    expect((await findArt(fs, place(), 10, 'icon'))?.file).toContain('logo.png')
    expect(fs.reads.filter((file) => !file.startsWith(lc))).toEqual([])
    fs.link(`${lc}/11`, at('away'))
    expect(await findArt(fs, place(), 11, 'logo')).toBeNull()
  })
})

describe('readHeldArt', () => {
  it('goes on to the next picture when the one found cannot be shown: too big, not a picture, or held', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_ART_BYTES.logo)])
    const fs = new MemoryFs()
      .file(`${lc}/10/${'1'.repeat(40)}/logo_japanese.png`, big)
      .file(`${lc}/10/${'2'.repeat(40)}/logo.png`, PNG)
      .file(`${lc}/11/logo_japanese.png`, Buffer.from('GIF89a'))
      .file(`${lc}/11/logo_koreana.png`, PNG)
      .file(`${lc}/12/logo.png`, PNG)
      .file(`${lc}/12_icon.jpg`, jpegOf(32, 32))
    fs.busy.add(path.normalize(`${lc}/12/logo.png`))
    expect((await readHeldArt(fs, place(), 10, 'logo', 'japanese'))?.file).toMatch(
      /[\\/]logo\.png$/,
    )
    expect((await readHeldArt(fs, place(), 11, 'logo', 'japanese'))?.file).toContain('logo_koreana')
    // The logo held, the icon stands in, and says it is no logo.
    const twelve = await readHeldArt(fs, place(), 12, 'logo', null)
    expect(twelve?.file).toContain('12_icon.jpg')
    expect(twelve?.art.logo).toBe(false)
  })
})

describe('readArt', () => {
  it('sends the bytes as they are, typed by them, within the look’s size', async () => {
    const fs = new MemoryFs()
      .file(`${lc}/10_icon.jpg`, jpegOf(32, 32))
      .file(`${lc}/10_logo.png`, jpegOf(8, 8))
    const icon = await readArt(fs, { file: `${lc}/10_icon.jpg`, within: lc }, 'icon', false)
    expect(icon).toBe(`data:image/jpeg;base64,${jpegOf(32, 32).toString('base64')}`)
    // Named .png, a JPEG inside: the bytes decide.
    expect(await readArt(fs, { file: `${lc}/10_logo.png`, within: lc }, 'logo', false)).toMatch(
      /^data:image\/jpeg/,
    )
  })

  it('reads nothing too big, of another type, or leading out of its folder', async () => {
    const fs = new MemoryFs()
      .file(`${lc}/10_icon.jpg`, Buffer.concat([jpegOf(32, 32), Buffer.alloc(MAX_ART_BYTES.icon)]))
      .file(`${lc}/11_icon.jpg`, Buffer.from('GIF89a'))
      .file(at('elsewhere', 'secret.jpg'), jpegOf(32, 32))
      .link(`${lc}/12_icon.jpg`, at('elsewhere', 'secret.jpg'))
    expect(await readArt(fs, { file: `${lc}/10_icon.jpg`, within: lc }, 'icon', false)).toBeNull()
    expect(await readArt(fs, { file: `${lc}/11_icon.jpg`, within: lc }, 'icon', false)).toBeNull()
    expect(await readArt(fs, { file: `${lc}/12_icon.jpg`, within: lc }, 'icon', false)).toBeNull()
  })

  it('keeps a hicolor icon to its own folder too', async () => {
    const hicolor = at('share', 'icons', 'hicolor')
    const fs = new MemoryFs()
      .file(at('outside.png'), PNG)
      .link(`${hicolor}/32x32/apps/steam_icon_10.png`, at('outside.png'))
    const found = await findArt(fs, place([hicolor]), 10, 'icon')
    if (found === null) throw new Error('the link itself is found; only reading it is refused')
    expect(await readArt(fs, found, 'icon', false)).toBeNull()
  })
})
