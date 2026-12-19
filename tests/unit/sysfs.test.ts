import { describe, expect, it } from 'vitest'
import { byNumber, numberIn } from '../../src/services/metrics/sysfs.js'

describe('byNumber', () => {
  it('sorts numbered sysfs entries by their number, never as text', () => {
    expect(['hwmon10', 'hwmon2', 'hwmon9', 'hwmon0'].sort(byNumber)).toEqual([
      'hwmon0',
      'hwmon2',
      'hwmon9',
      'hwmon10',
    ])
    expect(['card10', 'card2', 'card1'].sort(byNumber)).toEqual(['card1', 'card2', 'card10'])
    expect(['temp10_label', 'temp2_label', 'temp11_label', 'temp3_label'].sort(byNumber)).toEqual([
      'temp2_label',
      'temp3_label',
      'temp10_label',
      'temp11_label',
    ])
  })
})

describe('numberIn', () => {
  it('takes an empty, blank or unreadable file for no reading, never 0', () => {
    expect(numberIn(null)).toBeNull()
    expect(numberIn('')).toBeNull()
    expect(numberIn(' \n')).toBeNull()
    expect(numberIn('abc\n')).toBeNull()
    expect(numberIn('58000\n')).toBe(58000)
    expect(numberIn('0\n')).toBe(0)
  })
})
