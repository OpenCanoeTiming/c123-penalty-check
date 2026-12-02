import { describe, expect, it } from 'vitest'
import { formatDay, formatLabel, RUN_LABELS } from './labels'

// CLIENT-OBLIGATIONS L45 (labels by a client-side lookup), L143, L144 (an unknown format verbatim).

describe('labels', () => {
  it('labels a known format token by the lookup', () => {
    expect(formatLabel('SF')).toBe('Semi-final')
  })

  it('shows an unknown format token verbatim', () => {
    expect(formatLabel('ZZ9')).toBe('ZZ9')
    expect(formatLabel('')).toBe('')
  })

  it('labels a run of a pair from its role', () => {
    expect(RUN_LABELS).toEqual({ first: '1st run', second: '2nd run' })
  })

  it('writes the day of a Phase date as day.month.', () => {
    expect(formatDay('2027-04-03')).toBe('3.4.')
  })
})
