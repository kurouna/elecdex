import { starRgb } from './colour.js'

/**
 * The colours and fonts one frame is drawn with, read from the theme's own variables.
 *
 * A canvas cannot use CSS variables, so the tokens are resolved once per theme (the widget
 * re-reads them on `appearance.revision`) rather than once per star. Two rules from
 * docs/sky.md section 5.2 live here:
 *
 *  - on a light theme the chart turns into a printed star map - white paper, black stars -
 *    rather than a black rectangle on a white page;
 *  - on a theme with no colour of its own (PAPER has no saturation, BLACK's accent is nearly
 *    black) the chart does not invent hues for its lines. It tells them apart by lightness
 *    and by their dashes instead, or three coordinate grids become three grey lines.
 */

export interface Palette {
  /** True on a `mode: 'light'` theme: the printed-chart reading. */
  light: boolean
  /** True when the theme has a hue worth using (`--accent-s` above a few percent). */
  coloured: boolean
  hue: number
  /** Behind the horizon circle. */
  surround: string
  /** The night sky itself, before the Sun's light is painted over it. */
  night: string
  text: string
  muted: string
  accent: string
  rule: string
  mono: string
  ui: string
  display: string
  /** Type steps in CSS pixels: labels and the smaller legends. */
  labelPx: number
  legendPx: number
}

const number = (style: CSSStyleDeclaration, token: string, fallback: number): number => {
  const value = Number.parseFloat(style.getPropertyValue(token))
  return Number.isFinite(value) ? value : fallback
}

/**
 * Reads the theme. `el` is any element inside the pane; a probe is attached to it so that
 * `color-mix` and the font tokens resolve in the pane's own cascade.
 */
export function readPalette(el: Element): Palette {
  const style = getComputedStyle(el)
  const probe = document.createElement('span')
  el.append(probe)
  const colour = (token: string, alpha = 1): string => {
    probe.style.color =
      alpha === 1
        ? `var(${token})`
        : `color-mix(in srgb, var(${token}) ${alpha * 100}%, transparent)`
    return getComputedStyle(probe).color
  }
  const font = (token: string): string => style.getPropertyValue(token).trim() || 'monospace'
  // The steps are in rem and the canvas wants pixels: the probe resolves them, and it has to
  // be asked again whenever the window is resized, since the root size moves with it.
  const stepPx = (token: string, fallback: number): number => {
    probe.style.fontSize = `var(${token})`
    const px = Number.parseFloat(getComputedStyle(probe).fontSize)
    return Number.isFinite(px) && px > 0 ? px : fallback
  }
  const rootStyle = getComputedStyle(document.documentElement)
  const palette: Palette = {
    light: document.documentElement.dataset.mode === 'light',
    coloured: number(rootStyle, '--accent-s', 0) > 8,
    hue: number(rootStyle, '--accent-h', 200),
    surround: colour('--app-bg'),
    night: colour('--surface-1'),
    text: colour('--text'),
    muted: colour('--text-muted'),
    accent: colour('--accent'),
    rule: colour('--panel-rule'),
    mono: font('--font-mono'),
    ui: font('--font-ui'),
    display: font('--font-display'),
    // Nothing on the canvas is smaller than the smallest step the type scale defines
    // (panes-layout.md); the steps move with the window, so they are read, not guessed.
    labelPx: stepPx('--step--1', 12),
    legendPx: stepPx('--step--2', 10),
  }
  probe.remove()
  return palette
}

/**
 * The ink for one of the chart's own marks - a grid, the ecliptic, a deep-sky symbol.
 * `turn` is how far the hue is taken from the accent, and is ignored on a theme with no
 * colour, where `lightness` tells the marks apart instead.
 */
export function markInk(
  palette: Palette,
  turn: number,
  sat: number,
  lightness: number,
  alpha: number,
): string {
  if (!palette.coloured) {
    const l = palette.light ? Math.min(72, 20 + lightness * 0.5) : Math.max(42, lightness)
    return `hsl(${palette.hue} 0% ${l}% / ${alpha})`
  }
  return `hsl(${palette.hue + turn} ${sat}% ${lightness}% / ${alpha})`
}

/** A star's ink: its own colour on a dark sky, a dark version of it on a printed one. */
export function starInk(palette: Palette, bv: number, alpha: number): string {
  const [r, g, b] = starRgb(bv)
  if (!palette.light) return `rgba(${r},${g},${b},${alpha})`
  // On paper the colour stays, as a tint of the ink rather than a glow.
  const f = 0.22
  return `rgba(${Math.round(r * f)},${Math.round(g * f * 0.95)},${Math.round(b * f * 0.9)},${alpha})`
}

/**
 * What the sky itself looks like at this hour: the fill behind everything, and how dark the
 * night is (0 in daylight, 1 once astronomical twilight is over), which the Milky Way and
 * the faintest stars fade in with.
 */
export function skyPaint(
  palette: Palette,
  sunAltitude: number,
): { fill: string; night: number; shade: number } {
  const night = Math.max(0, Math.min(1, (-sunAltitude - 6) / 12))
  const day = Math.max(0, Math.min(1, (sunAltitude + 2) / 8))
  // The lightness is rounded to whole percent: the sprites of a light theme carry a ring in
  // the sky's own colour, and without a step here a time lapse would throw the whole sprite
  // cache away on every frame.
  if (palette.light) {
    // The printed chart: paper, which greys a little towards daylight so the badge is not
    // the only sign of it.
    const shade = Math.round(100 - 6 * night)
    return { fill: `hsl(${palette.hue} ${palette.coloured ? 12 : 0}% ${shade}%)`, night, shade }
  }
  const sat = palette.coloured ? 38 - 14 * night : 0
  const shade = Math.round(4 + 30 * day + 6 * (1 - night) * (1 - day))
  return { fill: `hsl(${palette.hue} ${sat}% ${shade}%)`, night, shade }
}
