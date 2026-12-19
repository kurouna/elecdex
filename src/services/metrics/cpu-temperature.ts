import { readdir } from 'node:fs/promises'
import path from 'node:path'
import type { CpuTemperature } from '@shared/metrics'
import { numberIn, readSysfs } from './sysfs.js'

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
const isCpuDriver = (name: string) => AMD.has(name) || name === INTEL

/** One hwmon chip as read: its driver, and its labelled temperatures in °C. */
export interface HwmonChip {
  name: string
  temps: { label: string; celsius: number }[]
}

const round1 = (n: number) => Math.round(n * 10) / 10
const labelled = (temps: HwmonChip['temps'], pattern: RegExp) =>
  temps.filter((t) => pattern.test(t.label))

/** The temperature the chips give, or null when none of them is a CPU driver known here. */
export function cpuTemperatureOf(chips: readonly HwmonChip[]): CpuTemperature | null {
  const amd = chips.filter((c) => AMD.has(c.name))
  if (amd.length > 0) return amdTemperature(amd)
  const intel = chips.filter((c) => c.name === INTEL)
  if (intel.length > 0) return intelTemperature(intel)
  return null
}

/**
 * Tdie is the die; Tctl is what the fans are driven by, on some models (the 2700X, the
 * Threadrippers) Tdie plus an offset of 10 to 27 °C. Each chip is a die or a socket: the first
 * is the CPU, and the hottest of them all, or of their chiplets (Tccd<n>), is the maximum.
 */
function amdTemperature(chips: readonly HwmonChip[]): CpuTemperature | null {
  const dies = chips.flatMap((c) => {
    const die = labelled(c.temps, /^tdie$/i)[0] ?? labelled(c.temps, /^tctl$/i)[0]
    return die === undefined ? [] : [die.celsius]
  })
  const [main] = dies
  if (main === undefined) return null
  const chiplets = chips.flatMap((c) => labelled(c.temps, /^tccd\d+$/i).map((t) => t.celsius))
  return { main: round1(main), max: round1(Math.max(...dies, ...chiplets)) }
}

/**
 * A chip a socket: package 0 is the CPU, whichever hwmon it was given; without a package, the
 * cores' mean. The hottest package or core (performance and efficiency alike) is the maximum.
 */
function intelTemperature(chips: readonly HwmonChip[]): CpuTemperature | null {
  const temps = chips.flatMap((c) => c.temps)
  const packages = labelled(temps, /^package id \d+$/i)
    .map((t) => ({ id: Number(t.label.replace(/\D+/g, '')), celsius: t.celsius }))
    .sort((a, b) => a.id - b.id)
    .map((t) => t.celsius)
  const cores = labelled(temps, /^core \d+$/i).map((t) => t.celsius)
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

/** What the reader reads with: node:fs, or a test's folders. A file it cannot read is null. */
export interface HwmonFs {
  readdir(dir: string): Promise<string[]>
  readFile(file: string): Promise<string | null>
}

const nodeFs: HwmonFs = { readdir: (dir) => readdir(dir), readFile: readSysfs }

/** One temperature of a CPU chip: which chip, its label, and the file its reading is in. */
interface Sensor {
  chip: number
  name: string
  label: string
  input: string
}

/**
 * The CPU chips' sensors, found by reading every chip's `name` and only a CPU driver's labels.
 * Labels and drivers stay put while the system runs, so this is done once, and again only when
 * nothing can be read or none was found (CpuTemperatureReader). An AMD chip with a Tdie keeps no
 * Tctl, which would stand in for a Tdie that failed one reading, 10 to 27 °C high.
 */
async function findSensors(fs: HwmonFs, root: string): Promise<Sensor[]> {
  const entries = await fs.readdir(root).catch(() => [] as string[])
  const hwmons = entries
    .filter((e) => /^hwmon\d+$/.test(e))
    .sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)))
  const sensors: Sensor[] = []
  for (const [chip, hwmon] of hwmons.entries()) {
    const dir = path.posix.join(root, hwmon)
    const name = (await fs.readFile(path.posix.join(dir, 'name')))?.trim() ?? ''
    if (!isCpuDriver(name)) continue
    const files = await fs.readdir(dir).catch(() => [] as string[])
    const labels = files.filter((f) => /^temp\d+_label$/.test(f)).sort()
    for (const file of labels) {
      const label = (await fs.readFile(path.posix.join(dir, file)))?.trim() ?? ''
      const input = path.posix.join(dir, file.replace(/_label$/, '_input'))
      if (label !== '') sensors.push({ chip, name, label, input })
    }
    const own = sensors.filter((s) => s.chip === chip)
    if (AMD.has(name) && own.some((s) => /^tdie$/i.test(s.label))) {
      const tctl = own.find((s) => /^tctl$/i.test(s.label))
      if (tctl !== undefined) sensors.splice(sensors.indexOf(tctl), 1)
    }
    // k10temp before Linux 5.6 labels nothing on a model with no offset: its one input is Tctl.
    if (labels.length === 0 && AMD.has(name) && files.includes('temp1_input')) {
      sensors.push({ chip, name, label: 'Tctl', input: path.posix.join(dir, 'temp1_input') })
    }
  }
  return sensors
}

/**
 * The CPU temperature, read every few seconds: on Linux the CPU driver's hwmon files where it is
 * one known here, else systeminformation. The sensors are found once and found again when none
 * of them can be read (a driver reloaded under another hwmon number; a few file reads).
 * systeminformation, which starts processes each time, is no longer asked once it has answered
 * nothing a few times running. Every LOOK_AGAIN_EVERY readings (5 minutes at 5 s, while the
 * reading is subscribed), for a driver loaded after elecdex started, the sensors are looked for
 * again if none was found, and systeminformation, if given up on, is asked once more.
 */
export class CpuTemperatureReader {
  static readonly GIVE_UP_AFTER = 3
  static readonly LOOK_AGAIN_EVERY = 60

  readonly #fs: HwmonFs | null
  readonly #root: string
  readonly #systemInformation: () => Promise<{ main: unknown; max: unknown }>
  #sensors: Sensor[] | null = null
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
    if (lookAgain && this.#sensors?.length === 0) this.#sensors = null
    const own = this.#fs === null ? null : await this.#readHwmon(this.#fs)
    if (own !== null) {
      this.#emptyAnswers = 0
      return own
    }
    const givenUp = this.#emptyAnswers >= CpuTemperatureReader.GIVE_UP_AFTER
    if (givenUp && !lookAgain) return { main: null, max: null }
    const answer = fromSystemInformation(await this.#systemInformation())
    this.#emptyAnswers = answer.main === null ? this.#emptyAnswers + 1 : 0
    return answer
  }

  async #readHwmon(fs: HwmonFs): Promise<CpuTemperature | null> {
    this.#sensors ??= await findSensors(fs, this.#root)
    const sensors = this.#sensors
    if (sensors.length === 0) return null
    const readings = await Promise.all(sensors.map((s) => fs.readFile(s.input)))
    const chips = new Map<number, HwmonChip>()
    sensors.forEach((sensor, i) => {
      const value = numberIn(readings[i] ?? null)
      if (value === null) return
      const chip = chips.get(sensor.chip) ?? { name: sensor.name, temps: [] }
      chip.temps.push({ label: sensor.label, celsius: value / 1000 })
      chips.set(sensor.chip, chip)
    })
    // Nothing readable: the chips may have gone (a driver reloaded), so look again next time.
    if (chips.size === 0) this.#sensors = null
    return cpuTemperatureOf([...chips.values()])
  }
}
