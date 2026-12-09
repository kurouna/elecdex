/**
 * Chart data types, in a plain module so `.ts` files can import them - tsc does
 * not see types exported from a Svelte component's module script.
 */

/** One reading at a moment in time. */
export interface TimedValue {
  /** Epoch milliseconds. */
  at: number
  v: number
}

export interface ChartSeries {
  points: readonly TimedValue[]
  /** 'accent' draws at full strength, 'dim' at half. */
  tone?: 'accent' | 'dim'
  /**
   * Plot the negated values - the download half of eDEX-UI's traffic graph,
   * drawn below the zero axis while upload is drawn above it.
   */
  inverted?: boolean
}

/** The colours a history chart draws with, read from the theme. */
export interface ChartColors {
  accent: string
  strong: string
  dim: string
  faint: string
  muted: string
  danger: string
  font: string
  /** Label size in CSS pixels: the canvas's own font size, which follows the type size setting. */
  fontPx: number
}

export interface ChartBox {
  width: number
  height: number
}

export type HistoryDraw = (
  ctx: CanvasRenderingContext2D,
  box: ChartBox,
  colors: ChartColors,
) => void
