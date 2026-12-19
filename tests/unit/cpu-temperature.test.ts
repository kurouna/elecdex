import { describe, expect, it } from 'vitest'
import {
  cpuTemperatureOf,
  fromSystemInformation,
  type HwmonFs,
  readHwmon,
} from '../../src/services/metrics/cpu-temperature.js'

/** A made-up /sys/class/hwmon: file path to content; a value of null cannot be read. */
function sysfs(files: Record<string, string | null>): HwmonFs {
  return {
    async readdir(dir) {
      const prefix = `${dir}/`
      const names = Object.keys(files)
        .filter((f) => f.startsWith(prefix))
        .map((f) => f.slice(prefix.length).split('/')[0] ?? '')
      if (names.length === 0) throw new Error(`ENOENT ${dir}`)
      return [...new Set(names)]
    },
    async readFile(file) {
      const content = files[file]
      if (content === undefined || content === null) throw new Error(`EIO ${file}`)
      return content
    },
  }
}

const h = '/sys/class/hwmon'

describe('readHwmon and cpuTemperatureOf', () => {
  it('reads a Ryzen 7 2700X as its Tdie, not the Tctl ten degrees above it (issue #50)', async () => {
    // The tester's machine: a GPU and a drive first, then k10temp with Tctl before Tdie.
    const fs = sysfs({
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
    })
    const chips = await readHwmon(fs)
    expect(chips.map((c) => c.name)).toEqual(['k10temp'])
    expect(cpuTemperatureOf(chips)).toEqual({ main: 58, max: 58 })
  })

  it('takes Tctl where there is no Tdie, and the hottest chiplet as the maximum', async () => {
    const fs = sysfs({
      [`${h}/hwmon3/name`]: 'k10temp\n',
      [`${h}/hwmon3/temp1_label`]: 'Tctl\n',
      [`${h}/hwmon3/temp1_input`]: '52125\n',
      [`${h}/hwmon3/temp3_label`]: 'Tccd1\n',
      [`${h}/hwmon3/temp3_input`]: '49500\n',
      [`${h}/hwmon3/temp4_label`]: 'Tccd2\n',
      [`${h}/hwmon3/temp4_input`]: '61250\n',
    })
    expect(cpuTemperatureOf(await readHwmon(fs))).toEqual({ main: 52.1, max: 61.3 })
  })

  it('never takes an unreadable or empty file for 0 °C', async () => {
    const fs = sysfs({
      [`${h}/hwmon0/name`]: 'k10temp\n',
      [`${h}/hwmon0/temp1_label`]: 'Tctl\n',
      [`${h}/hwmon0/temp1_input`]: '61000\n',
      [`${h}/hwmon0/temp2_label`]: 'Tdie\n',
      [`${h}/hwmon0/temp2_input`]: null,
      [`${h}/hwmon0/temp3_label`]: 'Tccd1\n',
      [`${h}/hwmon0/temp3_input`]: '\n',
    })
    expect(cpuTemperatureOf(await readHwmon(fs))).toEqual({ main: 61, max: 61 })
  })

  it('reads an Intel CPU as its first package, and the hottest core as the maximum', async () => {
    const fs = sysfs({
      [`${h}/hwmon10/name`]: 'coretemp\n',
      [`${h}/hwmon10/temp1_label`]: 'Package id 0\n',
      [`${h}/hwmon10/temp1_input`]: '47000\n',
      [`${h}/hwmon10/temp2_label`]: 'Core 0\n',
      [`${h}/hwmon10/temp2_input`]: '45000\n',
      [`${h}/hwmon10/temp3_label`]: 'Core 1\n',
      [`${h}/hwmon10/temp3_input`]: '53000\n',
      [`${h}/hwmon2/name`]: 'acpitz\n',
      [`${h}/hwmon2/temp1_input`]: '27800\n',
    })
    expect(cpuTemperatureOf(await readHwmon(fs))).toEqual({ main: 47, max: 53 })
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

  it('answers null for a machine with no CPU driver known here, or no hwmon at all', async () => {
    const fs = sysfs({
      [`${h}/hwmon0/name`]: 'cpu_thermal\n',
      [`${h}/hwmon0/temp1_input`]: '44000\n',
    })
    expect(cpuTemperatureOf(await readHwmon(fs))).toBeNull()
    expect(await readHwmon(sysfs({}))).toEqual([])
    expect(cpuTemperatureOf([{ name: 'k10temp', temps: [] }])).toBeNull()
  })

  it('reads only the CPU drivers, never another chip temperature files', async () => {
    const read: string[] = []
    const base = sysfs({
      [`${h}/hwmon0/name`]: 'nvme\n',
      [`${h}/hwmon0/temp1_label`]: 'Composite\n',
      [`${h}/hwmon0/temp1_input`]: '38850\n',
    })
    await readHwmon({
      readdir: base.readdir,
      readFile: (file) => {
        read.push(file)
        return base.readFile(file)
      },
    })
    expect(read).toEqual([`${h}/hwmon0/name`])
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
