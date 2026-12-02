import { describe, it, expect } from 'vitest'
import { createFakeClock } from '../clock/fakeClock'
import { generateGroupId, createGateGroup } from './gateGroups'

describe('gate group ids on the Clock', () => {
  it('carry the Clock time, not the wall time', () => {
    const clock = createFakeClock(1_700_000_000_000)
    expect(generateGroupId(clock)).toMatch(/^group-1700000000000-/)
    clock.advance(5)
    expect(createGateGroup(clock, 'A', [3, 1]).id).toMatch(/^group-1700000000005-/)
  })
})
