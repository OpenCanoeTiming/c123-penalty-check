import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadFixture, startHarness, type Harness } from '../fixture/harness'
import { applyMessage } from '../store/store'
import { selectTabletView } from './selectTabletView'
import { DEFAULT_TABLET_POLICY } from './tabletPolicy'
import type { GridRow } from './tabletView'

// Tier 3 through the harness (TEST-ARCHITECTURE §3.3): a gate cell's state is the server's lookup over
// the checks and flags of the Attempt's presented run generation (CONTRACTS §2.10). CLIENT-OBLIGATIONS
// L114, L217, L218, L224.

const fixture = (name: string) =>
  loadFixture(JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/synthetic/${name}.json`), 'utf8')))
const harness = (name: string) => startHarness(fixture(name), { offsetMs: 1_234 })
const PHASE = 'K1M_BR1_6'

const row = (h: Harness, bib: string): GridRow => {
  const { content } = selectTabletView(h.state, { judgeChoice: PHASE }, DEFAULT_TABLET_POLICY)
  if (content.kind !== 'grid') throw new Error(`no grid: ${content.reason}`)
  const found = content.rows.find((r) => r.bib === bib)
  if (!found) throw new Error(`no row for bib ${bib}`)
  return found
}
const checks = (h: Harness, bib: string) => row(h, bib).gateStates.map((s) => s.check)
const steps = (h: Harness, n: number) => {
  for (let i = 0; i < n; i++) h.next()
}

const STALE = 'slalom-k1m-check-stale-reverified'
const RERUN = 'slalom-k1m-rerun-check-on-run-1'
const FLAG = 'slalom-k1m-flag-raised-resolved'

describe('gate state: the server says verified or stale, the tablet derives nothing', () => {
  it('shows a hydrated check as the server sent it, every other cell plain', () => {
    const h = harness(STALE)
    expect(checks(h, '2')).toEqual(['verified', 'plain', 'plain', 'plain', 'plain', 'plain'])
    expect(checks(h, '1')).toEqual(['plain', 'plain', 'plain', 'plain', 'plain', 'plain'])
  })

  it('shows a pushed check', () => {
    const h = harness(STALE)
    steps(h, 2) // check.updated on gates 2 and 5 of bib 1
    expect(checks(h, '1')).toEqual(['plain', 'verified', 'plain', 'plain', 'verified', 'plain'])
  })

  it('keeps a check verified when the gate value changes and the server has not said stale', () => {
    const h = harness(STALE)
    steps(h, 3) // gate 2 of bib 1 corrected to 2; no check.updated yet
    expect(row(h, '1').gates[1]).toBe(2)
    expect(checks(h, '1')[1]).toBe('verified')
  })

  it('turns stale when the server pushes stale, verified again on the re-verification, plain on removal', () => {
    const h = harness(STALE)
    steps(h, 4)
    expect(checks(h, '1')[1]).toBe('stale')
    steps(h, 1)
    expect(checks(h, '1')[1]).toBe('verified')
    steps(h, 1) // check: null on gate 5
    expect(checks(h, '1')[4]).toBe('plain')
  })

  it('follows the server after a retraction: verified until the server pushes stale, the cells empty', () => {
    const h = harness(STALE)
    steps(h, 7) // the result of bib 1 is retracted, no check.updated yet
    expect(row(h, '1').gates).toEqual([null, null, null, null, null, null])
    expect(checks(h, '1')[1]).toBe('verified')
    steps(h, 1)
    expect(checks(h, '1')[1]).toBe('stale')
  })

  it('keeps the check of a bib whose entry is re-pointed', () => {
    const h = harness(STALE)
    h.runToEnd()
    expect(checks(h, '2')[0]).toBe('verified')
  })
})

describe('gate state: the presented run generation only', () => {
  it('shows the checks and open flags of run 1 while run 1 is presented', () => {
    const h = harness(RERUN)
    expect(checks(h, '1')).toEqual(['plain', 'plain', 'verified', 'flagged', 'plain', 'plain'])
    expect(row(h, '1').gateStates[3].openFlag).toEqual({
      id: 'f-0003',
      comment: 'touch on 4?',
      resolved: false,
    })
  })

  it('shows neither the check nor the open flag of run 1 once run 2 is presented', () => {
    const h = harness(RERUN)
    steps(h, 2) // run 2 starts; the run-1 check is pushed as stale
    expect(checks(h, '1')).toEqual(['plain', 'plain', 'plain', 'plain', 'plain', 'plain'])
    expect(row(h, '1').gateStates.every((s) => s.openFlag === null)).toBe(true)
  })

  it('shows the check of run 2', () => {
    const h = harness(RERUN)
    h.runToEnd()
    expect(checks(h, '1')).toEqual(['verified', 'plain', 'plain', 'plain', 'plain', 'plain'])
  })
})

describe('gate state: flags', () => {
  it('does not show a resolved flag', () => {
    const h = harness(FLAG)
    expect(checks(h, '2')).toEqual(['plain', 'plain', 'plain', 'plain', 'plain', 'plain'])
    expect(row(h, '2').gateStates[3].openFlag).toBeNull()
  })

  it('shows a raised flag as flagged with its comment and suggested value, plain again once resolved', () => {
    const h = harness(FLAG)
    steps(h, 1)
    expect(checks(h, '1')[2]).toBe('flagged')
    expect(row(h, '1').gateStates[2].openFlag).toEqual({
      id: 'f-0002',
      comment: 'touch on 3?',
      suggestedValue: 2,
      resolved: false,
    })
    steps(h, 1)
    expect(checks(h, '1')[2]).toBe('plain')
    expect(row(h, '1').gateStates[2].openFlag).toBeNull()
  })
})

describe('gate state: an open flag over a check', () => {
  it('shows a gate that holds a check and an open flag as flagged (L218)', () => {
    const h = harness(RERUN)
    // Bib 1 holds a verified check on gate 3 and an open flag on gate 4 (run 1); add a check on gate 4.
    const check = {
      attemptId: 'K1M_BR1_6:1',
      run: 1,
      gate: 4,
      checkedAt: '2026-09-15T10:13:20.000Z',
      checkedBy: 'Gate 4',
      valueAtCheck: 0,
      status: 'verified' as const,
    }
    const state = applyMessage(h.state, { seq: 9001, type: 'check.updated', attemptId: check.attemptId, run: 1, gate: 4, check })
    const { content } = selectTabletView(state, { judgeChoice: PHASE }, DEFAULT_TABLET_POLICY)
    if (content.kind !== 'grid') throw new Error('no grid')
    const gates = content.rows.find((r) => r.bib === '1')!.gateStates
    expect(gates.map((s) => s.check)).toEqual(['plain', 'plain', 'verified', 'flagged', 'plain', 'plain'])
    expect(gates[3].openFlag).not.toBeNull()
  })
})
