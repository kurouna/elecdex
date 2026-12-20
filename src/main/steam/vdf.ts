/**
 * Valve's KeyValues text (libraryfolders.vdf, appmanifest_*.acf, toolmanifest.vdf): quoted or
 * bare tokens, `{ }` for a nested block, `//` comments, `\\` `\"` `\n` `\t` escapes in quoted
 * strings, and the odd `[$WIN32]` condition after a value. `#include` and `#base` name other
 * files, which are never read here: they and their argument are skipped. A key repeated in one
 * block keeps its last value. Keys keep their case; `field` looks them up without it.
 *
 * Pure, and it never throws: a broken file (a block left open, a string cut off) is null.
 */
export type VdfValue = string | VdfObject
export interface VdfObject {
  [key: string]: VdfValue
}

/** A token: a string (quoted or bare), or one of the two braces. */
type Token = { kind: 'string'; text: string } | { kind: 'open' } | { kind: 'close' }

const ESCAPES: Readonly<Record<string, string>> = { n: '\n', t: '\t', '\\': '\\', '"': '"' }

function isSpace(c: string): boolean {
  return c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '﻿'
}

/** The quoted string starting after `"` at `start`: its text and where it ends, or null if cut off. */
function quoted(text: string, start: number): { text: string; end: number } | null {
  let out = ''
  for (let i = start; i < text.length; i++) {
    const c = text[i] as string
    if (c === '"') return { text: out, end: i + 1 }
    if (c === '\\' && i + 1 < text.length) {
      const next = text[i + 1] as string
      out += ESCAPES[next] ?? `\\${next}`
      i++
    } else {
      out += c
    }
  }
  return null
}

/** A bare token: up to a space, a brace or a quote. */
function bare(text: string, start: number): { text: string; end: number } {
  let i = start
  while (i < text.length) {
    const c = text[i] as string
    if (isSpace(c) || c === '{' || c === '}' || c === '"') break
    i++
  }
  return { text: text.slice(start, i), end: i }
}

/** Where the comment or condition at `i` ends, or `i` itself if there is none. */
function skipAside(text: string, i: number): number {
  if (text.startsWith('//', i)) {
    const end = text.indexOf('\n', i)
    return end === -1 ? text.length : end + 1
  }
  if (text[i] === '[') {
    const end = text.indexOf(']', i)
    return end === -1 ? text.length : end + 1
  }
  return i
}

/** The token at `i` (or null for space, a comment or a condition) and where it ends; null for a string cut off. */
function tokenAt(text: string, i: number): { token: Token | null; end: number } | null {
  const c = text[i] as string
  const after = skipAside(text, i)
  if (after !== i) return { token: null, end: after }
  if (isSpace(c)) return { token: null, end: i + 1 }
  if (c === '{' || c === '}') return { token: { kind: c === '{' ? 'open' : 'close' }, end: i + 1 }
  const read = c === '"' ? quoted(text, i + 1) : bare(text, i)
  return read === null ? null : { token: { kind: 'string', text: read.text }, end: read.end }
}

function tokenize(text: string): Token[] | null {
  const tokens: Token[] = []
  let i = 0
  while (i < text.length) {
    const next = tokenAt(text, i)
    if (next === null) return null
    if (next.token !== null) tokens.push(next.token)
    i = next.end
  }
  return tokens
}

type Block = { value: VdfObject; end: number } | null

/** One pair from `tokens[i]` into `value`: where the next begins, or null for a broken file. */
function pair(tokens: Token[], i: number, value: VdfObject): number | null {
  const key = tokens[i] as Token & { kind: 'string' }
  const next = tokens[i + 1]
  if (next === undefined || next.kind === 'close') return null
  if (key.text === '#include' || key.text === '#base') return i + 2
  // A key no Steam file has, which set on a plain object would change its prototype: read past.
  const keep = key.text !== '__proto__'
  if (next.kind === 'string') {
    if (keep) value[key.text] = next.text
    return i + 2
  }
  const inner = block(tokens, i + 2, false)
  if (inner === null) return null
  if (keep) value[key.text] = inner.value
  return inner.end
}

/** Reads a block's pairs from `tokens[at]` until its `}` (or the end, for the top level). */
function block(tokens: Token[], at: number, top: boolean): Block {
  const value: VdfObject = {}
  let i = at
  while (i < tokens.length) {
    const key = tokens[i] as Token
    if (key.kind === 'close') return top ? null : { value, end: i + 1 }
    if (key.kind === 'open') return null
    const next = pair(tokens, i, value)
    if (next === null) return null
    i = next
  }
  return top ? { value, end: i } : null
}

export function parseVdf(text: string): VdfObject | null {
  const tokens = tokenize(text)
  if (tokens === null) return null
  return block(tokens, 0, true)?.value ?? null
}

/** A key's value in a block, whatever its case (`LibraryFolders`, `libraryfolders`). */
export function field(object: VdfObject | undefined, key: string): VdfValue | undefined {
  if (object === undefined) return undefined
  // Own keys only: `in` would also answer for toString or __proto__, which no file has.
  if (Object.hasOwn(object, key)) return object[key]
  const lower = key.toLowerCase()
  for (const [name, value] of Object.entries(object)) if (name.toLowerCase() === lower) return value
  return undefined
}

/** A key's value when it is a string. */
export function text(object: VdfObject | undefined, key: string): string | undefined {
  const value = field(object, key)
  return typeof value === 'string' ? value : undefined
}

/** A key's value when it is a block. */
export function child(object: VdfObject | undefined, key: string): VdfObject | undefined {
  const value = field(object, key)
  return typeof value === 'object' ? value : undefined
}
