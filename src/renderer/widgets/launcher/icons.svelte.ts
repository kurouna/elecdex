import { lazyArt } from '../../lib/lazy-art.svelte.ts'

/**
 * The launcher icons this page has been given, shared by every launcher in it
 * (lib/lazy-art.svelte.ts): a launcher popped up again, or a pane moved (which remounts it),
 * draws its icons at once.
 *
 * Only answers are held: main keeps nothing for this page, so there is nothing
 * to release when the last launcher goes. A reload starts it empty.
 */
export const launcherIcons = lazyArt((id) => window.elecdex.launcher.icon(id))

/** Tests only: a page as it loads. */
export function forgetLauncherIcons(): void {
  launcherIcons.forget(() => true)
}
