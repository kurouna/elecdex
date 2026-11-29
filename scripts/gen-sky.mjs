/**
 * Generates the SKY pane's catalogue, the sky's furniture, and their licences.
 *
 *   src/renderer/widgets/sky/data/stars.bin
 *       Every star to magnitude 6.5, brightest first, 20 bytes each: J2000
 *       position, Hipparcos number, magnitude, colour index and proper motion.
 *       From the HYG database (CC BY-SA 4.0) - the file keeps that licence, and
 *       data/LICENSE-HYG.txt says so.
 *   src/renderer/widgets/sky/data/names.json
 *       The named stars: catalogue index, proper name, Bayer/Flamsteed, constellation.
 *   src/renderer/widgets/sky/data/lines.json
 *       The constellation figures, as runs of J2000 degrees, and each
 *       constellation's name and label position.
 *   src/renderer/widgets/sky/data/mw.json
 *       The Milky Way's five isophotes, as rings of J2000 degrees. Each level is one list of
 *       rings, outer rings and holes together and not marked apart, so the drawing must fill
 *       a level as a single path with the even-odd rule - otherwise the holes (9, 112, 45, 26
 *       and 5 of them) are painted over.
 *   src/renderer/widgets/sky/data/dsos.json
 *       The Messier objects and a few bright non-Messier ones.
 *   src/renderer/widgets/sky/data/LICENSE-HYG.txt, LICENSE-D3-CELESTIAL.txt
 *
 * Sources, downloaded once into node_modules/.cache and checked against their
 * SHA-256 before they are read:
 *   HYG v4.4 - https://codeberg.org/astronexus/hyg, CC BY-SA 4.0 (David Nash)
 *   d3-celestial - https://github.com/ofrohn/d3-celestial, BSD-3-Clause (Olaf Frohn)
 * The app itself never contacts either: everything it draws is in these files.
 *
 * Run with: npm run gen:sky
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { fetchChecked } from './script-checks.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = join(ROOT, 'node_modules', '.cache', 'elecdex-sky')
const OUT = join(ROOT, 'src', 'renderer', 'widgets', 'sky', 'data')

/** The magnitude the catalogue is cut at: what a very good night shows the naked eye. */
const LIMIT_MAG = 6.5

// d3-celestial is pinned to a commit, not a branch: the files are the ones these checksums are of.
const CELESTIAL = 'https://github.com/ofrohn/d3-celestial'
const CELESTIAL_REF = '7e720a3de062059d4c5400a379146a601d9010e0'
const CELESTIAL_RAW = `https://raw.githubusercontent.com/ofrohn/d3-celestial/${CELESTIAL_REF}/data`

const HYG_VERSION = 'v4.4'
const SOURCES = {
  // Git LFS: the SHA-256 is the one the repository's pointer file gives for this release.
  'hyg_v44.csv.gz': {
    url: 'https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz',
    sha: '00b349893b9a53106dd488d8371e8d2fa586043e500bb3cdb8bff3931682197d',
  },
  'constellations.lines.json': {
    url: `${CELESTIAL_RAW}/constellations.lines.json`,
    sha: '294f66bef5d5cf50b1e17f16d2efa1d97a15131612c68dd935adef6e7373e13c',
  },
  'constellations.json': {
    url: `${CELESTIAL_RAW}/constellations.json`,
    sha: 'ab4ae692027cbc042c0d6791a84456a65eb7c55656107fd00c58ff6e55d4d8b2',
  },
  'mw.json': {
    url: `${CELESTIAL_RAW}/mw.json`,
    sha: 'aee221a7a0e879418e685de00c3e68fbdfac5667c0a8aab74929ef9cf4aab4fb',
  },
  'dsos.bright.json': {
    url: `${CELESTIAL_RAW}/dsos.bright.json`,
    sha: '10a55eb314b74179cf0a457969a76177a609639efc364cc532b44d2e6ffffd45',
  },
  'messier.json': {
    url: `${CELESTIAL_RAW}/messier.json`,
    sha: 'b576a9ef2ff1e3e81af49779c76ceecdf1e2f88b7bd7d21736fa9d590c9cb2b4',
  },
}

mkdirSync(CACHE, { recursive: true })
mkdirSync(OUT, { recursive: true })

/** A source file, downloaded once and only ever used when it is the one the checksum names. */
function source(name) {
  const file = join(CACHE, name)
  fetchChecked(file, SOURCES[name].sha, (to) => {
    console.log(`downloading ${SOURCES[name].url}`)
    // --fail: an error page is a failure, not a file saved as the release.
    const got = spawnSync('curl', ['-sSL', '--fail', '-o', to, SOURCES[name].url], {
      stdio: 'inherit',
    })
    if (got.status !== 0) throw new Error(`download failed: ${name}`)
  })
  return file
}

const json = (name) => JSON.parse(readFileSync(source(name), 'utf8'))

const wrote = (rel) => {
  const size = statSync(join(OUT, rel)).size
  console.log(`wrote ${rel} (${(size / 1024).toFixed(1)} kB)`)
}

const writeJson = (rel, value) => {
  writeFileSync(join(OUT, rel), `${JSON.stringify(value)}\n`)
  wrote(rel)
}

const round = (value, places) => {
  const f = 10 ** places
  return Math.round(value * f) / f
}

/**
 * d3-celestial writes right ascension as a longitude in -180..180; the pane wants 0..360,
 * rounded, and never 360 itself - a longitude of -0.04 would otherwise round up to it and
 * leave one point of the sky outside the range everything else is checked against.
 */
const raOf = (lon, places) => round((lon < 0 ? lon + 360 : lon) % 360, places) % 360

// --- the stars ---------------------------------------------------------------
{
  /** One CSV line into its fields: HYG quotes some of them, and a quoted field may hold a comma. */
  const fields = (line) => {
    const out = []
    let value = ''
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (quoted) {
        if (c !== '"') value += c
        else if (line[i + 1] === '"') {
          value += '"'
          i++
        } else quoted = false
      } else if (c === '"') quoted = true
      else if (c === ',') {
        out.push(value)
        value = ''
      } else if (c !== '\r') value += c
    }
    out.push(value)
    return out
  }

  const text = gunzipSync(readFileSync(source('hyg_v44.csv.gz'))).toString('utf8')
  const lines = text.split('\n')
  const head = fields(lines[0])
  const at = (name) => {
    const index = head.indexOf(name)
    if (index < 0) throw new Error(`HYG ${HYG_VERSION} has no column ${name}`)
    return index
  }
  const col = {
    id: at('id'),
    hip: at('hip'),
    proper: at('proper'),
    bf: at('bf'),
    rarad: at('rarad'),
    decrad: at('decrad'),
    mag: at('mag'),
    ci: at('ci'),
    pmra: at('pmra'),
    pmdec: at('pmdec'),
    con: at('con'),
  }

  const stars = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    if (line === '' || line === '\r') continue
    const f = fields(line)
    // Row 0 is the Sun, which is drawn from the ephemeris, not from the catalogue.
    if (f[col.id] === '0') continue
    const mag = Number(f[col.mag])
    if (!Number.isFinite(mag) || mag > LIMIT_MAG) continue
    const ra = Number(f[col.rarad])
    const dec = Number(f[col.decrad])
    const ci = f[col.ci] === '' ? 0.65 : Number(f[col.ci])
    // A blank or unreadable field would otherwise become zero - a star at 0h 0 degrees, or a
    // blue one. No such row is in v4.4, and the checksum pins the file, so this is here for
    // the day the version is bumped.
    if (!Number.isFinite(ra) || !Number.isFinite(dec) || !Number.isFinite(ci)) {
      throw new Error(`HYG row ${i}: ra, dec or ci is not a number`)
    }
    stars.push({
      hip: Number(f[col.hip]) || 0,
      ra,
      dec,
      mag,
      // An empty colour index becomes the Sun's: a star with no measurement is then drawn
      // yellow-white rather than the blue an unfilled zero would make it.
      bv: ci,
      pmra: Math.round(Number(f[col.pmra]) || 0),
      pmdec: Math.round(Number(f[col.pmdec]) || 0),
      proper: (f[col.proper] ?? '').trim(),
      bf: (f[col.bf] ?? '').trim(),
      con: (f[col.con] ?? '').trim(),
    })
  }
  stars.sort((a, b) => a.mag - b.mag)

  // The proper motion in right ascension must be the one with cos(dec) already in it (what
  // Hipparcos calls mu-alpha-star); taking one for the other would put high-declination stars
  // wrong by 1/cos(dec) and leave the equator looking right. Two fast stars say which it is.
  const check = (hip, name, pmra, pmdec) => {
    const star = stars.find((s) => s.hip === hip)
    if (!star) throw new Error(`${name} (HIP ${hip}) is not in the cut: the columns moved`)
    if (Math.abs(star.pmra - pmra) > 60 || Math.abs(star.pmdec - pmdec) > 60) {
      throw new Error(
        `${name}: proper motion ${star.pmra}, ${star.pmdec} mas/yr, expected about ${pmra}, ${pmdec}`,
      )
    }
  }
  check(57939, 'Groombridge 1830', 4003, -5814)
  check(104214, '61 Cygni A', 4155, 3259)

  const RECORD = 20
  const HEADER = 16
  const buffer = new ArrayBuffer(HEADER + stars.length * RECORD)
  const view = new DataView(buffer)
  // A header, so the reader can refuse a file it does not understand instead of drawing noise.
  view.setUint8(0, 0x53) // S
  view.setUint8(1, 0x4b) // K
  view.setUint8(2, 0x59) // Y
  view.setUint8(3, 1) // format version
  view.setUint16(4, RECORD, true)
  view.setUint32(6, stars.length, true)
  view.setInt16(10, Math.round(LIMIT_MAG * 100), true)
  let p = HEADER
  for (const s of stars) {
    // 1e-7 radians is 0.02 arcseconds: finer than the catalogue, and far finer than the sky
    // this chart draws.
    view.setUint32(p, Math.round(s.ra * 1e7), true)
    view.setInt32(p + 4, Math.round(s.dec * 1e7), true)
    view.setUint32(p + 8, s.hip, true)
    view.setInt16(p + 12, Math.round(s.mag * 100), true)
    view.setInt16(p + 14, Math.round(Math.max(-3.2, Math.min(3.2, s.bv)) * 100), true)
    // Plus or minus 32.7 arcseconds a year: more than any star has (Barnard's 10.3 is the most).
    view.setInt16(p + 16, Math.max(-32767, Math.min(32767, s.pmra)), true)
    view.setInt16(p + 18, Math.max(-32767, Math.min(32767, s.pmdec)), true)
    p += RECORD
  }
  writeFileSync(join(OUT, 'stars.bin'), Buffer.from(buffer))
  wrote('stars.bin')
  console.log(`  ${stars.length} stars to magnitude ${LIMIT_MAG}`)

  const names = stars
    .map((s, index) => [index, s.proper, s.bf, s.con])
    .filter(([, proper, bf]) => proper !== '' || bf !== '')
  writeJson('names.json', names)
  console.log(`  ${names.length} with a name or a designation`)
}

// --- the constellations -------------------------------------------------------
{
  const figures = {}
  for (const f of json('constellations.lines.json').features) {
    // Each run is a flat list of degrees - half the characters of nested pairs, and the
    // drawing walks it in twos anyway.
    figures[f.id] = f.geometry.coordinates.map((run) =>
      run.flatMap(([lon, lat]) => [raOf(lon, 3), round(lat, 3)]),
    )
  }
  const names = json('constellations.json').features.map((f) => [
    f.id,
    // The IAU name, not the source's English one: a chart says Cancer and Ursa Major, not
    // Crab and Big Dipper.
    f.properties.name || f.properties.en,
    raOf(f.geometry.coordinates[0], 2),
    round(f.geometry.coordinates[1], 2),
    Number(f.properties.rank) || 3,
  ])
  writeJson('lines.json', { figures, names })
  console.log(`  ${Object.keys(figures).length} figures, ${names.length} names`)
}

// --- the Milky Way ------------------------------------------------------------
{
  /**
   * Douglas-Peucker: the points whose absence would move the outline by more than `tol`
   * degrees. The isophotes come at about an arcminute, which no chart of the whole sky can
   * show - six arcminutes of licence takes five sixths of the file away.
   */
  const simplify = (points, tol) => {
    if (points.length < 3) return points
    const keep = new Array(points.length).fill(false)
    keep[0] = true
    keep[points.length - 1] = true
    const stack = [[0, points.length - 1]]
    while (stack.length > 0) {
      const span = stack.pop()
      const [a, b] = span
      if (b <= a + 1) continue
      const [x1, y1] = points[a]
      const [x2, y2] = points[b]
      const dx = x2 - x1
      const dy = y2 - y1
      const len = Math.hypot(dx, dy)
      let worst = -1
      let at = -1
      for (let i = a + 1; i < b; i++) {
        const [x, y] = points[i]
        // The distance to the SEGMENT, not to the line through it: on a ring the two ends can
        // be the same point or nearly so, and the line's distance then understates how far a
        // dropped point really is (measured: 0.29 degrees where 0.1 was asked for).
        const t =
          len === 0 ? 0 : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (len * len)))
        const d = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))
        if (d > worst) {
          worst = d
          at = i
        }
      }
      if (worst > tol) {
        keep[at] = true
        stack.push([a, at], [at, b])
      }
    }
    return points.filter((_, i) => keep[i])
  }

  const TOLERANCE = 0.1
  const levels = []
  for (const f of json('mw.json').features) {
    const rings = []
    for (const polygon of f.geometry.coordinates) {
      for (const ring of polygon) {
        // Simplified in the source's own -180..180 longitude, which runs on through right
        // ascension 0h; the seam that 0..360 puts there would cut the outline in two.
        const closed =
          ring.length > 1 &&
          ring[0][0] === ring[ring.length - 1][0] &&
          ring[0][1] === ring[ring.length - 1][1]
        const open = simplify(closed ? ring.slice(0, -1) : ring, TOLERANCE)
        const points = closed && open.length > 0 ? [...open, open[0]] : open
        const flat = []
        let lastRa = Number.NaN
        let lastDec = Number.NaN
        for (const [lon, lat] of points) {
          const ra = raOf(lon, 1)
          const dec = round(lat, 1)
          if (ra === lastRa && dec === lastDec) continue
          flat.push(ra, dec)
          lastRa = ra
          lastDec = dec
        }
        // Four distinct points at least: three would be a line drawn out and back.
        if (flat.length >= 8) rings.push(flat)
      }
    }
    levels.push(rings)
  }
  writeJson('mw.json', levels)
  const points = levels.reduce((n, rings) => n + rings.reduce((m, r) => m + r.length / 2, 0), 0)
  console.log(
    `  ${levels.length} isophotes, ${levels.reduce((n, r) => n + r.length, 0)} rings, ${points} points`,
  )
}

// --- the deep sky -------------------------------------------------------------
{
  /** "6x4" or "60", in arcminutes, to a major and a minor axis. */
  const dimension = (raw) => {
    const parts = String(raw ?? '').split(/[x×]/)
    const major = Number(parts[0])
    if (!Number.isFinite(major) || major <= 0) return [0, 0]
    const minor = Number(parts[1])
    return [
      round(major, 2),
      Number.isFinite(minor) && minor > 0 ? round(minor, 2) : round(major, 2),
    ]
  }
  const rows = []
  const seen = new Set()
  const add = (f, name, common) => {
    // Matched without spaces or case: messier.json writes "M45" and dsos.bright.json "M 45",
    // and ten of the Messier objects are in both - each would be drawn and labelled twice.
    const key = name.trim().replace(/\s+/g, '').toUpperCase()
    if (key === '' || seen.has(key)) return
    seen.add(key)
    const [major, minor] = dimension(f.properties.dim)
    const mag = Number(f.properties.mag)
    rows.push([
      raOf(f.geometry.coordinates[0], 4),
      round(f.geometry.coordinates[1], 4),
      Number.isFinite(mag) && mag < 99 ? Math.round(mag * 10) : 999,
      f.properties.type ?? '',
      major,
      minor,
      name,
      common,
    ])
  }
  for (const f of json('messier.json').features) {
    add(f, f.properties.name || f.id, (f.properties.alt || '').trim())
  }
  for (const f of json('dsos.bright.json').features) {
    // "GalCtr" is a marker for the galactic centre, not an object to draw: it is type "pos"
    // with magnitude 1.0, which would make it the fourth-brightest thing in the list. The
    // Messier entries of that type (M24, M40, M73) are real entries and stay.
    if (f.properties.type === 'pos') continue
    add(f, f.properties.desig || f.id, '')
  }
  rows.sort((a, b) => a[2] - b[2])
  writeJson('dsos.json', rows)
  console.log(`  ${rows.length} deep-sky objects`)
}

// --- the licences ---------------------------------------------------------------
{
  writeFileSync(
    join(OUT, 'LICENSE-HYG.txt'),
    [
      `stars.bin and names.json are made from the HYG database ${HYG_VERSION}`,
      '(https://codeberg.org/astronexus/hyg), compiled by David Nash.',
      '',
      'The HYG database is licensed under a Creative Commons Attribution-ShareAlike 4.0',
      'International License (https://creativecommons.org/licenses/by-sa/4.0/), and so are',
      'these two files, which hold a subset of its columns for the stars to magnitude 6.5.',
      'They are data, kept apart from the GPL-3.0 code that reads them.',
      '',
      'Changes made here: the Sun and every star fainter than magnitude 6.5 were dropped; the',
      'rest were sorted by magnitude and written as one binary record each of right ascension,',
      'declination, Hipparcos number, magnitude, colour index and proper motion.',
      '',
    ].join('\n'),
  )
  wrote('LICENSE-HYG.txt')
  writeFileSync(
    join(OUT, 'LICENSE-D3-CELESTIAL.txt'),
    [
      `lines.json, mw.json and dsos.json are made from the data of d3-celestial (${CELESTIAL}),`,
      `commit ${CELESTIAL_REF}, by Olaf Frohn.`,
      '',
      'Copyright (c) 2015, Olaf Frohn',
      'All rights reserved.',
      '',
      'Redistribution and use in source and binary forms, with or without modification, are',
      'permitted provided that the following conditions are met:',
      '',
      '1. Redistributions of source code must retain the above copyright notice, this list of',
      '   conditions and the following disclaimer.',
      '',
      '2. Redistributions in binary form must reproduce the above copyright notice, this list',
      '   of conditions and the following disclaimer in the documentation and/or other',
      '   materials provided with the distribution.',
      '',
      '3. Neither the name of the copyright holder nor the names of its contributors may be',
      '   used to endorse or promote products derived from this software without specific',
      '   prior written permission.',
      '',
      'THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY',
      'EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF',
      'MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL',
      'THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,',
      'SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT',
      'OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS',
      'INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT',
      'LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE',
      'OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.',
      '',
    ].join('\n'),
  )
  wrote('LICENSE-D3-CELESTIAL.txt')
}
