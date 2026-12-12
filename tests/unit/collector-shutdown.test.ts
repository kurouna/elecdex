import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { endOnExit } from '../../src/services/metrics/shutdown'

/**
 * The collector's own children (the long-lived pings on Linux and macOS) end with it. Without
 * this, a ping to a host that never answers kept running after the app had quit.
 */
describe('endOnExit', () => {
  function fakeProcess() {
    const exits: number[] = []
    const proc = Object.assign(new EventEmitter(), {
      exit: (code?: number) => {
        exits.push(code ?? 0)
      },
    })
    return { proc, exits }
  }

  it('ends the children when main stops the collector, then exits', () => {
    const { proc, exits } = fakeProcess()
    let ended = 0
    endOnExit(proc, () => {
      ended += 1
    })
    proc.emit('SIGTERM')
    expect(ended).toBe(1)
    expect(exits).toEqual([0])
  })

  it('ends the children when the collector ends any other way', () => {
    const { proc } = fakeProcess()
    let ended = 0
    endOnExit(proc, () => {
      ended += 1
    })
    proc.emit('exit')
    expect(ended).toBe(1)
  })
})
