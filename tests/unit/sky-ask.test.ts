import { describe, expect, it } from 'vitest'
import {
  ASK_LIMITS,
  ASK_SYSTEM,
  askContext,
  askReading,
  clampQuery,
  DEFAULT_QUERY,
  readAskReply,
} from '../../src/shared/sky/ask.js'

/**
 * ASK's model side (docs/sky.md section 10.5). The whole of what a model is allowed to do in
 * the SKY pane is read a sentence into one of these searches, so these tests are about the
 * two promises that makes: a reply is read as data from somewhere else, and whatever the
 * search ended up being is said back in the pane's own words.
 */

describe('a reply read as data', () => {
  it('takes the object out of a fenced answer', () => {
    const read = readAskReply(
      'Sure! Here is the search:\n```json\n{"kinds":["galaxy"],"minAlt":40,"moonSep":60,"maxMag":9,"find":"","days":0,"ignored":[]}\n```\nHope that helps.',
    )
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.plan.query.kinds).toEqual(['galaxy'])
    expect(read.plan.query.minAlt).toBe(40)
    expect(read.plan.query.moonSep).toBe(60)
  })

  it('takes one with nested objects and braces inside strings', () => {
    const read = readAskReply('{"kinds":["nebula"],"ignored":["{not} a key"],"extra":{"a":1}}')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.plan.query.kinds).toEqual(['nebula'])
    expect(read.plan.ignored).toEqual(['{not} a key'])
  })

  it('holds every number to a range, however the model answered', () => {
    const read = readAskReply(
      '{"kinds":["galaxy"],"maxMag":99,"minAlt":-40,"moonSep":1000,"days":5000}',
    )
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.plan.query.maxMag).toBe(ASK_LIMITS.magHigh)
    expect(read.plan.query.minAlt).toBe(0)
    expect(read.plan.query.moonSep).toBe(180)
    expect(read.plan.days).toBe(ASK_LIMITS.days)
  })

  it('drops keys it does not know and kinds it cannot search for', () => {
    const read = readAskReply(
      '{"kinds":["galaxy","comet","any"],"constellation":"Orion","minAlt":"forty"}',
    )
    expect(read.ok).toBe(true)
    if (!read.ok) return
    // 'comet' is not a kind; ANY beside GALAXY would be a field that did nothing.
    expect(read.plan.query.kinds).toEqual(['galaxy'])
    // A number that is not one leaves the default standing, rather than searching from zero.
    expect(read.plan.query.minAlt).toBe(DEFAULT_QUERY.minAlt)
    expect('constellation' in read.plan.query).toBe(false)
  })

  it('keeps what the sentence asked for and could not be used', () => {
    const read = readAskReply(
      '{"kinds":["nebula"],"ignored":["bigger than 30 arcminutes","in the northern sky",""]}',
    )
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.plan.ignored).toEqual(['bigger than 30 arcminutes', 'in the northern sky'])
  })

  it('says a condition once, however often the model repeats it', () => {
    // The pane draws one line per condition, keyed by its own words.
    const read = readAskReply('{"ignored":["too low","too low"," too low "]}')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.plan.ignored).toEqual(['too low'])
  })

  it('leaves a key at its default when the model answers null or a non-number', () => {
    // Number(null), Number('') and Number([]) are all 0, and Number(true) is 1: read that
    // way, a model answering "maxMag": null for "no limit" searched to magnitude zero and
    // found nothing, under a reading line that said MAG ≤ 0 (docs/sky.md section 17.18).
    const read = readAskReply('{"kinds":["galaxy"],"maxMag":null,"minAlt":"","moonSep":true}')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.plan.query.maxMag).toBe(DEFAULT_QUERY.maxMag)
    expect(read.plan.query.minAlt).toBe(DEFAULT_QUERY.minAlt)
    expect(read.plan.query.moonSep).toBe(DEFAULT_QUERY.moonSep)
    // A number written as a string is still a number.
    const typed = readAskReply('{"minAlt":"45"}')
    expect(typed.ok && typed.plan.query.minAlt).toBe(45)
  })

  it('refuses an object that carries no part of a search', () => {
    // Running the default search for these showed six objects as though the sentence had
    // been understood (docs/sky.md section 17.18).
    for (const text of ['{}', '{"error":"I cannot help"}', '{"answer":"Jupiter is in Taurus"}']) {
      expect(readAskReply(text).ok, text).toBe(false)
    }
  })

  it('unwraps the one object a model wrapped its search in', () => {
    const read = readAskReply('{"search":{"kinds":["galaxy"],"minAlt":60}}')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.plan.query.kinds).toEqual(['galaxy'])
    expect(read.plan.query.minAlt).toBe(60)
  })

  it('finds the search after a thought with braces in it', () => {
    const read = readAskReply(
      '<think>They want {galaxies}, and high up.</think>\n{"kinds":["galaxy"],"minAlt":50}',
    )
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.plan.query.minAlt).toBe(50)
  })

  it('says so when the answer is not a search at all', () => {
    for (const text of ['I cannot help with that.', '', '[1,2,3]', '{"kinds":']) {
      const read = readAskReply(text)
      expect(read.ok, text).toBe(false)
    }
  })

  it('reads an object named in the words, and whole days', () => {
    const read = readAskReply('{"find":"  M13 ","days":3.4}')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.plan.find).toBe('M13')
    expect(read.plan.days).toBe(3)
  })
})

describe('the fields', () => {
  it('fall back to anything rather than to nothing', () => {
    expect(clampQuery({ kinds: [] }).kinds).toEqual(['any'])
    expect(clampQuery({ kinds: 'galaxy' }).kinds).toEqual(['any'])
    expect(clampQuery({}).kinds).toEqual(['any'])
  })

  it('keep more than one kind, without repeating one', () => {
    expect(clampQuery({ kinds: ['galaxy', 'cluster', 'galaxy'] }).kinds).toEqual([
      'galaxy',
      'cluster',
    ])
  })
})

describe('how the words were read', () => {
  it('is always said, and in the terms the fields use', () => {
    const line = askReading({
      query: { ...DEFAULT_QUERY, kinds: ['galaxy'], minAlt: 40, moonSep: 60 },
      find: '',
      days: 0,
      ignored: [],
    })
    expect(line).toBe('GALAXY · ALT ≥ 40° · MOON ≥ 60°')
  })

  it('leaves out what was not asked for, and shows what was', () => {
    // Even the defaults are shown: the search did hold to them.
    expect(askReading({ query: DEFAULT_QUERY, find: '', days: 0, ignored: [] })).toBe(
      'ANYTHING · ALT ≥ 30°',
    )
    const line = askReading({
      query: { ...DEFAULT_QUERY, kinds: ['nebula', 'cluster'], maxMag: 7.5, minAlt: 0 },
      find: 'm13',
      days: -3,
      ignored: [],
    })
    expect(line).toBe('NEBULA + CLUSTER · MAG ≤ 7.5 · FIND M13 · -3 d')
  })

  it('names what the pane found, not what the model wrote', () => {
    const plan = { query: DEFAULT_QUERY, find: 'M13 is 62° up, trust me', days: 0, ignored: [] }
    // Resolved: the pane's own name for it stands in the line.
    expect(askReading(plan, 'M13')).toContain('FIND M13')
    expect(askReading(plan, 'M13')).not.toContain('TRUST ME')
    // Not resolved: the line does not claim a find at all (the answer says why).
    expect(askReading(plan, '')).toBe('ANYTHING · ALT ≥ 30°')
  })

  it('shows a magnitude only where one filters', () => {
    const base = { find: '', days: 0, ignored: [] }
    expect(askReading({ ...base, query: DEFAULT_QUERY })).not.toContain('MAG')
    expect(askReading({ ...base, query: { ...DEFAULT_QUERY, maxMag: 8 } })).toContain('MAG ≤ 8')
  })
})

describe('what is sent', () => {
  it('asks for a search and refuses to be the answer', () => {
    // The prompt is the one place the promise of section 10.5 is made to the model: it is
    // asked how to read the words, never where anything is.
    expect(ASK_SYSTEM).toContain('You never answer the question')
    expect(ASK_SYSTEM).toContain('"ignored"')
    expect(ASK_SYSTEM).toContain('one JSON object and nothing else')
    // Its examples are read by the same reader the model's reply goes through.
    for (const example of ASK_SYSTEM.split('\n').filter((line) => line.startsWith('{'))) {
      expect(readAskReply(example).ok, example).toBe(true)
    }
  })

  it('carries the place and the moment, and nothing else', () => {
    const line = askContext('Tokyo', '2026-11-30 21:40')
    expect(line).toBe('The observer is at Tokyo; the chart is showing 2026-11-30 21:40.')
  })
})
