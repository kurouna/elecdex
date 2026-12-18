import path from 'node:path'
import type { SteamFs, SteamStat } from '../../src/main/steam/fs.js'

/**
 * A disk in memory for the STEAM tests (docs/steam.md §15): never the machine's Steam, registry
 * or home. Paths are this system's, under a made-up root; links are followed by realpath.
 */
type Node =
  | { kind: 'file'; data: Buffer; mtimeMs: number; mode: number }
  | { kind: 'dir' }
  | { kind: 'link'; to: string }

export const FAKE = path.resolve('/fake-steam-test')
export const at = (...parts: string[]) => path.join(FAKE, ...parts)

export class MemoryFs implements SteamFs {
  readonly nodes = new Map<string, Node>()
  readonly reads: string[] = []
  clock = 1000
  denied = new Set<string>()
  /** Files that can be looked at but not read now, as one Steam holds open on Windows (EBUSY). */
  busy = new Set<string>()

  file(file: string, data: string | Buffer, mode = 0o644): this {
    this.#parents(file)
    this.clock += 1
    this.nodes.set(path.normalize(file), {
      kind: 'file',
      data: typeof data === 'string' ? Buffer.from(data) : data,
      mtimeMs: this.clock,
      mode,
    })
    return this
  }

  dir(dir: string): this {
    this.#parents(dir)
    this.nodes.set(path.normalize(dir), { kind: 'dir' })
    return this
  }

  link(from: string, to: string): this {
    this.#parents(from)
    this.nodes.set(path.normalize(from), { kind: 'link', to: path.normalize(to) })
    return this
  }

  remove(target: string): this {
    const key = path.normalize(target)
    for (const name of [...this.nodes.keys()]) {
      if (name === key || name.startsWith(key + path.sep)) this.nodes.delete(name)
    }
    return this
  }

  #parents(target: string): void {
    let dir = path.dirname(path.normalize(target))
    while (!this.nodes.has(dir) && dir !== path.dirname(dir)) {
      this.nodes.set(dir, { kind: 'dir' })
      dir = path.dirname(dir)
    }
  }

  /** The path with every link along it followed. */
  #resolve(target: string, depth = 0): string {
    if (depth > 16) throw Object.assign(new Error('loop'), { code: 'ELOOP' })
    const parts = path.normalize(target).split(path.sep)
    let current = parts[0] === '' ? path.sep : `${parts[0]}${path.sep}`
    for (const part of parts.slice(1)) {
      if (part === '') continue
      current = path.join(current, part)
      if (this.denied.has(current)) throw Object.assign(new Error('denied'), { code: 'EPERM' })
      const node = this.nodes.get(current)
      if (node?.kind === 'link') current = this.#resolve(node.to, depth + 1)
    }
    return current
  }

  #node(target: string): Node {
    const node = this.nodes.get(this.#resolve(target))
    if (node === undefined) throw Object.assign(new Error(`ENOENT ${target}`), { code: 'ENOENT' })
    return node
  }

  async readFile(file: string): Promise<Buffer> {
    if (this.busy.has(path.normalize(file)))
      throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    const node = this.#node(file)
    if (node.kind !== 'file') throw Object.assign(new Error('EISDIR'), { code: 'EISDIR' })
    this.reads.push(path.normalize(file))
    return node.data
  }

  async stat(file: string): Promise<SteamStat> {
    const node = this.#node(file)
    return node.kind === 'file'
      ? {
          isFile: true,
          isDirectory: false,
          size: node.data.length,
          mtimeMs: node.mtimeMs,
          mode: node.mode,
        }
      : { isFile: false, isDirectory: true, size: 0, mtimeMs: 0, mode: 0o755 }
  }

  async realpath(file: string): Promise<string> {
    const real = this.#resolve(file)
    if (!this.nodes.has(real)) throw Object.assign(new Error(`ENOENT ${file}`), { code: 'ENOENT' })
    return real
  }

  async readdir(dir: string): Promise<string[]> {
    const real = this.#resolve(dir)
    if (this.#node(real).kind !== 'dir')
      throw Object.assign(new Error('ENOTDIR'), { code: 'ENOTDIR' })
    return [...this.nodes.keys()]
      .filter((name) => path.dirname(name) === real && name !== real)
      .map((name) => path.basename(name))
  }
}

/** A made-up game's manifest. Every name in these tests is invented. */
export function acf(
  appid: number,
  name: string,
  {
    flags = 4,
    lastPlayed = 0,
    size = 1000,
    depots = true,
    installdir = name.replace(/\W/g, ''),
    language = '',
  } = {},
): string {
  return `"AppState"
{
\t"appid"\t\t"${appid}"
\t"name"\t\t"${name}"
\t"StateFlags"\t\t"${flags}"
\t"installdir"\t\t"${installdir}"
\t"LastPlayed"\t\t"${lastPlayed}"
\t"SizeOnDisk"\t\t"${size}"
${language === '' ? '' : `\t"UserConfig"\n\t{\n\t\t"language"\t\t"${language}"\n\t}\n`}${depots ? `\t"InstalledDepots"\n\t{\n\t\t"${appid + 1}"\n\t\t{\n\t\t\t"manifest"\t\t"123"\n\t\t}\n\t}` : '\t"InstalledDepots"\n\t{\n\t}'}
}
`
}

/** A libraryfolders.vdf in the new form, its folders escaped as Steam writes them. */
export function libraryFolders(...folders: string[]): string {
  const entries = folders
    .map(
      (folder, i) =>
        `\t"${i}"\n\t{\n\t\t"path"\t\t"${folder.replace(/\\/g, '\\\\')}"\n\t\t"apps"\n\t\t{\n\t\t}\n\t}`,
    )
    .join('\n')
  return `"libraryfolders"\n{\n${entries}\n}\n`
}

/** A Steam root with its own library and the games given. */
export function steamRoot(
  fs: MemoryFs,
  root: string,
  games: string[] = [],
  libraries: string[] = [],
): void {
  fs.file(path.join(root, 'steamapps', 'libraryfolders.vdf'), libraryFolders(root, ...libraries))
  for (const [i, text] of games.entries()) {
    const appid = Number(/"appid"\s+"(\d+)"/.exec(text)?.[1] ?? 1000 + i)
    fs.file(path.join(root, 'steamapps', `appmanifest_${appid}.acf`), text)
  }
}

/** A JPEG header of a given size (no picture data: only what jpegSize reads). */
export function jpegOf(width: number, height: number): Buffer {
  return Buffer.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x04,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x03,
    0x01,
    0x22,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01,
    0xff,
    0xd9,
  ])
}
