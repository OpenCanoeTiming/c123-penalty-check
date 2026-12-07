import { describe, expect, it } from 'vitest'
import { formatDay, formatLabel, holdsText, markLabel, RUN_LABELS } from './labels'

// CLIENT-OBLIGATIONS L45 (labels by a client-side lookup), L143, L144 (an unknown format verbatim), L68 (marks).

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

  it('labels every no-result mark by the lookup', () => {
    expect(['dns', 'dnf', 'dsq', 'dsq-r', 'dqb', 'cap', 'ral', 'other'].map(markLabel)).toEqual([
      'DNS',
      'DNF',
      'DSQ',
      'DSQ-R',
      'DQB',
      'CAP',
      'RAL',
      'Other',
    ])
  })

  it('shows an unknown mark verbatim', () => {
    expect(markLabel('xyz')).toBe('xyz')
  })

  it('reads an empty gate of Canoe123 as no penalty, never as "null"', () => {
    expect(holdsText(null)).toBe('Canoe123 holds no penalty')
    expect(holdsText(2)).toBe('Canoe123 holds 2')
    expect(holdsText(0)).toBe('Canoe123 holds 0')
  })
})
