/**
 * The diagnostics' paths made fit for a public issue (docs/steam.md §8.1): the home folder as `~`,
 * and the user's name, wherever it is a whole part of a path (`/media/<user>/…`,
 * `D:\Users\<user>\…`), as `<user>`. Pure: whether case counts comes from the platform
 * (`pathsIgnoreCase`), so nothing here asks which system it is.
 */
export interface Redaction {
  home: string
  user: string
  ignoreCase: boolean
}

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function redact(text: string, { home, user, ignoreCase }: Redaction): string {
  const flags = ignoreCase ? 'gi' : 'g'
  let out = text
  if (home.length > 1) {
    const trimmed = home.replace(/[\\/]+$/, '')
    // The home only as a whole folder at the start of the path: /home/al is not the start of
    // /home/alice, and /Volumes/Backup/Users/alice is a copy's path, not the home.
    out = out.replace(new RegExp(`^${literal(trimmed)}(?=$|[\\\\/])`, flags), '~')
  }
  if (user.length > 0) {
    out = out.replace(new RegExp(`(^|[\\\\/])${literal(user)}(?=$|[\\\\/])`, flags), '$1<user>')
  }
  return out
}
