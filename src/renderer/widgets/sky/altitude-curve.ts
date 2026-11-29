import { refraction } from './astro.js'
import type { CardContent } from './card.js'
import type { Ephemeris, Place } from './ephemeris.js'
import type { SkyFrame } from './frame.js'

/**
 * The little picture under a detail card: how high the thing gets over the next day, and
 * when the sky is dark enough to see it.
 *
 * Whether something can be observed is one question - is it high enough while it is dark? -
 * and this is that question drawn. The night is shaded behind the curve, thirty degrees
 * (two air masses) is a dashed line, and now is a vertical one (docs/sky.md section 8).
 */

export interface CurveSample {
  at: number
  /** The object's altitude, degrees. */
  alt: number
  /** The Sun's altitude at the same moment, which says how dark it is. */
  sun: number
}

/** The sidereal day in hours of solar time: a fixed object's hour angle closes at this rate. */
const SIDEREAL_RATE = 15.04106717866

/**
 * Twenty-four hours of altitudes, from an hour before now.
 *
 * A star's altitude follows its hour angle, which advances at a constant rate, so it is
 * worked out in closed form; the Sun, the Moon and the planets move against the stars, so
 * each sample of those asks the ephemeris (the Moon alone moves 13 degrees in the day, and
 * a curve drawn from one position would be a different Moon's).
 */
/**
 * What a sampled day depends on: the thing chosen, where it is being watched from, and
 * whether the air is in the figures. The pane keeps one curve and this is the key it keeps
 * it under - with the thing alone, switching the observer or REFRACTION while something
 * stayed pinned left the curve drawn for the old place, under a card whose own numbers had
 * already moved to the new one (docs/sky.md section 17.23).
 */
export const curveKey = (chosen: string, place: Place, refract: boolean): string =>
  `${chosen}|${place.lat}|${place.lon}|${place.heightM}|${refract}`

/**
 * A fixed object's altitude from its hour angle, as the chart would draw it.
 *
 * The air goes on when the pane is showing apparent altitudes: the body branch of
 * `sampleDay` asks the ephemeris with `frame.refract` and this one works in geometry, so
 * one curve mixed the two and a star sat half a degree below the card's own ALT near the
 * horizon, which is where the curve is read (docs/sky.md section 17.23).
 */
function seenAlt(ha: number, dec: number, lat: number, refract: boolean): number {
  const geometric =
    (Math.asin(Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha)) *
      180) /
    Math.PI
  return refract ? geometric + refraction(geometric) : geometric
}

export function sampleDay(
  frame: SkyFrame,
  eph: Ephemeris,
  track: CardContent['track'],
  place: Place,
  steps = 96,
): CurveSample[] {
  const out: CurveSample[] = []
  const start = frame.at.getTime() - 3_600_000
  const span = 24 * 3_600_000
  const rad = Math.PI / 180
  const ofDate = track.kind === 'fixed' ? frame.ofDate(track.ra, track.dec) : null
  for (let i = 0; i <= steps; i++) {
    const at = start + (span * i) / steps
    const sun = eph.place('Sun', new Date(at), place, false).alt
    let alt: number
    if (ofDate === null) {
      const name = (track as { kind: 'body'; name: never }).name
      alt = eph.place(name, new Date(at), place, frame.refract).alt
    } else {
      const hours = (at - frame.at.getTime()) / 3_600_000
      const ha = (frame.lst - ofDate.ra + hours * SIDEREAL_RATE) * rad
      const dec = ofDate.dec * rad
      const lat = place.lat * rad
      alt = seenAlt(ha, dec, lat, frame.refract)
    }
    out.push({ at, alt, sun })
  }
  return out
}

export interface CurveInk {
  /** Behind everything. */
  ground: string
  /** The shaded night, and the deeper shade of a properly dark sky. */
  twilight: string
  night: string
  line: string
  rule: string
  now: string
}

/** Draws the curve into a canvas of its own, in CSS pixels. */
export function drawAltitudeCurve(
  canvas: HTMLCanvasElement,
  samples: readonly CurveSample[],
  ink: CurveInk,
  now: number,
  ratio: number,
): void {
  const width = canvas.clientWidth || 160
  const height = canvas.clientHeight || 44
  canvas.width = Math.max(1, Math.round(width * ratio))
  canvas.height = Math.max(1, Math.round(height * ratio))
  const ctx = canvas.getContext('2d')
  if (ctx === null || samples.length < 2) return
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const first = samples[0]?.at ?? now
  const last = samples[samples.length - 1]?.at ?? now + 1
  const x = (at: number): number => ((at - first) / (last - first)) * width
  // Nothing below the horizon is worth the room: the curve is drawn from 0 to 90 degrees.
  const y = (alt: number): number => height - (Math.max(0, Math.min(90, alt)) / 90) * height

  ctx.fillStyle = ink.ground
  ctx.fillRect(0, 0, width, height)
  // The night behind it, in two shades: twilight, and the dark the catalogue was cut for.
  for (const [i, sample] of samples.entries()) {
    if (sample.sun > 0) continue
    const left = x(sample.at)
    const right = i + 1 < samples.length ? x(samples[i + 1]?.at ?? sample.at) : left
    ctx.fillStyle = sample.sun <= -18 ? ink.night : ink.twilight
    ctx.fillRect(left, 0, Math.max(1, right - left), height)
  }

  // Thirty degrees: two air masses, and the line below which most observing is not worth it.
  ctx.strokeStyle = ink.rule
  ctx.setLineDash([3, 3])
  ctx.beginPath()
  ctx.moveTo(0, y(30))
  ctx.lineTo(width, y(30))
  ctx.stroke()
  ctx.setLineDash([])

  ctx.strokeStyle = ink.line
  ctx.lineWidth = 1.4
  ctx.beginPath()
  for (const [i, sample] of samples.entries()) {
    const px = x(sample.at)
    const py = y(sample.alt)
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.stroke()

  ctx.strokeStyle = ink.now
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(x(now), 0)
  ctx.lineTo(x(now), height)
  ctx.stroke()
}
