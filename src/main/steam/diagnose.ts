import type { SteamDiagnostics, SteamVariant } from '@shared/steam/types'
import { type ArtPlace, artLayout } from './art.js'
import type { SteamFs } from './fs.js'
import type { CatalogGame, VdfForm } from './library.js'
import type { Install } from './locate.js'
import type { SteamPlatform } from './platform/types.js'
import { type ProgramDeps, resolveProgram } from './programs.js'

/**
 * The parts of the diagnostics (docs/steam.md §8.1) that look further than the catalog: where a
 * launch's program is, and how the pictures are laid out. `show` makes a path fit for the page
 * (home as ~, the user's name as <user>), as every path the diagnostics carry is.
 */

/**
 * The programs a launch would run, and where each was found. With no Steam found, the native
 * Steam's: on Linux that says where `steam` would come from; elsewhere launches run nothing.
 */
export async function runsOf(
  platform: SteamPlatform,
  installs: readonly Install[],
  programs: ProgramDeps,
  show: (path: string) => string,
): Promise<SteamDiagnostics['runs']> {
  const variants = new Set<SteamVariant>(
    installs.length > 0 ? installs.map((i) => i.variant) : ['native'],
  )
  const runs: SteamDiagnostics['runs'] = []
  const asked = new Set<string>()
  for (const variant of variants) {
    const plan = platform.launch(1, variant)
    if (plan.kind !== 'spawn' || asked.has(plan.argv[0])) continue
    asked.add(plan.argv[0])
    const found = await resolveProgram(plan.argv[0], plan.fallbacks, programs)
    runs.push({
      program: plan.argv[0],
      path: found === null ? null : show(found.path),
      via: found?.via ?? null,
    })
  }
  return runs
}

/** How the games' pictures are laid out, counted: looked at only for the diagnostics. */
export async function artSurveyOf(
  fs: SteamFs,
  games: readonly CatalogGame[],
  placeOf: (install: Install) => ArtPlace,
): Promise<SteamDiagnostics['art']> {
  const survey = { flat: 0, folders: 0, hashFolders: 0, found: 0, none: 0 }
  for (const game of games) {
    const layout = await artLayout(fs, placeOf(game.install), game.appid)
    if (layout.flat) survey.flat += 1
    if (layout.folder) survey.folders += 1
    if (layout.hashed) survey.hashFolders += 1
    if (layout.found) survey.found += 1
    else survey.none += 1
  }
  return survey
}

/** The form of the libraryfolders.vdf files read; those not read are `skippedOf`'s. */
export function formatOf(forms: readonly VdfForm[]): SteamDiagnostics['vdf']['format'] {
  const read = forms.filter((f) => f === 'new' || f === 'old')
  if (read.length === 0) return 'none'
  if (read.every((f) => f === 'new')) return 'new'
  if (read.every((f) => f === 'old')) return 'old'
  return 'mixed'
}

/** Why libraryfolders.vdf files were not read, one entry each. */
export function skippedOf(forms: readonly VdfForm[]): string[] {
  return forms.filter((f) => f !== 'new' && f !== 'old')
}
