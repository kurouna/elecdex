import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The three JSON assets scripts/gen-sky.mjs writes beside the star catalogue. They are drawn
 * straight onto the chart, so a wrong shape here is a wrong sky - and nothing else reads them
 * until the drawing exists.
 */

const data = path.resolve(__dirname, '../../src/renderer/widgets/sky/data')
const read = <T>(name: string): T => JSON.parse(readFileSync(path.join(data, name), 'utf8')) as T

const onSky = (ra: number, dec: number): boolean =>
  Number.isFinite(ra) && ra >= 0 && ra < 360 && Number.isFinite(dec) && dec >= -90 && dec <= 90

describe('lines.json', () => {
  const { figures, names } = read<{
    figures: Record<string, number[][]>
    names: [string, string, number, number, number][]
  }>('lines.json')

  it('holds the 88 constellations, each as runs of coordinates', () => {
    expect(Object.keys(figures)).toHaveLength(88)
    for (const [id, runs] of Object.entries(figures)) {
      expect(id, id).toMatch(/^[A-Z][A-Za-z]{2}$/)
      for (const run of runs) {
        // Flat pairs, at least one segment.
        expect(run.length % 2, id).toBe(0)
        expect(run.length, id).toBeGreaterThanOrEqual(4)
        for (let i = 0; i < run.length; i += 2) {
          expect(onSky(run[i] ?? Number.NaN, run[i + 1] ?? Number.NaN), `${id} ${i}`).toBe(true)
        }
      }
    }
  })

  it('names the constellations as the IAU does, not by their nicknames', () => {
    // The source carries both: "Ursa Major" and "Big Dipper", "Cancer" and "Crab". A chart
    // for an astronomer uses the first, and a regenerated lines.json must not quietly go
    // back to the second.
    const byId = new Map(names.map(([id, name]) => [id, name]))
    expect(byId.get('UMa')).toBe('Ursa Major')
    expect(byId.get('UMi')).toBe('Ursa Minor')
    expect(byId.get('Cnc')).toBe('Cancer')
    expect(byId.get('CMa')).toBe('Canis Major')
    expect(byId.get('Gem')).toBe('Gemini')
    expect(byId.get('Cet')).toBe('Cetus')
  })

  it('names every figure it draws', () => {
    const named = new Set(names.map(([id]) => id))
    for (const id of Object.keys(figures)) expect(named.has(id), id).toBe(true)
    for (const [id, name, ra, dec] of names) {
      expect(name.length, id).toBeGreaterThan(2)
      expect(onSky(ra, dec), id).toBe(true)
    }
  })
})

describe('mw.json', () => {
  const levels = read<number[][][]>('mw.json')

  it('holds five isophotes of closed rings', () => {
    expect(levels).toHaveLength(5)
    let rings = 0
    for (const level of levels) {
      for (const ring of level) {
        rings++
        expect(ring.length % 2).toBe(0)
        // Four distinct points at least: three would be a line drawn out and back.
        expect(ring.length).toBeGreaterThanOrEqual(8)
        for (let i = 0; i < ring.length; i += 2) {
          expect(onSky(ring[i] ?? Number.NaN, ring[i + 1] ?? Number.NaN)).toBe(true)
        }
        // A ring, so the drawing can fill it: the last point is the first.
        expect(ring[0]).toBe(ring[ring.length - 2])
        expect(ring[1]).toBe(ring[ring.length - 1])
      }
    }
    expect(rings).toBeGreaterThan(150)
  })

  it('stays small enough to draw ten times a second', () => {
    const points = levels.reduce(
      (n, level) => n + level.reduce((m, ring) => m + ring.length / 2, 0),
      0,
    )
    // The source has 30,006; the simplification keeps it under a fifth of that.
    expect(points).toBeLessThan(7000)
  })
})

describe('dsos.json', () => {
  const rows = read<[number, number, number, string, number, number, string, string][]>('dsos.json')

  it('holds the Messier catalogue and a few more, each once', () => {
    expect(rows.length).toBeGreaterThan(120)
    expect(rows.length).toBeLessThan(160)
    const messier = rows.filter(([, , , , , , name]) => /^M\d+$/.test(name))
    expect(messier).toHaveLength(110)
    // Matched without spaces: the two sources write "M45" and "M 45".
    const keys = rows.map(([, , , , , , name]) => name.replace(/\s+/g, '').toUpperCase())
    expect(new Set(keys).size).toBe(rows.length)
  })

  it('holds no position markers, only objects', () => {
    // "GalCtr", a marker for the galactic centre at magnitude 1.0, would otherwise be the
    // fourth-brightest deep-sky object on the chart.
    expect(rows.some(([, , , , , , name]) => name === 'GalCtr')).toBe(false)
  })

  it('is sorted brightest first, and sits on the sky', () => {
    let last = Number.NEGATIVE_INFINITY
    for (const [ra, dec, mag, , major, minor, name] of rows) {
      expect(onSky(ra, dec), name).toBe(true)
      expect(mag).toBeGreaterThanOrEqual(last)
      last = mag
      expect(major).toBeGreaterThanOrEqual(minor)
      expect(minor).toBeGreaterThanOrEqual(0)
    }
  })
})
