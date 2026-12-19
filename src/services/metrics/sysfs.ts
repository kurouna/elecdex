import { readFile } from 'node:fs/promises'

/** A sysfs file's text, or null when it cannot be read (the driver answers EIO, or it is gone). */
export async function readSysfs(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return null
  }
}

/** A sysfs file's number, or null: an empty file is no reading (Number('') is 0). */
export function numberIn(text: string | null): number | null {
  const trimmed = text?.trim() ?? ''
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}
