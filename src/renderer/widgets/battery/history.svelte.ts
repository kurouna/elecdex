import type { BatteryReport, BatteryReportOk, ReportEnd } from '@shared/battery'
import type { Battery, MetricSample } from '@shared/metrics'
import type { LivePoint } from './battery-view.ts'

/**
 * The charge as this page has read it, every 30 s from `power.battery` (docs/battery.md
 * §4.3): on Windows the tail after the last report, on Linux and macOS the whole line.
 *
 * Kept in the page rather than in the pane, as the network panes' timelines are:
 * moving a pane remounts it (CLAUDE.md, Remounts happen), and the line should not
 * start over when it does. Nothing is written to disk; a day is kept. The last report
 * read whole is kept here too: a failed read leaves it on screen (CLAUDE.md, keep
 * the last good data).
 */

const KEEP_MS = 24 * 3_600_000

/** Readings further apart than this are not joined: the window was hidden, or the machine slept. */
export const GAP_MS = 90_000

class BatteryHistory {
  points = $state.raw<readonly LivePoint[]>([])
  /** The last report read whole; a failure or none leaves it. */
  report = $state.raw<BatteryReportOk | null>(null)
  private reportAt = 0

  keepReport(report: BatteryReport, at: number): void {
    if (report.kind !== 'ok' || at <= this.reportAt) return
    this.reportAt = at
    this.report = report
  }

  push(sample: MetricSample<'power.battery'> | null): void {
    if (sample === null) return
    const battery: Battery = sample.data
    if (!battery.hasBattery || battery.percent === null) return
    const last = this.points.at(-1)
    if (last !== undefined && sample.at <= last.at) return
    const point = {
      at: sample.at,
      percent: battery.percent,
      ac: battery.acConnected || battery.isCharging,
    }
    this.points = [...this.points.filter((p) => p.at > sample.at - KEEP_MS), point]
  }

  /** For the tests: a page that starts again. */
  clear(): void {
    this.points = []
    this.report = null
    this.reportAt = 0
  }
}

export const batteryHistory = new BatteryHistory()

/** The points in runs, a new run after each gap: each run is drawn as one line. */
export function runsOf(points: readonly LivePoint[]): LivePoint[][] {
  const runs: LivePoint[][] = []
  let run: LivePoint[] = []
  for (const point of points) {
    const before = run.at(-1)
    if (before !== undefined && point.at - before.at > GAP_MS) {
      runs.push(run)
      run = []
    }
    run.push(point)
  }
  if (run.length > 0) runs.push(run)
  return runs
}

/**
 * The live line after the report's end, in runs, the first joined to the report's last point
 * when it follows it without a gap - one longer than between two readings (found in review: a
 * gap of eleven minutes was joined, a straight line drawn across a sleep).
 */
export function tailRuns(
  points: readonly LivePoint[],
  end: ReportEnd,
): (LivePoint | ReportEnd)[][] {
  const runs: (LivePoint | ReportEnd)[][] = runsOf(points.filter((p) => p.at > end.at))
  const first = runs[0]
  if (first?.[0] !== undefined && first[0].at - end.at <= GAP_MS) runs[0] = [end, ...first]
  return runs
}
