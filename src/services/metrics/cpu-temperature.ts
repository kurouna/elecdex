import { readdir, readlink } from 'node:fs/promises'
import path from 'node:path'
import type { CpuTemperature } from '@shared/metrics'
import { numberIn, readSysfs } from './sysfs.js'

/**
 * Linux: the CPU's temperature from the driver's own hwmon files, files only, no process.
 *
 * systeminformation runs a shell and `cat` for each reading, and its reading of hwmon drops
 * every line before the first Tdie (on k10temp, the Tctl) and then does not take the Tdie; a
 * temperature file it cannot read counts as 0 °C. A tester's Ryzen 7 2700X showed 0 °C where
 * `sensors` read 58 °C (issue #50). A machine with a driver named here is read here alone, a
 * failed reading being no reading; any other machine keeps systeminformation.
 */

const ROOT = '/sys/class/hwmon'

/** The CPU drivers read here: AMD (k10temp, the out-of-tree zenpower) and Intel (coretemp). */
const AMD = new Set(['k10temp', 'zenpower'])
const INTEL = 'coretemp'
const isCpuDriver = (name: string) => AMD.has(name) || name === INTEL

/** One hwmon chip as read: its driver, and its temperatures in °C, null for one not read. */
export interface HwmonChip {
  name: string
  temps: { label: string; celsius: number | null }[]
}

type Temp = HwmonChip['temps'][number]

const NONE: CpuTemperature = { main: null, max: null }
const round1 = (n: number) => Math.round(n * 10) / 10
const readable = (temps: readonly Temp[]) =>
  temps.map((t) => t.celsius).filter((c): c is number => c !== null)
const labelled = (temps: readonly Temp[], pattern: RegExp) =>
  temps.filter((t) => pattern.test(t.label))

const TDIE = /^tdie$/i
const TCTL = /^tctl$/i
const TCCD = /^tccd\d+$/i
const PACKAGE = /^package id \d+$/i
const CORE = /^core \d+$/i

/**
 * The temperature the chips give: none for a reading that failed, never another sensor standing
 * in for it; null when no chip is a CPU driver known here with a label read here. The maximum is
 * of the sensors read that time.
 */
export function cpuTemperatureOf(chips: readonly HwmonChip[]): CpuTemperature | null {
  const amd = chips.filter((c) => AMD.has(c.name))
  if (amd.length > 0) return amdTemperature(amd)
  const intel = chips.filter((c) => c.name === INTEL)
  if (intel.length > 0) return intelTemperature(intel)
  return null
}

/** A chip's die: its Tdie, else its Tctl. */
const dieOf = (chip: HwmonChip): Temp | undefined =>
  labelled(chip.temps, TDIE)[0] ?? labelled(chip.temps, TCTL)[0]

/**
 * Tdie is the die; Tctl is what the fans are driven by, on some models (the 2700X, the
 * Threadrippers) Tdie plus an offset of 10 to 27 °C. Each chip is a die or a socket: the first
 * is the CPU, and the hottest of them all, or of their chiplets (Tccd<n>), is the maximum.
 */
function amdTemperature(chips: readonly HwmonChip[]): CpuTemperature | null {
  const dies = chips.map(dieOf).filter((d): d is Temp => d !== undefined)
  const [first] = dies
  if (first === undefined) return null
  if (first.celsius === null) return NONE
  const all = readable([...dies, ...chips.flatMap((c) => labelled(c.temps, TCCD))])
  return { main: round1(first.celsius), max: round1(Math.max(...all)) }
}

/**
 * A chip a socket: package 0 is the CPU, whichever hwmon it was given; without a package, the
 * cores' mean, none when a core failed (the others' mean would stand in for it). The hottest
 * package or core (performance and efficiency alike) is the maximum.
 */
function intelTemperature(chips: readonly HwmonChip[]): CpuTemperature | null {
  const temps = chips.flatMap((c) => c.temps)
  const packageId = (t: Temp) => Number(t.label.replace(/\D+/g, ''))
  const packages = labelled(temps, PACKAGE).sort((a, b) => packageId(a) - packageId(b))
  const cores = labelled(temps, CORE)
  if (packages.length === 0 && cores.length === 0) return null
  const [first] = packages
  const main = first === undefined ? meanOfAll(cores) : first.celsius
  if (main === null) return NONE
  return { main: round1(main), max: round1(Math.max(...readable([...packages, ...cores]))) }
}

/** The mean of the temperatures, or null when there is none or one of them was not read. */
function meanOfAll(temps: readonly Temp[]): number | null {
  const values = readable(temps)
  if (values.length === 0 || values.length < temps.length) return null
  return values.reduce((sum, c) => sum + c, 0) / values.length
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

/** What the reader reads with: node:fs, or a test's folders. A file or link it cannot read is null. */
export interface HwmonFs {
  readdir(dir: string): Promise<string[]>
  readFile(file: string): Promise<string | null>
  readlink(file: string): Promise<string | null>
}

const nodeFs: HwmonFs = {
  readdir: (dir) => readdir(dir),
  readFile: readSysfs,
  readlink: (file) => readlink(file).catch(() => null),
}

/** One temperature of a CPU chip: which chip, its label, and the file its reading is in. */
interface Sensor {
  chip: number
  name: string
  label: string
  input: string
}

/** The labels read of each driver: the ones cpuTemperatureOf uses. */
const isUsed = (name: string, label: string) =>
  AMD.has(name)
    ? [TDIE, TCTL, TCCD].some((p) => p.test(label))
    : [PACKAGE, CORE].some((p) => p.test(label))

/** Numbered sysfs entries (hwmon2, temp10_label) in their numbers' order, never as text. */
const byNumber = (a: string, b: string) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0])

/**
 * The CPU chips' sensors, found by reading every chip's `name` and only a CPU driver's labels,
 * keeping the labels used. Labels and drivers stay put while the system runs, so this is done
 * once, and again only when nothing can be read or none was found (CpuTemperatureReader).
 */
async function findSensors(fs: HwmonFs, root: string): Promise<Sensor[]> {
  const entries = await fs.readdir(root).catch(() => [] as string[])
  const hwmons = entries.filter((e) => /^hwmon\d+$/.test(e)).sort(byNumber)
  const chips: { device: string | null; sensors: Sensor[] }[] = []
  for (const [chip, hwmon] of hwmons.entries()) {
    const dir = path.posix.join(root, hwmon)
    const name = (await fs.readFile(path.posix.join(dir, 'name')))?.trim() ?? ''
    if (!isCpuDriver(name)) continue
    const sensors = await chipSensors(fs, dir, chip, name)
    if (sensors.length > 0) chips.push({ device: await deviceOf(fs, dir), sensors })
  }
  return chips.sort(bySocket).flatMap((c) => c.sensors)
}

/** The chip's device: an AMD die's PCI function, 0000:00:18.3 on socket 0, 0000:00:19.3 on 1. */
async function deviceOf(fs: HwmonFs, dir: string): Promise<string | null> {
  const link = await fs.readlink(path.posix.join(dir, 'device'))
  return link === null ? null : path.posix.basename(link)
}

/**
 * Socket 0 first: the hwmon numbers follow the order the drivers bound, which need not be the
 * sockets'. PCI addresses are fixed-width hex, so they sort as text; a chip with no device goes
 * after them in its hwmon order (the sort is stable).
 */
function bySocket(a: { device: string | null }, b: { device: string | null }): number {
  const [x, y] = [a.device ?? '~', b.device ?? '~']
  return Number(x > y) - Number(x < y)
}

async function chipSensors(fs: HwmonFs, dir: string, chip: number, name: string) {
  const files = await fs.readdir(dir).catch(() => [] as string[])
  const labels = files.filter((f) => /^temp\d+_label$/.test(f)).sort(byNumber)
  const own: Sensor[] = []
  for (const file of labels) {
    const label = (await fs.readFile(path.posix.join(dir, file)))?.trim() ?? ''
    const input = path.posix.join(dir, file.replace(/_label$/, '_input'))
    if (isUsed(name, label)) own.push({ chip, name, label, input })
  }
  // k10temp before Linux 5.6 labels nothing on a model with no offset: its one input is Tctl.
  if (labels.length === 0 && AMD.has(name) && files.includes('temp1_input')) {
    own.push({ chip, name, label: 'Tctl', input: path.posix.join(dir, 'temp1_input') })
  }
  if (!AMD.has(name)) return own
  // An AMD chip is read only by its die, and one with a Tdie keeps no Tctl: the Tctl is never
  // shown, not even for a Tdie that failed.
  const hasTdie = own.some((s) => TDIE.test(s.label))
  if (!hasTdie && !own.some((s) => TCTL.test(s.label))) return []
  return hasTdie ? own.filter((s) => !TCTL.test(s.label)) : own
}

/** When the sensors are looked for again: not, at the next reading, or every few minutes. */
type LookFor = 'no' | 'next' | 'later'

const sameInputs = (a: readonly Sensor[], b: readonly Sensor[]) =>
  a.length === b.length && a.every((s, i) => s.input === b[i]?.input)

/**
 * The CPU temperature, read every few seconds: on Linux the CPU driver's hwmon files where it is
 * one known here, a failed reading being no reading; else systeminformation. The sensors are
 * found once and found again at the next reading when none of them can be read (a driver
 * reloaded under another hwmon number). Found the same, they go on failing (a driver answering
 * EIO) and are looked for only every few minutes. systeminformation, which starts processes
 * each time, is no longer asked once it has answered nothing a few times running. Every
 * LOOK_AGAIN_EVERY readings (5 minutes at 5 s, while the reading is subscribed), the sensors are
 * looked for again if none was found (a driver loaded after elecdex started) or they failed, and
 * systeminformation, if given up on, is asked once more.
 */
export class CpuTemperatureReader {
  static readonly GIVE_UP_AFTER = 3
  static readonly LOOK_AGAIN_EVERY = 60

  readonly #fs: HwmonFs | null
  readonly #root: string
  readonly #systemInformation: () => Promise<{ main: unknown; max: unknown }>
  #sensors: Sensor[] | null = null
  #lookFor: LookFor = 'no'
  #emptyAnswers = 0
  #readings = 0

  /** `hwmon` is null off Linux; `systemInformation` is si.cpuTemperature. */
  constructor(deps: {
    hwmon: HwmonFs | 'node' | null
    systemInformation: () => Promise<{ main: unknown; max: unknown }>
    root?: string
  }) {
    this.#fs = deps.hwmon === 'node' ? nodeFs : deps.hwmon
    this.#root = deps.root ?? ROOT
    this.#systemInformation = deps.systemInformation
  }

  async read(): Promise<CpuTemperature> {
    this.#readings += 1
    const lookAgain = this.#readings % CpuTemperatureReader.LOOK_AGAIN_EVERY === 0
    if (this.#fs !== null) {
      const sensors = await this.#sensorsNow(this.#fs, lookAgain)
      if (sensors.length > 0) {
        // Read here: systeminformation, if asked again later, starts with a clean count.
        this.#emptyAnswers = 0
        return this.#readSensors(this.#fs, sensors)
      }
    }
    return this.#askSystemInformation(lookAgain)
  }

  /** The sensors, looked for first when none were yet, or when it is time to look again. */
  async #sensorsNow(fs: HwmonFs, lookAgain: boolean): Promise<Sensor[]> {
    const due = this.#lookFor === 'next' || (this.#lookFor === 'later' && lookAgain)
    if (this.#sensors !== null && !due) return this.#sensors
    const found = await findSensors(fs, this.#root)
    // The same sensors that failed would fail again: look every few minutes, not every reading.
    const same = this.#sensors !== null && sameInputs(found, this.#sensors)
    this.#lookFor = found.length === 0 || same ? 'later' : 'no'
    this.#sensors = found
    return found
  }

  async #readSensors(fs: HwmonFs, sensors: readonly Sensor[]): Promise<CpuTemperature> {
    const values = (await Promise.all(sensors.map((s) => fs.readFile(s.input)))).map((text) => {
      const value = numberIn(text)
      return value === null ? null : value / 1000
    })
    // Nothing readable: the chips may have gone (a driver reloaded), so look again next time,
    // unless they were looked for since they failed and found the same.
    if (values.some((v) => v !== null)) this.#lookFor = 'no'
    else if (this.#lookFor === 'no') this.#lookFor = 'next'
    const chips = new Map<number, HwmonChip>()
    sensors.forEach((sensor, i) => {
      const chip = chips.get(sensor.chip) ?? { name: sensor.name, temps: [] }
      chip.temps.push({ label: sensor.label, celsius: values[i] ?? null })
      chips.set(sensor.chip, chip)
    })
    return cpuTemperatureOf([...chips.values()]) ?? NONE
  }

  async #askSystemInformation(lookAgain: boolean): Promise<CpuTemperature> {
    const givenUp = this.#emptyAnswers >= CpuTemperatureReader.GIVE_UP_AFTER
    if (givenUp && !lookAgain) return NONE
    const answer = fromSystemInformation(await this.#systemInformation())
    this.#emptyAnswers = answer.main === null ? this.#emptyAnswers + 1 : 0
    return answer
  }
}
