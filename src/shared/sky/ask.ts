/**
 * ASK: the words a stargazer types, turned into a search the pane runs itself
 * (docs/sky.md section 10.5).
 *
 * The one job a model is given in this pane is reading the sentence. Every number in the
 * answer - a position, an altitude, an airmass, a time - is worked out by the pane from the
 * bundled catalogue and the ephemeris. The model is never asked where something is: it does
 * not know, and a model that pretends to know breaks the promise the rest of the pane keeps.
 *
 * So this module is the whole of the model's side of ASK, and it is pure: the prompt that
 * goes out, and the reading of what comes back. What comes back is treated as data from
 * somewhere else - keys whitelisted, values held to ranges, anything unknown dropped - and
 * what could not be used is named rather than quietly ignored.
 */

export type TargetKind = 'galaxy' | 'cluster' | 'nebula' | 'planet' | 'star' | 'any'

const KINDS: readonly TargetKind[] = ['galaxy', 'cluster', 'nebula', 'planet', 'star', 'any']

export interface Query {
  kinds: TargetKind[]
  /** The faintest thing worth listing; `ASK_LIMITS.magHigh` is the whole catalogue. */
  maxMag: number
  /** How high it has to get while the sky is dark. */
  minAlt: number
  /** How far from the Moon it has to stay, in degrees. */
  moonSep: number
}

/**
 * A whole ASK: what to search for, the two things the words may ask the pane to do, and what
 * the sentence asked for that none of it can express.
 *
 * `ignored` belongs to the reading of one sentence, not to the search: it is about the words,
 * and a RUN of the fields afterwards must not keep claiming that a condition from an earlier
 * question was left out (section 17.18).
 */
export interface AskPlan {
  query: Query
  /** An object named in the words ("show me M13"), for FIND to look up; '' for none. */
  find: string
  /** Whole days from now to show ("in three days"); 0 leaves the chart where it is. */
  days: number
  /** Conditions that were asked for and are not in the schema: said, never dropped in silence. */
  ignored: string[]
}

export const DEFAULT_QUERY: Query = {
  kinds: ['any'],
  // The whole catalogue. Anything lower is a real filter and is shown in the reading line:
  // a default of 9 quietly left out 25 of the 131 deep-sky objects, most of Virgo among them.
  maxMag: 12,
  minAlt: 30,
  moonSep: 0,
}

/** What the fields and the words are held to, in both directions. */
export const ASK_LIMITS = {
  /** A sentence: anything longer is somebody pasting a document into the box. */
  question: 300,
  /** The JSON the model is asked for is a dozen keys; this is many times that. */
  answer: 2000,
  /** How far in time the words may move the chart. */
  days: 366,
  magLow: -2,
  magHigh: 12,
  altHigh: 89,
}

/**
 * A query's fields as they may arrive: from the pane's own state, from what was kept of the
 * last search, or from a model's reply. Each is read as data (docs/sky.md section 10.5).
 */
export type QueryFields = { [K in keyof Query]?: unknown }

/** Holds a query inside what the pane can actually search for (docs/sky.md section 10.5). */
export function clampQuery(query: QueryFields): Query {
  const asked = Array.isArray(query.kinds) ? (query.kinds as unknown[]) : DEFAULT_QUERY.kinds
  const kinds = asked.filter((kind): kind is TargetKind => KINDS.includes(kind as TargetKind))
  // ANY beside a kind is dropped rather than kept: the search would be for anything while
  // the reading line said GALAXY, which is the one thing ASK must never do - look narrowed
  // and not be. A model that answers ["galaxy","any"] meant galaxy.
  const narrowed = [...new Set(kinds.filter((kind) => kind !== 'any'))]
  return {
    kinds: narrowed.length > 0 ? narrowed : ['any'],
    maxMag: clamp(query.maxMag, DEFAULT_QUERY.maxMag, ASK_LIMITS.magLow, ASK_LIMITS.magHigh),
    minAlt: clamp(query.minAlt, DEFAULT_QUERY.minAlt, 0, ASK_LIMITS.altHigh),
    moonSep: clamp(query.moonSep, DEFAULT_QUERY.moonSep, 0, 180),
  }
}

/**
 * A number from somewhere else, or the default.
 *
 * `Number()` alone is too willing: `null`, `""`, `[]` and `false` all come out as 0, `true` as
 * 1, and a model answering `"maxMag": null` for "no limit" would have left the search at
 * magnitude zero - a list of nothing, with a reading line that says MAG ≤ 0 (section 17.18).
 */
function clamp(value: unknown, fallback: number, low: number, high: number): number {
  const number =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN
  if (!Number.isFinite(number)) return fallback
  return Math.max(low, Math.min(high, number))
}

/** What the sentence asked for that the search cannot express, as it may arrive. */
function clampIgnored(raw: unknown): string[] {
  // Deduplicated: the pane draws one line each, keyed by the words, and a model that says the
  // same thing twice would hand Svelte two rows with one key.
  return [
    ...new Set(
      (Array.isArray(raw) ? (raw as unknown[]) : [])
        .filter((what): what is string => typeof what === 'string' && what.trim() !== '')
        .map((what) => what.trim().slice(0, 60)),
    ),
  ].slice(0, 6)
}

/**
 * The prompt the model is given. It asks for a search, never for an answer: no position, no
 * time, no magnitude of its own - and it is told to say what it could not express, because a
 * condition silently dropped is a night wasted on a list that was never what was asked for.
 */
export const ASK_SYSTEM = `You turn one sentence from a stargazer into a search that a star chart runs by itself.

Answer with one JSON object and nothing else - no prose, no code fence. Its keys:

  kinds    array of "galaxy", "cluster", "nebula", "planet", "star", or "any"
  maxMag   number: the faintest magnitude worth listing (-2 to 12; 12 means "no limit")
  minAlt   number: degrees above the horizon it must reach while the sky is dark (0 to 89)
  moonSep  number: degrees it must stay away from the Moon (0 to 180; 0 means "do not care")
  find     string: an object named in the sentence, to be looked up ("M13", "Vega", "Jupiter");
           "" if none
  days     integer: whole days from today ("in three days" = 3, "tonight" = 0)
  ignored  array of short strings: each condition in the sentence that NONE of the keys above
           can express, in the asker's own words

Every key is a number or a string of the kind above, never null. Leave a key out rather than
answering null for it.

You never answer the question. You never say where anything is, how bright it is tonight, or
when it rises: the chart computes all of that from its own catalogue and ephemeris. If the
sentence asks for something the keys cannot express - apparent size, a direction of the sky, a
particular constellation, the best night of the month, the weather - put it in "ignored" and
leave the other keys at what the sentence does say.

Examples.
"what galaxies are high tonight, away from the Moon" ->
{"kinds":["galaxy"],"maxMag":12,"minAlt":40,"moonSep":60,"find":"","days":0,"ignored":[]}
"show me M13" ->
{"kinds":["any"],"maxMag":12,"minAlt":0,"moonSep":0,"find":"M13","days":0,"ignored":[]}
"where is Jupiter?" ->
{"kinds":["planet"],"maxMag":12,"minAlt":0,"moonSep":0,"find":"Jupiter","days":0,"ignored":[]}
"bright nebulae in three days, bigger than 30 arcminutes" ->
{"kinds":["nebula"],"maxMag":8,"minAlt":30,"moonSep":0,"find":"","days":3,"ignored":["bigger than 30 arcminutes"]}`

/** The one line of context the model is given with the words: never the catalogue, never the chart. */
export function askContext(place: string, when: string): string {
  return `The observer is at ${place}; the chart is showing ${when}.`
}

export type AskReading = { ok: true; plan: AskPlan } | { ok: false; problem: string }

/**
 * What came back, read as data from somewhere else.
 *
 * A model asked for JSON returns JSON inside a code fence, or with a sentence in front of it,
 * often enough that pulling the first object out of the text is the only way this works in
 * practice. Nothing is trusted past that point: `clampQuery` decides what the numbers may be,
 * and a reply that is not an object at all is a failure the composer shows, not a default
 * search run as though the words had been understood.
 */
export function readAskReply(text: string): AskReading {
  const problem = { ok: false, problem: 'the model did not answer with a search' } as const
  // Every balanced object in the text, not only the first: a model that thinks out loud puts
  // braces in its reasoning before the answer, and the first one is not the search.
  for (const json of objectsIn(text)) {
    let raw: unknown
    try {
      raw = JSON.parse(json)
    } catch {
      continue
    }
    const fields = searchIn(raw)
    if (fields === null) continue
    return {
      ok: true,
      plan: {
        query: clampQuery(fields),
        find: typeof fields.find === 'string' ? fields.find.trim().slice(0, 40) : '',
        days: Math.round(clamp(fields.days, 0, -ASK_LIMITS.days, ASK_LIMITS.days)),
        ignored: clampIgnored(fields.ignored),
      },
    }
  }
  return problem
}

const KEYS = ['kinds', 'maxMag', 'minAlt', 'moonSep', 'find', 'days', 'ignored'] as const

/**
 * The search inside a parsed reply, or null.
 *
 * An object has to carry at least one key of the schema to be a search: `{}`, `{"error": …}`
 * and `{"answer": "Jupiter is in Taurus"}` are not searches, and running the default search
 * for them would show six objects as though the sentence had been understood (section 17.18).
 * One wrapper is unwrapped, since `{"search": {…}}` is a shape models fall into.
 */
function searchIn(raw: unknown): Record<string, unknown> | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const fields = raw as Record<string, unknown>
  if (KEYS.some((key) => key in fields)) return fields
  const inner = Object.values(fields).filter(
    (value) => value !== null && typeof value === 'object' && !Array.isArray(value),
  )
  return inner.length === 1 ? searchIn(inner[0]) : null
}

/**
 * Every balanced `{…}` in the text, outermost first, counting braces outside strings: a reply
 * wrapped in a fence, with a sentence in front of it, or with a thought before the answer,
 * still gives up its object. At most a handful are tried.
 */
function* objectsIn(text: string): Generator<string> {
  let from = 0
  for (let tries = 0; tries < 5; tries++) {
    const start = text.indexOf('{', from)
    if (start < 0) return
    const end = closes(text, start)
    yield text.slice(start, end === null ? text.length : end + 1)
    from = start + 1
  }
}

/** Where the object opened at `start` closes, or null when nothing closes it. */
function closes(text: string, start: number): number | null {
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (escaped) escaped = false
    else if (ch === '\\') escaped = inString
    else if (ch === '"') inString = !inString
    else if (inString) continue
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return i
  }
  return null
}

const KIND_WORD: Record<TargetKind, string> = {
  galaxy: 'GALAXY',
  cluster: 'CLUSTER',
  nebula: 'NEBULA',
  planet: 'PLANET',
  star: 'STAR',
  any: 'ANYTHING',
}

/**
 * How the words were read, in the pane's own vocabulary - always the first line of an answer.
 *
 * This is the whole defence against a model that misreads a sentence: the conditions it
 * settled on are shown in the terms the fields use, so a wrong reading is seen at a glance
 * instead of after a night under the sky.
 */
export function askReading(plan: AskPlan, found?: string): string {
  const parts: string[] = [plan.query.kinds.map((kind) => KIND_WORD[kind]).join(' + ')]
  // Shown whenever it filters anything, and only then: the top of the range is the whole
  // catalogue, so a search that left nothing out does not claim a limit it did not apply.
  if (plan.query.maxMag < ASK_LIMITS.magHigh) parts.push(`MAG ≤ ${trim(plan.query.maxMag)}`)
  if (plan.query.minAlt > 0) parts.push(`ALT ≥ ${trim(plan.query.minAlt)}°`)
  if (plan.query.moonSep > 0) parts.push(`MOON ≥ ${trim(plan.query.moonSep)}°`)
  // The name the pane resolved, and only when it resolved one: this line says what the pane
  // did, so a name out of a model's reply never stands in it as though it had been found.
  const name = found ?? plan.find
  if (plan.find !== '' && name !== '') parts.push(`FIND ${name.toUpperCase()}`)
  if (plan.days !== 0) parts.push(`${plan.days > 0 ? '+' : ''}${plan.days} d`)
  return parts.join(' · ')
}

const trim = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(1))
