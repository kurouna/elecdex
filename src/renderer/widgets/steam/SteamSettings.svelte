<script lang="ts">
import { pathsIgnoreCaseOn } from '@shared/steam/paths'
import { readLook, type SteamRootProblem } from '@shared/steam/types'
import { oneAtATime } from '../../lib/one-at-a-time.ts'
import { appearance } from '../../stores/appearance.svelte.ts'
import { homeShown } from './steam-view.ts'

/**
 * The STEAM part of the settings dialog (docs/steam.md §3.4, §4.4), inside the dialog's own
 * section: the folder Steam is looked for in first, and the pictures the tiles show.
 *
 * The folder is chosen in the OS's own dialog, which main opens and checks: the page never sends
 * main a path for it, and cannot patch it. The setting comes back as settings.changed. Clearing
 * it is main's too, so a save main could not make is said here, like a choice it refused.
 */

/** Home, to show the folder with ~, and whether paths ignore case. */
let home = $state({ path: '', ignoreCase: false })
/** What main said of the last choice or clearing, when it took none. */
let problem = $state<SteamRootProblem | null>(null)

const root = $derived(appearance.settings.steam.root)

$effect(() => {
  let gone = false
  window.elecdex.system.info().then(
    (info) => {
      if (!gone) home = { path: info.host.home, ignoreCase: pathsIgnoreCaseOn(info.platform) }
    },
    // Not known: the folder is shown as it is, home not written as ~.
    () => {},
  )
  return () => {
    gone = true
  }
})

/** A double press opens one dialog, not a second over the first. */
const choose = oneAtATime(async () => {
  try {
    const answer = await window.elecdex.steam.pickRoot()
    problem = answer !== null && 'problem' in answer ? answer.problem : null
  } catch {
    problem = 'cannot save it'
  }
})

const clear = oneAtATime(async () => {
  try {
    problem = await window.elecdex.steam.clearRoot()
  } catch {
    problem = 'cannot save it'
  }
})

const PROBLEM_TEXT: Readonly<Record<SteamRootProblem, string>> = {
  'no Steam library here': 'No Steam library there: choose the folder Steam is installed in.',
  'cannot save it': 'settings.json could not be saved: the setting is as it was.',
}
</script>

<h3>steam</h3>
<div class="row">
  <span>steam folder</span>
  <code class="root" data-testid="settings-steam-root">
    {root === '' ? 'found by itself' : homeShown(root, home.path, home.ignoreCase)}
  </code>
  <button type="button" class="link" onclick={choose} data-testid="settings-steam-choose">choose…</button>
  <button
    type="button"
    class="link"
    disabled={root === ''}
    onclick={clear}
    data-testid="settings-steam-clear"
  >
    clear
  </button>
</div>
<p class="note" class:problem={problem !== null} data-testid="settings-steam-note">
  {#if problem !== null}
    {PROBLEM_TEXT[problem]}
  {:else}
    Only if the STEAM pane does not find Steam: it looks here first, then in Steam's usual places.
  {/if}
</p>
<label class="row">
  <span>pictures</span>
  <select
    value={appearance.settings.steam.look}
    onchange={(e) => {
      const look = readLook(e.currentTarget.value)
      if (look !== null) void appearance.patch({ steam: { look } })
    }}
    data-testid="settings-steam-look"
  >
    <option value="icon">icon</option>
    <option value="cover">cover</option>
    <option value="logo">logo</option>
  </select>
</label>

<style>
/* The settings dialog's own look for its rows and controls (its styles are scoped). */
h3 {
  margin: 0 0 var(--space-2);
  padding-bottom: var(--space-1);
  border-bottom: 1px solid var(--panel-rule);
  font-family: var(--font-display);
  font-size: var(--step-0);
  font-weight: 400;
  letter-spacing: var(--tracking-wider);
  text-transform: uppercase;
  color: var(--accent-strong);
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  min-height: 1.9rem;
  font-family: var(--font-ui);
  font-size: var(--step--1);
  letter-spacing: var(--tracking-wide);
  text-transform: uppercase;
  color: var(--text);
}

.row > span:first-child {
  min-width: 11rem;
  color: var(--text-muted);
}

.note {
  margin: 0 0 var(--space-2);
  color: var(--text-muted);
  font-size: var(--step--1);
  line-height: 1.5;
}

.note.problem {
  color: var(--warn);
}

code {
  font-family: var(--font-mono);
  color: var(--text);
}

.root {
  min-width: 0;
  overflow-wrap: anywhere;
  text-transform: none;
}

select {
  background: var(--app-bg);
  color: var(--text);
  border: 1px solid var(--panel-border);
  font: inherit;
  text-transform: none;
  padding: 0 var(--space-1);
}

button.link {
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

button.link:hover:not(:disabled) {
  color: var(--accent);
  border-color: var(--accent);
}

button:disabled {
  opacity: 0.4;
  cursor: default;
}
</style>
