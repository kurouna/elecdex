import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'electron-vite'
// Records what each build bundled, for THIRD_PARTY_NOTICES.txt (scripts/gen-notices.mjs).
import { bundledPackages } from './scripts/third-party-notices.mjs'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

// Electron resolves `app.getVersion()` from the app directory's package.json.
// `out/` has none, so unpackaged runs would report the Electron version.
// Baking the real version in at build time keeps dev, test and prod identical.
const pkg = JSON.parse(readFileSync(r('package.json'), 'utf8')) as { version: string }
const define = { __APP_VERSION__: JSON.stringify(pkg.version) }

export default defineConfig({
  main: {
    define,
    plugins: [bundledPackages('main')],
    resolve: {
      alias: {
        '@shared': r('src/shared'),
        '@main': r('src/main'),
        // The vendored calculator, resolved to the real files; TypeScript sees
        // the declarations in src/shared/calc/types instead (vendor/README.md).
        '@calc': r('src/shared/calc/vendor'),
      },
    },
    build: {
      rolldownOptions: {
        input: {
          index: r('src/main/index.ts'),
          // Forked as an Electron utilityProcess by the metrics broker.
          'metrics.worker': r('src/services/metrics.worker.ts'),
          // Forked as an Electron utilityProcess when shells close (main/pty/console-list.ts).
          'console-list.worker': r('src/services/console-list.worker.ts'),
          // Forked as an Electron utilityProcess for a DISK MAP scan (main/diskmap/worker.ts).
          'diskmap.worker': r('src/services/diskmap.worker.ts'),
        },
      },
    },
  },

  preload: {
    plugins: [bundledPackages('preload')],
    resolve: {
      alias: {
        '@shared': r('src/shared'),
        '@calc': r('src/shared/calc/vendor'),
      },
    },
    build: {
      rolldownOptions: {
        input: {
          index: r('src/preload/index.ts'),
          // The hidden audio capture window's own, narrower bridge.
          'audio-capture': r('src/preload/audio-capture.ts'),
        },
        // Preload runs in a sandboxed context: it must be a single CommonJS file.
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
        },
      },
    },
  },

  renderer: {
    root: r('src/renderer'),
    // The renderer root is not the project root, so point the plugin at the
    // shared svelte.config.js explicitly instead of letting it fall back.
    plugins: [svelte({ configFile: r('svelte.config.js') }), bundledPackages('renderer')],
    resolve: {
      alias: {
        '@shared': r('src/shared'),
        '@renderer': r('src/renderer'),
        '@calc': r('src/shared/calc/vendor'),
      },
    },
    build: {
      target: 'chrome140',
      // The page is parsed and compiled whole at every start; electron-vite leaves it
      // unminified by default (3.4 MB, 77,000 lines). Measured in decisions.md.
      minify: 'oxc',
      // Never inline fonts. Vite base64-inlines small assets by default, and a
      // `data:` @font-face URL is blocked by our `font-src 'self'` CSP - so the
      // choice is between loosening the CSP and emitting real files. We emit
      // files. Other small assets may still inline.
      assetsInlineLimit: (filePath) =>
        /\.(woff2?|ttf|otf|eot)$/i.test(filePath) ? false : undefined,
      rolldownOptions: {
        input: {
          index: r('src/renderer/index.html'),
          // Loaded only in the hidden audio capture window (main/audio/capture-window.ts).
          'audio-capture': r('src/renderer/audio-capture.html'),
        },
        // Minified, the licence comments the bundle keeps stay where they are, not away: Vite
        // drops them when it minifies. Rolldown cannot gather them at the end as esbuild did.
        output: { comments: { legal: true } },
      },
    },
  },
})
