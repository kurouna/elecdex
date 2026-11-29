import type { AiProvider } from '@shared/ai'
import { ASK_LIMITS, ASK_SYSTEM } from '@shared/sky/ask'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  ProviderAdapter,
  StreamRequest,
  StreamResult,
  StreamSink,
} from '../../src/main/ai/adapter.js'
import { ProviderError } from '../../src/main/ai/adapter.js'
import { askSky } from '../../src/main/ai/ask.js'

/**
 * ASK in main (src/main/ai/ask.ts): one request to the provider the user chose, and nothing
 * kept. The chat service is not used for it - there is no conversation - so what has to hold
 * here is that the request is the one the design promises (the prompt is main's, the words
 * and two facts are the page's) and that nothing a provider does leaves the pane waiting.
 */

const PROVIDER: AiProvider = {
  id: 'local',
  name: 'Local',
  kind: 'openai',
  baseUrl: 'http://127.0.0.1:1234/v1',
  model: 'a-model',
}

interface Harness {
  requests: StreamRequest[]
  sinks: StreamSink[]
  /** Set to answer the next request; the default streams one object. */
  answer: (request: StreamRequest, sink: StreamSink) => Promise<StreamResult>
}

function harness(answer?: Harness['answer']) {
  const state: Harness = {
    requests: [],
    sinks: [],
    answer:
      answer ??
      (async (_request, sink) => {
        sink.text('{"kinds":["galaxy"]}')
        return {}
      }),
  }
  const adapter: ProviderAdapter = {
    stream: (request, sink) => {
      state.requests.push(request)
      state.sinks.push(sink)
      return state.answer(request, sink)
    },
    models: async () => [],
  }
  const deps = {
    providers: () => [PROVIDER],
    keyFor: () => null,
    adapter: async () => adapter,
  }
  return { state, deps }
}

const ASK = {
  providerId: 'local',
  model: 'a-model',
  question: 'what galaxies are high tonight?',
  place: 'Tokyo',
  when: '2026-11-30 21:40',
}

afterEach(() => {
  vi.useRealTimers()
})

describe('what is sent', () => {
  it('is the prompt main holds, the words, and the place and the moment', async () => {
    const { state, deps } = harness()
    const result = await askSky(deps, ASK)
    expect(result).toEqual({ ok: true, text: '{"kinds":["galaxy"]}' })
    const request = state.requests[0]
    expect(request?.system).toBe(ASK_SYSTEM)
    expect(request?.model).toBe('a-model')
    expect(request?.messages[0]?.text).toContain('The observer is at Tokyo')
    expect(request?.messages[0]?.text).toContain('what galaxies are high tonight?')
    // A search is not something to think about out loud, and it is a dozen keys long.
    expect(request?.noThinking).toBe(true)
    expect(request?.maxTokens).toBeGreaterThan(0)
    // The catalogue and the chart never leave: one message, and nothing else in it.
    expect(request?.messages).toHaveLength(1)
  })

  it('goes nowhere when the provider is no longer listed, or no model is chosen', async () => {
    const { state, deps } = harness()
    const gone = await askSky(deps, { ...ASK, providerId: 'other' })
    expect(gone.ok).toBe(false)
    const unmodelled = await askSky(deps, { ...ASK, model: '  ' })
    expect(unmodelled).toEqual({ ok: false, problem: 'no model is chosen' })
    expect(state.requests).toHaveLength(0)
  })
})

describe('what comes back', () => {
  it('is gathered from the pieces, trimmed', async () => {
    const { deps } = harness(async (_request, sink) => {
      for (const piece of ['\n{"kinds"', ':["nebula"],', '"minAlt":40}\n']) sink.text(piece)
      return {}
    })
    expect(await askSky(deps, ASK)).toEqual({
      ok: true,
      text: '{"kinds":["nebula"],"minAlt":40}',
    })
  })

  it('is cut off when a model writes on and on, and what came is still used', async () => {
    let aborted = false
    const { deps } = harness(
      (request, sink) =>
        new Promise<StreamResult>((resolve, reject) => {
          request.signal.addEventListener('abort', () => {
            aborted = true
            reject(new Error('aborted'))
          })
          // A whole object first, then a model that will not stop.
          sink.text('{"kinds":["galaxy"]}')
          for (let i = 0; i < 200 && !aborted; i++) sink.text('x'.repeat(100))
          if (!aborted) resolve({})
        }),
    )
    const result = await askSky(deps, ASK)
    expect(aborted).toBe(true)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.text.startsWith('{"kinds":["galaxy"]}')).toBe(true)
    expect(result.text.length).toBeLessThanOrEqual(ASK_LIMITS.answer + 100)
  })

  it('stops a provider that hands back the whole body in one delta', async () => {
    let aborted = false
    const { deps } = harness(
      (request, sink) =>
        new Promise<StreamResult>((_resolve, reject) => {
          request.signal.addEventListener('abort', () => {
            aborted = true
            reject(new Error('aborted'))
          })
          // Not a stream of deltas: one string, longer than the cap. Sliced and left at
          // that, the page would read half an object as 'not a search' (section 17.21).
          sink.text(`{"kinds":["galaxy"],"ignored":["${'x'.repeat(5000)}"]}`)
        }),
    )
    const result = await askSky(deps, ASK)
    expect(aborted).toBe(true)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.text.length).toBeLessThanOrEqual(ASK_LIMITS.answer)
    expect(result.text.startsWith('{"kinds":["galaxy"]')).toBe(true)
  })

  it('says so when the provider answers nothing at all', async () => {
    const { deps } = harness(async () => ({}))
    expect(await askSky(deps, ASK)).toEqual({ ok: false, problem: 'Local said nothing' })
  })

  it("says the provider's own words when it fails", async () => {
    const { deps } = harness(async () => {
      throw new ProviderError('the key was refused')
    })
    const result = await askSky(deps, ASK)
    expect(result).toEqual({ ok: false, problem: 'the key was refused' })
  })

  it('says it ran out of time even when half an answer had come', async () => {
    vi.useFakeTimers()
    const { deps } = harness(
      (request, sink) =>
        new Promise<StreamResult>((_resolve, reject) => {
          request.signal.addEventListener('abort', () => reject(new Error('aborted')))
          sink.text('{"kinds":["gal')
        }),
    )
    const pending = askSky(deps, ASK)
    await vi.advanceTimersByTimeAsync(60_000)
    // Handing the half back would have been read in the page as 'not a search', which is
    // not what happened (docs/sky.md section 17.18).
    expect(await pending).toEqual({ ok: false, problem: 'Local did not answer in time' })
  })

  it('gives up rather than leaving the pane waiting', async () => {
    vi.useFakeTimers()
    const { deps } = harness(
      (request) =>
        new Promise<StreamResult>((_resolve, reject) => {
          request.signal.addEventListener('abort', () => reject(new Error('aborted')))
        }),
    )
    const pending = askSky(deps, ASK)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await pending).toEqual({ ok: false, problem: 'Local did not answer in time' })
  })
})
