import { describe, expect, it } from 'vitest'
import {
  footOf,
  gameRows,
  homeShown,
  subtitleOf,
} from '../../src/renderer/widgets/steam/steam-view.ts'
import type { SteamGame } from '../../src/shared/steam/types.ts'

/** The STEAM pane's words (docs/steam.md §10). */
const game: SteamGame = {
  id: '440',
  name: 'Hollow Lantern',
  updating: false,
  lastPlayed: 0,
  sizeOnDisk: 3 * 1024 ** 3,
  library: '~/.local/share/Steam',
  variant: 'native',
}

describe('the STEAM pane’s words', () => {
  it('give a card what the tile has no room for, never its name', () => {
    expect(gameRows(game, () => 'x')).toEqual([
      { label: 'size', value: '3.0 GiB' },
      { label: 'played', value: 'never' },
      { label: 'library', value: '~/.local/share/Steam' },
      { label: 'appid', value: '440', muted: true },
    ])
    const rows = gameRows(
      { ...game, lastPlayed: 1700000000, variant: 'flatpak', updating: true },
      (at) => String(at),
    )
    expect(rows.map((r) => r.value)).toEqual([
      '3.0 GiB',
      '1700000000000',
      '~/.local/share/Steam',
      'Flatpak',
      'update queued',
      '440',
    ])
    expect(JSON.stringify(rows)).not.toContain('Hollow Lantern')
  })

  it('say what was found in the subtitle and the footer', () => {
    expect(subtitleOf('scanning', 0)).toBe('scanning…')
    expect(subtitleOf('missing', 0)).toBe('not found')
    expect(subtitleOf('ok', 1)).toBe('1 game')
    expect(subtitleOf('ok', 38)).toBe('38 games')
    expect(footOf(1, 0)).toBe('1 library · 0 hidden')
    expect(footOf(2, 5)).toBe('2 libraries · 5 hidden')
  })

  it('show the Steam folder with home as ~, as a whole part of the path', () => {
    expect(homeShown('/home/ada/.steam/steam', '/home/ada', false)).toBe('~/.steam/steam')
    expect(homeShown('/home/adam/Steam', '/home/ada', false)).toBe('/home/adam/Steam')
    expect(homeShown('/home/ADA/Steam', '/home/ada', false)).toBe('/home/ADA/Steam')
    expect(homeShown('c:\\users\\ada\\Steam', 'C:\\Users\\Ada', true)).toBe('~\\Steam')
    expect(homeShown('D:\\Steam', '', true)).toBe('D:\\Steam')
  })
})
