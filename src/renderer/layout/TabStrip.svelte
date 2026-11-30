<script lang="ts">
import type { PaneNode } from '@shared/schemas/layout'
import { layout } from '../stores/layout.svelte.ts'
import { paneMeta } from '../stores/pane-meta.svelte.ts'
import { resolveWidget } from '../widgets/registry.ts'
import { dragHandle } from './pane-drag.svelte.ts'
import { tabLabels } from './tab-labels.ts'
import { scrollToShow } from './tab-scroll.ts'

/**
 * The strip of tabs along the top of a shell frame, with the + that opens another
 * tab of the first pane's widget.
 *
 * A tab group draws one over its panes, and so does a terminal pane on its own,
 * with its single tab: every shell can grow tabs from the pane itself. The + on a
 * lone pane turns it into a group (layout.addTab), as Ctrl+Shift+T does.
 *
 * Each tab carries its own ×, for closing one tab - shown or not - at a click.
 * Closing or bringing forward the group as a whole is the corner's (PaneCorner),
 * where every other pane has those buttons.
 *
 * The tabs share the strip, but never below --tab-min: past that the strip
 * scrolls sideways (the wheel, or a tab brought forward) instead of squeezing
 * them into slivers with no label and a × on the next tab.
 */
interface Props {
  panes: readonly PaneNode[]
  activeIndex: number
  /** The group's × is aimed at every tab here (TabsHost): they all dim to say so. */
  doomed?: boolean
}

const { panes, activeIndex, doomed = false }: Props = $props()

const titleOf = (widget: string): string => resolveWidget(widget)?.title ?? widget

/** Shell tabs by folder, with parent folders only where two would read the same. */
const places = $derived(tabLabels(panes.map((child) => paneMeta.get(child.id).tabPath)))

let strip = $state<HTMLElement | null>(null)

// The tab in front is kept whole on screen: with the strip scrolled, the one
// brought forward by the keyboard, by the palette or by its neighbour closing
// can be beyond an edge. offsetLeft is read, not a rectangle: the tabs are
// skewed, and their rectangles overlap by half the lean.
$effect(() => {
  const el = strip
  const front = el?.children.item(activeIndex)
  if (!el || !(front instanceof HTMLElement)) return
  // The + rides with the last tab, so coming to the end of the strip brings it
  // into view rather than leaving it a wheel's turn beyond the edge.
  const plus = activeIndex === panes.length - 1 ? el.lastElementChild : null
  const after = plus instanceof HTMLElement ? plus.offsetWidth : 0
  const to = scrollToShow(
    { left: front.offsetLeft, width: front.offsetWidth + after },
    { scrollLeft: el.scrollLeft, clientWidth: el.clientWidth },
  )
  if (to !== el.scrollLeft) el.scrollLeft = to
})

/**
 * The wheel scrolls the strip, which has no scrollbar to spare the height for.
 * A sideways wheel or a trackpad the browser scrolls itself, so only the
 * up-and-down one is turned into a sideways scroll.
 */
function wheel(event: WheelEvent): void {
  const el = strip
  if (!el || event.deltaX !== 0 || el.scrollWidth <= el.clientWidth) return
  el.scrollLeft += event.deltaY
}
</script>

<!--
  eDEX-UI's tab strip: every tab is a parallelogram (skewX) sharing the full
  width, separated by a slanted rule; the active one is filled with the
  accent and its label turns dark. The label is counter-skewed so the text
  stays upright.
-->
<ul bind:this={strip} class="tabs" data-testid="tab-strip" data-drop-strip onwheel={wheel}>
  {#each panes as child, index (child.id)}
    {@const meta = paneMeta.get(child.id)}
    {@const place = places[index] ?? meta.tabName ?? null}
    {@const name = place ?? meta.title ?? titleOf(child.widget)}
    <!-- A tab is a place in the strip, which is what a Ctrl-drag lands in. -->
    <li
      class="tab"
      class:active={index === activeIndex}
      class:closing={child.id === layout.closingId}
      class:doomed
      data-drop-tab={child.id}
    >
      <button data-press="off"
        type="button"
        class="select"
        onclick={() => layout.focus(child.id)}
        {@attach dragHandle(child.id, () => name)}
        title={meta.tooltip}
        data-testid="tab"
        data-pane-id={child.id}
      >
        <span class="upright">
          <span class="name" class:place={place !== null} data-testid="tab-label">{name}</span>
          {#if meta.badge}<span class="badge {meta.badgeKind ?? 'danger'}">{meta.badge}</span>{/if}
          {#if meta.activity && index !== activeIndex}<span
              class="activity"
              aria-label="new output"
              data-testid="tab-activity"></span
            >{/if}
        </span>
      </button>
      <button
        type="button"
        class="close"
        aria-label={`Close ${name}`}
        onclick={() => layout.close(child.id)}
        data-testid="tab-close"
        data-pane-id={child.id}><span class="upright">×</span></button
      >
    </li>
  {/each}
  <li class="tab new-tab">
    <button data-press="off"
      type="button"
      class="select"
      aria-label="New tab"
      onclick={() => {
        // Beside a tab that stays: the first may be the one powering off.
        const first = panes.find((p) => p.id !== layout.closingId)
        if (first) layout.addTab(first.id, first.widget)
      }}
      data-testid="tab-new"><span class="upright">+</span></button
    >
  </li>
</ul>

<style>
.tabs {
  display: flex;
  align-items: stretch;
  list-style: none;
  height: 1.6rem;
  flex: 0 0 auto;
  /* The tabs are measured from here (offsetLeft), and the skewed ends of the
     first and last would poke out of the frame. The strip is only 1.6rem tall:
     a scrollbar, even a thin one, would take a quarter of a tab's height, so
     the wheel and the tab in front do the scrolling. */
  position: relative;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  padding-right: calc(var(--frame-notch) * 0.6);
  border-bottom: var(--rule-width) solid var(--panel-border);
}

.tabs::-webkit-scrollbar {
  display: none;
}

.tab {
  position: relative;
  display: flex;
  /* An equal share of the strip, down to the width where a tab still has a
     label and a × of its own (tokens.css): past that the strip scrolls. */
  flex: 1 1 var(--tab-min);
  min-width: var(--tab-min);
  transform: skewX(var(--tab-skew));
  background: var(--app-bg);
  transition: background var(--dur-fast) var(--ease-out);
}

/* Push the first tab's slanted left edge outside the frame, as in the original. */
.tab:first-child {
  margin-left: -0.6rem;
  padding-left: 0.6rem;
}

.tab + .tab {
  border-left: var(--rule-width) solid var(--panel-border);
}

/* A tab whose pane is powering off goes dark with it. */
.tab.closing .upright {
  opacity: 0;
  transition: opacity var(--dur-base) var(--ease-out);
}

/* Every tab, half dark, while the group's × is aimed at all of them. */
.tab.doomed .upright {
  opacity: 0.35;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.tab.new-tab {
  flex: 0 0 2.4rem;
  min-width: 2.4rem;
}

.tab.active {
  background: var(--accent);
}

.upright {
  display: inline-flex;
  align-items: baseline;
  gap: var(--space-2);
  min-width: 0;
  transform: skewX(calc(-1 * var(--tab-skew)));
}

.select {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-width: 0;
  padding: 0 var(--space-2);
  font-family: var(--font-ui);
  font-size: var(--step-0);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
}

.tab.active .select {
  color: var(--text-inverse);
  font-weight: 700;
}

.select:hover {
  background: var(--accent-faint);
}

.tab.active .select:hover {
  background: transparent;
}

.name {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* A folder name is data, not a label: its own case, as the file system has it. */
.name.place {
  text-transform: none;
  letter-spacing: 0.02em;
}

.badge {
  font-family: var(--font-mono);
  font-size: var(--step--2);
  font-weight: 700;
}

/* Output came behind this tab: a dot in the accent, gone once the tab is shown. */
.activity {
  flex: 0 0 auto;
  width: 0.45rem;
  height: 0.45rem;
  margin-left: var(--space-1);
  border-radius: 50%;
  background: var(--accent-strong);
}

.badge.danger {
  color: var(--danger);
}
.badge.warn {
  color: var(--warn);
}
.badge.ok {
  color: var(--ok);
}

.close {
  flex: 0 0 auto;
  padding: 0 var(--space-2);
  font-size: var(--step-0);
  line-height: 1;
  color: var(--text-muted);
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.tab:hover .close,
.tab.active .close,
.close:focus-visible {
  opacity: 1;
}

.tab.active .close {
  color: var(--text-inverse);
}

.close:hover {
  color: var(--danger);
}
</style>
