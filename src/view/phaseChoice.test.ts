import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadFixture, startHarness } from '../fixture/harness'
import { choosePhase } from './phaseChoice'

// #194 choice 1; CLIENT-OBLIGATIONS L73, L225; ARCHITECTURE §2.

const FIXTURE = resolve(process.cwd(), 'tests/fixtures/synthetic/slalom-two-classes-two-days.json')
const harness = () => startHarness(loadFixture(JSON.parse(readFileSync(FIXTURE, 'utf8'))), { offsetMs: 1_234 })
const LISTED = ['C1W_BR2_1', 'C1W_BR1_3', 'K1M_BR2_4', 'C1W_ZZ9_2']

describe('choosePhase', () => {
  it("takes the judge's choice while it is listed", () => {
    expect(choosePhase(harness().state, 'C1W_BR2_1', LISTED)).toBe('C1W_BR2_1')
  })

  it('takes the Phase of the first on-course Attempt otherwise', () => {
    expect(choosePhase(harness().state, null, LISTED)).toBe('K1M_BR2_4')
  })

  it('takes the Phase of the most recently changed Standing among the listed ones when nobody is on course', () => {
    const h = harness()
    h.next()
    h.next()
    expect(choosePhase(h.state, null, LISTED)).toBe('C1W_ZZ9_2')
    expect(choosePhase(h.state, null, ['C1W_BR2_1', 'K1M_BR2_4'])).toBe('K1M_BR2_4')
  })

  it('is null when nothing is listed', () => {
    expect(choosePhase(harness().state, 'C1W_BR2_1', [])).toBeNull()
  })
})
