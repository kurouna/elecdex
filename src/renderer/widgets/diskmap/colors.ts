import type { FileType, ViewNode } from '@shared/diskmap/model'
import { TYPE_HUE } from '@shared/diskmap/types'
import type { ColorMode, SizeMode } from './view.ts'

/**
 * The map's colours (docs/diskmap.md §5.1, §5.4), from the theme's accent and its warn hue:
 * pure, so each mode is tested in a dark, a light and a single-colour theme.
 */
export interface Palette {
  h: number
  s: number
  l: number
  warn: number
  light: boolean
  /** A single-colour theme (green, black): no hues of its own, only the accent's shades. */
  mono: boolean
}

const DAY = 86_400_000
const TWO_YEARS = 730

const hsla = (h: number, s: number, l: number, a: number): string =>
  `hsl(${h} ${s}% ${l}% / ${a.toFixed(3)})`

export function accent(p: Palette, a: number, dl = 0): string {
  return hsla(p.h, p.s, Math.min(100, Math.max(0, p.l + dl)), a)
}

/** A theme is single-coloured when its terminal pulls every colour to the accent. */
export function paletteFrom(read: (name: string) => string, light: boolean): Palette {
  const num = (name: string, fallback: number): number => {
    const v = Number.parseFloat(read(name))
    return Number.isFinite(v) ? v : fallback
  }
  return {
    h: num('--accent-h', 183),
    s: num('--accent-s', 22),
    l: num('--accent-l', 74),
    warn: num('--hue-warn', 45),
    light,
    mono: num('--terminal-ansi-pull', 0.45) >= 0.8,
  }
}

export const sizeOf = (node: ViewNode, size: SizeMode): number =>
  size === 'disk' ? node.disk : node.app

/** A kind of file's colour: its hue, muted to the theme; the accent where it has none. */
export function typeColor(p: Palette, type: FileType | null, alpha = 0.85): string {
  const hue = type === null ? null : TYPE_HUE[type]
  if (p.mono || hue === null) return accent(p, alpha * 0.6)
  return hsla(hue, p.light ? 45 : 35, p.light ? 50 : 58, alpha)
}

export interface FillInput {
  node: ViewNode
  depth: number
  /** A folder drawn open: only a frame, the cells inside say the rest. */
  opened: boolean
  mode: ColorMode
  size: SizeMode
  now: number
}

function typeFill(p: Palette, f: FillInput): string {
  const { node } = f
  if (node.k === 'd' || node.k === 's') return accent(p, f.opened ? 0.03 : 0.08)
  if (p.mono || node.type === null || TYPE_HUE[node.type] === null)
    return accent(p, Math.max(0.08, 0.22 - f.depth * 0.02))
  return typeColor(p, node.type, p.light ? 0.42 : 0.34)
}

function ageFill(p: Palette, f: FillInput): string {
  if (f.opened) return accent(p, 0.03)
  const days = Math.max(0, (f.now - f.node.mtime) / DAY)
  const k = Math.min(1, Math.log10(1 + days) / Math.log10(1 + TWO_YEARS))
  // New is bright, two years old is faint.
  return accent(p, 0.42 - 0.36 * k)
}

/** GROWTH: only what grew is lit, in the warn hue, the more the larger its share. */
function growthFill(p: Palette, f: FillInput): string {
  const grew = f.node.grew ?? 0
  if (grew <= 0 || f.opened) return accent(p, 0.04)
  const share = grew / Math.max(sizeOf(f.node, f.size), 1)
  return hsla(p.warn, 85, p.light ? 50 : 55, Math.min(0.75, 0.15 + share * 1.4))
}

export function fillOf(p: Palette, f: FillInput): string {
  if (f.node.pending) return accent(p, 0.03)
  if (f.mode === 'type') return typeFill(p, f)
  return f.mode === 'age' ? ageFill(p, f) : growthFill(p, f)
}
