import type { AiAskRequest, AiAskResult, AiProvider, AiProviderKind } from '@shared/ai'
import { ASK_LIMITS, ASK_SYSTEM, askContext } from '@shared/sky/ask'
import { describeFailure, type ProviderAdapter } from './adapter.js'
import { type KeyLookup, targetFor } from './target.js'

/**
 * SKY's ASK, in main (docs/sky.md section 10.5): one sentence to a provider, the model's text
 * back, and nothing kept.
 *
 * The chat service exists because a conversation outlives the pane that shows it - the answer
 * is written in main so a moved pane or a reload costs nothing. ASK has none of that: there is
 * no conversation, no second turn, and an answer nobody is waiting for is worth nothing, so
 * this is a single request whose promise the page awaits. What it does share with the chat is
 * every rule about providers and keys (target.ts): a listed provider, a usable address, and no
 * key over plain http beyond the local network.
 *
 * The prompt is here rather than in the page, as the chat's system prompt is: the page sends
 * the words and the two facts the sentence is read against, and never a prompt of its own.
 */

export interface AskDeps {
  providers(): readonly AiProvider[]
  keyFor: KeyLookup
  adapter(kind: AiProviderKind): Promise<ProviderAdapter>
}

/** Long enough for a slow local model to read one sentence, short enough to give up on. */
const TIMEOUT_MS = 45_000

/**
 * The search asked for is a dozen keys. The room above that is for a reasoning model on the
 * OpenAI dialect, where `noThinking` cannot be said and the thinking is spent from this
 * budget (adapter.ts): 400 left such a model no room to answer at all.
 */
const MAX_TOKENS = 1200

export async function askSky(deps: AskDeps, request: AiAskRequest): Promise<AiAskResult> {
  const target = targetFor(deps.providers(), deps.keyFor, request.providerId)
  if (typeof target === 'string') return { ok: false, problem: target }
  if (request.model.trim() === '') return { ok: false, problem: 'no model is chosen' }

  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  let text = ''
  /** Whether it was this that stopped the answer, rather than the clock. */
  let cut = false
  try {
    const adapter = await deps.adapter(target.provider.kind)
    const result = await adapter.stream(
      {
        baseUrl: target.baseUrl,
        key: target.key,
        model: request.model,
        system: ASK_SYSTEM,
        messages: [
          {
            role: 'user',
            text: `${askContext(request.place, request.when)}\n\n${request.question}`,
          },
        ],
        maxTokens: MAX_TOKENS,
        // A search is not something to think about out loud: where the dialect can say so, the
        // answer comes back sooner and cheaper for it.
        noThinking: true,
        signal: abort.signal,
      },
      {
        text: (piece) => {
          // The answer is read as data, so its size is held like any other input: a model
          // that streams a novel instead of an object is cut off here, not in the page.
          const room = ASK_LIMITS.answer - text.length
          if (piece.length <= room) text += piece
          else if (!abort.signal.aborted) {
            // Sliced AND stopped: a provider that hands back the whole body in one delta
            // would otherwise have it quietly truncated here and the page would report
            // "not a search" for an answer that was only cut off (section 17.21).
            text += piece.slice(0, Math.max(0, room))
            cut = true
            abort.abort()
          }
        },
        thinking: () => {},
      },
    )
    // `answer` is what came after the last search, where there was one; nothing here searches.
    const said = (result.answer ?? text).trim()
    if (said === '') {
      return {
        ok: false,
        problem: result.note ?? `${target.provider.name} said nothing`,
      }
    }
    return { ok: true, text: said }
  } catch (error) {
    // Cut off because the answer was already long enough: what came is still a whole object.
    // A run out of time is NOT that - its half-written text would be read as 'not a search'
    // rather than as the provider being slow (docs/sky.md section 17.18).
    if (cut && text.trim() !== '') return { ok: true, text: text.trim() }
    if (abort.signal.aborted) {
      return { ok: false, problem: `${target.provider.name} did not answer in time` }
    }
    return { ok: false, problem: describeFailure(error, target.baseUrl) }
  } finally {
    clearTimeout(timer)
  }
}
