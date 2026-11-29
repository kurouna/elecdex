/**
 * Keeping a canvas's backing store in step with its CSS size.
 *
 * Every canvas in the HUD needs the same three things - a backing store at the
 * device pixel ratio, a redraw when the pane is resized, and the disconnect on
 * unmount - so they share this rather than each widget growing its own
 * ResizeObserver with a slightly different rounding rule.
 */

export interface CanvasSize {
  width: number
  height: number
  ratio: number
}

/**
 * Keeps a canvas's backing store at its CSS size times the pixel ratio, and
 * reports each new size. Returns the disconnect.
 */
export function observeCanvas(
  el: HTMLCanvasElement,
  onSize: (size: CanvasSize) => void,
): () => void {
  const observer = new ResizeObserver((entries) => {
    const ratio = window.devicePixelRatio || 1
    // From the entry, never by measuring in the callback (panes-layout.md): asking the
    // element for its size here forces the layout the observer has just finished.
    const entry = entries?.at(-1)
    const box = entry?.contentBoxSize?.[0]
    const width = box?.inlineSize ?? entry?.contentRect?.width ?? el.clientWidth
    const height = box?.blockSize ?? entry?.contentRect?.height ?? el.clientHeight
    el.width = Math.max(1, Math.round(width * ratio))
    el.height = Math.max(1, Math.round(height * ratio))
    onSize({ width, height, ratio })
  })
  observer.observe(el)
  return () => observer.disconnect()
}
