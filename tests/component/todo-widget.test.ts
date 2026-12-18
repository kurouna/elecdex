import { defaultSettings } from '@shared/settings'
import type { NewTask, Task, TaskPatch, TasksFile } from '@shared/tasks'
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubMatchMedia, stubResizeObserver } from './support/dom.ts'
import { stubElecdex } from './support/elecdex.ts'
import { paneProps } from './support/pane-props.ts'
import { settle } from './support/settle.ts'

const { default: TodoWidget } = await import('../../src/renderer/widgets/todo/TodoWidget.svelte')
const { layout } = await import('../../src/renderer/stores/layout.svelte.ts')
const { appearance } = await import('../../src/renderer/stores/appearance.svelte.ts')
const { toasts } = await import('../../src/renderer/stores/toasts.svelte.ts')

/**
 * The tasks pane.
 *
 * What it must get right on screen: the line is read back before it is added
 * (so a misread date is caught by the user, not discovered later), the rows are
 * banded by when they are due, and deleting one offers it back.
 */

/** Wednesday, 16 September 2026, 10:00 local. */
const NOW = new Date(2026, 8, 16, 10, 0).getTime()

const task = (over: Partial<Task> = {}): Task => ({
  id: 't1',
  listId: 'tasks',
  title: 'a task',
  allDay: false,
  repeat: 'none',
  done: false,
  order: 0,
  createdAt: NOW - 3_600_000,
  updatedAt: NOW - 3_600_000,
  ...over,
})

let file: TasksFile
/** Main's broadcast, so a test can make it land before the call returns. */
let changed: ((next: TasksFile) => void) | null = null
let add: ReturnType<typeof vi.fn>
let update: ReturnType<typeof vi.fn>
let remove: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  changed = null
  file = { version: 1, lists: [{ id: 'tasks', name: 'tasks' }], tasks: [] }
  add = vi.fn(async (input: NewTask) =>
    task({
      id: `t${Date.now()}`,
      listId: input.listId,
      title: input.title,
      ...(input.due === undefined ? {} : { due: input.due }),
      allDay: input.allDay ?? false,
      repeat: input.repeat ?? 'none',
    }),
  )
  // Answers as main does: the task as it is after the change, not a fixed one.
  update = vi.fn(async (id: string, patch: TaskPatch) => {
    const next = task({ id })
    if (patch.title !== undefined) next.title = patch.title
    if (patch.done !== undefined) next.done = patch.done
    if (patch.allDay !== undefined) next.allDay = patch.allDay
    if (patch.repeat !== undefined) next.repeat = patch.repeat
    if (patch.due === null) delete next.due
    else if (patch.due !== undefined) next.due = patch.due
    return next
  })
  remove = vi.fn(async () => true)
  stubResizeObserver('once')
  // The completion delay asks whether motion is reduced; jsdom has no matchMedia.
  stubMatchMedia()
  stubElecdex({
    tasks: {
      list: vi.fn(async () => structuredClone(file)),
      add,
      update,
      remove,
      clearCompleted: vi.fn(async () => 0),
      addList: vi.fn(async () => null),
      renameList: vi.fn(async () => true),
      removeList: vi.fn(async () => true),
      onChange: (handler: (next: TasksFile) => void) => {
        changed = handler
        return () => {}
      },
      onRemind: () => () => {},
    },
    settings: { patch: vi.fn(async () => defaultSettings()) },
  })
  vi.spyOn(layout, 'setPaneState').mockImplementation(() => {})
  appearance.settings = defaultSettings()
})

afterEach(async () => {
  cleanup()
  toasts.clear()
  await layout.flush()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const input = (): HTMLInputElement => screen.getByTestId('todo-input') as HTMLInputElement

/**
 * Renders the pane on the tasks this test set up.
 *
 * The store is one object for the whole window, so it outlives a single test's
 * component; pushing the file the way main's broadcast does puts it on the tasks
 * this test means, whether or not the store happened to re-read them.
 */
async function mount(state: Record<string, unknown> = {}): Promise<void> {
  render(TodoWidget, { props: paneProps({ paneId: 'p', state }) })
  await settle()
  changed?.(structuredClone(file))
  await settle()
}

describe('TodoWidget', () => {
  it('reads the line back before anything is added', async () => {
    render(TodoWidget, { props: paneProps({ paneId: 'p', state: {} }) })
    await settle()
    await fireEvent.input(input(), { target: { value: '歯医者 明日 9:00' } })
    await settle()

    const decoded = screen.getByTestId('todo-decoded').textContent ?? ''
    expect(decoded).toContain('17 Sep')
    expect(decoded).toContain('歯医者')
    expect(add).not.toHaveBeenCalled()
  })

  it('says nothing about a line it did not understand', async () => {
    render(TodoWidget, { props: paneProps({ paneId: 'p', state: {} }) })
    await settle()
    await fireEvent.input(input(), { target: { value: 'ask mon about the invoice' } })
    await settle()
    expect(screen.queryByTestId('todo-decoded')).toBeNull()
  })

  it('adds nothing with the Enter that ends an IME conversion, nor clears the line with its Escape (found in review)', async () => {
    render(TodoWidget, { props: paneProps({ paneId: 'p', state: {} }) })
    await settle()
    await fireEvent.input(input(), { target: { value: '明日 9:00 歯医者' } })
    await fireEvent.keyDown(input(), { key: 'Enter', isComposing: true })
    await fireEvent.keyDown(input(), { key: 'Escape', isComposing: true })
    await settle()
    expect(add).not.toHaveBeenCalled()
    expect(input().value).toBe('明日 9:00 歯医者')
  })

  it('keeps a reminder minute field emptied or out of range at what is kept, and shows it (found in review)', async () => {
    const patch = vi.mocked(window.elecdex.settings.patch)
    appearance.settings = {
      ...defaultSettings(),
      reminders: { ...defaultSettings().reminders, snoozeMinutes: 15, leadMinutes: 5 },
    }
    render(TodoWidget, { props: paneProps({ paneId: 'p', state: {} }) })
    await settle()
    await fireEvent.click(screen.getByTestId('todo-settings-toggle'))
    await settle()
    const snooze = screen.getByTestId('todo-snooze-minutes') as HTMLInputElement
    const warn = screen.getByTestId('todo-warn-minutes') as HTMLInputElement
    for (const [field, kept] of [
      [snooze, '15'],
      [warn, '5'],
    ] as const) {
      field.value = ''
      await fireEvent.change(field)
      expect(field.value).toBe(kept)
    }
    expect(patch).not.toHaveBeenCalled()
    snooze.value = '0'
    await fireEvent.change(snooze)
    expect(patch).toHaveBeenLastCalledWith({ reminders: { snoozeMinutes: 1 } })
    expect(snooze.value).toBe('1')
    warn.value = '2.6'
    await fireEvent.change(warn)
    expect(patch).toHaveBeenLastCalledWith({ reminders: { leadMinutes: 3 } })
    expect(warn.value).toBe('3')
  })

  it('adds the task with the deadline it showed, and clears the line', async () => {
    render(TodoWidget, { props: paneProps({ paneId: 'p', state: {} }) })
    await settle()
    await fireEvent.input(input(), { target: { value: 'review fri 18:30' } })
    await fireEvent.keyDown(input(), { key: 'Enter' })
    await settle()

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'review', due: new Date(2026, 8, 18, 18, 30).getTime() }),
    )
    expect(input().value).toBe('')
  })

  it('bands the rows by when they are due', async () => {
    file = {
      ...file,
      tasks: [
        task({ id: 'late', title: 'late one', due: NOW - 3_600_000 }),
        task({ id: 'today', title: 'today one', due: NOW + 3_600_000 }),
        task({ id: 'someday', title: 'no date' }),
      ],
    }
    await mount()

    const text = screen.getByTestId('todo-rows').textContent ?? ''
    expect(text.indexOf('overdue')).toBeLessThan(text.indexOf('today one'))
    expect(text).toContain('no due date')
    // An overdue row is marked, so the colour is not the only thing saying so.
    expect(screen.getByTestId('todo-rows').querySelector('.row.late')).toBeTruthy()
  })

  it('offers a deleted task back', async () => {
    file = { ...file, tasks: [task({ title: 'delete me' })] }
    await mount()
    await fireEvent.click(screen.getByTestId('todo-remove'))
    await settle()

    expect(remove).toHaveBeenCalledWith('t1')
    const undo = toasts.items.at(-1)?.actions.find((action) => action.label === 'undo')
    expect(undo).toBeTruthy()
    undo?.run()
    await settle()
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: 'delete me' }))
  })

  it('adds a task once when main has already broadcast it', async () => {
    // Main writes the file and broadcasts it before the call returns, so the
    // window can hear about a task before it is handed the task. Appending what
    // came back put it in the list twice, the keyed rows threw on the duplicate,
    // and with the render broken the pane stopped answering altogether.
    add.mockImplementation(async (input: NewTask) => {
      const made = task({ id: 'echo', title: input.title })
      changed?.({ ...file, tasks: [made] })
      return made
    })
    render(TodoWidget, { props: paneProps({ paneId: 'p', state: {} }) })
    await settle()
    await fireEvent.input(input(), { target: { value: 'buy milk' } })
    await fireEvent.keyDown(input(), { key: 'Enter' })
    await settle()

    expect(screen.getAllByTestId('todo-row')).toHaveLength(1)
  })

  it('shows a completed task rather than letting it look as though it went', async () => {
    file = { ...file, tasks: [task({ title: 'done one', done: true, completedAt: NOW })] }
    await mount()

    // Completed tasks were collapsed behind a heading too small to read as a
    // button, so ticking one off looked like losing it. They show by default.
    expect(screen.getByTestId('todo-row-done')).toBeTruthy()
    expect(screen.getByTestId('todo-toggle-done').getAttribute('aria-expanded')).toBe('true')
  })

  it('shows a task just ticked off among the done, whose heading hides and shows them', async () => {
    const patched = vi.spyOn(layout, 'patchPaneState').mockImplementation(() => {})
    file = { ...file, tasks: [task({ title: 'buy milk' })] }
    await mount()
    await fireEvent.click(screen.getByTestId('todo-complete'))
    // Main's file once it has ticked the task off, which the store reads again.
    const ticked = task({ title: 'buy milk', done: true, completedAt: NOW })
    file = { ...file, tasks: [ticked] }
    vi.advanceTimersByTime(300)
    await settle()
    expect(update).toHaveBeenCalledWith('t1', { done: true })
    expect(screen.getByTestId('todo-row-done').textContent).toContain('buy milk')

    // The heading is a button, and what it chooses is the pane's.
    await fireEvent.click(screen.getByTestId('todo-toggle-done'))
    expect(patched).toHaveBeenLastCalledWith('p', { showCompleted: false })
    cleanup()
    await mount({ showCompleted: false })
    expect(screen.queryByTestId('todo-row-done')).toBeNull()
    await fireEvent.click(screen.getByTestId('todo-toggle-done'))
    expect(patched).toHaveBeenLastCalledWith('p', { showCompleted: true })
  })

  it('leaves the IME its Enter and Escape in the task editor (found in review)', async () => {
    file = { ...file, tasks: [task({ title: 'buy milk' })] }
    await mount()
    await fireEvent.click(screen.getByTestId('todo-title'))
    await settle()
    const field = screen.getByTestId('todo-edit-title')
    await fireEvent.input(field, { target: { value: '牛乳を買う' } })
    await fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
    await fireEvent.keyDown(field, { key: 'Escape', keyCode: 229 })
    await settle()
    expect(update).not.toHaveBeenCalled()
    expect(screen.getByTestId('todo-edit-title')).toBeTruthy()
    await fireEvent.keyDown(screen.getByTestId('todo-edit-title'), { key: 'Enter' })
    await settle()
    expect(update).toHaveBeenCalledWith('t1', { title: '牛乳を買う' })
  })

  it('renames a task where it is read', async () => {
    file = { ...file, tasks: [task({ title: 'buy milk' })] }
    await mount()

    await fireEvent.click(screen.getByTestId('todo-title'))
    await settle()
    const field = screen.getByTestId('todo-edit-title')
    await fireEvent.input(field, { target: { value: 'buy oat milk' } })
    await fireEvent.keyDown(field, { key: 'Enter' })
    await settle()
    expect(update).toHaveBeenCalledWith('t1', { title: 'buy oat milk' })

    // Escape leaves the task as it was.
    await fireEvent.click(screen.getByTestId('todo-title'))
    await settle()
    await fireEvent.input(screen.getByTestId('todo-edit-title'), { target: { value: 'nonsense' } })
    await fireEvent.keyDown(screen.getByTestId('todo-edit-title'), { key: 'Escape' })
    await settle()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('sets and clears a deadline with the same words the quick-add takes', async () => {
    file = { ...file, tasks: [task({ title: 'call back' })] }
    await mount()

    await fireEvent.click(screen.getByTestId('todo-when'))
    await settle()
    const field = screen.getByTestId('todo-edit-due')
    await fireEvent.input(field, { target: { value: '明日 9:00' } })
    await fireEvent.keyDown(field, { key: 'Enter' })
    await settle()
    expect(update).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ due: new Date(2026, 8, 17, 9, 0).getTime(), allDay: false }),
    )

    // An empty line takes the deadline off rather than meaning nothing.
    file = { ...file, tasks: [task({ title: 'call back', due: NOW })] }
    cleanup()
    await mount()
    await fireEvent.click(screen.getByTestId('todo-when'))
    await settle()
    await fireEvent.keyDown(screen.getByTestId('todo-edit-due'), { key: 'Enter' })
    await settle()
    expect(update).toHaveBeenCalledWith('t1', { due: null })
  })

  it('removes a task with Delete from the box tabbing lands on', async () => {
    file = { ...file, tasks: [task()] }
    await mount()
    await fireEvent.keyDown(screen.getByTestId('todo-complete'), { key: 'Delete' })
    await settle()
    expect(remove).toHaveBeenCalledWith('t1')
  })

  it('lets the row play its completion before the task is ticked off', async () => {
    file = { ...file, tasks: [task()] }
    await mount()
    await fireEvent.click(screen.getByTestId('todo-complete'))
    await settle()
    expect(update).not.toHaveBeenCalled()

    vi.advanceTimersByTime(300)
    await settle()
    expect(update).toHaveBeenCalledWith('t1', { done: true })
  })

  it('pulses a late task on the shared beat, and asks for no beat when nothing is late', async () => {
    file.tasks = [task({ id: 'late', title: 'overdue', due: NOW - 3_600_000 })]
    await mount()
    const pane = screen.getByTestId('todo')
    expect(pane.querySelector('.row.late')).not.toBeNull()
    const phases: Array<string | undefined> = []
    for (let step = 0; step < 4; step++) {
      vi.advanceTimersByTime(250)
      flushSync()
      phases.push(pane.dataset.pulse)
    }
    expect(new Set(phases)).toEqual(new Set(['0', '1', '2', '3']))

    // Done with: nothing is late, and the pane stops asking.
    changed?.({ ...file, tasks: [] })
    await settle()
    expect(pane.querySelector('.row.late')).toBeNull()
    expect(pane.dataset.pulse).toBeUndefined()
  })
})

describe('TodoWidget behind another tab', () => {
  it('asks for no beat for a late task while it is not the tab shown', async () => {
    // Found in the sweep: a late row pulsed four times a second behind a tab, all day.
    file.tasks = [task({ id: 'late', title: 'overdue', due: NOW - 3_600_000 })]
    render(TodoWidget, { props: paneProps({ paneId: 'p', state: {}, visible: false }) })
    await settle()
    changed?.(structuredClone(file))
    await settle()
    const pane = screen.getByTestId('todo')
    expect(pane.querySelector('.row.late')).not.toBeNull()
    // Another pane, shown, beats: this one is not drawn again for it.
    const { pulse } = await import('../../src/renderer/lib/pulse.svelte.ts')
    const release = pulse.use()
    const marks: Array<string | undefined> = []
    for (let step = 0; step < 4; step++) {
      vi.advanceTimersByTime(250)
      flushSync()
      marks.push(pane.dataset.pulse)
    }
    release()
    expect(marks).toEqual([undefined, undefined, undefined, undefined])
  })
})

describe('TodoWidget moved', () => {
  it('keeps the task being typed when the pane is moved, which remounts it', async () => {
    // Found in the sweep: what was typed was lost with a move.
    await mount()
    const input = screen.getByTestId('todo-input') as HTMLInputElement
    input.value = 'call the bank'
    input.dispatchEvent(new Event('input'))
    flushSync()
    cleanup()
    await mount()
    expect((screen.getByTestId('todo-input') as HTMLInputElement).value).toBe('call the bank')
    input.value = ''
  })
})
