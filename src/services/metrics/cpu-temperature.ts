import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { CpuTemperature } from '@shared/metrics'

/**
 * Linux: the CPU's temperature from the driver's own hwmon files, files only, no process.
 *
 * systeminformation runs a shell and `cat` for each reading, and its reading of hwmon drops an
 * AMD Ryzen's Tctl once a Tdie appears and then uses neither; a temperature file it cannot read
 * counts as 0 °C. A tester's Ryzen 7 2700X showed 0 °C where `sensors` read 58 °C (issue #50).
 * The drivers named here are read directly; any other machine keeps systeminformation.
 */

const ROOT = '/sys/class/hwmon'

/** The CPU drivers read here: AMD (k10temp, the out-of-tree zenpower) and Intel (coretemp). */
const AMD = new Set(['k10temp', 'zenpower'])
const INTEL = 'coretemp'

/** One hwmon chip as read: its driver, and its labelled temperatures in °C. */
export interface HwmonChip {
  name: string
  temps: { label: string; celsius: number }[]
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** The temperature the chips give, or null when none of them is a CPU driver known here. */
export function cpuTemperatureOf(chips: readonly HwmonChip[]): CpuTemperature | null {
  const amd = chips.filter((c) => AMD.has(c.name)).flatMap((c) => c.temps)
  if (amd.length > 0) return amdTemperature(amd)
  const intel = chips.filter((c) => c.name === INTEL).flatMap((c) => c.temps)
  if (intel.length > 0) return intelTemperature(intel)
  return null
}

/**
 * Tdie is the die; Tctl is what the fans are driven by, on some models (the 2700X, the
 * Threadrippers) Tdie plus an offset of 10 to 27 °C. Tccd<n> are the chiplets, for the maximum.
 */
function amdTemperature(temps: HwmonChip['temps']): CpuTemperature | null {
  const named = (label: string) => temps.find((t) => t.label.toLowerCase() === label)?.celsius
  const main = named('tdie') ?? named('tctl')
  if (main === undefined) return null
  const chiplets = temps.filter((t) => /^tccd\d+$/i.test(t.label)).map((t) => t.celsius)
  return { main: round1(main), max: round1(Math.max(main, ...chiplets)) }
}

/** The first package (socket) is the CPU; without one, the cores' mean. The hottest is the max. */
function intelTemperature(temps: HwmonChip['temps']): CpuTemperature | null {
  const packages = temps.filter((t) => /^package id \d+$/i.test(t.label)).map((t) => t.celsius)
  const cores = temps.filter((t) => /^core \d+$/i.test(t.label)).map((t) => t.celsius)
  const all = [...packages, ...cores]
  if (all.length === 0) return null
  const main = packages[0] ?? cores.reduce((sum, c) => sum + c, 0) / cores.length
  return { main: round1(main), max: round1(Math.max(...all)) }
}

/**
 * systeminformation's answer, for a machine whose driver is not read here. It counts a file it
 * cannot read as 0 °C, and no CPU that is running reads 0 °C: a 0 is no reading.
 */
export function fromSystemInformation(t: { main: unknown; max: unknown }): CpuTemperature {
  const above = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
  const main = above(t.main)
  return { main, max: main === null ? null : (above(t.max) ?? main) }
}

/** What the reader reads with: node:fs, or a test's folders. */
export interface HwmonFs {
  readdir(dir: string): Promise<string[]>
  readFile(file: string): Promise<string>
}

const nodeFs: HwmonFs = {
  readdir: (dir) => readdir(dir),
  readFile: (file) => readFile(file, 'utf8'),
}

const orNull = async (read: Promise<string>): Promise<string | null> => read.catch(() => null)

/** A millidegree reading as °C; a file that is unreadable, empty or not a number is no reading. */
function celsius(raw: string | null): number | null {
  const text = raw?.trim() ?? ''
  if (!/^-?\d+$/.test(text)) return null
  return Number(text) / 1000
}

/** The labelled temperatures of each chip whose driver is one read here, in hwmon order. */
export async function readHwmon(fs: HwmonFs = nodeFs, root = ROOT): Promise<HwmonChip[]> {
  const entries = await fs.readdir(root).catch(() => [] as string[])
  const hwmons = entries
    .filter((e) => /^hwmon\d+$/.test(e))
    .sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)))
  const chips: HwmonChip[] = []
  for (const hwmon of hwmons) {
    const dir = path.posix.join(root, hwmon)
    const name = (await orNull(fs.readFile(path.posix.join(dir, 'name'))))?.trim() ?? ''
    if (!AMD.has(name) && name !== INTEL) continue
    chips.push({ name, temps: await readTemps(fs, dir) })
  }
  return chips
}

async function readTemps(fs: HwmonFs, dir: string): Promise<HwmonChip['temps']> {
  const files = await fs.readdir(dir).catch(() => [] as string[])
  const labels = files.filter((f) => /^temp\d+_label$/.test(f)).sort()
  const temps: HwmonChip['temps'] = []
  for (const file of labels) {
    const label = (await orNull(fs.readFile(path.posix.join(dir, file))))?.trim() ?? ''
    const reading = celsius(
      await orNull(fs.readFile(path.posix.join(dir, file.replace(/_label$/, '_input')))),
    )
    if (label !== '' && reading !== null) temps.push({ label, celsius: reading })
  }
  return temps
}
