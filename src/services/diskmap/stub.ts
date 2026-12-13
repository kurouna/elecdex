import { type MemDir, type MemNode, memDir, memFile, memLink } from './memory-fs.js'

/**
 * The made-up drives of `ELECDEX_DISKMAP_STUB` (docs/diskmap.md §11): the e2e tests and the
 * screenshots scan these with the real scan, and this machine's disk is never read.
 *   `1`, `demo`  a C: like the mock's, and a small D:
 *   `slow`       the same, each folder taking its time: a scan to watch, pause and stop
 *   `denied`     C: cannot be read
 *   `crash`      the worker dies in the middle of a scan
 *   `grow`       C: as `demo`, with a new 3.5 GB checkpoint from its second scan on: GROWTH
 */

export type DiskMapStub = 'demo' | 'slow' | 'denied' | 'crash' | 'grow'

export function diskMapStubFrom(value: string | undefined): DiskMapStub | null {
  if (value === undefined || value === '' || value === '0') return null
  if (value === 'slow' || value === 'denied' || value === 'crash' || value === 'grow') return value
  return 'demo'
}

const GB = 1e9
const MB = 1e6
const DAY = 86_400_000
/** The stand-in's own now, so the ages it shows are the same on every run. */
export const STUB_NOW = Date.UTC(2026, 11, 13, 5, 2)

const f = (size: number, days = 120, opts: Parameters<typeof memFile>[1] = {}) =>
  memFile(size, { mtime: STUB_NOW - days * DAY, ...opts })

/** `n` files of about `total` bytes in all. */
function many(
  stem: string,
  ext: string,
  n: number,
  total: number,
  days: number,
): Record<string, MemNode> {
  const out: Record<string, MemNode> = {}
  for (let i = 0; i < n; i += 1) {
    const share = (0.6 + ((i * 7) % 9) / 10) / 1.0
    out[`${stem}${String(i + 1).padStart(2, '0')}.${ext}`] = f((total / n) * share, days + i)
  }
  return out
}

/** A folder of small files: a cache, a package tree. */
function smalls(n: number, total: number, days: number, ext = 'bin'): Record<string, MemNode> {
  const out: Record<string, MemNode> = {}
  for (let i = 0; i < n; i += 1) out[`f${i}.${ext}`] = f(total / n, days + (i % 30))
  return out
}

/** The stand-in's C:; `grown`, a checkpoint more than the last scan saw (`grow`). */
export function stubDriveC(grown = false): MemDir {
  return memDir({
    Users: memDir({
      demo: memDir({
        AppData: memDir({
          Local: memDir({
            Docker: memDir({
              wsl: memDir({ disk: memDir({ 'docker_data.vhdx': f(38.2 * GB, 0) }) }),
            }),
            Temp: memDir({
              ...many('setup_', 'msi', 4, 3.1 * GB, 60),
              ...smalls(60, 1.6 * GB, 20, 'tmp'),
            }),
            'npm-cache': memDir({ _cacache: memDir(smalls(80, 4.8 * GB, 30, 'pack')) }),
            Google: memDir({
              Chrome: memDir({
                'User Data': memDir({
                  Default: memDir({ Cache: memDir(smalls(40, 2.9 * GB, 1)) }),
                }),
              }),
            }),
            CrashDumps: memDir(many('app', 'dmp', 3, 1.4 * GB, 90)),
            // A link inside AppData, as Windows has: never followed.
            'Application Data': memLink(),
          }),
          Roaming: memDir({
            Code: memDir(smalls(30, 1.1 * GB, 3)),
            Slack: memDir(smalls(30, 0.9 * GB, 4)),
          }),
        }),
        Videos: memDir(many('capture_', 'mp4', 9, 31 * GB, 150)),
        Downloads: memDir({
          'ubuntu-26.04-desktop.iso': f(6.2 * GB, 210),
          'installer_bundle.zip': f(2.4 * GB, 400),
          ...many('scan_', 'pdf', 6, 0.5 * GB, 30),
        }),
        Pictures: memDir({
          'RAW 2026': memDir(many('IMG_', 'raw', 12, 11.4 * GB, 100)),
          Screenshots: memDir(smalls(50, 2 * GB, 10, 'png')),
        }),
        // Online-only files: their length in full, next to nothing on disk.
        OneDrive: memDir({
          Documents: memDir(
            Object.fromEntries(
              Array.from({ length: 20 }, (_, i) => [
                `doc${i}.docx`,
                f(0.9 * GB, 300, { blocks: 8 }),
              ]),
            ),
          ),
        }),
        source: memDir({
          'app-web': memDir({
            node_modules: memDir(smalls(120, 1.9 * GB, 25, 'js')),
            src: memDir(smalls(20, 0.2 * GB, 1, 'ts')),
          }),
          'ml-lab': memDir({
            '.venv': memDir(smalls(60, 4.6 * GB, 80, 'py')),
            checkpoints: memDir({
              ...many('ckpt_', 'bin', 4, 9.8 * GB, 3),
              ...(grown ? { 'ckpt_new.bin': f(3.5 * GB, 0) } : {}),
            }),
          }),
          rust: memDir({ 'Cargo.toml': f(2000, 5), target: memDir(smalls(30, 2.2 * GB, 5, 'o')) }),
        }),
        Music: memDir(many('album_', 'flac', 6, 6.8 * GB, 700)),
        Documents: memDir({ ...smalls(40, 2.2 * GB, 60, 'docx'), 'backup.7z': f(4.1 * GB, 500) }),
      }),
      Public: memDir(smalls(10, 0.1 * GB, 400)),
    }),
    Windows: memDir({
      WinSxS: memDir({
        ...smalls(80, 9.4 * GB, 30, 'dll'),
        // The same file twice, as WinSxS and System32 share: counted once.
        'shared.dll': f(120 * MB, 30, { ino: 4242n, nlink: 2 }),
      }),
      System32: memDir({
        ...smalls(60, 6.1 * GB, 30, 'dll'),
        'shared.dll': f(120 * MB, 30, { ino: 4242n, nlink: 2 }),
      }),
      SoftwareDistribution: memDir({ Download: memDir(smalls(10, 3.6 * GB, 9, 'cab')) }),
      Temp: memDir(smalls(10, 1.1 * GB, 15, 'cab')),
    }),
    'Program Files': memDir({
      Adobe: memDir(smalls(40, 6.4 * GB, 40, 'dll')),
      JetBrains: memDir(smalls(40, 3.9 * GB, 30, 'jar')),
    }),
    'Program Files (x86)': memDir({
      Steam: memDir({
        steamapps: memDir({
          common: memDir({ 'Galaxy Racer': memDir(many('data_', 'pak', 4, 21.3 * GB, 70)) }),
        }),
      }),
    }),
    ProgramData: memDir({ 'Package Cache': memDir(smalls(10, 2.7 * GB, 90, 'msi')) }),
    '$Recycle.Bin': memDir(smalls(20, 3.9 * GB, 14)),
    'System Volume Information': memDir({}, { denied: true }),
    'swapfile.sys': f(0.27 * GB, 2),
  })
}

export function stubDriveD(): MemDir {
  return memDir({
    Backups: memDir(many('image_', 'vhdx', 3, 120 * GB, 40)),
    Media: memDir(many('movie_', 'mkv', 10, 80 * GB, 300)),
  })
}

/** A folder picked as a root in the stand-in: a project. */
export function stubFolder(): MemDir {
  return memDir({
    node_modules: memDir(smalls(40, 0.9 * GB, 10, 'js')),
    dist: memDir(smalls(10, 0.2 * GB, 1, 'js')),
    'video.mp4': f(1.2 * GB, 4),
  })
}

/** The stand-in's volumes, as `statfs` would have them. */
export const STUB_VOLUMES: Record<string, { total: number; free: number }> = {
  'C:': { total: 298 * GB, free: 14 * GB },
  'D:': { total: 1000 * GB, free: 600 * GB },
}

export const STUB_DRIVES = [
  { path: 'C:\\', label: 'C:', ...STUB_VOLUMES['C:'] },
  { path: 'D:\\', label: 'D:', ...STUB_VOLUMES['D:'] },
] as { path: string; label: string; total: number; free: number }[]
