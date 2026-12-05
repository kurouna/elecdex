// The demo recorder: an Electron app of its own that records another window with
// Electron's own capture (desktopCapturer + getDisplayMedia + MediaRecorder), so a take
// records itself and nothing outside this repository is needed to make a video.
//
//   electron scripts/demo-recorder.mjs --out=recordings/demo.webm [--title=elecdex]
//                                      [--fps=30] [--bitrate=12000000] [--max-seconds=600]
//
// Started by scripts/demo-record.mjs, not by hand. It prints `recording` once the first
// frames are in and `wrote <file> <bytes>` when it is over, and stops on `stop` typed into
// its standard input, on SIGTERM, or after --max-seconds.
//
// It is a separate app on purpose: elecdex's own renderer is sandboxed with no capture of
// any kind, and the one hidden window that does capture (main/audio/capture-window.ts) is
// the sound's. Nothing here is built into the app or reachable from it - the recorder is a
// tool in scripts/, like the takes it records.
import { createWriteStream, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { app, BrowserWindow, desktopCapturer, ipcMain, session } from 'electron'

const option = (name, fallback) => {
  const found = process.argv.find((a) => a.startsWith(`--${name}=`))
  return found === undefined ? fallback : found.slice(name.length + 3)
}

const out = path.resolve(option('out', 'recordings/demo.webm'))
const title = option('title', 'elecdex')
const fps = Number(option('fps', '30'))
const bitrate = Number(option('bitrate', '12000000'))
const maxSeconds = Number(option('max-seconds', '600'))
// Electron's main process is a GUI program on Windows and never sees its standard input, so
// the word to stop comes as a file beside the recording (demo-record.mjs writes it).
const stopFile = option('stop', `${out}.stop`)

const PAGE = fileURLToPath(new URL('./demo-recorder.html', import.meta.url))
const PARTITION = 'elecdex-demo-recorder'

const say = (text) => {
  process.stdout.write(`${text}\n`)
}

/** The window to record, by its title, waited for: the take opens it after we start. */
async function windowSource() {
  const until = Date.now() + 60_000
  for (;;) {
    const sources = await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: { width: 0, height: 0 },
    })
    const found = sources.find((source) => source.name === title)
    if (found !== undefined) return found
    if (Date.now() > until) throw new Error(`no window called "${title}" after 60 s`)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

async function record() {
  const source = await windowSource()
  mkdirSync(path.dirname(out), { recursive: true })
  const file = createWriteStream(out)
  let bytes = 0
  let started = false

  // Capture is granted to this window alone, as the app grants it to its sound window: a
  // session of our own, and a handler that hands back the one source we were asked for.
  const ses = session.fromPartition(PARTITION)
  const allowed = new Set(['media', 'display-capture'])
  ses.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(allowed.has(permission)),
  )
  ses.setPermissionCheckHandler((_contents, permission) => allowed.has(permission))
  ses.setDisplayMediaRequestHandler((_request, callback) => callback({ video: source }), {
    useSystemPicker: false,
  })

  const win = new BrowserWindow({
    show: false,
    width: 400,
    height: 300,
    webPreferences: {
      session: ses,
      // A page of ours, from disk, with no network and nothing but the recorder in it.
      nodeIntegration: true,
      contextIsolation: false,
      backgroundThrottling: false,
    },
  })

  const done = new Promise((resolve) => {
    ipcMain.on('chunk', (_event, data) => {
      bytes += data.byteLength
      if (!started) {
        started = true
        say('recording')
      }
      file.write(Buffer.from(data))
    })
    ipcMain.on('over', () => {
      file.end(() => {
        say(`wrote ${out} ${bytes}`)
        resolve()
      })
    })
    ipcMain.on('fault', (_event, message) => {
      say(`fault ${message}`)
      file.end(() => resolve())
    })
  })

  await win.loadFile(PAGE)
  win.webContents.send('start', { fps, bitrate })

  let stopping = false
  const stop = () => {
    if (stopping) return
    stopping = true
    win.webContents.send('stop')
  }
  // Ways to end: the stop file appearing, a signal, or the cap.
  const watch = setInterval(() => {
    if (existsSync(stopFile)) stop()
  }, 200)
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
  const cap = setTimeout(stop, maxSeconds * 1000)

  await done
  clearInterval(watch)
  clearTimeout(cap)
  rmSync(stopFile, { force: true })
  win.destroy()
}

/** --check=<file>: what was recorded, read back - its length, its size, and a few frames. */
async function check(file) {
  const ses = session.fromPartition(PARTITION)
  const win = new BrowserWindow({
    show: false,
    width: 400,
    height: 300,
    webPreferences: { session: ses, nodeIntegration: true, contextIsolation: false },
  })
  const answer = new Promise((resolve, reject) => {
    ipcMain.once('checked', (_event, result) => resolve(result))
    ipcMain.once('fault', (_event, message) => reject(new Error(message)))
  })
  await win.loadFile(PAGE)
  win.webContents.send('check', {
    file: pathToFileURL(path.resolve(file)).href,
    frames: 12,
    rate: 4,
  })
  const { seconds, width, height, frames } = await answer
  say(
    `${path.basename(file)}: ${seconds.toFixed(1)} s, ${width}x${height}, ${frames.length} frames`,
  )
  const dir = `${file.slice(0, -5)}-frames`
  mkdirSync(dir, { recursive: true })
  for (const [i, frame] of frames.entries()) {
    const png = Buffer.from(frame.png.split(',')[1], 'base64')
    const name = path.join(dir, `${String(i).padStart(2, '0')}-${frame.at.toFixed(1)}s.png`)
    writeFileSync(name, png)
    say(`frame ${name}`)
  }
  win.destroy()
}

const checking = option('check', '')

app.whenReady().then(
  () =>
    (checking === '' ? record() : check(checking)).then(
      () => app.quit(),
      (error) => {
        say(`fault ${error.message}`)
        app.exit(1)
      },
    ),
  () => app.exit(1),
)
