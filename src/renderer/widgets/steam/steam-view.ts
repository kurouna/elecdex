import type { SteamGame, SteamVariant } from '@shared/steam/types'
import { formatBytes } from '../../lib/format.ts'
import type { CardRow } from '../../lib/hover-card.ts'

/** The STEAM pane's words, apart from the component so they are tested alone (docs/steam.md §10). */

const VARIANTS: Partial<Record<SteamVariant, string>> = { flatpak: 'Flatpak', snap: 'snap' }

/** What a tile has no room for: its size, when it was played, where it is (§10.1). */
export function gameRows(game: SteamGame, when: (at: number) => string): CardRow[] {
  const rows: CardRow[] = [
    { label: 'size', value: game.sizeOnDisk > 0 ? formatBytes(game.sizeOnDisk) : '—' },
    { label: 'played', value: game.lastPlayed > 0 ? when(game.lastPlayed * 1000) : 'never' },
    { label: 'library', value: game.library },
  ]
  const variant = VARIANTS[game.variant]
  if (variant !== undefined) rows.push({ label: 'steam', value: variant })
  if (game.updating) rows.push({ label: 'state', value: 'update queued' })
  rows.push({ label: 'appid', value: game.id, muted: true })
  return rows
}

/** The pane's subtitle: what it found, or what it is doing. */
export function subtitleOf(state: 'scanning' | 'ok' | 'missing', games: number): string {
  if (state === 'scanning') return 'scanning…'
  if (state === 'missing') return 'not found'
  return `${games} ${games === 1 ? 'game' : 'games'}`
}

/** The footer's count of where it read and what it left out, the diagnostics' button. */
export function footOf(libraries: number, hidden: number): string {
  return `${libraries} ${libraries === 1 ? 'library' : 'libraries'} · ${hidden} hidden`
}

/**
 * The Steam folder as the settings dialog shows it, home as ~ (docs/steam.md §4.4). Only home is
 * replaced: the dialog is the user's own screen, not an issue; the diagnostics replace more.
 */
export function homeShown(root: string, home: string, ignoreCase: boolean): string {
  if (home === '') return root
  const head = root.slice(0, home.length)
  const same = ignoreCase ? head.toLowerCase() === home.toLowerCase() : head === home
  const next = root.charAt(home.length)
  return same && (next === '' || next === '/' || next === '\\')
    ? `~${root.slice(home.length)}`
    : root
}
