import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { fromVector, separation, withProperMotion } from '../../src/renderer/widgets/sky/astro.js'
import {
  type Catalogue,
  countTo,
  designation,
  readCatalogue,
  readNames,
  starVectors,
} from '../../src/renderer/widgets/sky/catalogue.js'

/**
 * The catalogue the asset generator writes, read back: the file in the repository, not a
 * made-up one, so that a change to scripts/gen-sky.mjs that breaks the format is caught here
 * rather than by an empty sky in the pane.
 */

const DEG = 180 / Math.PI
const data = path.resolve(__dirname, '../../src/renderer/widgets/sky/data')
const bytes = readFileSync(path.join(data, 'stars.bin'))
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
const stars: Catalogue = readCatalogue(buffer as ArrayBuffer)

describe('stars.bin', () => {
  it('holds the naked-eye sky, brightest first', () => {
    expect(stars.limit).toBe(6.5)
    // HYG v4.4 to magnitude 6.5, without the Sun: about nine thousand stars.
    expect(stars.count).toBeGreaterThan(8000)
    expect(stars.count).toBeLessThan(10000)
    for (let i = 1; i < stars.count; i++) {
      expect(stars.mag[i] ?? 0).toBeGreaterThanOrEqual(stars.mag[i - 1] ?? 0)
    }
    expect(stars.mag[stars.count - 1] ?? 0).toBeLessThanOrEqual(6.5)
  })

  it('starts with Sirius, where it belongs', () => {
    expect(stars.hip[0]).toBe(32349)
    expect(stars.mag[0]).toBeCloseTo(-1.44, 2)
    expect((stars.ra[0] ?? 0) * DEG).toBeCloseTo(101.2872, 3)
    expect((stars.dec[0] ?? 0) * DEG).toBeCloseTo(-16.7161, 3)
    expect(stars.bv[0]).toBeCloseTo(0.01, 2)
  })

  it('keeps the proper motion the way Hipparcos gives it', () => {
    // Groombridge 1830, HIP 57939: 4.00 and -5.81 arcseconds a year. Were the catalogue's
    // right-ascension motion the one without cos(dec), this would read 5058 instead.
    let found = -1
    for (let i = 0; i < stars.count; i++) if (stars.hip[i] === 57939) found = i
    expect(found).toBeGreaterThan(0)
    expect(stars.pmRa[found]).toBeCloseTo(4004, -1)
    expect(stars.pmDec[found]).toBeCloseTo(-5813, -1)
  })

  it('finds where a magnitude limit stops, by halving', () => {
    for (const limit of [-2, 0, 2.5, 4, 6.5, 9]) {
      let plain = 0
      for (let i = 0; i < stars.count; i++) if ((stars.mag[i] ?? 9) <= limit) plain++
      expect(countTo(stars, limit)).toBe(plain)
    }
  })

  it('refuses a file it does not understand rather than drawing noise', () => {
    expect(() => readCatalogue(new ArrayBuffer(4))).toThrow(/too short/)
    const wrong = new Uint8Array(buffer.slice(0, 36))
    wrong[0] = 0x58
    expect(() => readCatalogue(wrong.buffer)).toThrow(/not a SKY catalogue/)
    const short = new Uint8Array(buffer.slice(0, 36))
    expect(() => readCatalogue(short.buffer)).toThrow(/do not fill/)
  })
})

describe('names.json', () => {
  const rows = JSON.parse(readFileSync(path.join(data, 'names.json'), 'utf8')) as [
    number,
    string,
    string,
    string,
  ][]
  const names = readNames(rows)

  it('names the brightest star in the sky', () => {
    const sirius = names.find((name) => name.index === 0)
    expect(sirius?.proper).toBe('Sirius')
    expect(sirius?.con).toBe('CMa')
  })

  it('points only at stars the catalogue has', () => {
    for (const name of names) {
      expect(name.index).toBeGreaterThanOrEqual(0)
      expect(name.index).toBeLessThan(stars.count)
    }
  })

  it('writes a designation the way an astronomer does', () => {
    expect(designation('9Alp CMa')).toBe('9 α CMa')
    expect(designation('Alp Car')).toBe('α Car')
    expect(designation('Kap1Scl')).toBe('κ1 Scl')
    expect(designation('21Alp And')).toBe('21 α And')
    // Nothing it can parse: the field itself, rather than a wrong reading of it.
    expect(designation('something else')).toBe('something else')
  })
})

describe('the designations the fixed-width field hides', () => {
  const rows = JSON.parse(readFileSync(path.join(data, 'names.json'), 'utf8')) as [
    number,
    string,
    string,
    string,
  ][]

  it('reads a two-letter Greek name with its superscript', () => {
    // HYG's field is fixed width, so these carry a space before the digit. Missing them left
    // 71 of the 3,074 named stars showing the raw field.
    expect(designation('Mu 1Sco')).toBe('μ1 Sco')
    expect(designation('1Pi 3Ori')).toBe('1 π3 Ori')
    expect(designation('37Xi 2Sgr')).toBe('37 ξ2 Sgr')
    expect(designation('7Nu 2CMa')).toBe('7 ν2 CMa')
  })

  it('reads every designation the catalogue holds', () => {
    const raw = rows
      .map(([, , bf]) => bf)
      .filter((bf) => bf !== '')
      .filter((bf) => designation(bf) === bf.trim() && /\d/.test(bf))
    expect(raw).toEqual([])
  })
})

describe('the magnitude limit on a float', () => {
  it('keeps a star written as 5.30 at a limit of 5.3', () => {
    // Float32 reads 5.30 back as 5.3000002, so a plain comparison drops it - and about half
    // the tenths the slider stops on behave that way.
    for (const limit of [3.5, 4.3, 5.3, 6.1, 6.5]) {
      let plain = 0
      for (let i = 0; i < stars.count; i++) if ((stars.mag[i] ?? 9) <= limit + 1e-4) plain++
      expect(countTo(stars, limit), `limit ${limit}`).toBe(plain)
      const last = stars.mag[countTo(stars, limit) - 1] ?? 0
      expect(last).toBeLessThan(limit + 0.005)
    }
  })
})

describe('the catalogue as vectors', () => {
  it('carries every star by its own proper motion', () => {
    const vectors = starVectors(stars, 26)
    expect(vectors).toHaveLength(stars.count * 3)
    // Sirius, which moves 1.34 arcseconds a year: 35 arcseconds in 26 years.
    const moved = fromVector([vectors[0] ?? 0, vectors[1] ?? 0, vectors[2] ?? 0])
    const still = {
      ra: ((stars.ra[0] ?? 0) * 180) / Math.PI,
      dec: ((stars.dec[0] ?? 0) * 180) / Math.PI,
    }
    expect(separation(still, moved) * 3600).toBeCloseTo(35, 0)
    // And every one of them is still a direction.
    for (let i = 0; i < stars.count; i++) {
      const length = Math.hypot(
        vectors[i * 3] ?? 0,
        vectors[i * 3 + 1] ?? 0,
        vectors[i * 3 + 2] ?? 0,
      )
      expect(Math.abs(length - 1)).toBeLessThan(0.001)
    }
  })

  it('agrees with the one-star arithmetic, at the pole too', () => {
    const vectors = starVectors(stars, 26)
    for (const index of [0, 47, 2070, 8103, stars.count - 1]) {
      const one = withProperMotion(
        ((stars.ra[index] ?? 0) * 180) / Math.PI,
        ((stars.dec[index] ?? 0) * 180) / Math.PI,
        stars.pmRa[index] ?? 0,
        stars.pmDec[index] ?? 0,
        26,
      )
      const many: [number, number, number] = [
        vectors[index * 3] ?? 0,
        vectors[index * 3 + 1] ?? 0,
        vectors[index * 3 + 2] ?? 0,
      ]
      expect(separation(fromVector(one), fromVector(many)) * 3600).toBeLessThan(0.01)
    }
  })
})
