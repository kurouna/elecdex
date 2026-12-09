import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { BatteryPack, BatteryReport, CapacityUnit } from '@shared/battery'

/**
 * Linux: the batteries' capacities from sysfs (docs/battery.md §3.2), files only, no
 * process. A supply counts when its `type` is Battery and its `scope` is not Device -
 * a name like `BAT0` would miss `CMB0` and take a mouse's battery. The serial number
 * and model name are never read.
 */

const ROOT = '/sys/class/power_supply'

/** The files read from each supply, and nothing else. */
export const SYSFS_FILES = [
  'type',
  'scope',
  'energy_full',
  'energy_full_design',
  'charge_full',
  'charge_full_design',
  'cycle_count',
  'technology',
  'manufacturer',
] as const

export type SysfsSupply = Partial<Record<(typeof SYSFS_FILES)[number], string>>

const microToMilli = (raw: string | undefined): number | null => {
  if (raw === undefined) return null
  const n = Number(raw.trim())
  return Number.isFinite(n) && n > 0 ? n / 1000 : null
}

const word = (raw: string | undefined): string | null => {
  const value = raw?.trim() ?? ''
  return value === '' || value === 'Unknown' ? null : value
}

/** The system batteries among the supplies, as a report; `none` when there is none. */
export function linuxReport(supplies: readonly SysfsSupply[], now: number): BatteryReport {
  const batteries = supplies.filter(
    (s) => s.type?.trim() === 'Battery' && s.scope?.trim() !== 'Device',
  )
  if (batteries.length === 0) return { kind: 'none' }
  // Energy (µWh) where the battery gives it, else charge (µAh); one unit for them all.
  const energy = batteries.every((s) => s.energy_full !== undefined)
  const unit: CapacityUnit = energy ? 'mWh' : 'mAh'
  const packs: BatteryPack[] = batteries.map((s) => {
    const cycles = Number(s.cycle_count?.trim())
    return {
      design: microToMilli(energy ? s.energy_full_design : s.charge_full_design),
      full: microToMilli(energy ? s.energy_full : s.charge_full),
      // Many drivers write 0 for a count they do not keep.
      cycles: Number.isInteger(cycles) && cycles > 0 ? cycles : null,
      chemistry: word(s.technology),
      manufacturer: word(s.manufacturer),
    }
  })
  return {
    kind: 'ok',
    platform: 'linux',
    scannedAt: now,
    unit,
    batteries: packs,
    usage: [],
    last: null,
    periods: [],
    runtime: null,
    since: null,
  }
}

async function readSupply(dir: string): Promise<SysfsSupply> {
  const supply: SysfsSupply = {}
  await Promise.all(
    SYSFS_FILES.map(async (name) => {
      try {
        supply[name] = await readFile(path.join(dir, name), 'utf8')
      } catch {
        // Not every driver writes every file.
      }
    }),
  )
  return supply
}

export async function readLinuxReport(): Promise<BatteryReport> {
  let names: string[]
  try {
    names = await readdir(ROOT)
  } catch {
    return { kind: 'none' }
  }
  const supplies = await Promise.all(names.map((name) => readSupply(path.join(ROOT, name))))
  return linuxReport(supplies, Date.now())
}
