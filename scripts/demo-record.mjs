/**
 * Recording a take from inside the repository: `--record` on any demo starts
 * scripts/demo-recorder.mjs, an Electron app of its own that captures the take's window with
 * Electron's own capture (desktopCapturer, getDisplayMedia, MediaRecorder) and writes a WebM.
 *
 * No screen recorder, no window to aim by hand, and the same video every run. The take still
 * waits out its `--lead` first, so the recording opens on a settled window; `--lead=2` is
 * plenty when nobody has to press anything.
 *
 * WebM (VP9) is what Chromium records. YouTube and most editors take it as it is; X wants MP4,
 * so convert there (`ffmpeg -i demo.webm -c:v libx264 -crf 18 -pix_fmt yuv420p demo.mp4`).
 */
import { spawn } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const RECORDER = fileURLToPath(new URL('./demo-recorder.mjs', import.meta.url))

/** A name for a take's recording, with the day and the time in it. */
export function recordingPath(name, given) {
  if (given !== undefined && given !== '') return path.resolve(given)
  const when = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  return path.resolve('recordings', `${name}-${when}.webm`)
}

/**
 * Starts the recorder on the window called `title` and waits until it is recording. Answers
 * what stops it; stopping waits for the file to be closed and tells how big it is.
 */
export async function startRecording({ out, title = 'elecdex', fps = 30, bitrate = 12_000_000 }) {
  const child = spawn(
    require('electron'),
    [
      RECORDER,
      `--out=${out}`,
      `--title=${title}`,
      `--fps=${fps}`,
      `--bitrate=${bitrate}`,
      '--max-seconds=900',
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  const stopFile = `${out}.stop`
  rmSync(stopFile, { force: true })
  let said = ''
  const lines = (text) => {
    said += text
  }
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', lines)
  const ended = new Promise((resolve) => child.once('exit', resolve))

  const waitFor = async (what, seconds) => {
    const until = Date.now() + seconds * 1000
    while (!said.includes(what)) {
      if (Date.now() > until) throw new Error(`the recorder never said "${what}"`)
      if (said.includes('fault')) throw new Error(said.trim())
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }

  await waitFor('recording', 90)

  return {
    file: out,
    async stop() {
      if (child.exitCode !== null) return
      // A file, not a line on its standard input: Electron's main process is a GUI program
      // on Windows and never reads one.
      writeFileSync(stopFile, 'stop')
      await Promise.race([
        ended,
        new Promise((resolve) => setTimeout(resolve, 15_000)).then(() => child.kill()),
      ])
      await ended
      rmSync(stopFile, { force: true })
    },
    /** How the recording went, for the take to print: the file and its size. */
    said: () => said.trim().split('\n').at(-1) ?? '',
  }
}
