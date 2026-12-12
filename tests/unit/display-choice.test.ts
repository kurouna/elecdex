import { describe, expect, it } from 'vitest'
import {
  chooseDisplay,
  type DisplayLike,
  displayChoices,
  monitorFromArgv,
  orderDisplays,
  windowPlan,
} from '../../src/shared/display'

/**
 * Which display elecdex opens on (issue #48): `--monitor=N` for one launch, `window.display` in
 * settings.json, else the primary display, as before. Displays are counted from the left, from 1,
 * whatever order the system lists them in: the order the dialog shows them in, and the one the
 * desk has.
 */

const display = (
  id: number,
  x: number,
  y: number,
  width: number,
  height: number,
  scaleFactor = 1,
  label = `D${id}`,
): DisplayLike => ({
  id,
  label,
  bounds: { x, y, width, height },
  workArea: { x, y, width, height: height - 40 },
  scaleFactor,
})

// The reporter's desk, as Windows lists it: the 4K screen on the right is primary at 150%, the
// laptop's 2560x1600 at 125% on its left.
const primary = display(1, 0, 0, 2560, 1440, 1.5, 'DELL U2720Q')
const laptop = display(2, -2048, 300, 2048, 1280, 1.25, 'Built-in Display')
const listed = [primary, laptop]

describe('orderDisplays', () => {
  it('counts from the left, whatever order they are listed in', () => {
    expect(orderDisplays(listed).map((d) => d.id)).toEqual([2, 1])
  })

  it('counts displays stacked one over another from the top', () => {
    const top = display(3, 0, -1080, 1920, 1080)
    const bottom = display(4, 0, 0, 1920, 1080)
    expect(orderDisplays([bottom, top]).map((d) => d.id)).toEqual([3, 4])
  })
})

describe('monitorFromArgv', () => {
  it.each([
    [['elecdex.exe', '--monitor=2'], 2],
    [['elecdex.exe', '--windowed', '--monitor=1', '--no-intro'], 1],
    [['elecdex.exe'], null],
    // Only `=`: a value after a space could be a path given to another switch.
    [['elecdex.exe', '--monitor', '2'], null],
    [['elecdex.exe', '--monitor=0'], null],
    [['elecdex.exe', '--monitor=-1'], null],
    [['elecdex.exe', '--monitor=1.5'], null],
    [['elecdex.exe', '--monitor=two'], null],
    [['elecdex.exe', '--monitor='], null],
    [['elecdex.exe', '--monitor=02'], null],
    // Chromium reads --display as the X server on Linux: it is never ours.
    [['elecdex.exe', '--display=2'], null],
  ])('reads %j as %j', (argv, want) => {
    expect(monitorFromArgv(argv)).toBe(want)
  })

  it('takes the last one given', () => {
    expect(monitorFromArgv(['x', '--monitor=1', '--monitor=2'])).toBe(2)
  })
})

describe('chooseDisplay', () => {
  it('opens on the primary display when nothing is asked, as before', () => {
    expect(chooseDisplay(listed, primary, { cli: null, setting: null })).toBe(primary)
  })

  it('opens on the display settings.json names, counted from the left', () => {
    expect(chooseDisplay(listed, primary, { cli: null, setting: 1 })).toBe(laptop)
    expect(chooseDisplay(listed, primary, { cli: null, setting: 2 })).toBe(primary)
  })

  it('lets --monitor win over the setting, for that launch', () => {
    expect(chooseDisplay(listed, primary, { cli: 2, setting: 1 })).toBe(primary)
  })

  it('falls back to the setting when --monitor names a display there is not', () => {
    expect(chooseDisplay(listed, primary, { cli: 5, setting: 1 })).toBe(laptop)
  })

  // The laptop shut and docked: the setting stays as written, and works again once it is back.
  it('opens on the primary display when the one asked for is not there', () => {
    expect(chooseDisplay([primary], primary, { cli: null, setting: 2 })).toBe(primary)
    expect(chooseDisplay([primary], primary, { cli: 3, setting: 2 })).toBe(primary)
  })
})

describe('displayChoices', () => {
  it('lists the displays from the left, with their names, pixels and which is primary', () => {
    expect(displayChoices(listed, primary.id)).toEqual([
      {
        number: 1,
        label: 'Built-in Display',
        width: 2560,
        height: 1600,
        scale: 1.25,
        primary: false,
      },
      { number: 2, label: 'DELL U2720Q', width: 3840, height: 2160, scale: 1.5, primary: true },
    ])
  })

  it('names a display the system gives no name', () => {
    const unnamed = { ...laptop, label: '' }
    expect(displayChoices([unnamed], unnamed.id)[0]?.label).toBe('display 1')
  })
})

describe('windowPlan', () => {
  it('opens on the primary display exactly as before', () => {
    expect(windowPlan(primary, primary, true, 'win32')).toEqual({
      create: primary.bounds,
      fullscreen: true,
      settle: null,
    })
    expect(windowPlan(primary, primary, false, 'win32')).toEqual({
      create: primary.bounds,
      fullscreen: false,
      settle: null,
    })
  })

  // Windows sizes a window made with another display's bounds at the primary display's scale:
  // made inside the display it is for, it is on that display, and is then sized there.
  it('makes a window for another display inside it, then sizes it there and goes fullscreen', () => {
    const plan = windowPlan(laptop, primary, true, 'win32')
    expect(plan.fullscreen).toBe(false)
    expect(plan.settle).toEqual({ bounds: laptop.bounds, fullscreen: true })
    const { x, y, width, height } = plan.create
    const area = laptop.workArea
    expect(x).toBeGreaterThanOrEqual(area.x)
    expect(y).toBeGreaterThanOrEqual(area.y)
    expect(x + width).toBeLessThanOrEqual(area.x + area.width)
    expect(y + height).toBeLessThanOrEqual(area.y + area.height)
    expect(windowPlan(laptop, primary, false, 'win32').settle).toEqual({
      bounds: laptop.bounds,
      fullscreen: false,
    })
  })

  // macOS takes a window fullscreen into a Space of its own: asked while the window is hidden, it
  // is not known to go well, so the window is made fullscreen where it is made, as before.
  it('makes it fullscreen where it is made on macOS', () => {
    expect(windowPlan(laptop, primary, true, 'darwin')).toEqual({
      create: laptop.bounds,
      fullscreen: true,
      settle: null,
    })
  })
})
