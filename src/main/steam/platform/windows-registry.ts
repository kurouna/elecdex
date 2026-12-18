/**
 * Reading Steam's place from the registry with reg.exe (docs/steam.md §3.3, option A): no
 * dependency, a fixed short command line, and a process only when a scan asks (its answers kept).
 *
 * reg.exe writes in the console's code page (cp932 on Japanese Windows), not UTF-8. An answer of
 * ASCII alone is taken as it is; otherwise the OEM code page is read with the same reg.exe and the
 * answer decoded with it. A code page with no decoder, or a decoder Electron's main lacks, makes
 * the value 'undecodable' rather than a garbled path.
 */
export type RegRunner = (args: readonly string[]) => Promise<Buffer | null>

export const CODEPAGE_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage'

/**
 * WHATWG decoder labels for the OEM code pages that have one exactly. 437 and 850 (the Western
 * consoles') have none: a path beyond ASCII there is 'undecodable', said in the diagnostics.
 */
const DECODERS: Readonly<Record<string, string>> = {
  '866': 'ibm866',
  '874': 'windows-874',
  '932': 'shift_jis',
  '936': 'gbk',
  '949': 'euc-kr',
  '950': 'big5',
  '1250': 'windows-1250',
  '1251': 'windows-1251',
  '1252': 'windows-1252',
  '65001': 'utf-8',
}

/** The value of a `REG_SZ` (or `REG_EXPAND_SZ`) line for `name`, or null. */
export function regValue(output: string, name: string): string | null {
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s+(\S+)\s+REG_(?:EXPAND_)?SZ\s+(.*?)\s*$/.exec(line)
    if (match && match[1]?.toLowerCase() === name.toLowerCase()) return match[2] || null
  }
  return null
}

export const isAscii = (bytes: Uint8Array): boolean => bytes.every((b) => b < 0x80)

/** Decodes with the code page's decoder; null when there is none. */
export function decodeCodePage(bytes: Uint8Array, codePage: string): string | null {
  const label = DECODERS[codePage.trim()]
  if (label === undefined) return null
  try {
    return new TextDecoder(label, { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

export interface RegistryAnswer {
  value: string | null
  /** Set when there was a value that could not be decoded. */
  undecodable: boolean
}

/** One registry value through reg.exe, decoded as above. */
export async function readRegistryValue(
  run: RegRunner,
  key: string,
  name: string,
): Promise<RegistryAnswer> {
  const out = await run(['query', key, '/v', name])
  if (out === null) return { value: null, undecodable: false }
  if (isAscii(out)) return { value: regValue(out.toString('latin1'), name), undecodable: false }
  const page = await run(['query', CODEPAGE_KEY, '/v', 'OEMCP'])
  const codePage = page === null ? null : regValue(page.toString('latin1'), 'OEMCP')
  const text = codePage === null ? null : decodeCodePage(out, codePage)
  return text === null
    ? { value: null, undecodable: true }
    : { value: regValue(text, name), undecodable: false }
}
