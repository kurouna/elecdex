import { render, screen } from '@testing-library/svelte'
import { describe, expect, it } from 'vitest'

const { default: AppTile } = await import('../../src/renderer/widgets/common/AppTile.svelte')

/**
 * The tile the launcher and the STEAM pane share (docs/steam.md §7.2). jsdom draws neither the
 * hover nor the blend, so what is held here is the markup the styles hang on; the look itself is
 * held by the screenshots before and after.
 */

const PNG = 'data:image/png;base64,iVBORw0KGgo='

describe('AppTile', () => {
  it('is a button out of the press blink, marked as a tile, its icon masked by default', () => {
    render(AppTile, {
      props: { name: 'Hollow Lantern', icon: PNG, iconTestid: 'icon', 'data-testid': 'tile' },
    })
    const tile = screen.getByTestId('tile')
    expect(tile.tagName).toBe('BUTTON')
    expect(tile.getAttribute('data-press')).toBe('off')
    expect(tile.hasAttribute('data-app-tile')).toBe(true)
    expect(tile.dataset.aspect).toBe('square')
    expect(screen.getByTestId('icon').dataset.shape).toBe('mask')
    expect(screen.getByTestId('icon').classList.contains('flat')).toBe(false)
  })

  it('draws an opaque picture flat, a cover portrait, and blinks and leads by class', () => {
    render(AppTile, {
      props: {
        name: 'Paper Kites',
        icon: PNG,
        shape: 'flat',
        aspect: 'portrait',
        blinking: true,
        first: true,
        iconTestid: 'icon',
        'data-testid': 'tile',
      },
    })
    const tile = screen.getByTestId('tile')
    expect(tile.dataset.aspect).toBe('portrait')
    expect(tile.classList.contains('blinking')).toBe(true)
    expect(tile.classList.contains('first')).toBe(true)
    expect(screen.getByTestId('icon').classList.contains('flat')).toBe(true)
  })

  it('shows a monogram without a picture, and passes title and data through', () => {
    render(AppTile, {
      props: {
        name: 'Orbit Drift',
        icon: null,
        title: 'tip',
        pinned: true,
        'data-testid': 'tile',
        'data-id': '7',
      },
    })
    const tile = screen.getByTestId('tile')
    expect(tile.textContent).toContain('OR')
    expect(tile.title).toBe('tip')
    expect(tile.dataset.id).toBe('7')
    expect(tile.hasAttribute('data-pinned')).toBe(true)
    expect(screen.queryByTestId('icon')).toBeNull()
  })

  it('leaves the name out when told, still named by it', () => {
    render(AppTile, {
      props: { name: 'Hollow Lantern', icon: PNG, nameShown: false, 'data-testid': 'tile' },
    })
    const tile = screen.getByTestId('tile')
    expect(tile.querySelector('.name')).toBeNull()
    expect(tile.getAttribute('aria-label')).toBe('Hollow Lantern')
    expect(screen.getByRole('button', { name: 'Hollow Lantern' })).toBe(tile)
  })
})
