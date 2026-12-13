/** Sizes, ages and estimates as DISK MAP writes them (docs/diskmap.md §5). Decimal units. */

const GB = 1e9
const MB = 1e6
const KB = 1e3
const DAY = 86_400_000

export function formatBytes(bytes: number): string {
  const a = Math.abs(bytes)
  if (a >= 100 * GB) return `${(bytes / GB).toFixed(0)} GB`
  if (a >= GB) return `${(bytes / GB).toFixed(1)} GB`
  if (a >= MB) return `${(bytes / MB).toFixed(0)} MB`
  if (a >= KB) return `${(bytes / KB).toFixed(0)} KB`
  return `${Math.round(bytes)} B`
}

/** With its sign, as growth is written; a minus sign, not a hyphen. */
export function signedBytes(bytes: number): string {
  if (bytes === 0) return '±0'
  const text =
    Math.abs(bytes) >= GB ? `${(Math.abs(bytes) / GB).toFixed(1)} GB` : formatBytes(Math.abs(bytes))
  return `${bytes > 0 ? '+' : '−'}${text}`
}

/** How long ago, in the pane's words. */
export function ageText(now: number, at: number): string {
  const days = (now - at) / DAY
  if (days < 1) return 'TODAY'
  if (days < 2) return 'YESTERDAY'
  if (days < 60) return `${Math.round(days)} DAYS AGO`
  if (days < 730) return `${Math.round(days / 30)} MONTHS AGO`
  return `${Math.round(days / 365)} YEARS AGO`
}

/** How long a scan of `used` bytes takes, about (§2: 205 GB in 72 s, near 3 GB a second). */
export function scanEstimate(used: number): string {
  const seconds = used / 3e9
  if (seconds < 20) return 'A FEW SECONDS'
  if (seconds < 120) return 'ABOUT A MINUTE'
  return `ABOUT ${Math.round(seconds / 60)} MINUTES`
}

/** A scan's length: 72 S, 3 MIN. */
export function durationText(ms: number): string {
  const s = Math.round(ms / 1000)
  return s < 120 ? `${s} S` : `${Math.round(s / 60)} MIN`
}

/** Month and day, 12/06. */
export function dayText(at: number): string {
  const d = new Date(at)
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`
}

export function countText(n: number): string {
  return n.toLocaleString('en')
}

/** A count and its noun, one or many: `1 FOLDER`, `591 FOLDERS`. */
export function counted(n: number, one: string, many = `${one}S`): string {
  return `${countText(n)} ${n === 1 ? one : many}`
}
