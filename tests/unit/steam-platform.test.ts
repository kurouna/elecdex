import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { darwinPlatform } from '../../src/main/steam/platform/darwin.js'
import { linuxPlatform } from '../../src/main/steam/platform/linux.js'
import type { PlatformDeps } from '../../src/main/steam/platform/types.js'
import { runGameUrl } from '../../src/main/steam/platform/types.js'
import { HKCU_STEAM, HKLM_STEAM, windowsPlatform } from '../../src/main/steam/platform/windows.js'
import {
  CODEPAGE_KEY,
  decodeCodePage,
  readRegistryValue,
  regValue,
} from '../../src/main/steam/platform/windows-registry.js'
import { pathsIgnoreCaseOn } from '../../src/shared/steam/paths.js'

/**
 * What differs between the systems (docs/steam.md §3.2, §4.1, §6.1, §11.2): all three tested on
 * any system, with made-up homes and registries.
 */
const deps = (over: Partial<PlatformDeps> = {}): PlatformDeps => ({
  home: '/home/ada',
  env: {},
  manualRoot: null,
  ...over,
})

describe('Windows', () => {
  it('tries settings, the user’s registry key, the machine’s, then the default folder', async () => {
    const registry = async (key: string, value: string) =>
      key === HKCU_STEAM && value === 'SteamPath'
        ? 'c:/program files (x86)/steam'
        : key === HKLM_STEAM
          ? 'D:\\Steam'
          : null
    const found = await windowsPlatform.candidates(
      deps({
        home: 'C:\\Users\\ada',
        manualRoot: 'E:\\Games\\Steam',
        registry,
        env: { 'ProgramFiles(x86)': 'C:\\Program Files (x86)' },
      }),
    )
    expect(found.map((c) => [c.root, c.from])).toEqual([
      ['E:\\Games\\Steam', 'settings'],
      ['c:\\program files (x86)\\steam', 'registry HKCU'],
      ['D:\\Steam', 'registry HKLM'],
      ['C:\\Program Files (x86)\\Steam', 'default'],
    ])
  })

  it('starts a game through the OS, never a program read from the registry', () => {
    expect(windowsPlatform.launch(440, 'windows')).toEqual({
      kind: 'external',
      url: 'steam://rungameid/440',
    })
    expect(windowsPlatform.pathsIgnoreCase).toBe(true)
    expect(windowsPlatform.artDirs('C:\\Steam', 'windows', deps())).toEqual([])
  })
})

describe('the registry through reg.exe', () => {
  const OUT =
    '\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    SteamPath    REG_SZ    c:/program files (x86)/steam\r\n\r\n'

  it('takes the REG_SZ line and nothing else', () => {
    expect(regValue(OUT, 'SteamPath')).toBe('c:/program files (x86)/steam')
    expect(regValue('    SteamPath    REG_DWORD    0x1\r\n', 'SteamPath')).toBeNull()
    expect(regValue('ERROR: nothing', 'SteamPath')).toBeNull()
  })

  it('decodes a path beyond ASCII with the console’s code page (cp932), asked of the same reg.exe', async () => {
    // "D:\ゲーム\Steam" as Japanese Windows' console writes it.
    const path932 = Buffer.concat([
      Buffer.from('    SteamPath    REG_SZ    D:\\'),
      Buffer.from([0x83, 0x51, 0x81, 0x5b, 0x83, 0x80]),
      Buffer.from('\\Steam\r\n'),
    ])
    const asked: string[][] = []
    const run = async (args: readonly string[]) => {
      asked.push([...args])
      return args[1] === CODEPAGE_KEY ? Buffer.from('    OEMCP    REG_SZ    932\r\n') : path932
    }
    expect(await readRegistryValue(run, HKCU_STEAM, 'SteamPath')).toEqual({
      value: 'D:\\ゲーム\\Steam',
      undecodable: false,
    })
    expect(asked).toHaveLength(2)
  })

  it('asks no code page for ASCII, and calls a page with no decoder undecodable', async () => {
    let calls = 0
    const ascii = async () => {
      calls += 1
      return Buffer.from(OUT)
    }
    expect((await readRegistryValue(ascii, HKCU_STEAM, 'SteamPath')).value).toBe(
      'c:/program files (x86)/steam',
    )
    expect(calls).toBe(1)
    const western = async (args: readonly string[]) =>
      args[1] === CODEPAGE_KEY
        ? Buffer.from('    OEMCP    REG_SZ    437\r\n')
        : Buffer.from([0x20, 0x82, 0x0d, 0x0a])
    expect(await readRegistryValue(western, HKCU_STEAM, 'SteamPath')).toEqual({
      value: null,
      undecodable: true,
    })
    expect(decodeCodePage(Buffer.from([0x41]), '850')).toBeNull()
  })

  it('reads no value when reg.exe finds none', async () => {
    expect(await readRegistryValue(async () => null, HKCU_STEAM, 'SteamPath')).toEqual({
      value: null,
      undecodable: false,
    })
  })
})

describe('Linux', () => {
  it('tries settings, ~/.steam, the data folder, Flatpak (both places) and snap, in that order', async () => {
    const found = await linuxPlatform.candidates(
      deps({ manualRoot: '/mnt/steam', env: { XDG_DATA_HOME: '/data/ada' } }),
    )
    expect(found.map((c) => [c.root, c.variant])).toEqual([
      ['/mnt/steam', 'manual'],
      ['/home/ada/.steam/steam', 'native'],
      ['/home/ada/.steam/root', 'native'],
      // Debian's steam-installer's own root, should the link to it be broken.
      ['/home/ada/.steam/debian-installation', 'native'],
      ['/data/ada/Steam', 'native'],
      // Steam installed before XDG_DATA_HOME was set (or with another one) is still found.
      ['/home/ada/.local/share/Steam', 'native'],
      ['/home/ada/.var/app/com.valvesoftware.Steam/.local/share/Steam', 'flatpak'],
      ['/home/ada/.var/app/com.valvesoftware.Steam/data/Steam', 'flatpak'],
      ['/home/ada/snap/steam/common/.local/share/Steam', 'snap'],
    ])
  })

  it('ignores a relative XDG_DATA_HOME', async () => {
    const found = await linuxPlatform.candidates(deps({ env: { XDG_DATA_HOME: 'relative' } }))
    expect(found.map((c) => c.root)).toContain('/home/ada/.local/share/Steam')
  })

  it('names the usual data folder once when XDG_DATA_HOME is it or unset', async () => {
    for (const env of [{}, { XDG_DATA_HOME: '/home/ada/.local/share' }]) {
      const roots = (await linuxPlatform.candidates(deps({ env }))).map((c) => c.root)
      expect(roots.filter((r) => r === '/home/ada/.local/share/Steam')).toHaveLength(1)
    }
  })

  it('tells the Steam by where its real path lies, also for a manual root', () => {
    expect(linuxPlatform.variantOf('/home/ada/.local/share/Steam', 'native', deps())).toBe('native')
    expect(
      linuxPlatform.variantOf(
        '/home/ada/.var/app/com.valvesoftware.Steam/data/Steam',
        'manual',
        deps(),
      ),
    ).toBe('flatpak')
    expect(
      linuxPlatform.variantOf('/home/ada/snap/steam/common/.local/share/Steam', 'manual', deps()),
    ).toBe('snap')
    expect(
      linuxPlatform.variantOf('/home/ada/.var/app/com.valvesoftware.SteamX', 'manual', deps()),
    ).toBe('native')
    expect(linuxPlatform.pathsIgnoreCase).toBe(false)
  })

  it('tells Flatpak and snap by the home’s real path too, when /home is a link', () => {
    const linked = deps({ realHome: '/mnt/data/home/ada' })
    expect(
      linuxPlatform.variantOf(
        '/mnt/data/home/ada/.var/app/com.valvesoftware.Steam/.local/share/Steam',
        'flatpak',
        linked,
      ),
    ).toBe('flatpak')
    expect(
      linuxPlatform.variantOf(
        '/mnt/data/home/ada/snap/steam/common/.local/share/Steam',
        'snap',
        linked,
      ),
    ).toBe('snap')
    expect(
      linuxPlatform.variantOf(
        '/mnt/data/home/ada/.var/app/com.valvesoftware.Steam/.local/share/Steam',
        'flatpak',
        deps(),
      ),
    ).toBe('native')
  })

  it('looks for hicolor icons where each Steam keeps its data', () => {
    expect(linuxPlatform.artDirs('/r', 'native', deps({ env: { XDG_DATA_HOME: '/x' } }))).toEqual([
      '/x/icons/hicolor',
      '/home/ada/.local/share/icons/hicolor',
    ])
    expect(linuxPlatform.artDirs('/r', 'native', deps())).toEqual([
      '/home/ada/.local/share/icons/hicolor',
    ])
    expect(linuxPlatform.artDirs('/r', 'flatpak', deps())).toEqual([
      '/home/ada/.var/app/com.valvesoftware.Steam/data/icons/hicolor',
      '/home/ada/.var/app/com.valvesoftware.Steam/.local/share/icons/hicolor',
    ])
    expect(linuxPlatform.artDirs('/r', 'snap', deps())).toEqual([
      '/home/ada/snap/steam/common/.local/share/icons/hicolor',
    ])
  })

  it('starts each Steam by its fixed command, with fixed places to fall back on', () => {
    expect(linuxPlatform.launch(10, 'native')).toEqual({
      kind: 'spawn',
      argv: ['steam', 'steam://rungameid/10'],
      fallbacks: ['/usr/games/steam', '/usr/bin/steam'],
    })
    expect(linuxPlatform.launch(10, 'flatpak')).toEqual({
      kind: 'spawn',
      argv: ['flatpak', 'run', 'com.valvesoftware.Steam', 'steam://rungameid/10'],
      fallbacks: ['/usr/bin/flatpak'],
    })
    expect(linuxPlatform.launch(10, 'snap')).toEqual({
      kind: 'spawn',
      argv: ['snap', 'run', 'steam', 'steam://rungameid/10'],
      fallbacks: ['/usr/bin/snap'],
    })
  })

  it('tells how elecdex was installed', () => {
    expect(linuxPlatform.installKind('/opt/elecdex/elecdex', {}, true)).toBe('deb package')
    expect(
      linuxPlatform.installKind('/tmp/.mount_x/elecdex', { APPIMAGE: '/home/a/e.AppImage' }, true),
    ).toBe('AppImage')
    expect(linuxPlatform.installKind('/x/electron', {}, false)).toBe('development')
  })
})

describe('macOS', () => {
  it('tries settings, then Steam’s own place, and starts through the OS', async () => {
    const found = await darwinPlatform.candidates(
      deps({ home: '/Users/ada', manualRoot: '/Volumes/Games/Steam' }),
    )
    expect(found.map((c) => c.root)).toEqual([
      '/Volumes/Games/Steam',
      '/Users/ada/Library/Application Support/Steam',
    ])
    expect(darwinPlatform.launch(7, 'mac')).toEqual({
      kind: 'external',
      url: 'steam://rungameid/7',
    })
    expect(darwinPlatform.deniedHint).toContain('Privacy & Security')
  })
})

describe('the launch URL', () => {
  it('is built from a positive whole number only', () => {
    expect(runGameUrl(570)).toBe('steam://rungameid/570')
    expect(() => runGameUrl(0)).toThrow()
    expect(() => runGameUrl(1.5)).toThrow()
    expect(() => runGameUrl(Number.NaN)).toThrow()
  })
})

describe('the STEAM sources', () => {
  it('ask which system it is in platform/index.ts alone', () => {
    const root = path.resolve('src/main/steam')
    const files: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) walk(full)
        else if (name.endsWith('.ts')) files.push(full)
      }
    }
    walk(root)
    const asking = files
      .filter((file) => readFileSync(file, 'utf8').includes('process.platform'))
      .map((file) => path.relative(root, file).replace(/\\/g, '/'))
    expect(asking).toEqual(['platform/index.ts'])
  })
})

describe('the page’s rule for case in paths', () => {
  it('says what each platform says', () => {
    expect(pathsIgnoreCaseOn('win32')).toBe(windowsPlatform.pathsIgnoreCase)
    expect(pathsIgnoreCaseOn('darwin')).toBe(darwinPlatform.pathsIgnoreCase)
    expect(pathsIgnoreCaseOn('linux')).toBe(linuxPlatform.pathsIgnoreCase)
  })
})
