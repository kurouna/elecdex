import { type Catalogue, readCatalogue, readNames, type StarName } from './catalogue.js'
import dsosUrl from './data/dsos.json?url'
import linesUrl from './data/lines.json?url'
import mwUrl from './data/mw.json?url'
import namesUrl from './data/names.json?url'
import starsUrl from './data/stars.bin?url'

/**
 * The bundled sky, fetched the first time a SKY pane opens.
 *
 * All five files are asset URLs rather than imports, so none of the 344 kB is in the chunk
 * the window loads at start - most sessions never open this pane. They come from
 * `app://elecdex` itself, which is what the renderer's CSP calls 'self', so no network is
 * touched and no permission is needed (docs/sky.md section 11).
 */

export interface Figure {
  /** The three-letter constellation. */
  con: string
  /** Runs of the figure, each a flat list of J2000 degrees: ra, dec, ra, dec... */
  runs: number[][]
  /**
   * For each vertex of each run, the radius in CSS pixels that the star there would be
   * drawn at - so the line can stop short of it. Filled in once the catalogue is read.
   */
  magnitudes: number[][]
}

export interface ConstellationName {
  id: string
  name: string
  ra: number
  dec: number
  rank: number
}

export interface Dso {
  ra: number
  dec: number
  /** Magnitude, or null when the source gives none. */
  mag: number | null
  /** d3-celestial's type: oc, gc, g, pn, snr, en... */
  type: string
  /** Apparent size in arcminutes. */
  major: number
  minor: number
  name: string
  common: string
}

export interface SkyData {
  stars: Catalogue
  names: StarName[]
  figures: Figure[]
  constellations: ConstellationName[]
  /** Five isophotes, each a list of rings of flat J2000 degrees. */
  milkyWay: number[][][]
  dsos: Dso[]
}

type RawLines = {
  figures: Record<string, number[][]>
  names: [string, string, number, number, number][]
}
type RawDso = [number, number, number, string, number, number, string, string]

let loading: Promise<SkyData> | null = null

/**
 * The sky, loaded once and shared by every SKY pane on the page. A failure is not kept: a
 * rejected promise held here would make one bad answer the pane's answer for the rest of the
 * session, however many times it is reopened.
 */
export function skyData(): Promise<SkyData> {
  loading ??= load().catch((error: unknown) => {
    loading = null
    throw error
  })
  return loading
}

/** A bundled file, or a throw that names it: an empty answer is not an empty sky. */
async function get(url: string): Promise<Response> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return response
}

async function load(): Promise<SkyData> {
  const [bytes, rawNames, rawLines, milkyWay, rawDsos] = await Promise.all([
    get(starsUrl).then((r) => r.arrayBuffer()),
    get(namesUrl).then((r) => r.json() as Promise<[number, string, string, string][]>),
    get(linesUrl).then((r) => r.json() as Promise<RawLines>),
    get(mwUrl).then((r) => r.json() as Promise<number[][][]>),
    get(dsosUrl).then((r) => r.json() as Promise<RawDso[]>),
  ])
  const stars = readCatalogue(bytes)
  const figures = Object.entries(rawLines.figures).map(([con, runs]) => ({
    con,
    runs,
    magnitudes: runs.map((run) => brightestNear(stars, run)),
  }))
  return {
    stars,
    names: readNames(rawNames),
    figures,
    constellations: rawLines.names.map(([id, name, ra, dec, rank]) => ({
      id,
      name,
      ra,
      dec,
      rank,
    })),
    milkyWay,
    dsos: rawDsos.map(([ra, dec, mag, type, major, minor, name, common]) => ({
      ra,
      dec,
      mag: mag === 999 ? null : mag / 10,
      type,
      major,
      minor,
      name,
      common,
    })),
  }
}

/**
 * The magnitude of the star each vertex of a figure sits on.
 *
 * The constellation lines come as coordinates, not as catalogue numbers, and the chart wants
 * to stop each line short of the star it ends on by that star's own radius (docs/sky.md
 * section 5.5) - the gap is most of what makes a chart look drawn rather than plotted. The
 * match is made once, when the pane first opens, against the stars brighter than fifth
 * magnitude, which is all a figure is ever drawn through.
 */
function brightestNear(stars: Catalogue, run: number[]): number[] {
  const out: number[] = []
  for (let i = 0; i < run.length; i += 2) {
    out.push(nearestMagnitude(stars, run[i] ?? 0, run[i + 1] ?? 0))
  }
  return out
}

const DEG = 180 / Math.PI

/**
 * The magnitude of the catalogue star at a place, or 6.5 when there is none within a quarter
 * of a degree - then the line simply ends where it was drawn to.
 */
function nearestMagnitude(stars: Catalogue, ra: number, dec: number): number {
  const cd = Math.cos((dec * Math.PI) / 180)
  let best = 6.5
  let nearest = Number.POSITIVE_INFINITY
  for (let s = 0; s < stars.count; s++) {
    const mag = stars.mag[s] ?? 9
    // Sorted brightest first, and no figure is drawn through a fifth-magnitude star.
    if (mag > 5) break
    const dDec = (stars.dec[s] ?? 0) * DEG - dec
    if (Math.abs(dDec) > 0.4) continue
    let dRa = (stars.ra[s] ?? 0) * DEG - ra
    if (dRa > 180) dRa -= 360
    if (dRa < -180) dRa += 360
    const away = Math.hypot(dRa * cd, dDec)
    if (away < nearest) {
      nearest = away
      best = mag
    }
  }
  return nearest < 0.25 ? best : 6.5
}
