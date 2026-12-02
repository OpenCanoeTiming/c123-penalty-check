import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadFixture, startHarness } from '../fixture/harness'
import type { StoreState } from '../store/store'
import { WRITE_WHILE_RUN_OPEN } from '../view/tabletPolicy'
import { writable } from './writable'

// Tier 3 through the harness (TEST-ARCHITECTURE §3.3): who may be written (CONTRACTS §2.5, §2.9, §7.1,
// §7.3). CLIENT-OBLIGATIONS L145, L183, L187, L190, L192.

const harness = (name: string) =>
  startHarness(
    loadFixture(JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/synthetic/${name}.json`), 'utf8'))),
    { offsetMs: 1_234 }
  )

describe('writable: who may be written', () => {
  it('defaults to not offering a write while the run is open (#194 choice 3)', () => {
    expect(WRITE_WHILE_RUN_OPEN).toBe('disable')
  })

  it('allows a finished single boat off course in a race with a configured course', () => {
    const h = harness('slalom-k1m-one-run')
    expect(writable(h.state, 'K1M_BR1_6:1')).toEqual({ writable: true })
  })

  it('refuses an athlete on course as not-finished', () => {
    const h = harness('slalom-k1m-one-run')
    expect(writable(h.state, 'K1M_BR1_6:3')).toEqual({ writable: false, reason: 'not-finished' })
  })

  it('refuses a finisher still in the on-course set as run-open, and allows it once it left the set', () => {
    const h = harness('slalom-k1m-one-run')
    h.next() // 1041: bib 3 finishes and stays listed
    expect(h.state.attempts['K1M_BR1_6:3'].status).toMatchObject({ value: 'finished' })
    expect(writable(h.state, 'K1M_BR1_6:3')).toEqual({ writable: false, reason: 'run-open' })
    h.next() // 1042: oncourse.updated without bib 3, the closure
    expect(writable(h.state, 'K1M_BR1_6:3')).toEqual({ writable: true })
  })

  it('offers the write in the window after the finish under send-and-retry', () => {
    const h = harness('slalom-k1m-one-run')
    h.next()
    expect(writable(h.state, 'K1M_BR1_6:3', 'send-and-retry')).toEqual({ writable: true })
  })

  it('refuses result marks and runs that never finished as not-finished', () => {
    const h = harness('slalom-k1m-marks-unranked')
    for (const bib of ['3', '4', '7', '8', '10']) {
      expect(writable(h.state, `K1M_BR1_7:${bib}`)).toEqual({ writable: false, reason: 'not-finished' })
    }
  })

  it('allows a non-ranked finisher whose run is closed', () => {
    const h = harness('slalom-k1m-marks-unranked')
    expect(writable(h.state, 'K1M_BR1_7:5')).toEqual({ writable: true })
  })

  it('refuses a team boat as team-boat', () => {
    const h = harness('slalom-k1mt-team-boat')
    expect(writable(h.state, 'K1MT_BR1_8:1')).toEqual({ writable: false, reason: 'team-boat' })
  })

  it('refuses a race whose course is not configured as no-course', () => {
    const h = harness('slalom-k1m-course-not-configured')
    expect(writable(h.state, 'K1M_BR1_7:1')).toEqual({ writable: false, reason: 'no-course' })
  })

  it('allows a closed or official race like any other', () => {
    const h = harness('slalom-k1m-one-run')
    for (const value of ['official', 'unofficial'] as const) {
      const phase = h.state.phases.K1M_BR1_6
      const state: StoreState = {
        ...h.state,
        phases: { ...h.state.phases, K1M_BR1_6: { ...phase, status: { ...phase.status, state: 'known', value } as typeof phase.status } },
      }
      expect(writable(state, 'K1M_BR1_6:1')).toEqual({ writable: true })
    }
  })
})
