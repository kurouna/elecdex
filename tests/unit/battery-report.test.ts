import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  acOf,
  averagePower,
  type BatteryReportOk,
  batteryHealths,
  chargeSessions,
  cyclePace,
  healthOf,
  lastCharge,
  lastFull,
  lastSleep,
  lastUnplugged,
  percentAt,
  pluggedSince,
  type UsageSpan,
} from '@shared/battery'
import { describe, expect, it } from 'vitest'
import { darwinReport, readDarwinReport } from '../../src/services/metrics/battery-report/darwin'
import { readBatteryReport, seenBattery } from '../../src/services/metrics/battery-report/index'
import { linuxReport, SYSFS_FILES } from '../../src/services/metrics/battery-report/linux'
import {
  MIN_SPAN_MS,
  parseWindowsReport,
  periodSeconds,
} from '../../src/services/metrics/battery-report/parse-windows'
import {
  batteryStubFrom,
  resetStaleReads,
  stubBattery,
  stubReport,
} from '../../src/services/metrics/battery-report/stub'
import {
  readWindowsReport,
  sweepLeftovers,
} from '../../src/services/metrics/battery-report/windows'

/**
 * The Windows battery report (docs/battery.md §3.1): what is read, what is never read,
 * and the figures worked out from it (§4.1). The fixture is made up in the shape of a
 * real report - a real one records when somebody used their machine.
 */

const FIXTURE = readFileSync(
  path.resolve(__dirname, '../fixtures/battery/report-windows.xml'),
  'utf8',
)

const t = (iso: string) => Date.parse(iso)
const H = 3_600_000

async function fixture(): Promise<BatteryReportOk> {
  const report = await parseWindowsReport(FIXTURE)
  if (report === null) throw new Error('the fixture did not parse')
  return report
}

/** Every key anywhere in a value, for the allow-list. */
function keysOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) keysOf(item, into)
  else if (typeof value === 'object' && value !== null)
    for (const [key, inner] of Object.entries(value)) {
      into.add(key)
      keysOf(inner, into)
    }
  return into
}

describe('periodSeconds', () => {
  it('reads periods with and without days', () => {
    expect(periodSeconds('PT4H22M50S')).toBe(4 * 3600 + 22 * 60 + 50)
    expect(periodSeconds('P5DT0H9M58S')).toBe(5 * 86400 + 9 * 60 + 58)
    expect(periodSeconds('P1DT4H37M27S')).toBe(86400 + 4 * 3600 + 37 * 60 + 27)
    expect(periodSeconds('PT0S')).toBe(0)
    expect(periodSeconds('P2D')).toBe(2 * 86400)
  })

  it('answers null for what is not a period', () => {
    expect(periodSeconds(null)).toBeNull()
    expect(periodSeconds('')).toBeNull()
    expect(periodSeconds('P')).toBeNull()
    expect(periodSeconds('PT')).toBeNull()
    expect(periodSeconds('4 hours')).toBeNull()
  })
})

describe('parseWindowsReport', () => {
  it('reads only the allow-listed figures: no serial number, ID, GUID or computer', async () => {
    const report = await fixture()
    const json = JSON.stringify(report)
    for (const secret of ['SERIAL', 'ID-MUST', 'HOST', 'PRODUCT', 'BIOS', 'guid', '2026-01-01'])
      expect(json).not.toContain(secret)
    expect([...keysOf(report)].sort()).toEqual(
      [
        'kind',
        'platform',
        'scannedAt',
        'unit',
        'batteries',
        'design',
        'full',
        'cycles',
        'chemistry',
        'manufacturer',
        'usage',
        'from',
        'to',
        'percent',
        'ac',
        'state',
        'last',
        'at',
        'periods',
        'start',
        'end',
        'activeRuntime',
        'standbyRuntime',
        'activeDc',
        'standbyDc',
        'hours',
        'energy',
        'changed',
        'runtime',
        'active',
        'standby',
        'since',
      ].sort(),
    )
  })

  it('reads the battery, the scan time and the runtimes', async () => {
    const report = await fixture()
    expect(report.unit).toBe('mWh')
    expect(report.scannedAt).toBe(t('2026-12-09T06:30:00Z'))
    expect(report.batteries).toEqual([
      { design: 50000, full: 43000, cycles: 120, chemistry: 'LIon', manufacturer: 'Contoso' },
    ])
    expect(report.runtime).toEqual({
      design: { active: 4 * 3600 + 22 * 60 + 50, standby: 5 * 86400 + 9 * 60 + 58 },
      full: { active: 3 * 3600 + 47 * 60 + 3, standby: 4 * 86400 + 7 * 3600 + 48 * 60 + 4 },
    })
  })

  it('folds the AC flag flickering under a minute into the interval before', async () => {
    const { usage } = await fixture()
    expect(usage.map((s) => [new Date(s.from).toISOString(), s.ac, s.state])).toEqual([
      ['2026-12-08T00:00:00.000Z', false, 'active'],
      ['2026-12-08T02:00:50.000Z', true, 'active'],
      ['2026-12-08T05:00:50.000Z', false, 'standby'],
      ['2026-12-08T15:00:50.000Z', false, 'suspend'],
      ['2026-12-09T03:00:50.000Z', false, 'active'],
      ['2026-12-09T05:00:50.000Z', true, 'active'],
    ])
    expect(MIN_SPAN_MS).toBe(60_000)
  })

  it('makes the intervals meet: each lasts until the next, the last until the report', async () => {
    const { usage, last } = await fixture()
    for (let i = 0; i + 1 < usage.length; i++) expect(usage[i]?.to).toBe(usage[i + 1]?.from)
    // The first interval stretches over the flicker it swallowed.
    expect(usage[0]?.to).toBe(t('2026-12-08T02:00:50Z'))
    expect(usage.at(-1)?.to).toBe(t('2026-12-09T06:30:00Z'))
    // ReportGenerated is the end point only: its Duration means nothing.
    expect(last).toEqual({ at: t('2026-12-09T06:30:00Z'), percent: 80, ac: true })
  })

  it('gives the charge as a share of the full charge capacity at the time', async () => {
    const { usage } = await fixture()
    expect(usage[0]?.percent).toBeCloseTo((40000 / 43000) * 100)
    expect(usage[2]?.percent).toBe(100)
  })

  it('keeps the day where a week overlaps it, and orders the periods', async () => {
    const { periods, since } = await fixture()
    expect(periods.map((p) => new Date(p.start).toISOString().slice(0, 10))).toEqual([
      '2026-11-01',
      '2026-11-08',
      '2026-11-25',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
    ])
    expect(since).toBe(t('2026-11-01T00:00:00Z'))
    expect(periods[0]?.standbyDc).toEqual({ hours: 26, energy: 9100 })
    expect(periods[0]?.activeRuntime).toBe(3 * 3600 + 50 * 60)
    // The week keeps the part before the day, and that share of its time on battery (found in
    // review: dropped whole, a fortnight's average was ten days').
    const week = periods[2]
    const share = (t('2026-12-02T00:00:00Z') - t('2026-11-25T09:18:00Z')) / (7 * 24 * H)
    expect(week?.end).toBe(t('2026-12-02T00:00:00Z'))
    expect(week?.activeDc.hours).toBeCloseTo(30 * share)
    expect(week?.activeDc.energy).toBeCloseTo(300000 * share)
    expect(week?.standbyDc.hours).toBeCloseTo(48 * share)
  })

  it('keeps both sides of a longer period around a shorter one inside it', async () => {
    // Found in the second review: only the part before the shorter one was kept.
    const day = FIXTURE.replace(
      'StartDate="2026-12-02T00:00:00Z" LocalStartDate="2026-12-02T00:00:00" EndDate="2026-12-02T23:59:59Z"',
      'StartDate="2026-11-28T00:00:00Z" LocalStartDate="2026-11-28T00:00:00" EndDate="2026-11-29T00:00:00Z"',
    )
    const report = await parseWindowsReport(day)
    if (report?.kind !== 'ok') throw new Error('no report')
    const around = report.periods.filter(
      (p) => p.start < t('2026-12-03T00:00:00Z') && p.end > t('2026-11-25T00:00:00Z'),
    )
    expect(
      around.map((p) => [new Date(p.start).toISOString(), new Date(p.end).toISOString()]),
    ).toEqual([
      ['2026-11-25T09:18:00.000Z', '2026-11-28T00:00:00.000Z'],
      ['2026-11-28T00:00:00.000Z', '2026-11-29T00:00:00.000Z'],
      ['2026-11-29T00:00:00.000Z', '2026-12-02T09:18:00.000Z'],
    ])
    const hours = (around[0]?.activeDc.hours ?? 0) + (around[2]?.activeDc.hours ?? 0)
    expect(hours).toBeCloseTo(30 * (6 / 7))
  })

  describe('any shape of overlap (found in the fourth review)', () => {
    const D = 24 * H
    const base = t('2026-12-01T00:00:00Z')
    /** [start, end) in days, hours on battery, replaced, cycles. */
    type Row = [number, number, number, boolean?, number?]
    /** A report whose History is these periods, in this order: [start, end) in days, hours on battery. */
    const withHistory = (rows: Row[]) => {
      const entry = ([from, to, hours, changed, cycles]: Row) =>
        `<HistoryEntry StartDate="${new Date(base + from * D).toISOString()}" EndDate="${new Date(base + to * D).toISOString()}" DesignCapacity="50000" FullChargeCapacity="43000" CycleCount="${cycles ?? 1}" ActiveDcTime="PT${hours}H" ActiveDcEnergy="${hours * 10000}" CsDcTime="PT0S" CsDcEnergy="0" BatteryChanged="${changed ? 1 : 0}" />`
      const history = FIXTURE.slice(FIXTURE.indexOf('<History>'), FIXTURE.indexOf('</History>'))
      return parseWindowsReport(FIXTURE.replace(history, `<History>${rows.map(entry).join('')}`))
    }
    const shape = async (rows: Row[]) => {
      const report = await withHistory(rows)
      if (report?.kind !== 'ok') throw new Error('no report')
      return {
        parts: report.periods.map((p) => [(p.start - base) / D, (p.end - base) / D]),
        hours: report.periods.reduce((sum, p) => sum + p.activeDc.hours, 0),
        since: report.since === null ? null : (report.since - base) / D,
        periods: report.periods,
        report,
      }
    }

    it('takes two finer periods overlapping each other inside a week once', async () => {
      const got = await shape([
        [0, 7, 14],
        [2, 3, 1],
        [2.5, 5, 5],
      ])
      expect(got.parts).toEqual([
        [0, 2],
        [2, 3],
        [3, 5],
        [5, 7],
      ])
      // The week's 2 h a day where nothing finer is, the day's 1 h, 4 h of the 2.5 days.
      expect(got.hours).toBeCloseTo(4 + 1 + 4 + 4)
    })

    it('starts a replaced battery at the moment it was replaced, with nothing of the old one', async () => {
      // Found in the fifth review: two weeks overlapping, the later one replaced; the earlier
      // one held the moment, and the mark on it put the old battery's week in the new one's. In
      // the sixth: a part cut from it at the moment still carried the old battery's cycles.
      const got = await shape([
        [0, 7, 7, false, 300],
        [6.6, 13.6, 7, true, 2],
      ])
      expect(got.since).toBeCloseTo(6.6)
      expect(got.parts).toEqual([
        [0, 6.6],
        [6.6, 13.6],
      ])
      expect(got.periods.map((p) => [p.cycles, p.changed])).toEqual([
        [300, false],
        [2, true],
      ])
      expect(got.hours).toBeCloseTo(6.6 + 7)
      const pace = cyclePace(got.periods, got.report.since, base + 60 * D)
      expect(pace === null || pace >= 0).toBe(true)
    })

    it('keeps a replacement where it was, whichever comes first in the file', async () => {
      const rows: Row[] = [
        [-7, 0, 7],
        [0, 7, 7, true],
        [0, 1, 1],
      ]
      for (const order of [rows, [rows[0], rows[2], rows[1]]] as (typeof rows)[]) {
        const got = await shape(order)
        expect(got.since).toBe(0)
        expect(got.parts).toEqual([
          [-7, 0],
          [0, 1],
          [1, 7],
        ])
      }
    })
  })

  it('keeps every day whole where a week reaches past the first, and its replacement where it was', async () => {
    // Found in the third review: a piece cut from the week was judged by what was left of it,
    // shorter than the next day, and the day was cut instead; and the part after a period
    // inside the week carried its battery-replaced mark, moving `since`.
    const longer = FIXTURE.replace(
      'EndDate="2026-12-02T09:18:00Z" LocalEndDate="2026-12-02T09:18:00"',
      'EndDate="2026-12-03T09:18:00Z" LocalEndDate="2026-12-03T09:18:00"',
    )
    const report = await parseWindowsReport(longer)
    if (report?.kind !== 'ok') throw new Error('no report')
    const day3 = report.periods.find((p) => p.start === t('2026-12-03T00:00:00Z'))
    expect(day3?.activeDc).toEqual({ hours: 2, energy: 24000 })
    const inside = FIXTURE.replace(
      'StartDate="2026-12-02T00:00:00Z" LocalStartDate="2026-12-02T00:00:00" EndDate="2026-12-02T23:59:59Z"',
      'StartDate="2026-11-28T00:00:00Z" LocalStartDate="2026-11-28T00:00:00" EndDate="2026-11-29T00:00:00Z"',
    ).replace(
      'CycleCount="115" ActiveAcTime="PT1H" ActiveDcTime="PT30H" CsAcTime="PT0S" CsDcTime="P2DT0H" ActiveDcEnergy="300000" CsDcEnergy="20000" EstimatedDesignActiveTime="PT4H30M" EstimatedFullChargeActiveTime="PT3H50M" EstimatedDesignCsTime="P5DT0H0M0S" EstimatedFullChargeCsTime="P4DT7H48M4S" BatteryChanged="0"',
      'CycleCount="115" ActiveAcTime="PT1H" ActiveDcTime="PT30H" CsAcTime="PT0S" CsDcTime="P2DT0H" ActiveDcEnergy="300000" CsDcEnergy="20000" EstimatedDesignActiveTime="PT4H30M" EstimatedFullChargeActiveTime="PT3H50M" EstimatedDesignCsTime="P5DT0H0M0S" EstimatedFullChargeCsTime="P4DT7H48M4S" BatteryChanged="1"',
    )
    const replaced = await parseWindowsReport(inside)
    if (replaced?.kind !== 'ok') throw new Error('no report')
    expect(replaced.since).toBe(t('2026-11-25T09:18:00Z'))
  })

  it('reads relative capacities as no unit', async () => {
    const report = await parseWindowsReport(
      FIXTURE.replace(
        '<RelativeCapacity>0</RelativeCapacity>',
        '<RelativeCapacity>1</RelativeCapacity>',
      ),
    )
    expect(report?.unit).toBeNull()
  })

  it('reads two batteries, and counts from the last replacement', async () => {
    const second = `<Battery><Id>X</Id><Manufacturer>Other</Manufacturer><SerialNumber>S2</SerialNumber>
      <Chemistry>LIon</Chemistry><RelativeCapacity>0</RelativeCapacity><DesignCapacity>20000</DesignCapacity>
      <FullChargeCapacity>9600</FullChargeCapacity><CycleCount>800</CycleCount></Battery>`
    const xml = FIXTURE.replace('</Batteries>', `${second}</Batteries>`).replace(
      'StartDate="2026-12-05T00:00:00Z"',
      'StartDate="2026-12-05T00:00:00Z" BatteryChanged="1" Ignored=""',
    )
    const report = await parseWindowsReport(
      xml.replace(/(BatteryChanged="1"[^/]*?)BatteryChanged="0"/, '$1'),
    )
    expect(report?.batteries.map((c) => c.full)).toEqual([43000, 9600])
    expect(JSON.stringify(report)).not.toContain('S2')
    expect(report?.since).toBe(t('2026-12-05T00:00:00Z'))
  })

  it('answers null for what is not a battery report, or names no battery', async () => {
    expect(await parseWindowsReport('<html></html>')).toBeNull()
    expect(await parseWindowsReport('not xml at all <')).toBeNull()
    expect(
      await parseWindowsReport(FIXTURE.replace(/<Batteries>[\s\S]*<\/Batteries>/, '<Batteries />')),
    ).toBeNull()
  })

  it('reads a report with an empty record', async () => {
    const report = await parseWindowsReport(
      FIXTURE.replace(/<RecentUsage>[\s\S]*<\/RecentUsage>/, '<RecentUsage />').replace(
        /<History>[\s\S]*<\/History>/,
        '<History />',
      ),
    )
    expect(report?.usage).toEqual([])
    expect(report?.last).toBeNull()
    expect(report?.periods).toEqual([])
    expect(report?.since).toBeNull()
  })
})

describe('the figures worked out from the report', () => {
  it('counts a charge only when it put in five points or more', async () => {
    const { usage, last } = await fixture()
    const sessions = chargeSessions(usage, last)
    expect(sessions.map((s) => [Math.round(s.start), Math.round(s.end)])).toEqual([
      [50, 100],
      [70, 80],
    ])
  })

  it('does not count plugged in at full, or a flicker, as a charge', () => {
    const span = (from: number, percent: number, ac: boolean): UsageSpan => ({
      from: from * H,
      to: (from + 1) * H,
      percent,
      ac,
      state: 'active',
    })
    const usage = [span(0, 100, true), span(1, 100, true), span(2, 98, false), span(3, 96, true)]
    expect(chargeSessions(usage, { at: 4 * H, percent: 99, ac: true })).toEqual([])
    // One charge across two AC intervals is one, not two.
    const two = [span(0, 40, false), span(1, 50, true), span(2, 70, true), span(3, 90, false)]
    expect(chargeSessions(two, null)).toHaveLength(1)
  })

  it('finds the last full charge, and the last charge where the maker stops at 80 %', async () => {
    const { usage, last } = await fixture()
    expect(lastFull(usage, last)).toBe(t('2026-12-08T05:00:50Z'))
    expect(lastCharge(usage, last)).toEqual({ kind: 'full', at: t('2026-12-08T05:00:50Z') })
    const capped = usage.map((s) => ({ ...s, percent: Math.min(s.percent, 80) }))
    expect(lastCharge(capped, last)).toEqual({
      kind: 'charge',
      at: t('2026-12-09T06:30:00Z'),
      percent: 80,
    })
  })

  it('takes the drop since unplugging from the charge then, not from 100', async () => {
    const { usage } = await fixture()
    const onBattery = { at: t('2026-12-09T06:30:00Z'), percent: 60, ac: false }
    const flipped = usage.map((s, i) => (i === usage.length - 1 ? { ...s, ac: false } : s))
    expect(lastUnplugged(flipped, onBattery)).toEqual({
      at: t('2026-12-08T05:00:50Z'),
      percent: 100,
    })
    // On AC there is nothing unplugged; it has been plugged in since the last run began.
    const { last } = await fixture()
    expect(lastUnplugged(usage, last)).toBeNull()
    expect(pluggedSince(usage, last)).toBe(t('2026-12-09T05:00:50Z'))
    expect(pluggedSince(flipped, onBattery)).toBeNull()
  })

  describe('across a time off, whose AC the record cannot say (found in review)', () => {
    const span = (
      from: number,
      percent: number,
      ac: boolean,
      state: UsageSpan['state'] = 'active',
    ): UsageSpan => ({ from: from * H, to: (from + 1) * H, percent, ac, state })

    it('counts a charge taken while off, which Windows writes as on battery', () => {
      // Shut down on battery at 30 %, plugged in overnight, started at 100 %.
      const usage = [span(0, 40, false), span(1, 30, false, 'suspend'), span(2, 100, true)]
      const last = { at: 3 * H, percent: 100, ac: true }
      expect(acOf(usage, 1, last)).toBe(true)
      expect(chargeSessions(usage, last)).toEqual([{ from: H, to: 3 * H, start: 30, end: 100 }])
      expect(lastCharge(usage, last)).toEqual({ kind: 'full', at: 3 * H })
      expect(pluggedSince(usage, last)).toBe(H)
    })

    it('takes no AC flag at face value across one, and finds the unplug on the far side', () => {
      // On AC at 100 % when it went down; unplugged while off; 97 % on battery after.
      const usage = [span(0, 100, true), span(1, 100, true, 'suspend'), span(2, 97, false)]
      const last = { at: 3 * H, percent: 90, ac: false }
      expect(acOf(usage, 1, last)).toBeNull()
      expect(lastUnplugged(usage, last)).toEqual({ at: 2 * H, percent: 97 })
      // On AC on both sides: one run through the night, not two.
      const through = [span(0, 60, true), span(1, 100, true, 'suspend'), span(2, 100, true)]
      expect(pluggedSince(through, { at: 3 * H, percent: 100, ac: true })).toBe(0)
      expect(chargeSessions(through, { at: 3 * H, percent: 100, ac: true })).toHaveLength(1)
    })

    it('trusts a time off that went down on battery, and one that lost five points', () => {
      // Found in the second review: unplugged and shut within the minute (the short span on
      // battery folded away), carried while off, then used - the unplug is where it went down.
      const usage = [span(0, 60, true), span(1, 100, false, 'suspend'), span(2, 92, false)]
      const last = { at: 3 * H, percent: 85, ac: false }
      expect(acOf(usage, 1, last)).toBe(false)
      expect(lastUnplugged(usage, last)).toEqual({ at: H, percent: 100 })
      // Plugged in again after: two charges, and on AC since the morning.
      const again = [...usage.slice(0, 2), span(2, 92, true)]
      const charged = { at: 3 * H, percent: 100, ac: true }
      expect(pluggedSince(again, charged)).toBe(2 * H)
      expect(chargeSessions(again, charged)).toHaveLength(2)
      // Went down on AC and lost 40 points: it was unplugged while off.
      const lost = [span(0, 60, true), span(1, 100, true, 'suspend'), span(2, 60, true)]
      expect(acOf(lost, 1, { at: 3 * H, percent: 70, ac: true })).toBe(false)
      expect(pluggedSince(lost, { at: 3 * H, percent: 70, ac: true })).toBe(2 * H)
    })

    it('answers a plug or unplug folded into the last span with the report’s end', () => {
      // Plugged in 30 s before the report: the short AC span was folded into the one before.
      const usage = [span(0, 50, true), span(1, 90, false)]
      expect(pluggedSince(usage, { at: 2 * H, percent: 80, ac: true })).toBe(2 * H)
      const onAc = [span(0, 50, false), span(1, 80, true)]
      expect(lastUnplugged(onAc, { at: 2 * H, percent: 95, ac: false })).toEqual({
        at: 2 * H,
        percent: 95,
      })
    })
  })

  it('finds the last time off, and draws the charge straight between points', async () => {
    const { usage, last } = await fixture()
    expect(lastSleep(usage)).toEqual({
      from: t('2026-12-08T15:00:50Z'),
      to: t('2026-12-09T03:00:50Z'),
    })
    expect(percentAt(usage, last, t('2026-12-09T05:45:25Z'))).toBeCloseTo(75, 0)
    expect(percentAt(usage, last, t('2026-12-01T00:00:00Z'))).toBeNull()
    expect(percentAt(usage, last, last?.at ?? 0)).toBe(80)
  })

  it('averages power on battery over the last two weeks, by time', async () => {
    const { periods } = await fixture()
    const power = averagePower(periods, 43000, t('2026-12-09T06:30:00Z'))
    // Seven days of 2 h at 24 Wh, and the week before them as far as the first day (30 h at
    // 300 Wh, cut to its share), weighted by time.
    const share = (t('2026-12-02T00:00:00Z') - t('2026-11-25T09:18:00Z')) / (7 * 24 * H)
    const active = (7 * 24000 + 300000 * share) / (7 * 2 + 30 * share)
    const standby = (7 * 4000 + 20000 * share) / (7 * 10 + 48 * share)
    expect(power.active).toBeCloseTo(active)
    expect(power.standby).toBeCloseTo(standby)
    expect(power.standbyPercentPerHour).toBeCloseTo((standby / 43000) * 100)
    expect(averagePower([], 43000, 0)).toEqual({
      active: null,
      standby: null,
      standbyPercentPerHour: null,
    })
  })

  it('gives the health of the batteries together and one by one', () => {
    const batteries = [
      { design: 50000, full: 46000, cycles: 1, chemistry: null, manufacturer: null },
      { design: 20000, full: 9600, cycles: 1, chemistry: null, manufacturer: null },
    ]
    expect(healthOf(batteries)).toBeCloseTo(55600 / 70000)
    expect(batteryHealths(batteries)).toEqual([0.92, 0.48])
    expect(healthOf([{ ...batteries[0], design: null } as never])).toBeNull()
  })

  it('gives the cycle pace only over a month or more', async () => {
    const { periods, since } = await fixture()
    const now = t('2026-12-09T06:30:00Z')
    const pace = cyclePace(periods, since, now)
    // 100 to 121 cycles over 38 days.
    expect(pace).toBeCloseTo(21 / ((now - (since ?? 0)) / (30.44 * 24 * H)))
    expect(cyclePace(periods, now - 10 * 24 * H, now)).toBeNull()
  })
})

describe('linuxReport', () => {
  const bat = {
    type: 'Battery\n',
    energy_full: '43000000\n',
    energy_full_design: '50000000\n',
    cycle_count: '45\n',
    technology: 'Li-ion\n',
    manufacturer: 'Contoso\n',
  }

  it('takes system batteries by type and scope, not by name', () => {
    const report = linuxReport(
      [
        { ...bat },
        { type: 'Mains\n' },
        // A mouse's battery is a Battery too, scoped to its device.
        { ...bat, scope: 'Device\n', energy_full: '1000\n' },
      ],
      1000,
    )
    expect(report).toEqual({
      kind: 'ok',
      platform: 'linux',
      scannedAt: 1000,
      unit: 'mWh',
      batteries: [
        { design: 50000, full: 43000, cycles: 45, chemistry: 'Li-ion', manufacturer: 'Contoso' },
      ],
      usage: [],
      last: null,
      periods: [],
      runtime: null,
      since: null,
    })
  })

  it('falls back to charge in mAh, and takes a zero cycle count as unknown', () => {
    const report = linuxReport(
      [
        {
          type: 'Battery',
          charge_full: '4000000',
          charge_full_design: '5000000',
          cycle_count: '0',
        },
      ],
      0,
    )
    expect(report.kind === 'ok' && report.unit).toBe('mAh')
    expect(report.kind === 'ok' && report.batteries[0]).toMatchObject({
      design: 5000,
      full: 4000,
      cycles: null,
    })
  })

  it('reads none where there is no system battery', () => {
    expect(linuxReport([{ type: 'Mains' }], 0)).toEqual({ kind: 'none' })
    expect(SYSFS_FILES).not.toContain('serial_number')
    expect(SYSFS_FILES).not.toContain('model_name')
  })
})

describe('darwinReport', () => {
  const ioreg = (lines: string[]) =>
    `+-o AppleSmartBattery  <class AppleSmartBattery>\n    {\n${lines.map((l) => `      ${l}`).join('\n')}\n    }\n`

  it('reads the top level only, never a nested dictionary or the serial', () => {
    const report = darwinReport(
      ioreg([
        '"AppleRawMaxCapacity" = 4310',
        '"BatteryData" = {"CycleCount"=999,"DesignCapacity"=1}',
        '"CycleCount" = 45',
        '"DesignCapacity" = 4790',
        '"MaxCapacity" = 100',
        '"Serial" = "SERIAL-MUST-NOT-LEAK"',
      ]),
      5,
    )
    expect(report).toMatchObject({
      kind: 'ok',
      platform: 'darwin',
      unit: 'mAh',
      batteries: [{ design: 4790, full: 4310, cycles: 45 }],
    })
    expect(JSON.stringify(report)).not.toContain('SERIAL')
  })

  it('takes MaxCapacity as mAh only above 100, where there is no raw figure', () => {
    const intel = darwinReport(ioreg(['"DesignCapacity" = 5000', '"MaxCapacity" = 4200']), 0)
    expect(intel.kind === 'ok' && intel.batteries[0]?.full).toBe(4200)
    const silicon = darwinReport(ioreg(['"DesignCapacity" = 5000', '"MaxCapacity" = 100']), 0)
    expect(silicon.kind === 'ok' && silicon.batteries[0]?.full).toBeNull()
    expect(darwinReport('', 0)).toEqual({ kind: 'none' })
  })

  it('says a timeout as a timeout, as Windows does', async () => {
    // Found in review: every failure was `exit`, and NOT UPDATED (TIMEOUT) never showed.
    const killed = () => Promise.reject(Object.assign(new Error('killed'), { killed: true }))
    const exited = () => Promise.reject(Object.assign(new Error('code 1'), { code: 1 }))
    expect(await readDarwinReport(killed)).toEqual({ kind: 'failed', reason: 'timeout' })
    expect(await readDarwinReport(exited)).toEqual({ kind: 'failed', reason: 'exit' })
    const ok = () => Promise.resolve({ stdout: ioreg(['"DesignCapacity" = 5000']), stderr: '' })
    expect((await readDarwinReport(ok)).kind).toBe('ok')
  })
})

describe('the stub', () => {
  const now = t('2026-12-09T06:20:00Z')

  it('takes only the values it knows', () => {
    expect(batteryStubFrom('1')).toBe('1')
    expect(batteryStubFrom('linux')).toBe('linux')
    expect(batteryStubFrom('stale')).toBe('stale')
    expect(batteryStubFrom('charging')).toBe('charging')
    expect(batteryStubFrom('yes')).toBeNull()
    expect(batteryStubFrom(undefined)).toBeNull()
  })

  it('stale: a report, then a timeout every read after it', () => {
    resetStaleReads()
    expect(stubReport('stale', now).kind).toBe('ok')
    expect(stubReport('stale', now)).toEqual({ kind: 'failed', reason: 'timeout' })
    expect(stubReport('stale', now)).toEqual({ kind: 'failed', reason: 'timeout' })
  })

  it('gives two weeks that meet, end at the charge now, and count charges', () => {
    const report = stubReport('1', now)
    if (report.kind !== 'ok') throw new Error(report.kind)
    const { usage, last } = report
    for (let i = 0; i + 1 < usage.length; i++) expect(usage[i]?.to).toBe(usage[i + 1]?.from)
    expect(usage[0]?.from).toBeGreaterThanOrEqual(now - 14 * 24 * H)
    expect(usage.at(-1)?.to).toBe(now)
    expect(last?.percent).toBe(stubBattery('1').percent)
    expect(chargeSessions(usage, last).length).toBeGreaterThanOrEqual(26)
    expect(healthOf(report.batteries)).toBeCloseTo(0.86)
  })

  it('has no battery, a failure, and the Linux shape', () => {
    expect(stubReport('none', now)).toEqual({ kind: 'none' })
    expect(stubBattery('none').hasBattery).toBe(false)
    expect(stubReport('failed', now)).toEqual({ kind: 'failed', reason: 'exit' })
    const linux = stubReport('linux', now)
    expect(linux.kind === 'ok' && [linux.platform, linux.usage.length]).toEqual(['linux', 0])
  })
})

describe('readBatteryReport', () => {
  it('says a battery the live reading has, and the reader cannot find, could not be read', () => {
    // Found in review: `none` from the reader left the pane reading forever.
    expect(seenBattery({ kind: 'none' })).toEqual({ kind: 'failed', reason: 'no-file' })
    expect(seenBattery({ kind: 'failed', reason: 'exit' })).toEqual({
      kind: 'failed',
      reason: 'exit',
    })
  })

  it('never starts powercfg, sysfs or ioreg on a machine without a battery', async () => {
    let asked = 0
    const report = await readBatteryReport(async () => {
      asked++
      return stubBattery('none')
    })
    expect(report).toEqual({ kind: 'none' })
    expect(asked).toBe(1)
  })
})

describe('sweepLeftovers', () => {
  it('removes report folders a killed collector left, and nothing younger or not ours', async () => {
    const base = mkdtempSync(path.join(tmpdir(), 'sweep-'))
    try {
      const now = Date.now()
      const old = (now - 60 * 60_000) / 1000
      for (const name of ['elecdex-battery-old', 'elecdex-battery-new', 'someone-else']) {
        mkdirSync(path.join(base, name))
      }
      utimesSync(path.join(base, 'elecdex-battery-old'), old, old)
      utimesSync(path.join(base, 'someone-else'), old, old)
      await sweepLeftovers(base, now)
      expect(readdirSync(base).sort()).toEqual(['elecdex-battery-new', 'someone-else'])
      // A folder that cannot be read is no error.
      await sweepLeftovers(path.join(base, 'missing'), now)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})

describe('readWindowsReport', () => {
  // Found in review: nothing tested the reader itself - the codes it answers, and that the
  // report's folder goes whatever happens. The runner stands in for powercfg.
  const inTemp = async (test: (base: string) => Promise<void>) => {
    const base = mkdtempSync(path.join(tmpdir(), 'reader-'))
    try {
      await test(base)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  }

  it('reads the report the runner wrote, and leaves no folder behind', () =>
    inTemp(async (base) => {
      const xml = FIXTURE
      const report = await readWindowsReport(async (out) => {
        writeFileSync(out, xml)
        return null
      }, base)
      expect(report.kind).toBe('ok')
      expect(readdirSync(base)).toEqual([])
    }))

  it('answers a fixed code for each failure, and still removes the folder', () =>
    inTemp(async (base) => {
      expect(await readWindowsReport(async () => 'timeout', base)).toEqual({
        kind: 'failed',
        reason: 'timeout',
      })
      expect(await readWindowsReport(async () => null, base)).toEqual({
        kind: 'failed',
        reason: 'no-file',
      })
      const broken = await readWindowsReport(async (out) => {
        writeFileSync(out, '<BatteryReport><Batteries>')
        return null
      }, base)
      expect(broken).toEqual({ kind: 'failed', reason: 'parse' })
      expect(readdirSync(base)).toEqual([])
      // No folder can be made: a code, never the error's text with its path.
      expect(await readWindowsReport(async () => null, path.join(base, 'missing'))).toEqual({
        kind: 'failed',
        reason: 'no-file',
      })
    }))
})
