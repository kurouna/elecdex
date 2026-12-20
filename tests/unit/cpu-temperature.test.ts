import { describe, expect, it } from 'vitest'
import {
  CpuTemperatureReader,
  cpuTemperatureOf,
  fromSystemInformation,
  type HwmonFs,
} from '../../src/services/metrics/cpu-temperature.js'

const h = '/sys/class/hwmon'

/**
 * A made-up /sys/class/hwmon: file path to content, null for a file that cannot be read. Files
 * may be changed between readings, and every file read is noted.
 */
function sysfs(given: Record<string, string | null>) {
  const files = { ...given }
  const read: string[] = []
  const fs: HwmonFs = {
    async readdir(dir) {
      const prefix = `${dir}/`
      const names = Object.keys(files)
        .filter((f) => f.startsWith(prefix))
        .map((f) => f.slice(prefix.length).split('/')[0] ?? '')
      if (names.length === 0) throw new Error(`ENOENT ${dir}`)
      return [...new Set(names)]
    },
    async readFile(file) {
      read.push(file)
      return files[file] ?? null
    },
    // A link is given as a file whose content is where it points.
    async readlink(file) {
      read.push(file)
      return files[file] ?? null
    },
  }
  return { fs, files, read }
}

/** A reader over made-up files, with a systeminformation that answers `si` and counts its calls. */
function readerOf(
  fs: HwmonFs | null,
  si: { main: unknown; max: unknown } = { main: null, max: null },
) {
  const asked = { count: 0 }
  const reader = new CpuTemperatureReader({
    hwmon: fs,
    systemInformation: async () => {
      asked.count += 1
      return si
    },
  })
  return { reader, asked }
}

/** The tester's machine (issue #50): a GPU and a drive first, then k10temp with Tctl before Tdie. */
const RYZEN_2700X = {
  [`${h}/hwmon0/name`]: 'nouveau\n',
  [`${h}/hwmon0/temp1_input`]: '41000\n',
  [`${h}/hwmon1/name`]: 'nvme\n',
  [`${h}/hwmon1/temp1_label`]: 'Composite\n',
  [`${h}/hwmon1/temp1_input`]: '38850\n',
  [`${h}/hwmon2/name`]: 'k10temp\n',
  [`${h}/hwmon2/temp1_label`]: 'Tctl\n',
  [`${h}/hwmon2/temp1_input`]: '68000\n',
  [`${h}/hwmon2/temp2_label`]: 'Tdie\n',
  [`${h}/hwmon2/temp2_input`]: '58000\n',
}

describe('CpuTemperatureReader on Linux', () => {
  it('reads a Ryzen 7 2700X as its Tdie, not the Tctl ten degrees above it (issue #50)', async () => {
    const { reader, asked } = readerOf(sysfs(RYZEN_2700X).fs, { main: 0, max: 0 })
    expect(await reader.read()).toEqual({ main: 58, max: 58 })
    expect(asked.count).toBe(0)
  })

  it('reads zenpower, whose Tdie comes first, the same way', async () => {
    const { fs } = sysfs({
      [`${h}/hwmon4/name`]: 'zenpower\n',
      [`${h}/hwmon4/temp1_label`]: 'Tdie\n',
      [`${h}/hwmon4/temp1_input`]: '55500\n',
      [`${h}/hwmon4/temp2_label`]: 'Tctl\n',
      [`${h}/hwmon4/temp2_input`]: '55500\n',
      [`${h}/hwmon4/temp3_label`]: 'Tccd1\n',
      [`${h}/hwmon4/temp3_input`]: '57250\n',
    })
    expect(await readerOf(fs).reader.read()).toEqual({ main: 55.5, max: 57.3 })
  })

  it('finds the sensors once, then reads only their inputs', async () => {
    const machine = sysfs(RYZEN_2700X)
    const { reader } = readerOf(machine.fs)
    await reader.read()
    machine.read.length = 0
    machine.files[`${h}/hwmon2/temp2_input`] = '61000\n'
    expect(await reader.read()).toEqual({ main: 61, max: 61 })
    // Only the Tdie: the Tctl beside it is never used.
    expect(machine.read).toEqual([`${h}/hwmon2/temp2_input`])
  })

  it('reads only the CPU drivers: of any other chip, its name alone', async () => {
    const machine = sysfs(RYZEN_2700X)
    await readerOf(machine.fs).reader.read()
    expect(machine.read.filter((f) => !f.startsWith(`${h}/hwmon2/`))).toEqual([
      `${h}/hwmon0/name`,
      `${h}/hwmon1/name`,
    ])
  })

  it('never takes an unreadable or empty file for 0 °C, nor the other cores for the mean', async () => {
    // A 0 would halve the cores' mean; the readable core alone would stand in for all.
    const { fs } = sysfs({
      [`${h}/hwmon0/name`]: 'coretemp\n',
      [`${h}/hwmon0/temp2_label`]: 'Core 0\n',
      [`${h}/hwmon0/temp2_input`]: '40000\n',
      [`${h}/hwmon0/temp3_label`]: 'Core 1\n',
      [`${h}/hwmon0/temp3_input`]: '\n',
      [`${h}/hwmon0/temp4_label`]: 'Core 2\n',
      [`${h}/hwmon0/temp4_input`]: null,
    })
    expect(await readerOf(fs).reader.read()).toEqual({ main: null, max: null })
  })

  it('never shows the Tctl, 10 °C high, for a Tdie that failed one reading, nor asks systeminformation', async () => {
    // zenpower lists its Tdie first, and systeminformation would answer with the Tctl after it.
    const machine = sysfs({
      [`${h}/hwmon4/name`]: 'zenpower\n',
      [`${h}/hwmon4/temp1_label`]: 'Tdie\n',
      [`${h}/hwmon4/temp1_input`]: null,
      [`${h}/hwmon4/temp2_label`]: 'Tctl\n',
      [`${h}/hwmon4/temp2_input`]: '65500\n',
      [`${h}/hwmon4/temp3_label`]: 'Tccd1\n',
      [`${h}/hwmon4/temp3_input`]: '57000\n',
    })
    const { reader, asked } = readerOf(machine.fs, { main: 65.5, max: 65.5 })
    expect(await reader.read()).toEqual({ main: null, max: null })
    expect(asked.count).toBe(0)
    machine.files[`${h}/hwmon4/temp1_input`] = '55500\n'
    expect(await reader.read()).toEqual({ main: 55.5, max: 57 })
  })

  it('keeps per chip only the die it shows: two Ryzen dies, Tdie each, no Tctl read', async () => {
    const machine = sysfs({
      [`${h}/hwmon2/name`]: 'k10temp\n',
      [`${h}/hwmon2/temp1_label`]: 'Tctl\n',
      [`${h}/hwmon2/temp1_input`]: '77000\n',
      [`${h}/hwmon2/temp2_label`]: 'Tdie\n',
      [`${h}/hwmon2/temp2_input`]: '50000\n',
      [`${h}/hwmon3/name`]: 'k10temp\n',
      [`${h}/hwmon3/temp1_label`]: 'Tctl\n',
      [`${h}/hwmon3/temp1_input`]: '90000\n',
      [`${h}/hwmon3/temp2_label`]: 'Tdie\n',
      [`${h}/hwmon3/temp2_input`]: '63000\n',
    })
    const { reader } = readerOf(machine.fs)
    expect(await reader.read()).toEqual({ main: 50, max: 63 })
    machine.read.length = 0
    await reader.read()
    expect(machine.read.sort()).toEqual([`${h}/hwmon2/temp2_input`, `${h}/hwmon3/temp2_input`])
  })

  it('shows no temperature when the first die fails one reading, never the second standing in', async () => {
    const machine = sysfs({
      [`${h}/hwmon2/name`]: 'k10temp\n',
      [`${h}/hwmon2/temp1_label`]: 'Tdie\n',
      [`${h}/hwmon2/temp1_input`]: null,
      [`${h}/hwmon3/name`]: 'k10temp\n',
      [`${h}/hwmon3/temp1_label`]: 'Tdie\n',
      [`${h}/hwmon3/temp1_input`]: '63000\n',
    })
    expect(await readerOf(machine.fs).reader.read()).toEqual({ main: null, max: null })
  })

  it('looks for the sensors again once none of them can be read', async () => {
    const machine = sysfs(RYZEN_2700X)
    const { reader } = readerOf(machine.fs)
    await reader.read()
    // The driver reloaded under another hwmon number.
    for (const file of Object.keys(machine.files)) {
      if (file.startsWith(`${h}/hwmon2/`)) {
        machine.files[file.replace('hwmon2', 'hwmon7')] = machine.files[file] ?? null
        delete machine.files[file]
      }
    }
    expect(await reader.read()).toEqual({ main: null, max: null })
    expect(await reader.read()).toEqual({ main: 58, max: 58 })
  })

  it('asks systeminformation where no CPU driver known here is found, a 0 taken as none', async () => {
    const { fs } = sysfs({
      [`${h}/hwmon0/name`]: 'cpu_thermal\n',
      [`${h}/hwmon0/temp1_input`]: '44000\n',
    })
    expect(await readerOf(fs, { main: 44, max: 44 }).reader.read()).toEqual({ main: 44, max: 44 })
    expect(await readerOf(fs, { main: 0, max: 0 }).reader.read()).toEqual({
      main: null,
      max: null,
    })
    expect(await readerOf(sysfs({}).fs, { main: 51, max: 0 }).reader.read()).toEqual({
      main: 51,
      max: 51,
    })
  })

  it('stops asking systeminformation, which starts processes, after it answered nothing a few times', async () => {
    const { reader, asked } = readerOf(sysfs({}).fs, { main: null, max: null })
    for (let i = 0; i < CpuTemperatureReader.GIVE_UP_AFTER + 3; i += 1) {
      expect(await reader.read()).toEqual({ main: null, max: null })
    }
    expect(asked.count).toBe(CpuTemperatureReader.GIVE_UP_AFTER)
  })

  it('looks for the sensors again every few minutes, for a driver loaded later, then reads it alone', async () => {
    const machine = sysfs({})
    const { reader, asked } = readerOf(machine.fs, { main: null, max: null })
    const every = CpuTemperatureReader.LOOK_AGAIN_EVERY
    for (let i = 1; i < every; i += 1) await reader.read()
    expect(asked.count).toBe(CpuTemperatureReader.GIVE_UP_AFTER)
    // modprobe k10temp, after elecdex started.
    Object.assign(machine.files, {
      [`${h}/hwmon3/name`]: 'k10temp\n',
      [`${h}/hwmon3/temp1_label`]: 'Tctl\n',
      [`${h}/hwmon3/temp1_input`]: '49000\n',
    })
    expect(await reader.read()).toEqual({ main: 49, max: 49 })
    expect(await reader.read()).toEqual({ main: 49, max: 49 })
    expect(asked.count).toBe(CpuTemperatureReader.GIVE_UP_AFTER)
  })

  it('asks systeminformation at once when a driver read here is gone, its count started again', async () => {
    const machine = sysfs({})
    const { reader, asked } = readerOf(machine.fs, { main: null, max: null })
    const every = CpuTemperatureReader.LOOK_AGAIN_EVERY
    for (let i = 1; i < every; i += 1) await reader.read()
    Object.assign(machine.files, {
      [`${h}/hwmon3/name`]: 'k10temp\n',
      [`${h}/hwmon3/temp1_label`]: 'Tctl\n',
      [`${h}/hwmon3/temp1_input`]: '49000\n',
    })
    await reader.read()
    expect(asked.count).toBe(CpuTemperatureReader.GIVE_UP_AFTER)
    // rmmod k10temp: the next reading reads nothing, the one after finds no driver.
    for (const file of Object.keys(machine.files)) delete machine.files[file]
    await reader.read()
    await reader.read()
    expect(asked.count).toBe(CpuTemperatureReader.GIVE_UP_AFTER + 1)
  })

  it('asks systeminformation for a driver known here whose labels are not read here', async () => {
    const machine = sysfs({
      [`${h}/hwmon0/name`]: 'coretemp\n',
      [`${h}/hwmon0/temp1_label`]: 'Physical id 0\n',
      [`${h}/hwmon0/temp1_input`]: '47000\n',
      [`${h}/hwmon1/name`]: 'k10temp\n',
      [`${h}/hwmon1/temp3_label`]: 'Tccd1\n',
      [`${h}/hwmon1/temp3_input`]: '52000\n',
    })
    const { reader, asked } = readerOf(machine.fs, { main: 47, max: 47 })
    expect(await reader.read()).toEqual({ main: 47, max: 47 })
    expect(asked.count).toBe(1)
    expect(machine.read.filter((f) => f.endsWith('_input'))).toEqual([])
  })

  it('asks a given-up systeminformation once more every few minutes, where no driver is read', async () => {
    let answer: { main: unknown; max: unknown } = { main: null, max: null }
    const asked = { count: 0 }
    const machine = sysfs({ [`${h}/hwmon0/name`]: 'nvme\n' })
    const reader = new CpuTemperatureReader({
      hwmon: machine.fs,
      systemInformation: async () => {
        asked.count += 1
        return answer
      },
    })
    const every = CpuTemperatureReader.LOOK_AGAIN_EVERY
    await reader.read()
    machine.read.length = 0
    for (let i = 2; i < every; i += 1) await reader.read()
    expect(asked.count).toBe(CpuTemperatureReader.GIVE_UP_AFTER)
    // The empty search is not repeated between looks.
    expect(machine.read).toEqual([])
    // A cpu_thermal module loaded, which systeminformation reads.
    answer = { main: 44, max: 44 }
    expect(await reader.read()).toEqual({ main: 44, max: 44 })
    expect(asked.count).toBe(CpuTemperatureReader.GIVE_UP_AFTER + 1)
  })

  it('asks nothing more between looks when the look finds nothing again', async () => {
    const { reader, asked } = readerOf(null, { main: null, max: null })
    const every = CpuTemperatureReader.LOOK_AGAIN_EVERY
    for (let i = 1; i <= 2 * every - 1; i += 1) await reader.read()
    expect(asked.count).toBe(CpuTemperatureReader.GIVE_UP_AFTER + 1)
  })

  it('takes socket 0 as the CPU by its PCI address, whatever hwmon number it was given', async () => {
    // Found in review: hwmon numbers follow the order the drivers bound, not the sockets.
    const { fs } = sysfs({
      [`${h}/hwmon2/name`]: 'k10temp\n',
      [`${h}/hwmon2/device`]: '../../../0000:00:19.3',
      [`${h}/hwmon2/temp1_label`]: 'Tdie\n',
      [`${h}/hwmon2/temp1_input`]: '70000\n',
      [`${h}/hwmon3/name`]: 'k10temp\n',
      [`${h}/hwmon3/device`]: '../../../0000:00:18.3',
      [`${h}/hwmon3/temp1_label`]: 'Tdie\n',
      [`${h}/hwmon3/temp1_input`]: '50000\n',
    })
    expect(await readerOf(fs).reader.read()).toEqual({ main: 50, max: 70 })
  })

  it('looks again only once for sensors that go on failing, then every few minutes', async () => {
    // Found in review: a driver answering EIO had every chip's name read every 5 seconds.
    const machine = sysfs(RYZEN_2700X)
    const { reader, asked } = readerOf(machine.fs)
    await reader.read()
    machine.files[`${h}/hwmon2/temp2_input`] = null
    const looks = () => machine.read.filter((f) => f === `${h}/hwmon0/name`).length
    const every = CpuTemperatureReader.LOOK_AGAIN_EVERY
    for (let i = 2; i < every; i += 1) {
      expect(await reader.read()).toEqual({ main: null, max: null })
    }
    expect(looks()).toBe(2)
    await reader.read()
    expect(looks()).toBe(3)
    machine.files[`${h}/hwmon2/temp2_input`] = '59000\n'
    expect(await reader.read()).toEqual({ main: 59, max: 59 })
    // Read again: a failure later is looked into at once, as the first one was.
    machine.files[`${h}/hwmon2/temp2_input`] = null
    await reader.read()
    await reader.read()
    expect(looks()).toBe(4)
    expect(asked.count).toBe(0)
  })

  it('takes the lower hwmon number as the CPU, hwmon9 before hwmon10', async () => {
    const { fs } = sysfs({
      [`${h}/hwmon10/name`]: 'k10temp\n',
      [`${h}/hwmon10/temp1_label`]: 'Tdie\n',
      [`${h}/hwmon10/temp1_input`]: '70000\n',
      [`${h}/hwmon9/name`]: 'k10temp\n',
      [`${h}/hwmon9/temp1_label`]: 'Tdie\n',
      [`${h}/hwmon9/temp1_input`]: '50000\n',
    })
    expect(await readerOf(fs).reader.read()).toEqual({ main: 50, max: 70 })
  })

  it('reads an unlabelled k10temp (Linux before 5.6, a model with no offset) as its Tctl', async () => {
    const { fs } = sysfs({
      [`${h}/hwmon1/name`]: 'k10temp\n',
      [`${h}/hwmon1/temp1_input`]: '46125\n',
    })
    expect(await readerOf(fs).reader.read()).toEqual({ main: 46.1, max: 46.1 })
  })

  it('keeps a chip’s sensors in their numbers’ order, temp2 before temp10', async () => {
    const files: Record<string, string> = { [`${h}/hwmon0/name`]: 'coretemp\n' }
    for (const n of [10, 2, 11, 3]) {
      files[`${h}/hwmon0/temp${n}_label`] = `Core ${n - 2}\n`
      files[`${h}/hwmon0/temp${n}_input`] = `${40 + n}000\n`
    }
    const machine = sysfs(files)
    const { reader } = readerOf(machine.fs)
    await reader.read()
    machine.read.length = 0
    await reader.read()
    expect(machine.read).toEqual([2, 3, 10, 11].map((n) => `${h}/hwmon0/temp${n}_input`))
  })

  it('finds coretemp packages and cores by their labels', async () => {
    const { fs } = sysfs({
      [`${h}/hwmon0/name`]: 'acpitz\n',
      [`${h}/hwmon0/temp1_input`]: '27800\n',
      [`${h}/hwmon5/name`]: 'coretemp\n',
      [`${h}/hwmon5/temp1_label`]: 'Package id 0\n',
      [`${h}/hwmon5/temp1_input`]: '47000\n',
      [`${h}/hwmon5/temp2_label`]: 'Core 0\n',
      [`${h}/hwmon5/temp2_input`]: '45000\n',
      [`${h}/hwmon5/temp6_label`]: 'Core 8\n',
      [`${h}/hwmon5/temp6_input`]: '55000\n',
    })
    expect(await readerOf(fs).reader.read()).toEqual({ main: 47, max: 55 })
  })

  it('keeps asking systeminformation while it answers', async () => {
    const { reader, asked } = readerOf(sysfs({}).fs, { main: 47, max: 50 })
    for (let i = 0; i < CpuTemperatureReader.GIVE_UP_AFTER + 3; i += 1) await reader.read()
    expect(asked.count).toBe(CpuTemperatureReader.GIVE_UP_AFTER + 3)
  })

  it('takes an empty input for no reading, never 0 °C', async () => {
    const { fs } = sysfs({
      [`${h}/hwmon0/name`]: 'coretemp\n',
      [`${h}/hwmon0/temp1_label`]: 'Package id 0\n',
      [`${h}/hwmon0/temp1_input`]: '\n',
      [`${h}/hwmon0/temp2_label`]: 'Core 0\n',
      [`${h}/hwmon0/temp2_input`]: '45000\n',
    })
    expect(await readerOf(fs).reader.read()).toEqual({ main: null, max: null })
  })
})

describe('CpuTemperatureReader off Linux', () => {
  it('asks systeminformation alone (macOS), a 0 taken as none', async () => {
    const { reader, asked } = readerOf(null, { main: 0, max: 0 })
    expect(await reader.read()).toEqual({ main: null, max: null })
    expect(asked.count).toBe(1)
    expect(await readerOf(null, { main: 49.5, max: 0 }).reader.read()).toEqual({
      main: 49.5,
      max: 49.5,
    })
  })
})

describe('cpuTemperatureOf', () => {
  it('takes Tctl where there is no Tdie, and the hottest chiplet as the maximum', () => {
    expect(
      cpuTemperatureOf([
        {
          name: 'k10temp',
          temps: [
            { label: 'Tctl', celsius: 52.125 },
            { label: 'Tccd1', celsius: 49.5 },
            { label: 'Tccd2', celsius: 61.25 },
          ],
        },
      ]),
    ).toEqual({ main: 52.1, max: 61.3 })
  })

  it('takes the first die or socket as the CPU and the hottest of them as the maximum', () => {
    expect(
      cpuTemperatureOf([
        { name: 'k10temp', temps: [{ label: 'Tdie', celsius: 50 }] },
        { name: 'k10temp', temps: [{ label: 'Tdie', celsius: 66 }] },
      ]),
    ).toEqual({ main: 50, max: 66 })
  })

  it('reads an Intel CPU as package 0, whatever hwmon it has, and the hottest core as the maximum', () => {
    expect(
      cpuTemperatureOf([
        {
          name: 'coretemp',
          temps: [
            { label: 'Package id 1', celsius: 60 },
            { label: 'Core 0', celsius: 58 },
          ],
        },
        {
          name: 'coretemp',
          temps: [
            { label: 'Package id 0', celsius: 47 },
            { label: 'Core 0', celsius: 45 },
            { label: 'Core 1', celsius: 53 },
          ],
        },
        { name: 'acpitz', temps: [{ label: 'temp1', celsius: 27.8 }] },
      ]),
    ).toEqual({ main: 47, max: 60 })
  })

  it('shows no temperature when package 0 fails one reading, never package 1 standing in', () => {
    expect(
      cpuTemperatureOf([
        { name: 'coretemp', temps: [{ label: 'Package id 1', celsius: 60 }] },
        { name: 'coretemp', temps: [{ label: 'Package id 0', celsius: null }] },
      ]),
    ).toEqual({ main: null, max: null })
  })

  it('takes the cores mean where coretemp gives no package', () => {
    expect(
      cpuTemperatureOf([
        {
          name: 'coretemp',
          temps: [
            { label: 'Core 0', celsius: 40 },
            { label: 'Core 1', celsius: 45 },
          ],
        },
      ]),
    ).toEqual({ main: 42.5, max: 45 })
  })

  it('answers null for no CPU driver known here, or one with no label it reads', () => {
    expect(cpuTemperatureOf([{ name: 'cpu_thermal', temps: [] }])).toBeNull()
    expect(cpuTemperatureOf([{ name: 'k10temp', temps: [] }])).toBeNull()
    expect(
      cpuTemperatureOf([{ name: 'coretemp', temps: [{ label: 'x', celsius: 40 }] }]),
    ).toBeNull()
  })
})

describe('fromSystemInformation', () => {
  it('takes a 0 °C, as systeminformation reports a file it could not read, for no reading', () => {
    expect(fromSystemInformation({ main: 0, max: 0 })).toEqual({ main: null, max: null })
    expect(fromSystemInformation({ main: 0, max: 61 })).toEqual({ main: null, max: null })
    expect(fromSystemInformation({ main: null, max: null })).toEqual({ main: null, max: null })
  })

  it('keeps a real reading, its maximum falling back to it', () => {
    expect(fromSystemInformation({ main: 44.5, max: 51 })).toEqual({ main: 44.5, max: 51 })
    expect(fromSystemInformation({ main: 44.5, max: 0 })).toEqual({ main: 44.5, max: 44.5 })
  })
})
