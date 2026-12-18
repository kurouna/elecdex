/**
 * The four reads the STEAM code makes of the disk, passed in so the unit tests give it a disk in
 * memory (docs/steam.md §3.2). Nothing here writes: Steam's files are only ever read.
 */
export interface SteamStat {
  isFile: boolean
  isDirectory: boolean
  size: number
  mtimeMs: number
  /** Permission bits, for whether a program can be run. */
  mode: number
}

export interface SteamFs {
  readFile(file: string): Promise<Buffer>
  stat(file: string): Promise<SteamStat>
  realpath(file: string): Promise<string>
  readdir(dir: string): Promise<string[]>
}

/** The `code` of a failed call (`ENOENT`, `EACCES` …), or ''. */
export function errorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
}

/** A stat that answers null where there is nothing (or nothing readable). */
export async function statOrNull(fs: SteamFs, file: string): Promise<SteamStat | null> {
  try {
    return await fs.stat(file)
  } catch {
    return null
  }
}

/** Largest text file read (a vdf or an acf is a few kilobytes; §5.1). */
export const MAX_TEXT_BYTES = 1024 * 1024

/** A text file of at most MAX_TEXT_BYTES: its text, 'too big', or null when it cannot be read. */
export async function readText(
  fs: SteamFs,
  file: string,
): Promise<{ text: string } | 'too big' | null> {
  const stat = await statOrNull(fs, file)
  if (stat === null || !stat.isFile) return null
  if (stat.size > MAX_TEXT_BYTES) return 'too big'
  try {
    return { text: (await fs.readFile(file)).toString('utf8') }
  } catch {
    return null
  }
}
