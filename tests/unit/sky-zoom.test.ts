import { describe, expect, it } from 'vitest'
import {
  FOV_MAX,
  FOV_MIN,
  project,
  type SkyView,
  unproject,
  zoomAt,
} from '../../src/renderer/widgets/sky/projection.js'

/**
 * Zooming about the pointer (SkyWidget's wheel): the sky under the pointer must stay
 * under the pointer as the field narrows or widens, as the sky stays under the finger
 * while it is dragged (docs/sky.md section 17.26).
 */

const view = (over: Partial<SkyView> = {}): SkyView => ({
  mode: 'view',
  width: 1200,
  height: 800,
  az0: 180,
  alt0: 40,
  fov: 60,
  ...over,
})

/** How far, in pixels, the sky that was under `at` has moved after the zoom. */
function slip(from: SkyView, fov: number, at: { x: number; y: number }): number {
  const grabbed = unproject(from, at.x, at.y)
  expect(grabbed).not.toBeNull()
  const aim = zoomAt(from, fov, at)
  const after = { ...from, ...aim, fov }
  const now = project(after, (grabbed as { alt: number }).alt, (grabbed as { az: number }).az)
  expect(now).not.toBeNull()
  const place = now as { x: number; y: number }
  return Math.hypot(place.x - at.x, place.y - at.y)
}

describe('zoomAt', () => {
  it('keeps the sky under the pointer as the field narrows', () => {
    for (const at of [
      { x: 600, y: 400 },
      { x: 900, y: 250 },
      { x: 200, y: 650 },
    ])
      expect(slip(view(), 20, at)).toBeLessThan(1)
  })

  it('keeps it as the field widens, and at the ends of the range', () => {
    expect(slip(view({ fov: 20 }), FOV_MAX, { x: 850, y: 300 })).toBeLessThan(1)
    expect(slip(view({ fov: FOV_MAX }), FOV_MIN, { x: 700, y: 500 })).toBeLessThan(1)
  })

  it('keeps it with the view high up, where a turn is not a shift in altitude', () => {
    expect(slip(view({ alt0: 75, fov: 100 }), 30, { x: 300, y: 600 })).toBeLessThan(1)
  })

  it('leaves the aim alone for a point off the drawing', () => {
    const from = view({ mode: 'all' })
    expect(zoomAt(from, 20, { x: 5, y: 5 })).toEqual({ az0: from.az0, alt0: from.alt0 })
  })

  it('moves the middle toward what the pointer is on', () => {
    // Zooming in on something to the right turns the view that way.
    const from = view()
    const aim = zoomAt(from, 15, { x: 1000, y: 400 })
    expect(aim.az0).toBeGreaterThan(from.az0)
    expect(aim.az0 - from.az0).toBeLessThan(45)
  })
})
