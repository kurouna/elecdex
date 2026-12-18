import type { WidgetProps } from '../../../src/renderer/widgets/registry.ts'

/**
 * A pane's props for a widget mounted alone: the ones a test names, the rest as the workspace
 * gives a pane by default. Typed, never cast: a cast once hid a board of the wrong shape until
 * the typecheck failed (found in review).
 */
export function paneProps(given: Partial<WidgetProps> & { paneId: string }): WidgetProps {
  return { title: '', props: undefined, state: undefined, active: true, ...given }
}
