<script lang="ts">
import { diagnosticsText } from '@shared/steam/diagnostics'
import { untrack } from 'svelte'
import { CopyFlag } from '../../lib/copied.svelte.ts'
import { oneAtATime } from '../../lib/one-at-a-time.ts'

/**
 * What the STEAM pane found and where it looked (docs/steam.md §8), for a user to paste into an
 * issue: the whole pane when no Steam was found, else laid over the list from the footer's ⓘ.
 * Main makes it, home already shown as ~ and the user's name as <user>; this only lays it out.
 * Its pictures are looked for only now, so it is asked for as it opens.
 */
interface Props {
  /** Laid over the list, closed by its CLOSE or Escape; otherwise the pane itself. */
  over: boolean
  onclose?: () => void
  /**
   * As the pane (no Steam found): LOOK AGAIN asks main to look for Steam now, as Steam installed
   * while the pane is open is in no folder watched. Resolves once main has looked.
   */
  onlookagain?: () => Promise<void>
  /**
   * The board's number, as the pane: a new board still finding no Steam (the folder changed in
   * settings, or the pane seen again) is said again, never the first one's places kept.
   */
  rev?: number
}

const { over, onclose, onlookagain, rev = 0 }: Props = $props()

let text = $state<string | null>(null)
let failed = $state(false)
/** Whether the text has every line: over the list (ⓘ) at once, as the pane only once copied. */
let full = $state(false)
let gone = false
$effect(() => () => {
  gone = true
})

/** Asks main; null for a pane no longer shown when it asked: nothing was read for it. */
async function make(withAll: boolean): Promise<string | null> {
  const d = await window.elecdex.steam.diagnostics(withAll)
  if (d === null) return null
  if (withAll) full = true
  return diagnosticsText(d)
}

/**
 * Lays out what main says now: as it opens, and again after LOOK AGAIN or a new board. Only the
 * latest ask is shown: an earlier answer coming later is dropped, and a failure leaves no text
 * behind to COPY.
 */
let asked = 0
function refresh(): void {
  asked += 1
  const ask = asked
  const latest = () => !gone && ask === asked
  make(over || full).then(
    (made) => {
      if (!latest()) return
      text = made ?? 'shown while the pane is seen'
      failed = false
    },
    () => {
      if (!latest()) return
      text = null
      failed = true
    },
  )
}

$effect(() => {
  void rev
  untrack(refresh)
})

let looking = $state(false)
/** Main did not answer the last LOOK AGAIN: said beside it, and it can be pressed again. */
let lookFailed = $state(false)
const lookAgain = oneAtATime(async () => {
  if (onlookagain === undefined) return
  looking = true
  lookFailed = false
  try {
    await onlookagain()
  } catch {
    if (!gone) lookFailed = true
  } finally {
    // Found, the pane shows the list and this is gone; not found, it says what it saw now.
    if (!gone) {
      looking = false
      refresh()
    }
  }
})

let again = $state<HTMLButtonElement | null>(null)

/** The pane's shortcut, with no filter to take the keyboard: LOOK AGAIN takes it. */
export function focus(): void {
  again?.focus()
}

/** COPY: the whole text, the `steam://` line asked now if it was not. */
async function copy(): Promise<void> {
  if (text === null) return
  if (!full) {
    const made = await make(true).catch(() => null)
    if (gone) return
    if (made !== null) text = made
  }
  void copied.copy('diag', text)
}

const copied = new CopyFlag()
$effect(() => () => copied.dispose())

function onkeydown(event: KeyboardEvent): void {
  if (over && event.key === 'Escape') {
    event.preventDefault()
    onclose?.()
  }
}

// Laid over the list, it takes the keyboard so its Escape is heard.
function takeFocus(node: HTMLElement): void {
  if (over) node.focus()
}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section
  class="diag"
  class:over
  tabindex={over ? -1 : undefined}
  aria-label="steam diagnostics"
  data-testid="steam-diagnostics"
  data-owns-escape={over || undefined}
  {onkeydown}
  {@attach takeFocus}
>
  <h3>{over ? 'STEAM · DIAGNOSTICS' : 'STEAM NOT FOUND'}</h3>
  <pre data-testid="steam-diagnostics-text">{failed ? 'the diagnostics could not be made' : (text ?? 'looking…')}</pre>
  <div class="tools">
    <span class:error={lookFailed}
      >{lookFailed ? 'looking again failed: main did not answer' : 'home shown as ~ · other paths as they are'}</span
    >
    <button
      type="button"
      disabled={text === null}
      onclick={() => void copy()}
      data-testid="steam-diagnostics-copy">{copied.key === 'diag' ? 'copied' : 'copy'}</button
    >
    {#if over}
      <button type="button" onclick={() => onclose?.()} data-testid="steam-diagnostics-close">close</button>
    {:else if onlookagain !== undefined}
      <button
        type="button"
        bind:this={again}
        disabled={looking}
        onclick={() => void lookAgain()}
        data-testid="steam-look-again">{looking ? 'looking…' : 'look again'}</button
      >
    {/if}
  </div>
</section>

<style>
.diag {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0.4rem 0.6rem;
  border: 1px solid var(--panel-border);
  outline: none;
}

.diag.over {
  position: absolute;
  inset: 0;
  z-index: 2;
  background: var(--surface-2);
}

h3 {
  margin: 0 0 0.3rem;
  font-family: var(--font-display);
  font-size: var(--step-0);
  font-weight: 500;
  letter-spacing: 0.04em;
}

pre {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--step--1);
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.tools {
  display: flex;
  gap: var(--space-2);
  justify-content: flex-end;
  align-items: center;
  margin-top: 0.4rem;
}

.tools span {
  margin-right: auto;
  color: var(--text-muted);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide);
  text-transform: uppercase;
}

.tools span.error {
  color: var(--danger);
}

button {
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

button:hover:not(:disabled) {
  color: var(--accent);
  border-color: var(--accent);
}

button:disabled {
  cursor: default;
  opacity: 0.5;
}
</style>
