/**
 * Whether a system compares paths without case (Windows, and macOS's default volumes), by
 * `process.platform`'s name as main reports it. The page needs it to show a folder under the
 * home as ~ (the settings' STEAM folder); main's platforms say the same in `pathsIgnoreCase`,
 * which a unit test holds to this.
 */
export function pathsIgnoreCaseOn(platform: string): boolean {
  return platform === 'win32' || platform === 'darwin'
}
