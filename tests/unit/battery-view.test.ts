import type { BatteryReportOk, UsageSpan } from '@shared/battery'
import type { Battery } from '@shared/metrics'
import { describe, expect, it } from 'vitest'
import {
  axisTicks,
  capacityText,
  chartSpan,
  durationText,
  headLabel,
  healthView,
  type LivePoint,
  liveLabel,
  nowView,
  powerView,
  recentRows,
  referenceLabel,
  reportLabel,
  runtimeView,
  trendLabelTops,
  trendStart,
  trends,
  whenText,
} from '../../src/renderer/widgets/battery/battery-view'
import {
  batteryHistory,
  GAP_MS,
  liveAt,
  runsOf,
  tailRuns,
} from '../../src/renderer/widgets/battery/history.svelte'

/** The BATTERY pane's words and figures (docs/battery.md §5), and its live line (§4.3). */

const H = 3_600_000
const D = 24 * H
const local = (y: number, mo: number, d: number, h = 0, mi = 0) =>
  new Date(y, mo - 1, d, h, mi).getTime()
const NOW = local(2026, 12, 9, 15, 40)

const battery = (over: Partial<Battery> = {}): Battery => ({
  hasBattery: true,
  percent: 72,
  isCharging: false,
  acConnected: false,
  remainingSeconds: 3 * 3600 + 10 * 60,
  ...over,
})

const span = (
  from: number,
  to: number,
  percent: number,
  ac: boolean,
  state: UsageSpan['state'] = 'active',
): UsageSpan => ({
  from,
  to,
  percent,
  ac,
  state,
})

function report(over: Partial<BatteryReportOk> = {}): BatteryReportOk {
  const usage = [
    span(NOW - 30 * H, NOW - 20 * H, 90, false, 'suspend'),
    span(NOW - 20 * H, NOW - 18 * H, 85, false),
    span(NOW - 18 * H, NOW - 16 * H, 40, true),
    span(NOW - 16 * H, NOW - 3 * H, 100, true),
    span(NOW - 3 * H, NOW - 10 * 60_000, 100, false),
  ]
  return {
    kind: 'ok',
    platform: 'windows',
    scannedAt: NOW - 10 * 60_000,
    unit: 'mWh',
    batteries: [{ design: 42772, full: 36947, cycles: 45, chemistry: 'LIon', manufacturer: 'HP' }],
    usage,
    last: { at: NOW - 10 * 60_000, percent: 74, ac: false },
    periods: [
      {
        start: local(2026, 4, 1),
        end: local(2026, 4, 8),
        design: 42772,
        full: 41000,
        cycles: 5,
        activeRuntime: 4 * 3600,
        standbyRuntime: null,
        activeDc: { hours: 10, energy: 100_000 },
        standbyDc: { hours: 0, energy: 0 },
        changed: false,
      },
      {
        start: NOW - 2 * D,
        end: NOW - D,
        design: 42772,
        full: 36947,
        cycles: 45,
        activeRuntime: 3 * 3600 + 47 * 60,
        standbyRuntime: null,
        activeDc: { hours: 2, energy: 19_600 },
        standbyDc: { hours: 10, energy: 3_560 },
        changed: false,
      },
    ],
    runtime: {
      design: { active: 4 * 3600 + 23 * 60, standby: 5 * 86400 },
      full: { active: 3 * 3600 + 47 * 60, standby: 4 * 86400 + 7 * 3600 },
    },
    since: local(2026, 4, 1),
    ...over,
  }
}

describe('durationText and whenText', () => {
  it('give the two largest parts', () => {
    expect(durationText(3 * 3600 + 10 * 60)).toBe('3H 10M')
    expect(durationText(33 * 60)).toBe('33M')
    expect(durationText(4 * 86400 + 7 * 3600 + 20 * 60)).toBe('4D 7H')
    expect(durationText(null)).toBe('--')
    expect(durationText(-1)).toBe('--')
  })

  it('say today, a weekday, or a date', () => {
    expect(whenText(local(2026, 12, 9, 13), NOW)).toBe('TODAY 13:00')
    expect(whenText(local(2026, 12, 7, 21, 5), NOW)).toBe('MON 21:05')
    expect(whenText(local(2026, 11, 28, 8), NOW)).toBe('11/28 08:00')
  })
})

describe('nowView', () => {
  it('says the charge, the state and the time left, as the subtitle does', () => {
    expect(nowView(battery())).toMatchObject({
      percent: 72,
      word: 'DISCHARGING',
      left: '3H 10M LEFT',
      subtitle: '72% · ON BATTERY · 3H 10M LEFT',
    })
    expect(nowView(battery({ isCharging: true, acConnected: true, percent: 58 })).subtitle).toBe(
      '58% · CHARGING',
    )
    expect(nowView(battery({ acConnected: true, percent: 100 })).subtitle).toBe('100% · ON AC')
  })

  it('is low below 20 % on battery only, and has no time left while it is unknown', () => {
    expect(nowView(battery({ percent: 14 }))).toMatchObject({ word: 'LOW', low: true })
    expect(nowView(battery({ percent: 14, acConnected: true }))).toMatchObject({
      word: 'ON AC',
      low: false,
    })
    expect(nowView(battery({ remainingSeconds: null })).left).toBeNull()
    expect(nowView(battery({ percent: null })).subtitle).toBe('--% · ON BATTERY · 3H 10M LEFT')
  })
})

describe('axisTicks', () => {
  it('goes by the hour over a day', () => {
    const ticks = axisTicks(NOW - D, NOW)
    expect(ticks.map((t) => t.text)).toEqual(['18:00', '00:00', '06:00', '12:00'])
  })

  it('names the weekdays over a week, at the middle of each day', () => {
    const ticks = axisTicks(NOW - 7 * D, NOW)
    expect(ticks.map((t) => t.text)).toEqual([
      'WED',
      'THU',
      'FRI',
      'SAT',
      'SUN',
      'MON',
      'TUE',
      'WED',
    ])
    expect(ticks.every((t) => t.mid - t.at === D / 2)).toBe(true)
  })

  it('dates every other day over two weeks: two weeks of weekdays would not say which', () => {
    const texts = axisTicks(NOW - 14 * D, NOW)
      .map((t) => t.text)
      .filter((t) => t !== '')
    expect(texts).toEqual(['11/26', '11/28', '11/30', '12/2', '12/4', '12/6', '12/8'])
  })
})

describe('the cards', () => {
  it('HEALTH: the share of the design, the capacity, cycles, charges, the use and the maker', () => {
    const view = healthView(report(), NOW, false)
    expect(view.big).toBe('86%')
    expect(view.rows.map((r) => [r.label, r.value])).toEqual([
      ['capacity', '36,947 / 42,772 mWh'],
      ['cycles', '45'],
      ['charges · 14d', '1'],
      ['in use', 'APR 2026 · 5 CYC/MO'],
      ['cell', 'HP · LI-ION'],
    ])
    expect(view.rows.find((r) => r.key === 'charges')?.hint).toMatch(/5 points or more/)
    expect(view.rows.find((r) => r.key === 'cycles')?.hint).toMatch(/since new/)
  })

  it('HEALTH: a battery above its design fills the bar, never past it', () => {
    // Found in review: a new battery at 105 % of its design drew its bar out of the box.
    const above = report({
      batteries: [{ design: 42772, full: 45000, cycles: 3, chemistry: 'LIon', manufacturer: 'HP' }],
    })
    expect(healthView(above, NOW, false)).toMatchObject({ big: '105%', bar: 1 })
    expect(healthView(report(), NOW, false).bar).toBeCloseTo(36947 / 42772)
    expect(healthView(report({ batteries: [] }), NOW, false).bar).toBe(0)
  })

  it('HEALTH short: the figures written for a narrow pane, never cut', () => {
    const rows = healthView(report(), NOW, true).rows
    expect(rows.find((r) => r.key === 'capacity')?.value).toBe('36.9 / 42.8 Wh')
    expect(rows.find((r) => r.key === 'since')?.value).toBe('APR 2026 · 5/MO')
    // The maker is the system's words, of any length: short, the chemistry alone and the maker
    // in the card (found in the sixth review: HEWLETT-PACKARD · LI-ION was cut).
    const long = report({
      batteries: [
        {
          design: 42772,
          full: 36947,
          cycles: 45,
          chemistry: 'LIon',
          manufacturer: 'Hewlett-Packard',
        },
      ],
    })
    expect(healthView(long, NOW, true).rows.find((r) => r.key === 'cell')).toMatchObject({
      value: 'LI-ION',
      hint: 'Made by HEWLETT-PACKARD.',
    })
    expect(healthView(long, NOW, false).rows.find((r) => r.key === 'cell')?.value).toBe(
      'HEWLETT-PACKARD · LI-ION',
    )
  })

  it('HEALTH with two batteries gives each one, and without a unit no capacity', () => {
    const two = report({
      batteries: [
        { design: 50000, full: 46000, cycles: 10, chemistry: null, manufacturer: null },
        { design: 20000, full: 9600, cycles: 800, chemistry: null, manufacturer: null },
      ],
    })
    const rows = healthView(two, NOW, false).rows
    expect(rows[0]).toMatchObject({ label: '2 cells', value: '92% / 48%' })
    expect(rows.find((r) => r.key === 'cycles')?.value).toBe('10 / 800')
    expect(capacityText(report({ unit: null }), false)).toBeNull()
  })

  it('HEALTH on Linux has no charges or use: there is no record', () => {
    const linux = report({
      platform: 'linux',
      usage: [],
      last: null,
      periods: [],
      since: null,
      runtime: null,
    })
    expect(healthView(linux, NOW, false).rows.map((r) => r.key)).toEqual([
      'capacity',
      'cycles',
      'cell',
    ])
  })

  it('RUNTIME and POWER: now and new, in use and in standby', () => {
    expect(runtimeView(report())).toEqual({
      big: '3H 47M',
      was: '4H 23M',
      standby: '4D 7H',
      standbyWas: '5D 0H',
    })
    expect(powerView(report(), NOW)).toEqual({ watts: '9.8', standby: '356 mW', perHour: '1.0%/H' })
    // Relative capacities: only the share an hour can be said.
    const relative = powerView(report({ unit: null }), NOW)
    expect(relative).toEqual({ watts: null, standby: null, perHour: '1.0%/H' })
  })

  it('the trend lines start at this battery and skip periods never on battery', () => {
    const t = trends(report())
    expect(t.wear.map((p) => Math.round(p.v))).toEqual([96, 86])
    expect(t.runtime.map((p) => p.v)).toEqual([4, 3 + 47 / 60])
    expect(t.watts.map((p) => p.v)).toEqual([10, 9.8])
    expect(trends(report({ unit: null })).watts).toEqual([])
  })
})

describe('recentRows', () => {
  const values = (rows: { label: string; value: string }[]) => rows.map((r) => [r.label, r.value])

  it('on battery: the last full charge, the time unplugged and the drop since, the last sleep', () => {
    expect(values(recentRows(report(), battery(), [], NOW))).toEqual([
      ['last full', 'TODAY 12:40'],
      ['unplugged', '3H 00M · −28%'],
      ['last sleep', '10H 00M · TUE'],
    ])
  })

  it('short: the same rows in a narrow card, never cut', () => {
    // Found in the fourth review: in a narrow card of 9 rem the drop and the day were cut.
    expect(values(recentRows(report(), battery(), [], NOW, true))).toEqual([
      ['last full', '12:40'],
      ['unplugged', '3H 00M −28%'],
      ['last sleep', '10H 00M TUE'],
    ])
  })

  it('takes the unplug the live line saw after the report, and the drop from the charge then', () => {
    const r = report({ last: { at: NOW - 10 * 60_000, percent: 80, ac: true } })
    const live: LivePoint[] = [
      { at: NOW - 6 * 60_000, percent: 80, ac: true },
      { at: NOW - 5 * 60_000, percent: 80, ac: false },
      { at: NOW, percent: 78, ac: false },
    ]
    expect(recentRows(r, battery({ percent: 78 }), live, NOW)[1]).toMatchObject({
      label: 'unplugged',
      value: '5M · −2%',
    })
  })

  it('sees an unplug between the report and the first live point', () => {
    // Found in review: the live line needed two points of its own to see the change, and the
    // report's AC flag disagreed with it, so the row was gone.
    const r = report({ last: { at: NOW - 10 * 60_000, percent: 80, ac: true } })
    const live: LivePoint[] = [
      { at: NOW - 9 * 60_000, percent: 80, ac: false },
      { at: NOW, percent: 78, ac: false },
    ]
    expect(recentRows(r, battery({ percent: 78 }), live, NOW)[1]).toMatchObject({
      label: 'unplugged',
      value: '9M · −2%',
    })
  })

  it('never says a negative time since the unplug', () => {
    // Found in the second review: `now` moves by ten minutes over weeks, and the live line
    // can see the unplug after it.
    const r = report({ last: { at: NOW - 10 * 60_000, percent: 80, ac: true } })
    const live: LivePoint[] = [{ at: NOW + 60_000, percent: 80, ac: false }]
    expect(recentRows(r, battery({ percent: 80 }), live, NOW)[1]).toMatchObject({
      label: 'unplugged',
      value: '0M · −0%',
    })
  })

  it('on AC: since when, instead of the time unplugged', () => {
    const r = report({ last: { at: NOW - 10 * 60_000, percent: 100, ac: true } })
    const rows = recentRows(r, battery({ acConnected: true, percent: 100 }), [], NOW)
    expect(rows.map((x) => x.label)).toEqual(['on ac since', 'last full', 'last sleep'])
    // Short, today is the clock alone, as in the other rows (found in the ninth review: its label
    // is the longest of the card's).
    const short = recentRows(r, battery({ acConnected: true, percent: 100 }), [], NOW, true)
    expect(short[0]?.value).toMatch(/^\d\d:\d\d$/)
    expect(rows[0]?.value).toMatch(/^TODAY \d\d:\d\d$/)
  })

  it('where the maker stops at 80 %, the last charge and how far it went', () => {
    const capped = report({
      usage: [
        span(NOW - 20 * H, NOW - 18 * H, 60, false),
        span(NOW - 18 * H, NOW - 15 * H, 40, true),
        span(NOW - 15 * H, NOW - H, 80, false),
      ],
      last: { at: NOW - H, percent: 70, ac: false },
    })
    expect(recentRows(capped, battery({ percent: 70 }), [], NOW)[0]).toEqual({
      key: 'full',
      label: 'last charge',
      value: 'TODAY 00:40 · 80%',
    })
    // Short, the day goes before the percent does (found in the fourth review), and on another
    // day the clock goes (found in the fifth: MON 00:40 · 80% was cut).
    expect(recentRows(capped, battery({ percent: 70 }), [], NOW, true)[0]?.value).toBe(
      '00:40 · 80%',
    )
    const days = (n: number) =>
      report({
        usage: [
          span(NOW - n * 24 * H - 3 * H, NOW - n * 24 * H, 40, true),
          span(NOW - n * 24 * H, NOW - H, 80, false),
        ],
        last: { at: NOW - H, percent: 70, ac: false },
      })
    expect(recentRows(days(2), battery({ percent: 70 }), [], NOW, true)[0]?.value).toMatch(
      /^[A-Z]{3} · 80%$/,
    )
    expect(recentRows(days(9), battery({ percent: 70 }), [], NOW, true)[0]?.value).toMatch(
      /^\d{1,2}\/\d{1,2} · 80%$/,
    )
    expect(recentRows(days(2), battery({ percent: 70 }), [], NOW, false)[0]?.value).toMatch(
      /^[A-Z]{3} \d\d:\d\d · 80%$/,
    )
  })
})

describe('the live line', () => {
  const sample = (at: number, percent: number, ac = false) => ({
    id: 'power.battery' as const,
    at,
    data: battery({ percent, acConnected: ac }),
  })

  it('keeps a reading once, in order, and a day of them', () => {
    batteryHistory.clear()
    batteryHistory.push(sample(1000, 80))
    batteryHistory.push(sample(1000, 80))
    batteryHistory.push(sample(500, 81))
    batteryHistory.push(sample(31_000, 79, true))
    expect(batteryHistory.points).toEqual([
      { at: 1000, percent: 80, ac: false },
      { at: 31_000, percent: 79, ac: true },
    ])
    batteryHistory.push(sample(D + 2000, 50))
    expect(batteryHistory.points.map((p) => p.at)).toEqual([31_000, D + 2000])
    batteryHistory.push({
      ...sample(D + 40_000, 50),
      data: battery({ hasBattery: false, percent: null }),
    })
    expect(batteryHistory.points).toHaveLength(2)
    batteryHistory.clear()
  })

  it('keeps the last report read whole: a failure leaves it on screen', () => {
    batteryHistory.clear()
    batteryHistory.keepReport(report(), 10)
    batteryHistory.keepReport({ kind: 'failed', reason: 'timeout' }, 20)
    expect(batteryHistory.report?.scannedAt).toBe(report().scannedAt)
    batteryHistory.clear()
  })

  it('breaks the line where readings are more than 90 s apart', () => {
    const p = (at: number): LivePoint => ({ at, percent: 50, ac: false })
    expect(
      runsOf([p(0), p(30_000), p(30_000 + GAP_MS + 1), p(30_000 + GAP_MS + 31_000)]).map(
        (r) => r.length,
      ),
    ).toEqual([2, 2])
    expect(runsOf([])).toEqual([])
  })
})

describe('chartSpan', () => {
  const at = (minutes: number): number => Date.UTC(2026, 11, 9, 12) + minutes * 60_000
  const live = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ at: at(i / 2), percent: 80 - i / 10, ac: false }))

  it('reaches back the range from now where the record is (Windows)', () => {
    expect(chartSpan('24h', false, live(4), at(0))).toEqual({ from: at(-24 * 60), to: at(0) })
  })

  it('keeps the newest live point inside the chart where there is no record', () => {
    // Found in review: \`now\` moved every ten minutes while points came every 30 s, and the
    // newest ones were drawn past the right edge, out of the pointer's reach.
    const points = live(19) // nine minutes of them
    const span = chartSpan('7d', true, points, at(0))
    expect(span.to).toBe(at(9))
    for (const p of points) expect(p.at).toBeLessThanOrEqual(span.to)
    expect(span.from).toBe(at(9) - 3_600_000)
    // Read longer than an hour: from the first point.
    const long = chartSpan('7d', true, live(200), at(99.5))
    expect(long).toEqual({ from: at(0), to: at(99.5) })
    expect(chartSpan('7d', true, [], at(0))).toEqual({ from: at(-60), to: at(0) })
  })
})

describe('reportLabel', () => {
  const at = new Date(2026, 11, 9, 14, 3).getTime()

  it('says when the report was read, and why it was not read again', () => {
    expect(reportLabel(at, null, false)).toBe('report 14:03')
    expect(reportLabel(at, 'timeout', false)).toBe('report 14:03 · not updated (timeout)')
  })

  it('short, keeps the reason: an ellipsis cut it in a narrow pane', () => {
    // Found in the fourth review: the timeout just reported on macOS could not be read there.
    expect(reportLabel(at, 'timeout', true)).toBe('14:03 · timeout')
    expect(reportLabel(at, null, true)).toBe('report 14:03')
  })
})

describe('headLabel', () => {
  const at = new Date(2026, 11, 9, 14, 3).getTime()
  const o = { liveOnly: false, since: at, scannedAt: at, failure: null, short: false }

  it('writes the note for each platform, with a failure', () => {
    // Found in the sixth review: the pane's two notes could be written without the failure.
    expect(headLabel(o)).toBe('report 14:03')
    expect(headLabel({ ...o, failure: 'timeout', short: true })).toBe('14:03 · timeout')
    expect(headLabel({ ...o, liveOnly: true, failure: 'exit' })).toBe(
      'since 14:03 · while open · exit',
    )
    expect(headLabel({ ...o, scannedAt: null })).toBe('')
    // Short on Linux and macOS too: the reason stays (found in the seventh review).
    expect(headLabel({ ...o, liveOnly: true, failure: 'timeout', short: true })).toBe(
      'since 14:03 · timeout',
    )
  })
})

describe('liveLabel', () => {
  it('says why a report was not read again on Linux and macOS too', () => {
    // Found in the fifth review: the line's own label hid the failure, and HEALTH kept old
    // figures without a word.
    const at = new Date(2026, 11, 9, 14, 3).getTime()
    expect(liveLabel(at, null)).toBe('since 14:03 · while open')
    expect(liveLabel(at, 'timeout')).toBe('since 14:03 · while open · timeout')
  })
})

describe('referenceLabel', () => {
  it('writes DESIGN under its line, or over it where it would meet NOW', () => {
    // Found in the fifth review: a battery above its design put the line at the foot, and
    // DESIGN on NOW.
    expect(referenceLabel(5, 10, 41.6)).toEqual({ y: 7, baseline: 'top' })
    expect(referenceLabel(26.8, 10, 41.6)).toEqual({ y: 24.8, baseline: 'bottom' })
  })
})

describe('trendLabelTops', () => {
  it('keeps the highest and lowest labels apart when the line is flat', () => {
    // Found in the fourth review: 88 % and 86 % under the 100 % line were drawn on each other.
    const tops = trendLabelTops(20, 21, 10, 41.6)
    expect(tops.hi).toBe(15)
    expect(tops.lo).not.toBeNull()
    expect((tops.lo ?? 0) - tops.hi).toBeGreaterThanOrEqual(10)
  })

  it('leaves the lowest out where two labels cannot fit', () => {
    expect(trendLabelTops(8, 9, 10, 17).lo).toBeNull()
  })

  it('draws both where they are apart', () => {
    expect(trendLabelTops(5, 30, 10, 60)).toEqual({ hi: 0, lo: 25 })
  })
})

describe('liveAt', () => {
  const p = (s: number, percent: number) => ({ at: s * 1000, percent, ac: false })
  const runs = [
    [p(0, 80), p(30, 79), p(60, 78)],
    [p(4000, 60), p(4030, 59)],
  ]

  it('reads the nearest reading of the run under the pointer', () => {
    expect(liveAt(runs, 40_000)).toEqual(p(30, 79))
    expect(liveAt(runs, 4_020_000)).toEqual(p(4030, 59))
  })

  it('reads nothing over a gap, where no line is drawn', () => {
    // Found in review: every run was flattened, and the pointer over a sleep of an hour read a
    // reading an hour away, marked LIVE.
    expect(liveAt(runs, 2_000_000)).toBeNull()
    expect(liveAt(runs, -1000)).toBeNull()
    expect(liveAt(runs, 5_000_000)).toBeNull()
    expect(liveAt([], 0)).toBeNull()
  })
})

describe('trendStart', () => {
  it('names the month, and its year once the line is longer than a year', () => {
    // Found in review: JUN to NOW over two years read as one June.
    const jun24 = new Date(2024, 5, 3).getTime()
    expect(trendStart([{ at: jun24 }, { at: new Date(2024, 11, 1).getTime() }])).toBe('JUN')
    expect(trendStart([{ at: jun24 }, { at: new Date(2026, 5, 4).getTime() }])).toBe('JUN 24')
    expect(trendStart([])).toBe('')
  })
})

describe('tailRuns', () => {
  const end = { at: 0, percent: 60, ac: false }
  const p = (s: number, percent: number) => ({ at: s * 1000, percent, ac: false })

  it('joins the live line to the report’s end when it follows on', () => {
    expect(tailRuns([p(-30, 61), p(20, 60), p(50, 59)], end)).toEqual([[end, p(20, 60), p(50, 59)]])
  })

  it('leaves a gap after the report as a gap', () => {
    // Found in review: within eleven minutes was joined, a line drawn across a sleep.
    const runs = tailRuns([p(480, 55), p(510, 55)], end)
    expect(runs).toEqual([[p(480, 55), p(510, 55)]])
    expect(GAP_MS).toBeLessThan(480_000)
  })
})
