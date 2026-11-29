import type { SkyData } from './assets.js'
import { airmass, raDecOf, refraction, unrefract } from './astro.js'
import type { BodyOnChart } from './bodies.js'
import { degreesPerPixel } from './draw.js'
import { extinction, skyLimit } from './extinction.js'
import type { SkyFrame } from './frame.js'
import { type SkyView, unproject } from './projection.js'

/** Where the pointer is, as the strip prints it. */
export interface SkyReading {
  /** Apparent, as the chart drew it. */
  alt: number
  az: number
  /** Of date, of the TRUE direction: what a catalogue can be compared against. */
  ra: number
  dec: number
}

/**
 * The direction under the pointer, and its equatorial place of date.
 *
 * The air comes back out before the equatorial place is worked out, exactly as the picking
 * below does it: the chart draws apparent altitudes, and a right ascension read off an
 * apparent one is up to 0.57 degrees - the width of the Sun - from the star the pointer is
 * on (docs/sky.md section 17.23).
 */
export function skyReading(
  view: SkyView,
  frame: SkyFrame,
  x: number,
  y: number,
): SkyReading | null {
  const sky = unproject(view, x, y)
  if (sky === null) return null
  const trueAlt = frame.refract ? unrefract(sky.alt) : sky.alt
  const eq = raDecOf(trueAlt, sky.az, frame.lst, frame.place.lat)
  return { alt: sky.alt, az: sky.az, ra: eq.ra, dec: eq.dec }
}

/**
 * What is under the pointer.
 *
 * Measured on the sky rather than on the canvas: the pointer is turned back into a
 * direction (the projections' inverse), and the catalogue is compared to it by the dot
 * product of two unit vectors - three multiplications a star, no square roots, no
 * projection of nine thousand stars for every twitch of the mouse.
 *
 * Within reach, the brightest wins. A fifth-magnitude star half a pixel nearer than Sirius
 * is not what anyone was pointing at.
 */

export type Picked =
  | { kind: 'star'; index: number }
  | { kind: 'body'; name: BodyOnChart['name'] }
  | { kind: 'dso'; index: number }

/** How near the pointer has to come, in CSS pixels. */
export const REACH_PX = 18

export interface PickScene {
  view: SkyView
  frame: SkyFrame
  data: SkyData
  vectors: Float64Array
  /** The magnitude the slider is at. */
  limit: number
  /** The Sun's altitude, which in daylight is the real limit (extinction.ts). */
  sunAltitude: number
  /** Whether the deep-sky marks are drawn: what is not on the chart cannot be picked. */
  dso: boolean
}

export function pickAt(
  scene: PickScene,
  bodies: readonly BodyOnChart[],
  x: number,
  y: number,
): Picked | null {
  // The Sun, the Moon and the planets are tested where they were drawn: their discs are
  // larger than a reach, and the chart knows exactly where it put them.
  let best: { picked: Picked; score: number } | null = null
  for (const body of bodies) {
    const away = Math.hypot(body.x - x, body.y - y)
    if (away > Math.max(REACH_PX, body.r + 6)) continue
    // Brightness wins ties, as it does for the stars; a planet beside a star is the planet.
    const score = 40 - body.magnitude
    if (best === null || score > best.score)
      best = { picked: { kind: 'body', name: body.name }, score }
  }

  const sky = unproject(scene.view, x, y)
  if (sky === null) return best?.picked ?? null
  const rad = Math.PI / 180
  // The chart draws apparent altitudes and the catalogue is in true ones: without taking
  // the air back out, a star a degree above the horizon is 80 px from where pointing at it
  // goes looking for it.
  const trueAlt = scene.frame.refract ? unrefract(sky.alt) : sky.alt
  const cosAlt = Math.cos(trueAlt * rad)
  const pointer = [
    cosAlt * Math.sin(sky.az * rad),
    cosAlt * Math.cos(sky.az * rad),
    Math.sin(trueAlt * rad),
  ]
  const reach = Math.cos(REACH_PX * degreesPerPixel(scene.view) * rad)
  // What the sky itself leaves: in daylight only the brightest few, as the drawing has it.
  const limit = Math.min(scene.limit, skyLimit(scene.sunAltitude, scene.limit))

  const m = scene.frame.matrix
  const [ab0, ab1, ab2] = scene.frame.aberration
  const stars = scene.data.stars
  for (let i = 0; i < stars.count; i++) {
    const mag = stars.mag[i] ?? 9
    if (mag > limit) break
    const vx = scene.vectors[i * 3] ?? 0
    const vy = scene.vectors[i * 3 + 1] ?? 0
    const vz = scene.vectors[i * 3 + 2] ?? 0
    const east = m[0][0] * vx + m[0][1] * vy + m[0][2] * vz + ab0
    const north = m[1][0] * vx + m[1][1] * vy + m[1][2] * vz + ab1
    const up = m[2][0] * vx + m[2][1] * vy + m[2][2] * vz + ab2
    const length = Math.hypot(east, north, up)
    const dot =
      (east * (pointer[0] ?? 0) + north * (pointer[1] ?? 0) + up * (pointer[2] ?? 0)) / length
    if (dot < reach) continue
    // Only what the chart drew: under the horizon, or dimmed past the limit by the air it
    // came through, it is not on the screen to be pointed at.
    let alt = (Math.asin(Math.min(1, Math.max(-1, up / length))) * 180) / Math.PI
    if (scene.frame.refract) alt += refraction(alt)
    if (alt < -0.5) continue
    if (mag + extinction(airmass(alt)) > limit) continue
    const score = 20 - mag
    if (best === null || score > best.score) best = { picked: { kind: 'star', index: i }, score }
  }

  for (const [index, dso] of scene.dso ? scene.data.dsos.entries() : []) {
    const place = scene.frame.fromJ2000(dso.ra, dso.dec)
    if (place.alt < -0.5) continue
    // The pointer is a TRUE direction, and `fromJ2000` answers the apparent altitude the
    // chart drew: compared straight across, a Messier object a degree up was tested half a
    // degree from where it was drawn - 42 px in the narrowest field (section 17.23). The cut
    // above stays on the apparent altitude, because that is what decides it was drawn.
    const trueDso = scene.frame.refract ? unrefract(place.alt) : place.alt
    const cos = Math.cos(trueDso * rad)
    const dot =
      cos * Math.sin(place.az * rad) * (pointer[0] ?? 0) +
      cos * Math.cos(place.az * rad) * (pointer[1] ?? 0) +
      Math.sin(trueDso * rad) * (pointer[2] ?? 0)
    if (dot < reach) continue
    // Below a star of the same reach: the stars are what the chart is mostly made of, and a
    // Messier object is usually asked for by name.
    const score = 10 - (dso.mag ?? 9)
    if (best === null || score > best.score) best = { picked: { kind: 'dso', index }, score }
  }

  return best?.picked ?? null
}

/** Whether two picks are the same thing, so a card is not rebuilt as the pointer trembles. */
export const samePick = (a: Picked | null, b: Picked | null): boolean => {
  if (a === null || b === null) return a === b
  if (a.kind !== b.kind) return false
  if (a.kind === 'body' && b.kind === 'body') return a.name === b.name
  if (a.kind === 'star' && b.kind === 'star') return a.index === b.index
  if (a.kind === 'dso' && b.kind === 'dso') return a.index === b.index
  return false
}
