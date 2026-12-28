import { describe, it, expect } from 'vitest'
import { sectionGatesFor, sectionEndingAt } from './gates'
import { sampleGateGroups } from '../test/fixtures/sample-data'

describe('gates utilities', () => {
  describe('sectionGatesFor', () => {
    it('returns the gates of the group containing the given gate', () => {
      expect(sectionGatesFor(10, sampleGateGroups)).toEqual([9, 10, 11, 12, 13, 14, 15, 16])
    })

    it('falls back to a single-gate section when no group covers the gate (Rule 1)', () => {
      expect(sectionGatesFor(30, sampleGateGroups)).toEqual([30])
    })

    it('falls back to a single-gate section when no groups are defined at all (Rule 1)', () => {
      expect(sectionGatesFor(5, [])).toEqual([5])
    })

    it('prefers the active group when it holds the gate, so overlapping groups verify what the judge sees', () => {
      const wide = { id: 'wide', name: 'Wide', gates: [1, 2, 3, 4, 5, 6] }
      const narrow = { id: 'narrow', name: 'Narrow', gates: [3, 4] }
      expect(sectionGatesFor(3, [wide, narrow], narrow)).toEqual([3, 4])
    })

    it('keeps the first-group rule when the active group does not hold the gate', () => {
      const wide = { id: 'wide', name: 'Wide', gates: [1, 2, 3, 4, 5, 6] }
      const narrow = { id: 'narrow', name: 'Narrow', gates: [3, 4] }
      expect(sectionGatesFor(5, [wide, narrow], narrow)).toEqual([1, 2, 3, 4, 5, 6])
      expect(sectionGatesFor(3, [wide, narrow], null)).toEqual([1, 2, 3, 4, 5, 6])
    })
  })

  describe('sectionEndingAt', () => {
    const s1 = { id: 's1', name: 'S1', gates: [1, 2, 3, 4, 5, 6, 7] }
    const s2 = { id: 's2', name: 'S2', gates: [8, 9, 10, 11, 12, 13, 14] }
    const own = { id: 'own', name: 'Own', gates: [5, 6, 7, 8, 9, 10] }

    it('takes the group that ends at the gate, not one that merely holds it', () => {
      expect(sectionEndingAt(7, [s1, s2, own])).toEqual(s1.gates)
    })

    it('takes the first listed group when two end at the same gate', () => {
      const tail = { id: 'tail', name: 'Tail', gates: [12, 13, 14] }
      expect(sectionEndingAt(14, [s1, s2, tail])).toEqual(s2.gates)
      expect(sectionEndingAt(14, [s1, tail, s2])).toEqual(tail.gates)
    })

    it('falls back to a single-gate section when no group ends at the gate', () => {
      expect(sectionEndingAt(3, [s1, s2])).toEqual([3])
    })
  })
})
