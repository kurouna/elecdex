import { z } from 'zod'
import { STEAM_LOOKS, type SteamLook } from './types.js'

/**
 * What the STEAM pane takes from the page and from settings.json (docs/steam.md §4.4, §11.1).
 */

/** A game's id from the page: an appid, digits only. */
export const SteamIdSchema = z.string().regex(/^\d{1,10}$/)

export const SteamLookSchema = z.enum(STEAM_LOOKS as [SteamLook, ...SteamLook[]])

/**
 * settings.json's `steam`. `root` is written by main alone (a folder chosen in the OS's own
 * dialog, or cleared); a hand edit is taken as long as it is a string of at most 4,096
 * characters. An unknown `look` falls back to the icon.
 */
export const SteamSettingsSchema = z
  .object({
    root: z.string().max(4096).catch('').default(''),
    look: SteamLookSchema.catch('icon').default('icon'),
  })
  .catch({ root: '', look: 'icon' })
  .default({ root: '', look: 'icon' })

/** The appid of a checked id, or null. */
export function steamAppid(raw: unknown): number | null {
  const parsed = SteamIdSchema.safeParse(raw)
  if (!parsed.success) return null
  const appid = Number(parsed.data)
  return Number.isSafeInteger(appid) && appid > 0 ? appid : null
}
