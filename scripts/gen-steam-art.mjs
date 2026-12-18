/**
 * Made-up pictures for the STEAM pane's screenshot (docs/steam.md §16): one icon a made-up game,
 * drawn here from simple shapes, so no picture of a real game, nor Valve's, ever enters the
 * repository. Written to tests/fixtures/steam/<appid>_icon.png, RGBA PNGs with their own alpha
 * (the launcher's mask look). `npm run gen:steam-art`; the output is committed.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { deflateSync } from 'node:zlib'

const OUT = path.resolve('tests/fixtures/steam')
const SIZE = 64

/** The made-up games of the shot, each with the shape its icon is drawn from. */
export const STEAM_SHOT_GAMES = [
  { appid: 1010, name: 'Hollow Lantern', shape: 'lantern' },
  { appid: 1020, name: 'Orbit Drift', shape: 'ring' },
  { appid: 1030, name: 'Paper Kites', shape: 'diamond' },
  { appid: 1040, name: 'Rust Bloom', shape: 'flower' },
  { appid: 1050, name: 'Quiet Harbor', shape: 'waves' },
  { appid: 1060, name: 'Velvet Signal', shape: 'bars' },
  { appid: 1070, name: 'Glacier Line', shape: 'peaks' },
  { appid: 1080, name: 'Tinker Reef', shape: 'gear' },
  { appid: 1090, name: 'Moth Circuit', shape: 'wings' },
  { appid: 1100, name: 'Salt Meridian', shape: 'cross' },
]

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (bytes) => {
  let c = 0xffffffff
  for (const b of bytes) c = (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'ascii')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, tail])
}
function png(pixels) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(SIZE, 0)
  ihdr.writeUInt32BE(SIZE, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
  for (let y = 0; y < SIZE; y++)
    pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** How opaque, and how light, each shape is at a point (centred, -1..1). */
const SHAPES = {
  lantern: (x, y) =>
    Math.abs(x) < 0.45 - 0.2 * Math.abs(y) && Math.abs(y) < 0.8
      ? 0.5 + 0.5 * (1 - Math.hypot(x, y))
      : 0,
  ring: (x, y) => {
    const r = Math.hypot(x, y)
    return (r > 0.55 && r < 0.75) || r < 0.2 ? 1 - r * 0.6 : 0
  },
  diamond: (x, y) => (Math.abs(x) + Math.abs(y) < 0.85 ? 0.4 + 0.6 * (y < 0 ? 1 : 0.6) : 0),
  flower: (x, y) => {
    const r = Math.hypot(x, y)
    const a = Math.atan2(y, x)
    return r < 0.5 + 0.3 * Math.cos(5 * a) ? 1 - r * 0.7 : 0
  },
  waves: (x, y) =>
    Math.abs(Math.sin(x * 6) * 0.15 - y + 0.3 * Math.round(y / 0.3)) < 0.08 && Math.abs(y) < 0.75
      ? 0.9
      : 0,
  bars: (x, y) =>
    Math.abs(y) < 0.8 &&
    Math.floor((x + 1) * 4) % 2 === 0 &&
    y > -0.8 + Math.abs(Math.sin(x * 3)) * 0.9
      ? 0.5 + (0.5 * (y + 1)) / 2
      : 0,
  peaks: (x, y) =>
    y > -0.7 + Math.abs(((x * 2 + 2) % 1) - 0.5) * 2 && y < 0.7 ? 0.4 + 0.6 * (0.7 - y) : 0,
  gear: (x, y) => {
    const r = Math.hypot(x, y)
    const a = Math.atan2(y, x)
    return r < 0.62 + (Math.cos(8 * a) > 0 ? 0.18 : 0) && r > 0.25 ? 0.9 - r * 0.4 : 0
  },
  wings: (x, y) =>
    Math.hypot(Math.abs(x) - 0.4, y * 1.4) < 0.45 || (Math.abs(x) < 0.08 && Math.abs(y) < 0.7)
      ? 0.8 - Math.abs(x) * 0.3
      : 0,
  cross: (x, y) =>
    (Math.abs(x) < 0.18 || Math.abs(y) < 0.18) && Math.hypot(x, y) < 0.85
      ? 0.95 - Math.hypot(x, y) * 0.4
      : 0,
}

function draw(shape) {
  const pixels = Buffer.alloc(SIZE * SIZE * 4)
  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      const light = SHAPES[shape]((px + 0.5) / (SIZE / 2) - 1, (py + 0.5) / (SIZE / 2) - 1)
      const at = (py * SIZE + px) * 4
      const v = Math.round(Math.max(0, Math.min(1, light)) * 255)
      pixels.set([v, Math.round(v * 0.8), Math.round(v * 0.55), light > 0 ? 255 : 0], at)
    }
  }
  return png(pixels)
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll('\\', '/')}`) {
  mkdirSync(OUT, { recursive: true })
  for (const game of STEAM_SHOT_GAMES)
    writeFileSync(path.join(OUT, `${game.appid}_icon.png`), draw(game.shape))
  console.log(
    `gen-steam-art: ${STEAM_SHOT_GAMES.length} icons -> ${path.relative(process.cwd(), OUT)}`,
  )
}
