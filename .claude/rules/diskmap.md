---
paths:
  - "src/shared/diskmap/**"
  - "src/main/diskmap/**"
  - "src/main/ipc/diskmap.ts"
  - "src/services/diskmap/**"
  - "src/services/diskmap.worker.ts"
  - "src/renderer/widgets/diskmap/**"
  - "tests/unit/diskmap*"
  - "tests/unit/support/diskmap.ts"
  - "tests/e2e/panes/diskmap.spec.ts"
  - "docs/diskmap.md"
  - "docs/diskmap-mock/**"
---

# The DISK MAP pane

What takes the space on a drive or a folder (architecture.md §5.30, docs/diskmap.md,
shared/diskmap/, services/diskmap/, main/diskmap/).
The always-loaded rules in [CLAUDE.md](../../CLAUDE.md) apply as well; this file loads when one of
the files above is read or edited.

- **A scan runs only on a press** (SCAN, RESCAN, RETRY, RESCAN HERE): never on a timer, at start or
  when a pane opens (user decision 2026-12-13). It runs in its own utilityProcess
  (diskmap.worker.ts) at low priority, one folder at a time, **one scan across the app**: another
  root's press answers `busy`, and panes of the same root share the scan. It goes on while any
  pane of its root is mounted (`hold`), seen or not; the board is sent only while seen
  (`subscribe`), and the worker ends when the last pane of its root goes.
- **No path crosses to the page** but a picked folder's label, the path the user chose. Roots
  are main's ids (`diskmap-roots.json`, drives and picked folders); a node is its names from the
  root (`isAtPath`: no `.`, `..`, separators, `\0`, empty, too long or too deep), and where a scan
  reads is told from the root too. Main walks its own tree before it makes a path (`reveal`,
  `copyPath`, RESCAN HERE through `start`), the worker `lstat`s every folder on the way down (no
  link followed), and COPY PATH writes the clipboard in main. Network drives (UNC targets, Linux network
  file systems) and `subst` duplicates are never roots.
- **The scan counts as ncdu -x does:** allocated size by default (APPARENT on a switch), hard
  links once (by `dev` and `ino` as a bigint), symbolic links and junctions never followed,
  another volume never entered, a folder it may not read marked and counted. The tree keeps
  folders and the large files (all from 10 MB, a few more a folder); the rest is each folder's
  rest node. Pure tree code is shared/diskmap (main splices the cache with it too).
- **The last scan is kept** (`diskmap/<id>.current.json`, `.previous.json`, at most
  `CACHE_NODES` nodes, dropped ones folded into their parent's rest so totals hold). `previous`
  moves only with a whole scan; RESCAN HERE splices into `current`, so GREW SINCE keeps its base.
- **Drawn on one 2D canvas, only when something it shows changes** - never the frame loop; hover
  and selection never ask main again. Colours from the theme (`paletteFrom`); a single-colour
  theme (terminal pull 0.8 and up) colours TYPE and AGE in the accent's shades only (GROWTH
  keeps its warning hue: it means "grew", not a kind). Every state shows its notice
  and its button at every shape (wide, narrow, small).
- Tests scan the made-up drives of `ELECDEX_DISKMAP_STUB` (`1`, `slow`, `denied`, `crash`, `grow`;
  services/diskmap/stub.ts), never this machine's disks; the scan's own unit tests use a temp
  folder or `memoryFs`.
