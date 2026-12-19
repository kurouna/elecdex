import type { SteamDiagnostics } from './types.js'

/**
 * The diagnostics as text to read and to paste into an issue (docs/steam.md §8.1). It only lays
 * out what main sent, whose paths main has already made safe to show (home as `~`, the user's
 * name as `<user>`); no game's name is in it.
 */
const pad = (text: string, width: number) =>
  text.length >= width ? `${text} ` : text.padEnd(width)

function runsLines(d: SteamDiagnostics): string[] {
  return d.runs.map(
    (run) =>
      `runs      ${run.program} → ${
        run.path === null
          ? '(not on PATH, nor at its fixed places)'
          : `${run.path}${run.via === 'fixed path' ? ' (fixed path; not on PATH)' : ''}`
      }`,
  )
}

function candidateLines(d: SteamDiagnostics): string[] {
  const lines = ['candidates']
  if (d.setting === null) lines.push('  settings      (none)')
  for (const c of d.candidates) {
    const where = c.real === null ? c.root : `${c.root} → ${c.real}`
    lines.push(`  ${pad(where, 44)} ${pad(c.variant, 8)} ${c.result}`)
  }
  return lines
}

function libraryLines(d: SteamDiagnostics): string[] {
  if (d.libraries.length === 0) return []
  return [
    'libraries',
    ...d.libraries.map(
      (l) =>
        `  ${pad(l.path, 26)} ${pad(l.variant, 8)} ${l.state === 'ok' ? `${l.games} ${l.games === 1 ? 'game' : 'games'}` : l.state}`,
    ),
  ]
}

export function diagnosticsText(d: SteamDiagnostics): string {
  const h = d.hidden
  const lines = [
    `elecdex ${d.version} · ${d.platform} · ${d.install} · steam pane`,
    ...runsLines(d),
    `steam://  → ${d.protocol === undefined ? '(asked when copied)' : (d.protocol ?? '(none)')}`,
    ...candidateLines(d),
    ...libraryLines(d),
    `watching  ${d.watching.length === 0 ? '(nothing)' : d.watching.join(' · ')}`,
    `vdf    libraryfolders: ${d.vdf.format === 'none' ? 'none read' : `${d.vdf.format} format`}${d.vdf.skipped.length === 0 ? '' : ` (not read: ${d.vdf.skipped.join(', ')})`} · manifests: ${d.vdf.manifests} read, ${d.vdf.withLastPlayed} with LastPlayed`,
    `games  ${d.shown} shown · hidden: ${h.tools} tools, ${h.soundtracks} soundtracks, ${h.installing} not fully installed, ${h.broken} broken, ${h.tooBig} too big, ${h.duplicate} duplicate`,
    `art    layout: ${d.art.flat} flat, ${d.art.folders} per-appid folders (${d.art.hashFolders} in hash subfolders) · ${d.art.found} icons · ${d.art.none} none`,
  ]
  if (d.registry !== null) lines.push(`registry: ${d.registry}`)
  if (d.candidates.every((c) => c.result !== 'ok')) {
    lines.push('steam not found: choose its folder in settings → steam (steam.root)')
  }
  return lines.join('\n')
}
