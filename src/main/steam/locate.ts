import path from 'node:path'
import type { SteamVariant } from '@shared/steam/types'
import { errorCode, type SteamFs, statOrNull } from './fs.js'
import type { Candidate, PlatformDeps, SteamPlatform } from './platform/types.js'

/**
 * Where Steam is (docs/steam.md §4.2): every candidate is tried, not only until the first, since
 * an uninstalled Steam's remains or a native Steam beside a Flatpak one are both possible. A
 * candidate counts when it holds a libraryfolders.vdf; candidates whose real paths are the same
 * (~/.steam/steam is usually a link) are one install, the first in the order.
 */
export interface Install {
  /** Its real path. */
  root: string
  variant: SteamVariant
  from: string
  /** Its place in the candidates' order: the earlier wins a tie. */
  order: number
  /** The libraryfolders.vdf files it has: steamapps/ (or SteamApps/) and config/. */
  vdfs: string[]
}

export type CandidateResult =
  | 'ok'
  | 'absent'
  | 'unreadable'
  | 'no libraryfolders.vdf'
  | 'duplicate'
  /** A settings root neither absolute nor under ~: never tried (service.ts). */
  | 'not absolute'

export interface CandidateReport {
  root: string
  from: string
  /** The variant named, or the one found for a manual root. */
  variant: string
  result: CandidateResult
  /** For a duplicate: the candidate it is the same install as, as that one was named. */
  duplicateOf: string | null
  /** The real path, when it differs from `root`. */
  real: string | null
}

export interface Located {
  installs: Install[]
  candidates: CandidateReport[]
}

/** steamapps/ under a folder, or SteamApps/ as older Linux setups have it; null for neither. */
export async function steamappsOf(fs: SteamFs, folder: string): Promise<string | null> {
  for (const name of ['steamapps', 'SteamApps']) {
    const dir = path.join(folder, name)
    if ((await statOrNull(fs, dir))?.isDirectory) return dir
  }
  return null
}

/** The libraryfolders.vdf files a root has. */
export async function libraryVdfs(fs: SteamFs, root: string): Promise<string[]> {
  const found: string[] = []
  const steamapps = await steamappsOf(fs, root)
  if (steamapps !== null) {
    const file = path.join(steamapps, 'libraryfolders.vdf')
    if ((await statOrNull(fs, file))?.isFile) found.push(file)
  }
  const config = path.join(root, 'config', 'libraryfolders.vdf')
  if ((await statOrNull(fs, config))?.isFile) found.push(config)
  return found
}

const sameAs = (ignoreCase: boolean) => (a: string, b: string) =>
  ignoreCase ? a.toLowerCase() === b.toLowerCase() : a === b

/** The real path of a candidate, or why it has none. */
async function realOf(
  fs: SteamFs,
  root: string,
): Promise<{ real: string } | { result: 'absent' | 'unreadable' }> {
  try {
    return { real: await fs.realpath(path.normalize(root)) }
  } catch (error) {
    const code = errorCode(error)
    return { result: code === 'EACCES' || code === 'EPERM' ? 'unreadable' : 'absent' }
  }
}

export async function locate(
  platform: SteamPlatform,
  deps: PlatformDeps,
  fs: SteamFs,
): Promise<Located> {
  const same = sameAs(platform.pathsIgnoreCase)
  const candidates: Candidate[] = await platform.candidates(deps)
  const installs: Install[] = []
  const reports: CandidateReport[] = []
  for (const [order, candidate] of candidates.entries()) {
    const report: CandidateReport = {
      root: candidate.root,
      from: candidate.from,
      variant: candidate.variant,
      result: 'ok',
      duplicateOf: null,
      real: null,
    }
    reports.push(report)
    const real = await realOf(fs, candidate.root)
    if ('result' in real) {
      report.result = real.result
      continue
    }
    if (!same(real.real, path.normalize(candidate.root))) report.real = real.real
    const variant = platform.variantOf(real.real, candidate.variant, deps)
    report.variant = variant
    const twin = installs.find((install) => same(install.root, real.real))
    if (twin !== undefined) {
      report.result = 'duplicate'
      report.duplicateOf = candidates[twin.order]?.root ?? twin.root
      continue
    }
    const vdfs = await libraryVdfs(fs, real.real)
    if (vdfs.length === 0) {
      report.result = 'no libraryfolders.vdf'
      continue
    }
    installs.push({ root: real.real, variant, from: candidate.from, order, vdfs })
  }
  return { installs, candidates: reports }
}
