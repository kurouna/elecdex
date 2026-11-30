import { describe, expect, it } from 'vitest'
import { scrollToShow } from '../../src/renderer/layout/tab-scroll.js'

/**
 * Where the tab strip must stand for the tab in front to be whole on screen
 * (TabStrip.svelte): the tabs stop shrinking at --tab-min, so a group of many
 * has tabs beyond both edges.
 */

/** A strip 500 wide holding ten tabs of 100: four and a bit fit. */
const port = (scrollLeft: number) => ({ scrollLeft, clientWidth: 500 })
const tab = (index: number) => ({ left: index * 100, width: 100 })

describe('scrollToShow', () => {
  it('leaves a tab already whole on screen where it is', () => {
    expect(scrollToShow(tab(0), port(0))).toBe(0)
    expect(scrollToShow(tab(4), port(0))).toBe(0)
    // Whole on screen with the strip scrolled, and not at either edge.
    expect(scrollToShow(tab(5), port(250))).toBe(250)
  })

  it('brings a tab to the left edge when it is off to the left', () => {
    expect(scrollToShow(tab(2), port(300))).toBe(200)
    // Half out counts as out: the least scroll that shows all of it.
    expect(scrollToShow(tab(2), port(250))).toBe(200)
  })

  it('brings a tab to the right edge when it is off to the right', () => {
    expect(scrollToShow(tab(9), port(0))).toBe(500)
    expect(scrollToShow(tab(5), port(0))).toBe(100)
  })

  it('never asks for a scroll of less than nothing', () => {
    // The first tab's slanted edge is pushed out of the frame by a negative
    // margin, so its left is negative: there is nothing to scroll to.
    expect(scrollToShow({ left: -10, width: 110 }, port(40))).toBe(0)
    expect(scrollToShow({ left: -10, width: 110 }, port(0))).toBe(0)
  })

  it('shows the start of a tab wider than the strip', () => {
    expect(scrollToShow({ left: 100, width: 800 }, port(300))).toBe(100)
  })
})
