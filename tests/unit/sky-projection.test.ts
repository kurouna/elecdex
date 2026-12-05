import { describe, expect, it } from 'vitest'
import { degreesPerPixel, dsoRadius } from '../../src/renderer/widgets/sky/draw.js'
import {
  dragTo,
  frameOf,
  type Projected,
  project,
  projectWide,
  type SkyView,
  unproject,
} from '../../src/renderer/widgets/sky/projection.js'

/**
 * Both projections, walked in each direction. A chart that draws a star where clicking it
 * does not find it is worse than one that draws nothing, so the pair is tested together.
 */

const allSky: SkyView = { mode: 'all', width: 900, height: 700, az0: 0, alt0: 45, fov: 60 }
const view: SkyView = { mode: 'view', width: 900, height: 700, az0: 180, alt0: 30, fov: 60 }

describe('ALL SKY', () => {
  it('puts the zenith in the middle and the horizon on the rim', () => {
    const frame = frameOf(allSky)
    const zenith = project(allSky, 90, 123)
    expect(zenith?.x).toBeCloseTo(frame.cx, 6)
    expect(zenith?.y).toBeCloseTo(frame.cy, 6)
    const north = project(allSky, 0, 0)
    expect(north?.x).toBeCloseTo(frame.cx, 6)
    expect(north?.y).toBeCloseTo(frame.cy - frame.r, 6)
    // East to the left: the chart is held up to the sky, not laid on a table.
    const east = project(allSky, 0, 90)
    expect(east?.x).toBeCloseTo(frame.cx - frame.r, 6)
    expect(east?.y).toBeCloseTo(frame.cy, 6)
  })

  it('reads altitude off the radius, which is what it is for', () => {
    const frame = frameOf(allSky)
    for (const alt of [0, 30, 45, 60, 90]) {
      const point = project(allSky, alt, 0)
      const r = Math.hypot((point?.x ?? 0) - frame.cx, (point?.y ?? 0) - frame.cy)
      expect(r / frame.r).toBeCloseTo((90 - alt) / 90, 9)
    }
  })

  it('draws nothing under the horizon, and reads nothing outside the circle', () => {
    expect(project(allSky, -1, 0)).toBeNull()
    expect(project(allSky, -0.4, 0)).not.toBeNull()
    expect(unproject(allSky, 5, 5)).toBeNull()
  })

  it('comes back from the canvas to the sky', () => {
    for (const alt of [0, 15, 40, 75, 89]) {
      for (const az of [0, 47, 120, 215, 330]) {
        const point = project(allSky, alt, az)
        const back = unproject(allSky, point?.x ?? 0, point?.y ?? 0)
        expect(back?.alt).toBeCloseTo(alt, 6)
        expect(back?.az).toBeCloseTo(az, 6)
      }
    }
  })
})

describe('VIEW', () => {
  it('measures the field across the long side, as the readout says', () => {
    const level: SkyView = { ...view, alt0: 0 }
    const left = project(level, 0, level.az0 - level.fov / 2)
    const right = project(level, 0, level.az0 + level.fov / 2)
    expect(left?.x).toBeCloseTo(0, 6)
    expect(right?.x).toBeCloseTo(level.width, 6)
  })

  it('comes back from the canvas to the sky', () => {
    for (const alt of [-20, 0, 30, 60]) {
      for (const az of [150, 170, 180, 200, 215]) {
        const point = project(view, alt, az)
        if (point === null) continue
        const back = unproject(view, point.x, point.y)
        expect(back?.alt).toBeCloseTo(alt, 6)
        expect(back?.az).toBeCloseTo(az, 6)
      }
    }
  })

  it('keeps what is behind the viewer off the canvas', () => {
    expect(project(view, view.alt0, view.az0)).not.toBeNull()
    expect(project(view, 0, 0)).toBeNull()
    expect(project(view, -30, 0)).toBeNull()
  })

  it('keeps the sky under the finger while it is dragged', () => {
    const from = { x: 300, y: 250 }
    const to = { x: 420, y: 310 }
    const grabbed = unproject(view, from.x, from.y)
    const moved = { ...view, ...dragTo(view, from, to) }
    const landed = project(moved, grabbed?.alt ?? 0, grabbed?.az ?? 0)
    // A fixed number of degrees per pixel would let the star slide away from the hand; within
    // a couple of pixels is as close as the cosine damping near the zenith allows.
    expect(Math.hypot((landed?.x ?? 0) - to.x, (landed?.y ?? 0) - to.y)).toBeLessThan(3)
  })

  it('never tips past the poles', () => {
    const up = dragTo(view, { x: 450, y: 600 }, { x: 450, y: 0 })
    expect(up.alt0).toBeLessThanOrEqual(89)
    const down = dragTo(view, { x: 450, y: 0 }, { x: 450, y: 600 })
    expect(down.alt0).toBeGreaterThanOrEqual(-89)
  })
})

describe('the horizon, drawn and read the same way', () => {
  it('reads back the band just under the horizon that it draws', () => {
    // A band that is drawn but not read is a band where stars appear and clicks on them miss.
    for (const alt of [-0.4, -0.1, 0]) {
      const point = project(allSky, alt, 120)
      expect(point, `${alt}`).not.toBeNull()
      const back = unproject(allSky, point?.x ?? 0, point?.y ?? 0)
      expect(back?.alt, `${alt}`).toBeCloseTo(alt, 6)
      expect(back?.az, `${alt}`).toBeCloseTo(120, 6)
    }
    // And nothing below what it draws.
    expect(project(allSky, -0.6, 120)).toBeNull()
    const frame = frameOf(allSky)
    expect(unproject(allSky, frame.cx, frame.cy - frame.r * 1.02)).toBeNull()
  })

  it('reads nothing off the canvas in VIEW either', () => {
    expect(unproject(view, -400, 350)).toBeNull()
    expect(unproject(view, 450, -400)).toBeNull()
    expect(unproject(view, 450, 350)).not.toBeNull()
  })
})

describe('a line that leaves the canvas', () => {
  const north: SkyView = { mode: 'view', width: 1200, height: 700, az0: 0, alt0: 10, fov: 60 }

  it('keeps its far end, so the skyline is not closed by a chord across the picture', () => {
    // Facing north the visible azimuths straddle 0, and dropping what is off the canvas
    // joined az 32 to az 328 with a straight 1,293 px line 16 px above the real horizon
    // (measured in review, section 17.21).
    const runs: { x: number; y: number }[][] = []
    let run: { x: number; y: number }[] = []
    for (let az = 0; az <= 360; az += 2) {
      const point = project(north, 0, az, true)
      if (point === null) {
        if (run.length > 1) runs.push(run)
        run = []
        continue
      }
      run.push(point)
    }
    if (run.length > 1) runs.push(run)
    expect(runs.length).toBeGreaterThan(0)
    for (const one of runs) {
      for (let i = 1; i < one.length; i++) {
        const dx = (one[i]?.x ?? 0) - (one[i - 1]?.x ?? 0)
        const dy = (one[i]?.y ?? 0) - (one[i - 1]?.y ?? 0)
        // Two degrees of azimuth, nowhere near a chord across the canvas.
        expect(Math.hypot(dx, dy)).toBeLessThan(north.width / 2)
      }
    }
  })

  it('is still dropped behind the viewer, where the projection turns inside out', () => {
    expect(project(north, 0, 180, true)).toBeNull()
    // And a point merely off the side comes back, where the clipped call gives up.
    const off = project(north, 20, 60, true)
    expect(project(north, 20, 60)).toBeNull()
    expect(off).not.toBeNull()
    expect(Number.isFinite(off?.x ?? Number.NaN)).toBe(true)
  })
})

describe('the sky under the hand, in every view', () => {
  /** How far the grabbed sky ends up from the pointer, in CSS pixels. */
  const slip = (view: SkyView, from: { x: number; y: number }, to: { x: number; y: number }) => {
    const grabbed = unproject(view, from.x, from.y)
    const moved = { ...view, ...dragTo(view, from, to) }
    const landed = project(moved, grabbed?.alt ?? 0, grabbed?.az ?? 0)
    return landed === null ? Number.POSITIVE_INFINITY : Math.hypot(landed.x - to.x, landed.y - to.y)
  }

  it('holds at a wide field, high up, and away from the middle', () => {
    // The hard cases, measured in the phase 2 review: one correction left the star 65, 115,
    // 193 and 352 px from the hand. Grabbed near the left edge, which is where it hurt.
    const from = { x: 220, y: 450 }
    for (const [fov, alt0] of [
      [60, 35],
      [60, 70],
      [100, 35],
      [140, 35],
    ] as const) {
      const view: SkyView = { mode: 'view', width: 1600, height: 900, az0: 180, alt0, fov }
      expect(slip(view, from, { x: from.x, y: from.y + 200 }), `${fov}/${alt0} up`).toBeLessThan(1)
      expect(
        slip(view, from, { x: from.x + 250, y: from.y }),
        `${fov}/${alt0} across`,
      ).toBeLessThan(1)
    }
  })

  it('gives way only where the view runs into the zenith', () => {
    // Tipped as far as it goes, a drag that asks for more cannot have it: the view stops at
    // 89 degrees and the sky slips rather than turning over.
    const view: SkyView = { mode: 'view', width: 1600, height: 900, az0: 180, alt0: 70, fov: 140 }
    const from = { x: 220, y: 450 }
    expect(slip(view, from, { x: from.x, y: from.y + 200 })).toBeLessThan(12)
    expect(dragTo(view, from, { x: from.x, y: from.y + 200 }).alt0).toBeLessThanOrEqual(89)
  })
})

describe('the scale a real size is drawn by', () => {
  it('is the long side either way round, for the chart and for a deep-sky mark alike', () => {
    // The field is measured across the LONG side, which is what the corner readout says it
    // is: a pane and the same pane turned on its side draw a degree of sky at the same
    // number of pixels. `deepSky` worked its own scale out from the width alone, so every
    // object was a third too small in a tall pane (docs/sky.md section 17.23).
    const wide: SkyView = { mode: 'view', width: 1200, height: 800, az0: 0, alt0: 45, fov: 60 }
    const tall: SkyView = { mode: 'view', width: 800, height: 1200, az0: 0, alt0: 45, fov: 60 }
    expect(degreesPerPixel(wide)).toBeCloseTo(degreesPerPixel(tall), 12)
    // M31: 190 arcminutes across, so a radius of about 1.58 degrees of sky.
    expect(dsoRadius(wide, 190, 1, 1)).toBeCloseTo(dsoRadius(tall, 190, 1, 1), 12)
    expect(dsoRadius(wide, 190, 1, 1)).toBeCloseTo(190 / 60 / degreesPerPixel(wide) / 2, 9)
    // The old arithmetic, kept here as the thing that was wrong: in the tall pane it is a
    // third of the right size.
    expect(((190 / 60 / tall.fov) * tall.width) / 2).toBeLessThan(dsoRadius(tall, 190, 1, 1) * 0.7)
    // Never smaller than a symbol anyone can read, never larger than the cap.
    expect(dsoRadius(wide, 1, 1, 1)).toBe(3)
    expect(dsoRadius(wide, 1, 1, 2)).toBe(6)
    expect(dsoRadius({ ...wide, fov: 12 }, 600, 1, 1)).toBe(60)
    // And on the whole sky nothing is drawn at its real size: a symbol has to be readable.
    const all: SkyView = { mode: 'all', width: 900, height: 900, az0: 0, alt0: 45, fov: 60 }
    expect(dsoRadius(all, 190, 1, 1)).toBe(3)
  })
})

describe('the wide projection, for a line that crosses the edge', () => {
  const view: SkyView = { mode: 'view', width: 1200, height: 800, az0: 180, alt0: 40, fov: 3 }

  it('answers for a direction well off the canvas, where project gives up', () => {
    // Two degrees along in the narrowest field is most of the canvas away.
    const off = { alt: 46, az: 180 }
    expect(project(view, off.alt, off.az)).toBeNull()
    const wide = projectWide(view, off.alt, off.az)
    expect(wide).not.toBeNull()
    expect((wide as Projected).y).toBeLessThan(-80)
  })

  it('still drops what is behind the viewer', () => {
    expect(projectWide(view, 40, 0)).toBeNull()
  })

  it('is project itself on the whole sky, where off the chart is under the horizon', () => {
    const all: SkyView = { mode: 'all', width: 900, height: 900, az0: 0, alt0: 0, fov: 60 }
    expect(projectWide(all, -20, 90)).toBeNull()
    expect(projectWide(all, 30, 90)).toEqual(project(all, 30, 90))
  })
})

describe('dragging without the chart running away', () => {
  const wide: SkyView = { mode: 'view', width: 1200, height: 800, az0: 180, alt0: 40, fov: 60 }
  const middle = { x: 600, y: 400 }

  /** Where the sky that was grabbed has got to, in pixels from the hand. */
  const slip = (start: SkyView, from: { x: number; y: number }, to: { x: number; y: number }) => {
    const grabbed = unproject(start, from.x, from.y) as { alt: number; az: number }
    const moved = { ...start, ...dragTo(start, from, to) }
    const landed = project(moved, grabbed.alt, grabbed.az) as Projected
    return Math.hypot(landed.x - to.x, landed.y - to.y)
  }

  it('keeps the sky under the finger, to the pixel, where it can', () => {
    expect(slip(wide, middle, { x: 900, y: 600 })).toBeLessThan(1)
    expect(slip(wide, { x: 900, y: 250 }, { x: 400, y: 250 })).toBeLessThan(1)
    expect(slip({ ...wide, fov: 140, alt0: 20 }, middle, { x: 300, y: 700 })).toBeLessThan(1)
  })

  it('goes on dragging at the edge when the hand leaves the canvas', () => {
    // The pointer keeps its capture and goes on sending moves outside the canvas; unprojected
    // it is nothing, and the answer used to be the view the drag STARTED from - the sky jumped
    // home in the middle of a drag (docs/sky.md section 17.29).
    const inside = dragTo(wide, middle, { x: 600, y: 799 })
    const past = dragTo(wide, middle, { x: 600, y: 1400 })
    expect(past.alt0).toBeCloseTo(inside.alt0, 6)
    expect(past.alt0).toBeGreaterThan(wide.alt0 + 10)
    // And sideways, past both edges.
    expect(dragTo(wide, middle, { x: -600, y: 400 }).az0).toBeCloseTo(
      dragTo(wide, middle, { x: 1, y: 400 }).az0,
      6,
    )
  })

  it('does not spin the chart when the zenith is dragged sideways', () => {
    // Every azimuth meets at the zenith, so following the sky exactly turns the whole chart
    // round: measured, 33 degrees of azimuth for 42 px with the view 85 degrees up.
    const high = { ...wide, alt0: 85 }
    const turn = Math.abs(
      ((dragTo(high, middle, { x: 642, y: 400 }).az0 - high.az0 + 540) % 360) - 180,
    )
    expect(turn).toBeGreaterThan(0)
    expect(turn).toBeLessThan(12)
  })

  it('turns no further than the drag itself asks for, scaled', () => {
    // The cap is the drag's own size on the sky, at the altitude the sky is followed to.
    const high = { ...wide, alt0: 88, fov: 30 }
    for (const to of [
      { x: 700, y: 400 },
      { x: 500, y: 420 },
      { x: 900, y: 300 },
    ]) {
      const turn = Math.abs(((dragTo(high, middle, to).az0 - high.az0 + 540) % 360) - 180)
      const span = Math.hypot(to.x - middle.x, to.y - middle.y) * degreesPerPixel(high)
      expect(turn, `${to.x},${to.y}`).toBeLessThan(span * 4.5)
    }
  })

  it('never tips past the poles, however far the hand goes', () => {
    expect(dragTo(wide, { x: 600, y: 790 }, { x: 600, y: -4000 }).alt0).toBeGreaterThanOrEqual(-89)
    expect(dragTo(wide, { x: 600, y: 10 }, { x: 600, y: 4000 }).alt0).toBeLessThanOrEqual(89)
  })
})
