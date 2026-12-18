import type { Page } from '@playwright/test'

/** The main modules that answer `watching()`: what each is reading or fetching for a page. */
export const WATCHING_MODULES = [
  'weather',
  'markets',
  'feeds',
  'orbits',
  'git',
  'agents',
  'clipboard',
  'nowPlaying',
  'docker',
  'github',
  'aws',
  'cloud',
  'logwatch',
  'translate',
  'diskmap',
  'steam',
] as const
export type WatchingModule = (typeof WATCHING_MODULES)[number]

/** What one main module is watching now, sorted (empty when idle). */
export const watching = (page: Page, module: WatchingModule): Promise<string[]> =>
  page.evaluate((name) => window.elecdex[name].watching(), module)

/** The metric sources the collector is polling now. */
export const metricsActive = async (page: Page): Promise<string[]> =>
  (await page.evaluate(() => window.elecdex.metrics.stats())).active ?? []

/**
 * Everything main is doing for the pages at once: the metric sources and every module's
 * `watching()`. Compared whole, a test that expects one thing to stop also sees anything else
 * that did not.
 */
export async function watchingAll(
  page: Page,
): Promise<{ metrics: string[] } & Record<WatchingModule, string[]>> {
  // One round trip, not sixteen. The lifecycle contract polls this until every pane's
  // footprint is what the table says, so its cost is paid dozens of times a test: asked a
  // module at a time it was the slowest thing in the suite, and on a CI runner a poll given
  // twenty seconds overshot to thirty and never converged (docs/sky.md section 17.25).
  return (await page.evaluate(
    async (modules) => {
      const api = window.elecdex as unknown as Record<string, { watching(): Promise<string[]> }>
      const out: Record<string, string[]> = {
        metrics: (await window.elecdex.metrics.stats()).active ?? [],
      }
      for (const module of modules) out[module] = (await api[module]?.watching()) ?? []
      return out
    },
    WATCHING_MODULES as unknown as string[],
  )) as { metrics: string[] } & Record<WatchingModule, string[]>
}
