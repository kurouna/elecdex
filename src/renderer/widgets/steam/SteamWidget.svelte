<script lang="ts">
import { filterGames, readSort, type SteamSort, sortGames } from '@shared/steam/sort'
import type {
  SteamArt,
  SteamBoard,
  SteamGame,
  SteamLaunchResult,
  SteamLook,
} from '@shared/steam/types'
import { untrack } from 'svelte'
import {
  anchorOf,
  type CardAnchor,
  type CardSize,
  HoverRest,
  keyboardFocused,
} from '../../lib/hover-card.ts'
import { composing } from '../../lib/ime.ts'
import { keepTyped, recallTyped } from '../../lib/pane-memory.ts'
import { onSummoned } from '../../lib/summoned.svelte.ts'
import { tileBlink } from '../../lib/tile-blink.svelte.ts'
import { appearance } from '../../stores/appearance.svelte.ts'
import { paneMeta } from '../../stores/pane-meta.svelte.ts'
import { sfx } from '../../stores/sound.svelte.ts'
import { toasts } from '../../stores/toasts.svelte.ts'
import { widgetState } from '../../stores/widget-state.svelte.ts'
import { seen } from '../../stores/window-state.svelte.ts'
import AppGrid from '../common/AppGrid.svelte'
import AppTile from '../common/AppTile.svelte'
import type { WidgetProps } from '../registry.ts'
import { forgetMissing, steamArt } from './art.ts'
import DiagnosticsView from './DiagnosticsView.svelte'
import GameCard from './GameCard.svelte'
import { footOf, subtitleOf } from './steam-view.ts'

/**
 * The installed Steam games, started with a click (docs/steam.md). Main reads Steam's own files
 * on this computer and sends a board while a pane like this is seen - behind a tab or with the
 * window put away it subscribes to nothing, so nothing is read. Ids are appids; the page sends
 * main nothing else, never a path or a URL (§11.1).
 *
 * Laid out as the launcher is, from the same parts (AppGrid, AppTile, tileBlink, lazyArt): type
 * to filter, Enter starts the first match, the "Search the Steam library" shortcut (Ctrl+Shift+J
 * by default) puts the cursor in the filter from anywhere. The pictures are the look settings
 * chooses (icon, cover or logo), drawn in the theme's accent as the launcher's are.
 */
const { paneId, state: paneState, visible: inTab = true, ondone }: WidgetProps = $props()
const visible = $derived(seen(inTab))

let board = $state.raw<SteamBoard | null>(null)
function receive(next: SteamBoard): void {
  forgetMissing(next.rev)
  board = next
}
$effect(() => (visible ? window.elecdex.steam.subscribe(receive) : undefined))

const look = $derived<SteamLook>(appearance.settings.steam.look)
const art = $derived(steamArt(look))
const aspect = $derived(look === 'cover' ? 'portrait' : look === 'logo' ? 'wide' : 'square')
/** A PNG has its own alpha to mask by; a JPEG is opaque, and masked would be a plain block (§7.2). */
const shapeOf = (src: string | null | undefined): 'mask' | 'flat' =>
  src?.startsWith('data:image/png') === true ? 'mask' : 'flat'
/** A logo draws the title itself: the name under it would say it twice (§7.3). */
const titled = (picture: SteamArt | null): boolean => look === 'logo' && picture?.logo === true

const sort = $derived<SteamSort>(readSort(paneState?.sort))
let filter = $state(untrack(() => recallTyped(paneId, 'filter')))
// Kept through a move, which remounts the pane (lib/pane-memory.ts).
$effect(() => keepTyped(paneId, 'filter', filter))
let filterInput = $state<HTMLInputElement | null>(null)

const games = $derived(board === null ? [] : sortGames(board.games, sort))
const shown = $derived(filterGames(games, filter))
const phase = $derived(board?.state ?? 'scanning')

$effect(() => {
  paneMeta.set(paneId, { subtitle: subtitleOf(phase, games.length) })
})

let notFound = $state<{ focus: () => void } | null>(null)

let diagnosticsOpen = $state(false)
// No Steam found shows the diagnostics as the pane: the ⓘ's are closed, not opened again over a
// Steam found later.
$effect(() => {
  if (phase === 'missing') diagnosticsOpen = false
})

// The shortcut (layout/summon.ts): take focus, with the old query selected so typing replaces it.
// With no Steam found there is no filter: LOOK AGAIN takes it, so nothing typed goes elsewhere.
// Called up while still scanning, the filter shown then may go with the first board, so the
// keyboard is placed again until one has come.
// Counted, not a flag: a second press while still scanning places the keyboard again.
let summons = $state(0)
onSummoned(
  () => paneId,
  () => {
    // The keyboard goes to the filter: the diagnostics over it would hide what is typed.
    diagnosticsOpen = false
    summons += 1
  },
)
let placed: { target: { focus: () => void }; summon: number } | null = null
let answered = 0
$effect(() => {
  if (summons === answered) return
  const target = filterInput ?? notFound
  if (target !== null && (placed?.target !== target || placed.summon !== summons)) {
    placed = { target, summon: summons }
    target.focus()
    if (target === filterInput) filterInput.select()
  }
  if (phase !== 'scanning') {
    answered = summons
    placed = null
  }
})

/** Closed, the diagnostics hand the keyboard to the filter: what they took it from is gone with them. */
function closeDiagnostics(): void {
  diagnosticsOpen = false
  filterInput?.focus()
}

/* ---- Starting a game ---- */

let status = $state<{ text: string; error: boolean } | null>(null)
let statusTimer: ReturnType<typeof setTimeout> | undefined
function say(text: string, error: boolean): void {
  // A notice never covers a failure still shown: the next press would make it unread.
  if (!error && status?.error) return
  status = { text, error }
  clearTimeout(statusTimer)
  statusTimer = setTimeout(() => {
    status = null
  }, 4000)
}

const blinker = tileBlink()
$effect(() => () => {
  blinker.dispose()
  clearTimeout(statusTimer)
})

/** Games on their way: main answers a launch only after up to 1.5 s (§11.2). */
const starting = new Set<string>()
/**
 * The game pressed last: the status line says how it went, never an earlier one's success, which
 * may answer after it. A failure is always said: lost, it would be a game that silently did not start.
 */
let lastPressed: string | null = null
/**
 * Failures said in the status line so far. A press notes the count: a failure said after it, its
 * own or an earlier game's, keeps a popup open and is not written over by its success.
 */
let failuresSaid = 0

/**
 * Starts a game. Main answers only after up to 1.5 s, so another game may be pressed meanwhile;
 * the same one again (a double click, Enter twice) is let go, as `oneAtATime` would.
 */
function launch(game: SteamGame | undefined): void {
  if (game === undefined || starting.has(game.id)) return
  starting.add(game.id)
  lastPressed = game.id
  void start(game).finally(() => starting.delete(game.id))
}

/**
 * A popped-up pane goes once the blink is seen, as the launcher's does, without waiting for main
 * to know whether Steam took it (up to 1.5 s, §11.2): unless the failure is known by then, when
 * it stays to say so. A failure known only after the pane went is a toast, which belongs to no
 * pane: nothing here is touched once it is gone. Taken, the launch is "sent to Steam": Steam
 * itself may still be starting, and the game after it.
 */
function failureToast(body: string): void {
  toasts.show({ title: 'steam: launch failed', body, tone: 'danger' })
}

async function start(game: SteamGame): Promise<void> {
  const blinkDone = blinker.blink(game.id)
  sfx.play('granted')
  say(`starting ${game.name}…`, false)
  const said = failuresSaid
  // Only a blink seen through: one cut short by the next press leaves the pane to that one's.
  void blinkDone.then((through) => {
    if (!through || failuresSaid !== said || ondone === undefined) return
    // An earlier game's failure still on the status line goes with the popup as a toast.
    if (status?.error) failureToast(status.text)
    ondone()
  })
  const result = await window.elecdex.steam
    .launch(game.id)
    .catch((): SteamLaunchResult => ({ ok: false, error: 'main did not answer' }))
  if (result.ok) {
    if (!blinker.gone && lastPressed === game.id && failuresSaid === said)
      say(`sent to Steam: ${game.name}`, false)
    return
  }
  sfx.play('alarm')
  // A pane gone, or behind a tab or in a minimised window, has no status line anyone reads.
  if (blinker.gone || !visible) failureToast(`${game.name}: ${result.error}`)
  else {
    failuresSaid += 1
    say(`${game.name}: ${result.error}`, true)
  }
}

function onFilterKey(event: KeyboardEvent): void {
  if (composing(event)) return
  if (event.key === 'Enter') {
    event.preventDefault()
    launch(shown[0])
  } else if (event.key === 'Escape') {
    // Emptied on the way out, never kept: a pane called up by its key goes with one Escape.
    filter = ''
  }
}

function setSort(next: SteamSort): void {
  widgetState.patch(paneId, { sort: next === 'recent' ? undefined : next })
}

/* ---- The card ---- */

let rootEl = $state<HTMLElement | null>(null)
let hover = $state.raw<{ id: string; anchor: CardAnchor; bounds: CardSize } | null>(null)
const resting = new HoverRest<string>(() => (hover = null))
$effect(() => () => resting.leave())

function cardFor(id: string, tile: HTMLElement, x: number | null): void {
  resting.enter(
    id,
    () => {
      if (rootEl === null) return
      const box = rootEl.getBoundingClientRect()
      hover = {
        id,
        anchor: anchorOf(box, tile.getBoundingClientRect(), x),
        bounds: { width: box.width, height: box.height },
      }
    },
    x === null,
  )
}

const hovered = $derived(
  hover === null ? null : (shown.find((game) => game.id === hover?.id) ?? null),
)
</script>

{#snippet update()}UPDATE{/snippet}

<div class="steam" bind:this={rootEl} data-testid="steam" data-state={phase} data-look={look}>
  {#if phase === 'missing'}
    <DiagnosticsView
      over={false}
      rev={board?.rev ?? 0}
      bind:this={notFound}
      onlookagain={() => window.elecdex.steam.lookAgain()}
    />
  {:else}
    <div class="bar">
      <input
        class="filter"
        bind:this={filterInput}
        bind:value={filter}
        onkeydown={onFilterKey}
        placeholder="type to find · enter to play"
        spellcheck="false"
        data-testid="steam-filter"
      />
      <div class="sort" role="group" aria-label="order">
        <button type="button" aria-pressed={sort === 'recent'} onclick={() => setSort('recent')} data-testid="steam-sort-recent">recent</button>
        <button type="button" aria-pressed={sort === 'az'} onclick={() => setSort('az')} data-testid="steam-sort-az">a–z</button>
      </div>
    </div>

    <!-- The list's room: the diagnostics lie over it exactly, whatever the bar and foot measure. -->
    <div class="body">
    {#if phase === 'scanning'}
      <p class="empty">scanning steam library…</p>
    {:else if shown.length === 0}
      <p class="empty" data-testid="steam-empty">
        {games.length === 0 ? 'no games installed' : `nothing matches “${filter}”`}
      </p>
    {:else}
      <AppGrid {aspect}>
        {#each shown as game, i (game.id)}
          {@const picture = art.get(game.id)}
          {@const src = picture?.src ?? null}
          <li>
            <AppTile
              name={game.name}
              icon={src}
              shape={shapeOf(src)}
              {aspect}
              nameShown={!titled(picture)}
              first={i === 0 && filter !== ''}
              blinking={blinker.blinking === game.id}
              onclick={() => launch(game)}
              onpointerenter={(event) => cardFor(game.id, event.currentTarget, event.clientX)}
              onpointerleave={() => resting.leave(game.id)}
              onfocus={(event) => {
                if (keyboardFocused(event.currentTarget)) cardFor(game.id, event.currentTarget, null)
              }}
              onblur={() => resting.leave(game.id)}
              attach={art.tile(game.id)}
              iconTestid="steam-icon"
              data-id={game.id}
              data-testid="steam-game"
              badge={game.updating ? update : undefined}
              data-updating={game.updating || undefined}
            />
          </li>
        {/each}
      </AppGrid>
    {/if}

    {#if diagnosticsOpen}
      <DiagnosticsView over={true} onclose={closeDiagnostics} />
    {/if}
    </div>

    <div class="foot">
      <span class="status" class:error={status?.error} data-testid="steam-status">{status?.text ?? ''}</span>
      {#if board !== null && phase === 'ok'}
        <button
          type="button"
          class="info"
          aria-pressed={diagnosticsOpen}
          onclick={() => (diagnosticsOpen = !diagnosticsOpen)}
          data-testid="steam-info">{footOf(board.libraries, board.hidden)} ⓘ</button
        >
      {/if}
    </div>
  {/if}

  {#if hovered !== null && hover !== null}
    <GameCard game={hovered} anchor={hover.anchor} bounds={hover.bounds} />
  {/if}
</div>

<style>
.steam {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  height: 100%;
  min-height: 0;
  padding: var(--space-1) var(--space-1) 0;
}

.body {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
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

.sort {
  display: flex;
}

.sort button {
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

.sort button + button {
  border-left: none;
}

.sort button[aria-pressed='true'] {
  color: var(--accent);
  border-color: var(--accent);
}

.sort button:hover {
  color: var(--accent);
}

.empty {
  flex: 1;
  margin: 0;
  color: var(--text-muted);
  font-size: var(--step--1);
}

.foot {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  min-height: 1.2em;
  font-family: var(--font-ui);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide);
  text-transform: uppercase;
  color: var(--text-muted);
}

.status {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status.error {
  color: var(--danger);
}

.info {
  flex: none;
  padding: 0;
  border: none;
  background: none;
  color: var(--text-muted);
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  cursor: pointer;
}

.info:hover,
.info[aria-pressed='true'] {
  color: var(--accent);
}
</style>
