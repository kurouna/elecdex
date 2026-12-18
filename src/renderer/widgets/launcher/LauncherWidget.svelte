<script lang="ts">
import type { LauncherEntry, LaunchResult } from '@shared/launcher'
import { untrack } from 'svelte'
import { composing } from '../../lib/ime.ts'
import { oneAtATime } from '../../lib/one-at-a-time.ts'
import { keepTyped, recallTyped } from '../../lib/pane-memory.ts'
import { onSummoned } from '../../lib/summoned.svelte.ts'
import { tileBlink } from '../../lib/tile-blink.svelte.ts'
import { appearance } from '../../stores/appearance.svelte.ts'
import { paneMeta } from '../../stores/pane-meta.svelte.ts'
import { sfx } from '../../stores/sound.svelte.ts'
import AppGrid from '../common/AppGrid.svelte'
import AppTile from '../common/AppTile.svelte'
import type { WidgetProps } from '../registry.ts'
import { launcherIcons } from './icons.svelte.ts'

/**
 * An application launcher: the platform's own list (Start Menu on Windows,
 * /Applications on macOS, .desktop files on Linux) with the user's own entries
 * from settings.json pinned first - until something has been started from here:
 * main counts successful launches and orders the list by them, most used first.
 *
 * Type to filter; Enter starts the first match. The "Search the launcher"
 * shortcut (Ctrl+Shift+L by default) puts the cursor in the filter from anywhere. Icons are fetched lazily, only
 * for tiles that scroll into view (or half a pane below it), once per page (icons.svelte.ts), and drawn in the theme's accent colour: the
 * icon's own shape is the mask, and its grayscale shading is multiplied over the
 * accent, so each icon stays recognisable while the grid reads as one HUD. The
 * original colours come back on hover, and always in a theme with iconTint off. All of it is static CSS - nothing is
 * recomputed per frame, and a theme switch is a plain repaint.
 */
const { paneId, ondone }: WidgetProps = $props()

let entries = $state.raw<LauncherEntry[]>([])
let loading = $state(true)
/** Main could not give the list: said in its place (the last one shown kept) until it can. */
let listFailed = $state(false)
let filter = $state(untrack(() => recallTyped(paneId, 'filter')))
// Kept through a move, which remounts the pane (lib/pane-memory.ts).
$effect(() => keepTyped(paneId, 'filter', filter))
let status = $state<{ text: string; error: boolean } | null>(null)
let filterInput = $state<HTMLInputElement | null>(null)

// The shortcut (layout/summon.ts): take focus, with the old query selected so
// typing replaces it - also when called up again while already up.
onSummoned(
  () => paneId,
  () => {
    filterInput?.focus()
    filterInput?.select()
  },
)

// Reload when settings change (the user may have added entries by hand), after
// each launch, which changes the order, and when main's background rescan found
// a different list. Until an answer comes, the tiles on screen stay.
let launched = $state(0)
let rescanned = $state(0)
$effect(() => window.elecdex.launcher.onChange(() => rescanned++))
$effect(() => {
  void appearance.settings.launcher
  void launched
  void rescanned
  let stale = false
  window.elecdex.launcher.list().then(
    (list) => {
      if (stale) return
      entries = list
      listFailed = false
      loading = false
    },
    () => {
      if (stale) return
      listFailed = true
      loading = false
    },
  )
  return () => {
    stale = true
  }
})

const visible = $derived.by(() => {
  const q = filter.trim().toLowerCase()
  if (q === '') return entries
  return entries.filter(
    (e) => e.name.toLowerCase().includes(q) || (e.group ?? '').toLowerCase().includes(q),
  )
})

$effect(() => {
  const pinned = entries.filter((e) => e.source === 'user').length
  paneMeta.set(paneId, {
    subtitle: loading
      ? 'scanning…'
      : `${entries.length} apps${pinned ? ` · ${pinned} pinned` : ''}`,
  })
})

/**
 * The launch blink (lib/tile-blink.svelte.ts). The list is re-ordered by use only after it
 * ends: re-ordering at once slid another app under the blink.
 */
const blinker = tileBlink()
/** One timer for the status line: each launch's line is kept its full time, then cleared. */
let statusTimer: ReturnType<typeof setTimeout> | undefined
$effect(() => () => {
  blinker.dispose()
  clearTimeout(statusTimer)
})

const launch = oneAtATime(async (entry: LauncherEntry | undefined): Promise<void> => {
  if (!entry) return
  const blinkDone = blinker.blink(entry.id)
  sfx.play('granted')
  status = { text: `starting ${entry.name}…`, error: false }
  const result = await window.elecdex.launcher
    .launch(entry.id)
    .catch((): LaunchResult => ({ ok: false, error: 'main did not answer' }))
  status = result.ok
    ? { text: `started ${entry.name}`, error: false }
    : { text: `${entry.name}: ${result.error}`, error: true }
  // Done once the blink is seen: a launcher popped up for this goes then - unless
  // it has gone already, when `ondone` could close what was popped up since.
  if (result.ok)
    void blinkDone.then((through) => {
      launched += 1
      if (through) ondone?.()
    })
  else sfx.play('alarm')
  clearTimeout(statusTimer)
  statusTimer = setTimeout(() => {
    status = null
  }, 4000)
})

function onFilterKey(event: KeyboardEvent): void {
  if (composing(event)) return
  if (event.key === 'Enter') {
    event.preventDefault()
    void launch(visible[0])
  } else if (event.key === 'Escape') {
    filter = ''
  }
}

function tooltip(entry: LauncherEntry): string {
  const parts = [entry.name]
  if (entry.group) parts.push(entry.group)
  if (entry.launches > 0) parts.push(`started ${entry.launches}×`)
  return parts.join(' — ')
}
</script>

<div class="launcher" data-testid="launcher">
  <div class="bar">
    <input
      class="filter"
      bind:this={filterInput}
      bind:value={filter}
      onkeydown={onFilterKey}
      placeholder="type to find · enter to launch"
      spellcheck="false"
      data-testid="launcher-filter"
    />
    <button
      type="button"
      class="edit"
      title="Add your own entries under launcher.items in settings.json"
      onclick={() => void window.elecdex.settings.openFile()}
      data-testid="launcher-edit"
    >
      edit list
    </button>
  </div>

  {#if loading}
    <p class="empty">scanning applications…</p>
  {:else if visible.length === 0}
    <p class="empty" data-testid="launcher-empty">
      {entries.length === 0
        ? listFailed
          ? 'the list could not be read: main did not answer'
          : 'no applications found'
        : `nothing matches “${filter}”`}
    </p>
  {:else}
    <AppGrid>
      {#each visible as entry, i (entry.id)}
        <li>
          <AppTile
            name={entry.name}
            icon={launcherIcons.get(entry.id)}
            first={i === 0 && filter !== ''}
            blinking={blinker.blinking === entry.id}
            pinned={entry.source === 'user'}
            title={tooltip(entry)}
            onclick={() => void launch(entry)}
            attach={launcherIcons.tile(entry.id)}
            iconTestid="launcher-icon"
            data-id={entry.id}
            data-testid="launcher-entry"
            data-source={entry.source}
            data-launches={entry.launches}
          />
        </li>
      {/each}
    </AppGrid>
  {/if}

  <p class="status" class:error={status?.error} data-testid="launcher-status">{status?.text ?? ''}</p>
</div>

<style>
.launcher {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  height: 100%;
  min-height: 0;
  padding: var(--space-1) var(--space-1) 0;
}

.bar {
  display: flex;
  gap: var(--space-2);
}

.filter {
  flex: 1;
  min-width: 0;
  padding: 0.15rem var(--space-2);
  border: 1px solid var(--panel-border);
  background: transparent;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: var(--step--1);
  outline: none;
}

.filter:focus {
  border-color: var(--accent);
}

.edit {
  padding: 0 var(--space-2);
  border: 1px solid var(--panel-border);
  background: transparent;
  color: var(--text-muted);
  font-family: var(--font-ui);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide);
  text-transform: uppercase;
  cursor: pointer;
}

.edit:hover {
  color: var(--accent);
  border-color: var(--accent);
}

.empty {
  flex: 1;
  margin: 0;
  color: var(--text-muted);
  font-size: var(--step--1);
}

.status {
  min-height: 1.2em;
  margin: 0;
  font-family: var(--font-ui);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide);
  text-transform: uppercase;
  color: var(--text-muted);
}

.status.error {
  color: var(--danger);
}
</style>
