import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The カナ key's two letters come from one numbered piece of each Japanese face, named by hand in
 * faces.ts. Fontsource numbers the pieces as it likes (119 in version 5, 1 in version 6), so a
 * renumbering would build without a word and print the key in whatever the system has.
 */
const FACES = join(import.meta.dirname, '../../src/renderer/widgets/elec16/faces.ts')
const require = createRequire(import.meta.url)

const pieces = [
  ...readFileSync(FACES, 'utf8').matchAll(/'(@fontsource\/[\w-]+)\/files\/([\w-]+\.woff2)\?url'/g),
].map((match) => ({ pkg: match[1] ?? '', file: match[2] ?? '' }))

/** Whether the stylesheet's `unicode-range` takes the character in. */
function covers(range: string, char: number): boolean {
  return range.split(',').some((part) => {
    const [from = '', to = from] = part.trim().replace(/^U\+/i, '').split('-')
    return char >= Number.parseInt(from, 16) && char <= Number.parseInt(to, 16)
  })
}

describe('the ELEC-16 kana faces', () => {
  it('are the four that faces.ts names', () => {
    expect(pieces).toHaveLength(4)
  })

  it.each(pieces)('$file holds カ and ナ', ({ pkg, file }) => {
    const weight = /-(\d{3})-normal/.exec(file)?.[1]
    const css = readFileSync(
      join(dirname(require.resolve(`${pkg}/package.json`)), `${weight}.css`),
      'utf8',
    )
    const face = css.split('@font-face').find((block) => block.includes(`/${file}`)) ?? ''
    const range = /unicode-range:([^;]+)/.exec(face)?.[1] ?? ''
    expect(covers(range, 0x30ab)).toBe(true)
    expect(covers(range, 0x30ca)).toBe(true)
  })
})
