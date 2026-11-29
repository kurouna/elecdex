/**
 * Reads the star catalogue the asset generator writes (scripts/gen-sky.mjs): one binary file
 * of every star to magnitude 6.5, brightest first. Pure - the widget fetches the bytes.
 *
 * The file is held as typed arrays, not as objects: 8,920 small objects would be 8,920 things
 * for the collector to walk on every frame, and the drawing wants columns anyway.
 */

/** 'SKY' and the format version, as the first four bytes. */
const MAGIC = [0x53, 0x4b, 0x59] as const
const VERSION = 1
const HEADER = 16
const RECORD = 20

export interface Catalogue {
  count: number
  /** Right ascension, J2000, radians. */
  ra: Float64Array
  /** Declination, J2000, radians. */
  dec: Float64Array
  /** Hipparcos number, 0 when the star has none. */
  hip: Int32Array
  /** Apparent visual magnitude. */
  mag: Float32Array
  /** Colour index B-V. */
  bv: Float32Array
  /** Proper motion in right ascension, milliarcseconds a year, with cos(dec) in it. */
  pmRa: Float32Array
  /** Proper motion in declination, milliarcseconds a year. */
  pmDec: Float32Array
  /** The magnitude the catalogue was cut at: what the slider's top means. */
  limit: number
}

/** The catalogue in a buffer, or a throw naming what the file is not. */
export function readCatalogue(buffer: ArrayBuffer): Catalogue {
  if (buffer.byteLength < HEADER) throw new Error('star catalogue: too short to hold a header')
  const view = new DataView(buffer)
  for (const [i, byte] of MAGIC.entries()) {
    if (view.getUint8(i) !== byte) throw new Error('star catalogue: not a SKY catalogue')
  }
  const version = view.getUint8(3)
  if (version !== VERSION)
    throw new Error(`star catalogue: version ${version}, expected ${VERSION}`)
  const record = view.getUint16(4, true)
  if (record !== RECORD)
    throw new Error(`star catalogue: ${record}-byte records, expected ${RECORD}`)
  const count = view.getUint32(6, true)
  if (buffer.byteLength !== HEADER + count * RECORD) {
    throw new Error(`star catalogue: ${count} stars do not fill ${buffer.byteLength} bytes`)
  }

  const ra = new Float64Array(count)
  const dec = new Float64Array(count)
  const hip = new Int32Array(count)
  const mag = new Float32Array(count)
  const bv = new Float32Array(count)
  const pmRa = new Float32Array(count)
  const pmDec = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const p = HEADER + i * RECORD
    ra[i] = view.getUint32(p, true) / 1e7
    dec[i] = view.getInt32(p + 4, true) / 1e7
    hip[i] = view.getUint32(p + 8, true)
    mag[i] = view.getInt16(p + 12, true) / 100
    bv[i] = view.getInt16(p + 14, true) / 100
    pmRa[i] = view.getInt16(p + 16, true)
    pmDec[i] = view.getInt16(p + 18, true)
  }
  return { count, ra, dec, hip, mag, bv, pmRa, pmDec, limit: view.getInt16(10, true) / 100 }
}

/**
 * How far into the catalogue a magnitude limit reaches. The stars are sorted brightest first,
 * so a limit is where to stop, found by halving rather than by testing 8,920 stars a frame.
 */
export function countTo(catalogue: Catalogue, limit: number): number {
  // A hundredth of a magnitude of slack: the file keeps magnitudes to two places, and a star
  // written as 5.30 comes back out of a Float32 as 5.3000002, which a plain comparison would
  // drop at a limit of exactly 5.3 - about half the tenths the slider can stop on.
  const top = limit + 1e-4
  let low = 0
  let high = catalogue.count
  while (low < high) {
    const mid = (low + high) >> 1
    if ((catalogue.mag[mid] ?? Number.POSITIVE_INFINITY) <= top) low = mid + 1
    else high = mid
  }
  return low
}

/** A named star: its place in the catalogue, its name, its designation, its constellation. */
export interface StarName {
  index: number
  /** The IAU proper name, empty when it has none. */
  proper: string
  /** The Bayer and Flamsteed designation as the catalogue writes it, such as "21Alp And". */
  bf: string
  /** The three-letter constellation, such as "And". */
  con: string
}

type RawName = [number, string, string, string]

/** names.json, which is written as rows rather than objects to keep it small. */
export function readNames(rows: readonly RawName[]): StarName[] {
  return rows.map(([index, proper, bf, con]) => ({ index, proper, bf, con }))
}

const GREEK: Record<string, string> = {
  Alp: 'α',
  Bet: 'β',
  Gam: 'γ',
  Del: 'δ',
  Eps: 'ε',
  Zet: 'ζ',
  Eta: 'η',
  The: 'θ',
  Iot: 'ι',
  Kap: 'κ',
  Lam: 'λ',
  Mu: 'μ',
  Nu: 'ν',
  Xi: 'ξ',
  Omi: 'ο',
  Pi: 'π',
  Rho: 'ρ',
  Sig: 'σ',
  Tau: 'τ',
  Ups: 'υ',
  Phi: 'φ',
  Chi: 'χ',
  Psi: 'ψ',
  Ome: 'ω',
}

/**
 * "21Alp And" as an astronomer writes it: "21 α And". The catalogue packs the Flamsteed
 * number, the Bayer letter, its superscript and the constellation into one field with no
 * separators, so it is taken apart here rather than in the drawing.
 */
export function designation(bf: string): string {
  // The field is fixed-width, so a two-letter Greek name leaves a space before its
  // superscript: "Mu 1Sco", "1Pi 3Ori", "37Xi 2Sgr". Without the space here, 71 of the 3,074
  // named stars would be shown with the raw field instead of their designation.
  const match = /^(\d*)\s*([A-Za-z]{1,3})?\s*(\d?)\s*([A-Za-z]{3})$/.exec(bf.trim())
  if (match === null) return bf.trim()
  const [, flamsteed = '', letter = '', superscript = '', con = ''] = match
  const greek = GREEK[letter] ?? letter
  const parts = [flamsteed, `${greek}${superscript}`, con].filter((part) => part !== '')
  return parts.join(' ')
}

/**
 * The catalogue as unit vectors in J2000, with each star's proper motion run on to `years`
 * after 2000. Three numbers a star, in one array: the drawing turns them with one matrix
 * (frame.ts), so this is the shape the hot loop wants.
 *
 * Proper motion is slow - the fastest star in this catalogue moves three arcminutes in a
 * quarter of a century - so these are made once when the pane opens and again only when the
 * date moves by a year or more, never in a frame.
 */
export function starVectors(catalogue: Catalogue, years: number): Float64Array {
  const out = new Float64Array(catalogue.count * 3)
  const mas = (Math.PI / 180 / 3_600_000) * years
  for (let i = 0; i < catalogue.count; i++) {
    const ra = catalogue.ra[i] ?? 0
    const dec = catalogue.dec[i] ?? 0
    const sa = Math.sin(ra)
    const ca = Math.cos(ra)
    const sd = Math.sin(dec)
    const cd = Math.cos(dec)
    // East and north on the sky at that place: the two directions the motion is given along
    // (astro.ts, withProperMotion - the same arithmetic, over the whole catalogue at once).
    const east = (catalogue.pmRa[i] ?? 0) * mas
    const north = (catalogue.pmDec[i] ?? 0) * mas
    out[i * 3] = cd * ca - sa * east - sd * ca * north
    out[i * 3 + 1] = cd * sa + ca * east - sd * sa * north
    out[i * 3 + 2] = sd + cd * north
  }
  return out
}
