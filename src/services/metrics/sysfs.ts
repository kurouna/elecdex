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

/**
 * Numbered sysfs entries (hwmon2, card10, temp10_label) in their numbers' order, never as text:
 * as text, hwmon10 comes before hwmon2. Entries are filtered to their pattern first, so each has
 * a number.
 */
export const byNumber = (a: string, b: string): number =>
  Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0])
