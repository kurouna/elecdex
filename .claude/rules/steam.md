---
paths:
  - "src/shared/steam/**"
  - "src/main/steam/**"
  - "src/main/ipc/steam.ts"
  - "src/renderer/widgets/steam/**"
  - "src/renderer/lib/lazy-art.svelte.ts"
  - "src/renderer/lib/tile-blink.svelte.ts"
  - "src/renderer/widgets/common/App*.svelte"
  - "tests/unit/steam-*"
  - "tests/component/steam-*"
  - "tests/e2e/panes/steam.spec.ts"
  - "tests/e2e/support/steam.ts"
  - "scripts/gen-steam-art.mjs"
---

# The STEAM pane

The installed Steam games as tiles, started with a click (architecture.md §5.31, docs/steam.md,
main/steam/). The always-loaded rules in [CLAUDE.md](../../CLAUDE.md) apply as well; this file
loads when one of the files above is read or edited.

- **Steam's files are only read** (user decision 2026-12-19): nothing is written to them, nothing
  of them is kept on disk, and there is no network at all. Read only while a pane is seen (a
  DOCKER-style board: `PageSubscribers`, preload's `keyedSubscriptions`), then on a change in a
  library's `steamapps` (DirWatches at 2 s, `watch.ts` filtering list files and closing on
  `error`). One scan at a time (`scan-queue.ts`), a stale generation thrown away; a manifest is
  read again only when its mtime or size changed; a board is sent only when what a tile shows
  changed.
- **Every board is numbered as it is sent** (`rev`), the one sent again to a newly seen page
  too, and main forgets "no picture" with each; the page's `forgetMissing(rev)` forgets once a
  board. Without it a picture Steam fetched while the pane was away never shows.
- **The OS split lives in `platform/`**: one `SteamPlatform` a system, all three tested on any
  system; only `platform/index.ts` reads `process.platform` (a unit test reads the sources).
  The registry is read with `%SystemRoot%\System32\reg.exe` and decoded by the console code page
  only through an exact decoder map; a page with none is "undecodable", never guessed.
- **The page sends appids only.** Main looks the game up in its own catalog (one rescan for an
  id it lacks), builds `steam://rungameid/<appid>` itself, and starts it through the OS
  (Windows, macOS: only if an app takes `steam://`) or Steam's fixed command (Linux: native,
  Flatpak, snap; PATH's absolute entries, then fixed paths). Never another `steam://`, never a
  path or command from the page; `openExternalIfSafe` is not widened. A launch needs a
  subscribed page.
- **`steam.root` is never patchable from the page**: only main's own folder dialog
  (`steam.pickRoot`, checked for a libraryfolders.vdf) writes it, through `SettingsHandle.write`.
  `steam.look` is the page's.
- **Pictures** are read as bytes (type by their first bytes, size capped per look, realpath
  kept inside librarycache or hicolor) and sent as `data:` URLs; never `nativeImage`, never kept
  on disk. The page caches them per look in `lazyArt` (shared with the launcher, with
  `AppGrid`, `AppTile`, `AppIcon` and `tileBlink`: change them for both).
- **The diagnostics** are made and redacted in main (`redact.ts`: home as `~`, the user's name
  as `<user>`, no game names) and only laid out in the page.
- **Tests never touch this machine's Steam**: `ELECDEX_STEAM_STUB=1` (support/launch.ts) finds
  Steam only in `settings.steam.root` or `globalThis.__elecdexSteam.root`, a made-up folder a
  test writes (tests/e2e/support/steam.ts); launches are only noted. Unit tests use the memory
  disk in tests/unit/steam-helpers.ts. Every game name in the repository is made up, and no
  picture of a real game or of Valve's is committed (tests/fixtures/steam is drawn by
  `npm run gen:steam-art`).
