import { darwinPlatform } from './darwin.js'
import { linuxPlatform } from './linux.js'
import type { SteamPlatform } from './types.js'
import { windowsPlatform } from './windows.js'

/**
 * The one place the STEAM code asks which system it runs on (docs/steam.md §3.2; a unit test reads
 * the sources to hold it so). Everything else takes the answer from here.
 */
export interface CurrentSteamPlatform {
  platform: SteamPlatform
  /** The system's name for the diagnostics. */
  name: string
  /** Steam's place is also in the registry (Windows). */
  usesRegistry: boolean
}

export function currentSteamPlatform(): CurrentSteamPlatform {
  if (process.platform === 'win32') {
    return { platform: windowsPlatform, name: 'windows', usesRegistry: true }
  }
  if (process.platform === 'darwin') {
    return { platform: darwinPlatform, name: 'macos', usesRegistry: false }
  }
  return { platform: linuxPlatform, name: 'linux', usesRegistry: false }
}
