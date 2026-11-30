/**
 * The tab strip's scrolling (TabStrip.svelte): where it must stand for the tab
 * in front to be whole on screen.
 *
 * Tabs share the strip, but never below `--tab-min`: past that the strip
 * scrolls instead of shrinking them to slivers of no label and a × that leaves
 * the tab altogether. A tab brought forward by the keyboard, by the palette or
 * by the one beside it closing can then be beyond an edge, so the strip
 * follows it.
 */

/** A tab's place in the strip's own coordinates, scrolling left out of it. */
export interface TabPlace {
  left: number
  width: number
}

/** What the strip shows now. */
export interface StripPort {
  scrollLeft: number
  clientWidth: number
}

/**
 * Where the strip must be scrolled for `tab` to be whole on screen - its own
 * `scrollLeft` when it already is, so nothing moves while the front tab is in
 * sight. The least scroll that shows it: a tab to the left comes to the left
 * edge, one to the right to the right edge.
 */
export function scrollToShow(tab: TabPlace, port: StripPort): number {
  // The first tab's slanted edge is pushed out of the frame by a negative
  // margin, so its left is negative: there is nothing to scroll to.
  const start = Math.max(0, tab.left)
  const end = Math.max(0, tab.left + tab.width - port.clientWidth)
  if (port.scrollLeft > start) return start
  if (port.scrollLeft < end) return end
  return port.scrollLeft
}
