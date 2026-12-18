import path from 'node:path'
import type { SteamStat } from './fs.js'

/**
 * Where a program a launch runs is (docs/steam.md §11.2): on PATH, else at one of the fixed places
 * the platform names (Debian's /usr/games/steam, which a desktop's PATH may lack). The name is
 * always one of the platform's own constants; nothing read from a file or the registry becomes a
 * program. Only Linux's launches run a program, so paths are POSIX ones. Shared by the launch and
 * the diagnostics' `runs` line, so both say the same.
 */
export interface ProgramDeps {
  env: Readonly<Record<string, string | undefined>>
  stat: (file: string) => Promise<SteamStat>
}

export interface ResolvedProgram {
  path: string
  via: 'PATH' | 'fixed path'
}

/** Whether a file is there and some execute bit is set. */
async function runnable(deps: ProgramDeps, file: string): Promise<boolean> {
  try {
    const stat = await deps.stat(file)
    return stat.isFile && (stat.mode & 0o111) !== 0
  } catch {
    return false
  }
}

export async function resolveProgram(
  name: string,
  fallbacks: readonly string[],
  deps: ProgramDeps,
): Promise<ResolvedProgram | null> {
  for (const dir of (deps.env.PATH ?? '').split(':')) {
    // An empty or relative entry would mean the working folder: never looked in.
    if (!path.posix.isAbsolute(dir)) continue
    const file = path.posix.join(dir, name)
    if (await runnable(deps, file)) return { path: file, via: 'PATH' }
  }
  for (const file of fallbacks)
    if (await runnable(deps, file)) return { path: file, via: 'fixed path' }
  return null
}
