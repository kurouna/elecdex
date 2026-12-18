import type { LauncherEntry } from '@shared/launcher'
import { fireEvent, render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubIntersectionObserver } from './support/dom.ts'
import { paneProps } from './support/pane-props.ts'
import { settle } from './support/settle.ts'

const { default: LauncherWidget } = await import(
  '../../src/renderer/widgets/launcher/LauncherWidget.svelte'
)
const { forgetLauncherIcons } = await import('../../src/renderer/widgets/launcher/icons.svelte.ts')

/**
 * The launcher pane against a hand-driven main: the tiles on screen stay while a
 * list is being fetched, a background rescan that changed the list is picked up, and
 * an icon once given is drawn at once by every launcher the page mounts after.
 */

const entry = (name: string): LauncherEntry => ({
  id: name.toLowerCase(),
  name,
  group: null,
  source: 'system',
  launches: 0,
})

let changed: () => void = () => {}
let list: ReturnType<typeof vi.fn<() => Promise<LauncherEntry[]>>>
let icon: ReturnType<typeof vi.fn<(id: string) => Promise<string | null>>>
const unsubscribe = vi.fn()

beforeEach(() => {
  stubIntersectionObserver('none')
  forgetLauncherIcons()
  list = vi.fn<() => Promise<LauncherEntry[]>>()
  icon = vi.fn(async (_id: string): Promise<string | null> => null)
  unsubscribe.mockClear()
  vi.stubGlobal('elecdex', {
    launcher: {
      list,
      icon,
      launch: vi.fn(async () => ({ ok: true })),
      onChange: (handler: () => void) => {
        changed = handler
        return unsubscribe
      },
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const names = () => screen.queryAllByTestId('launcher-entry').map((el) => el.textContent?.trim())

describe('LauncherWidget', () => {
  it('launches nothing with the Enter that takes an IME conversion (found in review)', async () => {
    list.mockResolvedValue([entry('メモ帳')])
    render(LauncherWidget, { props: paneProps({ paneId: 'p' }) })
    await settle()
    const filter = screen.getByTestId('launcher-filter')
    await fireEvent.input(filter, { target: { value: 'メモ' } })
    await fireEvent.keyDown(filter, { key: 'Enter', isComposing: true })
    await settle()
    const launch = (window.elecdex as unknown as { launcher: { launch: ReturnType<typeof vi.fn> } })
      .launcher.launch
    expect(launch).not.toHaveBeenCalled()
    await fireEvent.keyDown(filter, { key: 'Enter' })
    await settle()
    expect(launch).toHaveBeenCalledTimes(1)
  })

  it('goes, popped up, only once the last started tile has blinked through (found in review)', async () => {
    vi.useFakeTimers()
    try {
      list.mockResolvedValue([entry('Alpha'), entry('Beta')])
      const ondone = vi.fn()
      render(LauncherWidget, { props: paneProps({ paneId: 'p', ondone }) })
      await settle()
      const [alpha, beta] = screen.getAllByTestId('launcher-entry')
      await fireEvent.click(alpha as HTMLElement)
      await settle()
      vi.advanceTimersByTime(300)
      await fireEvent.click(beta as HTMLElement)
      await settle()
      // Alpha's blink was cut short by Beta's: that is no reason to go yet.
      expect(ondone).not.toHaveBeenCalled()
      vi.advanceTimersByTime(600)
      await settle()
      expect(ondone).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a later launch’s line its full four seconds: an earlier one’s timer once cleared it', async () => {
    vi.useFakeTimers()
    try {
      list.mockResolvedValue([entry('Alpha'), entry('Beta')])
      render(LauncherWidget, { props: paneProps({ paneId: 'p' }) })
      await settle()
      const [alpha, beta] = screen.getAllByTestId('launcher-entry')
      await fireEvent.click(alpha as HTMLElement)
      await settle()
      vi.advanceTimersByTime(3000)
      await fireEvent.click(beta as HTMLElement)
      await settle()
      vi.advanceTimersByTime(1500)
      await settle()
      expect(screen.getByTestId('launcher-status').textContent).toBe('started Beta')
      vi.advanceTimersByTime(2500)
      await settle()
      expect(screen.getByTestId('launcher-status').textContent).toBe('')
    } finally {
      vi.useRealTimers()
    }
  })

  it('says a launch main did not answer, and a list it could not give, instead of waiting for good', async () => {
    list.mockRejectedValueOnce(new Error('main went away'))
    render(LauncherWidget, { props: paneProps({ paneId: 'p' }) })
    await settle()
    expect(screen.getByTestId('launcher-empty').textContent).toContain('the list could not be read')
    list.mockResolvedValue([entry('Alpha')])
    changed()
    await settle()
    const launch = (window.elecdex as unknown as { launcher: { launch: ReturnType<typeof vi.fn> } })
      .launcher.launch
    launch.mockRejectedValueOnce(new Error('main went away'))
    await fireEvent.click(screen.getByTestId('launcher-entry'))
    await settle()
    expect(screen.getByTestId('launcher-status').textContent).toBe('Alpha: main did not answer')
  })

  it('asks again when main reports a changed list, keeping the tiles until the answer', async () => {
    let answer: (entries: LauncherEntry[]) => void = () => {}
    list
      .mockResolvedValueOnce([entry('Code')])
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const view = render(LauncherWidget, { props: paneProps({ paneId: 'p' }) })
    await settle()
    expect(names()).toEqual([expect.stringContaining('Code')])

    changed()
    await settle()
    expect(list).toHaveBeenCalledTimes(2)
    // The rescan has not answered yet: the old tiles stay, nothing says "scanning".
    expect(names()).toEqual([expect.stringContaining('Code')])

    answer([entry('Code'), entry('Microsoft Teams')])
    await settle()
    expect(names()).toEqual([
      expect.stringContaining('Code'),
      expect.stringContaining('Microsoft Teams'),
    ])

    view.unmount()
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('draws the icons it was given at once when mounted again, without asking main', async () => {
    stubIntersectionObserver('visible')
    const PNG = 'data:image/png;base64,iVBORw0KGgo='
    icon.mockImplementation(async (id) => (id === 'code' ? PNG : null))
    list.mockResolvedValue([entry('Code'), entry('Paint')])
    const first = render(LauncherWidget, { props: paneProps({ paneId: 'p' }) })
    await settle()
    expect(screen.getAllByTestId('launcher-icon')).toHaveLength(1)
    expect(icon.mock.calls.map(([id]) => id).sort()).toEqual(['code', 'paint'])
    first.unmount()

    // Popped up again, or moved: the icon is there with the first tiles.
    let answer: (entries: LauncherEntry[]) => void = () => {}
    list.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    render(LauncherWidget, { props: paneProps({ paneId: 'q' }) })
    answer([entry('Code'), entry('Paint')])
    await Promise.resolve()
    await Promise.resolve()
    expect(screen.getAllByTestId('launcher-icon')).toHaveLength(1)
    await settle()
    expect(icon).toHaveBeenCalledTimes(2)
  })
})
