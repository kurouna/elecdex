<script lang="ts">
import type { AiModel, AiProvider } from '@shared/ai'
import { type Query, type TargetKind } from '@shared/sky/ask'
import { crtPower } from '../../lib/crt-transitions.ts'
import { composing } from '../../lib/ime.ts'
import ModelField from '../aichat/ModelField.svelte'
import type { AskAnswer, Candidate } from './plan.ts'
import { clockOrDate } from './time.ts'

/**
 * ASK: the foot of the side panel, where a question in words and the same question in fields
 * lead to the same search (docs/sky.md section 10.5).
 *
 * The fields are not a fallback - they are the search, and the words are one way of filling
 * them in. So they are always there, whether or not a provider is configured, and SEND only
 * ever fills them and runs what they say. This component holds no astronomy and no search of
 * its own: it shows what came back and says what was pressed.
 */
interface Props {
  query: Query
  onquery: (next: Query) => void
  words: string
  onwords: (text: string) => void
  /** The fields as they stand, with no model in it. */
  onrun: (el: HTMLElement | null) => void
  /** The words read by the model, then run. */
  onsend: (el: HTMLElement | null) => void
  /** Waiting for the model: nothing is sent twice, and the field is left alone. */
  asking: boolean
  answer: AskAnswer | null
  onpick: (row: Candidate, el: HTMLElement | null) => void
  zone: string
  /** The moment the chart is showing: a peak on another day carries its date. */
  now: Date
  providers: readonly AiProvider[]
  /** The provider in use (the pane's, else the first); null when none is configured. */
  provider: AiProvider | null
  model: string
  onprovider: (id: string) => void
  onmodel: (model: string) => void
}

const {
  query,
  onquery,
  words,
  onwords,
  onrun,
  onsend,
  asking,
  answer,
  onpick,
  zone,
  now,
  providers,
  provider,
  model,
  onprovider,
  onmodel,
}: Props = $props()

const KINDS: readonly { kind: TargetKind; label: string }[] = [
  { kind: 'any', label: 'ANY' },
  { kind: 'galaxy', label: 'GAL' },
  { kind: 'cluster', label: 'CL' },
  { kind: 'nebula', label: 'NEB' },
  { kind: 'planet', label: 'PL' },
  { kind: 'star', label: 'STAR' },
]

/**
 * ANY and the rest are exclusive: pressing a kind narrows to it, pressing the last one
 * chosen goes back to anything. A query with ANY and GALAXY in it searches for anything,
 * which is a field that looks as though it did something and did not.
 */
function toggle(kind: TargetKind): void {
  if (kind === 'any') {
    onquery({ ...query, kinds: ['any'] })
    return
  }
  const had = query.kinds.includes(kind)
  const kinds = (had ? query.kinds.filter((k) => k !== kind) : [...query.kinds, kind]).filter(
    (k) => k !== 'any',
  )
  onquery({ ...query, kinds: kinds.length === 0 ? ['any'] : kinds })
}

/**
 * What a number field now says, or what it said before when it says nothing: an emptied box
 * reads as zero, and MAG ≤ 0 would quietly find nothing. The owner holds the value to the
 * range it can search (`clampQuery`); this only decides what was typed.
 */
const number = (event: Event, had: number): number => {
  const typed = (event.currentTarget as HTMLInputElement).value.trim()
  return typed === '' || !Number.isFinite(Number(typed)) ? had : Number(typed)
}

let models = $state.raw<readonly AiModel[]>([])
let modelsOf: string | null = null
let modelsProblem = $state<string | null>(null)

/** The provider's list, read when the field is opened and not before: it is a request. */
async function loadModels(): Promise<void> {
  if (provider === null || modelsOf === provider.id) return
  const id = provider.id
  modelsOf = id
  let result: Awaited<ReturnType<typeof window.elecdex.ai.models>>
  try {
    result = await window.elecdex.ai.models(id)
  } catch (error) {
    result = { models: [], error: (error as Error).message }
  }
  if (modelsOf !== id) return
  models = result.models
  modelsProblem = result.error
  if (result.error !== null) modelsOf = null
}

$effect(() => {
  // Another provider: its list is read again when the field is next opened.
  void provider?.id
  modelsOf = null
  models = []
  modelsProblem = null
})

/** The clock, with the date when the peak is not tonight (a dark window of weeks). */
const clock = (at: Date): string => clockOrDate(at, zone, now)

/**
 * What leaves this computer when SEND is pressed, said under the composer. The catalogue and
 * the chart never go anywhere; the words, the place's name and the moment do, and only to the
 * provider the user chose (docs/sky.md section 10.5).
 */
const sends = $derived(
  provider === null
    ? 'nothing leaves this computer · the fields search it as it is'
    : `your words, the place and the time go to ${provider.name} · never the catalogue or the chart`,
)
</script>

<section class="ask" data-testid="sky-ask">
  <h3>ASK</h3>

  <!-- Escape clears the question, and only while there is one: otherwise the workspace's
       Escape would put a forward pane back, or close a popped-up SKY (lib/escape-owner.ts). -->
  <div class="line" data-owns-escape={words !== '' ? '' : undefined}>
    <input
      type="text"
      placeholder={provider === null ? 'set a provider in Settings ▸ AI to ask in words' : 'galaxies above 40° tonight, away from the Moon'}
      spellcheck="false"
      value={words}
      disabled={provider === null}
      readonly={asking}
      data-testid="sky-ask-words"
      oninput={(event) => onwords(event.currentTarget.value)}
      onkeydown={(event) => {
        if (composing(event)) return
        if (event.key === 'Enter' && words.trim() !== '' && !asking) onsend(event.currentTarget)
        if (event.key === 'Escape' && words !== '') {
          // Its own Escape while there is something to clear, so the workspace's does not
          // put a forward pane back or close a popped-up SKY instead.
          onwords('')
          event.stopPropagation()
          event.preventDefault()
        }
      }}
    />
    <button
      type="button"
      class="cmd"
      disabled={provider === null || words.trim() === '' || asking}
      data-testid="sky-ask-send"
      onclick={(event) => onsend(event.currentTarget)}>{asking ? 'ASKING' : 'SEND'}</button
    >
  </div>

  {#if provider !== null}
    <div class="who">
      <select
        value={provider.id}
        disabled={asking}
        aria-label="AI provider"
        data-testid="sky-ask-provider"
        onchange={(event) => onprovider(event.currentTarget.value)}
      >
        {#each providers as p (p.id)}
          <option value={p.id}>{p.name}</option>
        {/each}
      </select>
      <ModelField
        value={model}
        {models}
        disabled={asking}
        title={modelsProblem ?? 'the model to ask; the list is read from the provider when you open it'}
        wanting={model.trim() === ''}
        onopen={() => void loadModels()}
        onchoose={onmodel}
        up
        testid="sky-ask-model"
      />
    </div>
  {/if}
  <p class="sends" data-testid="sky-ask-sends">{sends}</p>

  <!-- The same search, in fields: this is what ASK runs, and the words only fill it in. -->
  <div class="kinds">
    {#each KINDS as one (one.kind)}
      <button
        type="button"
        class:on={query.kinds.includes(one.kind)}
        disabled={asking}
        data-testid="sky-ask-kind"
        data-kind={one.kind}
        onclick={() => toggle(one.kind)}>{one.label}</button
      >
    {/each}
  </div>

  <div class="fields">
    <label>
      MAG ≤
      <input
        type="number"
        min="-2"
        max="12"
        step="0.5"
        value={query.maxMag}
        disabled={asking}
        data-testid="sky-ask-mag"
        onchange={(event) => onquery({ ...query, maxMag: number(event, query.maxMag) })}
      />
    </label>
    <label>
      ALT ≥
      <input
        type="number"
        min="0"
        max="89"
        step="5"
        value={query.minAlt}
        disabled={asking}
        data-testid="sky-ask-alt"
        onchange={(event) => onquery({ ...query, minAlt: number(event, query.minAlt) })}
      />
    </label>
    <label>
      MOON ≥
      <input
        type="number"
        min="0"
        max="180"
        step="10"
        value={query.moonSep}
        disabled={asking}
        data-testid="sky-ask-moon"
        onchange={(event) => onquery({ ...query, moonSep: number(event, query.moonSep) })}
      />
    </label>
    <button type="button" class="cmd" disabled={asking} data-testid="sky-ask-run" onclick={(event) => onrun(event.currentTarget)}>RUN</button>
  </div>

  {#if answer !== null}
    <div class="out crt-on" data-testid="sky-ask-out" transition:crtPower>
      <!-- Always first: the conditions the search ran with, whoever filled them in. -->
      <p class="reading" data-testid="sky-ask-reading">{answer.reading}</p>
      {#if answer.said !== ''}<p class="said" data-testid="sky-ask-said">{answer.said}</p>{/if}
      {#each answer.ignored as what (what)}
        <!-- Asked for and not used: named, never dropped in silence (section 10.5). -->
        <p class="ignored" data-testid="sky-ask-ignored">not used in the search: {what}</p>
      {/each}
      {#if answer.window !== ''}<p class="window">{answer.window}</p>{/if}
      {#if answer.note !== ''}<p class="note" data-testid="sky-ask-note">{answer.note}</p>{/if}
      {#each answer.rows as row (row.name)}
        <button
          type="button"
          class="row"
          data-testid="sky-ask-row"
          onclick={(event) => onpick(row, event.currentTarget)}
        >
          <b>{row.name}</b>
          <span class="what">{row.what}</span>
          <em>{row.alt.toFixed(0)}° {clock(row.best)}</em>
        </button>
      {/each}
    </div>
  {/if}
</section>

<style>
.ask {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  font-size: var(--step--1);
}

h3 {
  margin: 0 0 0.1rem;
  color: var(--accent);
  font-family: var(--font-display);
  font-size: var(--step--2);
  letter-spacing: 0.1em;
}

.line,
.who,
.fields,
.kinds {
  display: flex;
  gap: 0.2rem;
  min-width: 0;
}

.kinds,
.fields {
  flex-wrap: wrap;
  align-items: center;
}

input[type='text'] {
  flex: 1;
  min-width: 0;
  padding: 0.1rem 0.3rem;
  border: 1px solid var(--panel-rule);
  background: transparent;
  color: var(--text);
  font-family: var(--font-ui);
  font-size: var(--step--1);
}

input[type='text']:focus {
  border-color: var(--accent);
  outline: none;
}

input[type='number'] {
  width: 3.1rem;
  padding: 0 0.15rem;
  border: 1px solid var(--panel-rule);
  background: transparent;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: var(--step--2);
}

select {
  flex: 1 1 6rem;
  min-width: 0;
  height: 1.4rem;
  border: 1px solid var(--panel-rule);
  background: var(--app-bg);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: var(--step--2);
}

.who {
  align-items: center;
}

/* The field's own list is as wide as this column: it has to fit beside the select. */
.who :global(.combo) {
  flex: 1 1 6rem;
  min-width: 0;
}

button {
  border: 1px solid var(--panel-rule);
  background: transparent;
  color: var(--text-muted);
  font-family: var(--font-display);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide);
  padding: 0 0.3rem;
  cursor: pointer;
}

button:hover:not(:disabled) {
  color: var(--accent);
  border-color: var(--accent);
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}

button.on {
  border-color: var(--accent);
  color: var(--accent);
}

.cmd {
  color: var(--accent);
}

/* RUN at the end of the fields it runs, whichever line they wrap onto. */
.fields .cmd {
  margin-left: auto;
}

label {
  display: flex;
  gap: 0.15rem;
  align-items: center;
  color: var(--text-muted);
  font-family: var(--font-display);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide);
}

.sends {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--step--2);
}

.out {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  margin-top: 0.2rem;
}

.out p {
  margin: 0;
}

.reading {
  padding-bottom: 0.15rem;
  border-bottom: 1px solid var(--panel-rule);
  color: var(--accent);
  font-family: var(--font-display);
  font-size: var(--step--1);
  letter-spacing: var(--tracking-wide);
}

.said {
  color: var(--text);
  font-family: var(--font-mono);
  font-size: var(--step--1);
}

/* The answer itself, not a legend: read-sized (panes-layout.md, docs/sky.md 5.7). */
.ignored,
.note {
  color: var(--warn);
  font-size: var(--step--1);
}

.window {
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: var(--step--1);
}

.row {
  display: flex;
  gap: 0.3rem;
  align-items: baseline;
  width: 100%;
  padding: 0.1rem 0.15rem;
  border: 0;
  border-top: 1px solid var(--panel-rule);
  color: var(--text);
  font-family: var(--font-ui);
  font-size: var(--step--1);
  letter-spacing: 0;
  text-align: left;
}

.row:hover {
  background: var(--accent-faint);
}

.row b {
  font-weight: 500;
}

.what {
  color: var(--text-muted);
  font-size: var(--step--1);
}

.row em {
  margin-left: auto;
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: var(--step--1);
  font-style: normal;
  white-space: nowrap;
}
</style>
