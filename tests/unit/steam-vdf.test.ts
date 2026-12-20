import { describe, expect, it } from 'vitest'
import { libraryPaths } from '../../src/main/steam/library.js'
import { child, field, parseVdf, text } from '../../src/main/steam/vdf.js'

/** Valve's KeyValues text as Steam writes it (docs/steam.md §2, §15). */
describe('parseVdf', () => {
  it('reads quoted pairs, nested blocks and the escapes', () => {
    const vdf = parseVdf(
      '"a"\n{\n\t"path"\t\t"D:\\\\Games\\\\Steam"\n\t"q"\t"say \\"hi\\"\\n"\n\t"inner" { "x" "1" }\n}',
    )
    expect(text(child(vdf ?? {}, 'a'), 'path')).toBe('D:\\Games\\Steam')
    expect(text(child(vdf ?? {}, 'a'), 'q')).toBe('say "hi"\n')
    expect(text(child(child(vdf ?? {}, 'a'), 'inner'), 'x')).toBe('1')
  })

  it('skips comments, a BOM, conditions, #include and #base, and takes bare tokens', () => {
    const vdf = parseVdf(
      '\uFEFF// made by hand\n#base "other.vdf"\n#include "more.vdf"\nroot { key value [$WIN32] // note\n "k2" "v2" }',
    )
    expect(vdf).toEqual({ root: { key: 'value', k2: 'v2' } })
  })

  it('keeps the last of a repeated key, and finds keys whatever their case', () => {
    const vdf = parseVdf('"LibraryFolders" { "x" "1" "x" "2" }') ?? {}
    expect(text(child(vdf, 'libraryfolders'), 'X')).toBe('2')
    expect(field(vdf, 'nothing')).toBeUndefined()
  })

  it('finds only the file’s own keys, never what every object inherits', () => {
    // Found in review: `in` also answered for toString and __proto__, which no file had.
    const vdf = parseVdf('"AppState" { "name" "x" }') ?? {}
    expect(field(vdf, 'toString')).toBeUndefined()
    expect(field(vdf, 'constructor')).toBeUndefined()
    expect(child(vdf, '__proto__')).toBeUndefined()
    expect(child(vdf, 'AppState')).toEqual({ name: 'x' })
  })

  it('reads names beyond ASCII', () => {
    expect(parseVdf('"AppState" { "name" "ゲーム · Café" }')).toEqual({
      AppState: { name: 'ゲーム · Café' },
    })
  })

  it('is null for a broken file: a block left open, a stray brace, a string cut off, a key with no value', () => {
    expect(parseVdf('"a" { "b" "c"')).toBeNull()
    expect(parseVdf('"a" "b" }')).toBeNull()
    expect(parseVdf('"a" { "b" "c')).toBeNull()
    expect(parseVdf('"a" { "b" }')).toBeNull()
    expect(parseVdf('"a"')).toBeNull()
    expect(parseVdf('{ "a" "b" }')).toBeNull()
  })

  it('reads an empty file as nothing', () => {
    expect(parseVdf('')).toEqual({})
  })
})

describe('libraryPaths', () => {
  it('reads the new form, with its folders nested, and leaves out keys that are not numbers', () => {
    const vdf =
      parseVdf(
        '"libraryfolders" { "contentstatsid" "9" "0" { "path" "/home/x/.local/share/Steam" "apps" { "10" "5" } } "1" { "path" "/mnt/games/SteamLibrary" } }',
      ) ?? {}
    expect(libraryPaths(vdf)).toEqual({
      paths: ['/home/x/.local/share/Steam', '/mnt/games/SteamLibrary'],
      format: 'new',
    })
  })

  it('reads the old form, where a number names the folder itself', () => {
    const vdf =
      parseVdf(
        '"LibraryFolders" { "TimeNextStatsReport" "123" "ContentStatsID" "-4" "1" "D:\\\\SteamLibrary" }',
      ) ?? {}
    expect(libraryPaths(vdf)).toEqual({ paths: ['D:\\SteamLibrary'], format: 'old' })
  })
})

describe('a key that names the prototype', () => {
  it('is read past, and leaves the block a plain one', () => {
    const vdf = parseVdf('"AppState" { "__proto__" { "name" "x" } "name" "Lantern" }') ?? {}
    const state = child(vdf, 'AppState') ?? {}
    expect(Object.getPrototypeOf(state)).toBe(Object.prototype)
    expect(text(state, 'name')).toBe('Lantern')
    expect(Object.keys(state)).toEqual(['name'])
  })
})
