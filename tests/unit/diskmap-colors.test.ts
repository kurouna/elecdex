import type { ViewNode } from '@shared/diskmap/model'
import { describe, expect, it } from 'vitest'
import {
  fillOf,
  type Palette,
  paletteFrom,
  typeColor,
} from '../../src/renderer/widgets/diskmap/colors'

const DARK: Palette = { h: 183, s: 22, l: 74, warn: 45, light: false, mono: false }
const MONO: Palette = { ...DARK, h: 120, s: 100, l: 45, mono: true }
const NOW = Date.UTC(2026, 11, 13)

const file = (over: Partial<ViewNode> = {}): ViewNode => ({
  k: 'f',
  name: 'a.mp4',
  disk: 100,
  app: 100,
  files: 1,
  dirs: 0,
  mtime: NOW,
  type: 'video',
  grew: null,
  ...over,
})

const fill = (p: Palette, node: ViewNode, mode: 'type' | 'age' | 'growth', opened = false) =>
  fillOf(p, { node, depth: 1, opened, mode, size: 'disk', now: NOW })

describe('the map colours', () => {
  it('TYPE gives a file its kind hue, and a single-colour theme only the accent', () => {
    expect(fill(DARK, file(), 'type')).toMatch(/^hsl\(300 /)
    expect(fill(MONO, file(), 'type')).toMatch(/^hsl\(120 /)
    expect(typeColor(MONO, 'code')).toMatch(/^hsl\(120 /)
  })

  it('AGE is brighter for new than for old', () => {
    const alpha = (s: string) => Number(s.match(/\/ ([\d.]+)\)/)?.[1])
    const fresh = alpha(fill(DARK, file(), 'age'))
    const old = alpha(fill(DARK, file({ mtime: NOW - 900 * 86_400_000 }), 'age'))
    expect(fresh).toBeGreaterThan(old)
  })

  it('GROWTH lights only what grew, in the warn hue, and an open folder is a frame', () => {
    expect(fill(DARK, file({ grew: 50 }), 'growth')).toMatch(/^hsl\(45 /)
    expect(fill(DARK, file({ grew: 0 }), 'growth')).toMatch(/^hsl\(183 /)
    expect(fill(DARK, file({ grew: null }), 'growth')).toMatch(/^hsl\(183 /)
    expect(fill(DARK, file({ k: 'd', grew: 50 }), 'growth', true)).toMatch(/^hsl\(183 /)
  })

  it('a part not scanned yet is dark whatever the mode', () => {
    expect(fill(DARK, file({ pending: true, grew: 50 }), 'growth')).toBe(
      fill(DARK, file({ pending: true }), 'type'),
    )
  })

  it('reads the palette from the theme variables, single-colour by the terminal pull', () => {
    const vars: Record<string, string> = {
      '--accent-h': '120',
      '--accent-s': '100%',
      '--accent-l': '45%',
      '--hue-warn': '40',
      '--terminal-ansi-pull': '0.85',
    }
    expect(paletteFrom((n) => vars[n] ?? '', false)).toEqual({
      h: 120,
      s: 100,
      l: 45,
      warn: 40,
      light: false,
      mono: true,
    })
    expect(paletteFrom(() => '', true).mono).toBe(false)
  })
})
