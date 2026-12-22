import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Class, Phase } from '@opencanoetiming/c123-contract'
import { loadFixture, startHarness } from '../fixture/harness'
import { applyMessage } from '../store/store'
import { listRaces } from './races'
import { DEFAULT_TABLET_POLICY } from './tabletPolicy'

// A Kayak Cross race is not listed (it comes after the first slalom event). CLIENT-OBLIGATIONS L28: structure from Class.discipline.

const FIXTURE = resolve(process.cwd(), 'tests/fixtures/synthetic/slalom-two-classes-two-days.json')
const hydrated = () => startHarness(loadFixture(JSON.parse(readFileSync(FIXTURE, 'utf8'))), { offsetMs: 1_234 }).state

describe('listRaces', () => {
  it('does not list the race Phases of a cross class', () => {
    const state = hydrated()
    const slalomPhase = state.phases['K1M_BR2_4']
    const crossClass: Omit<Class, 'classId'> = { ...state.classes['K1M'], code: 'K1MX', discipline: 'cross' }
    const crossPhase: Omit<Phase, 'phaseId'> = { ...slalomPhase, classId: 'K1MX', format: 'XT', pair: null, stage: 'time-trial' }
    const withCross = applyMessage(
      applyMessage(state, { seq: 3001, type: 'class.updated', classId: 'K1MX', fields: crossClass }),
      { seq: 3002, type: 'phase.updated', phaseId: 'K1MX_XT_5', fields: crossPhase }
    )
    expect(withCross.phases['K1MX_XT_5']).toBeDefined()
    expect(listRaces(withCross, DEFAULT_TABLET_POLICY).map((r) => r.id)).not.toContain('K1MX_XT_5')
    expect(listRaces(withCross, DEFAULT_TABLET_POLICY)).toHaveLength(4)
  })
})

describe('listRaces: running marker and held Classes', () => {
  it('takes the running marker from Phase.status, not from the on-course set (L42)', () => {
    // K1M_BR2_4 is running with nobody on course; C1W_BR1_3 is scheduled with an Attempt on course.
    const state = applyMessage(hydrated(), {
      seq: 9001,
      type: 'oncourse.updated',
      attemptIds: ['C1W_BR1_3:22'],
      featuredByUpstream: null,
      asOf: '2027-04-04T10:32:00.000Z',
    })
    const running = Object.fromEntries(listRaces(state, DEFAULT_TABLET_POLICY).map((r) => [r.id, r.running]))
    expect(running['K1M_BR2_4']).toBe(true)
    expect(running['C1W_BR1_3']).toBe(false)
  })

  it('does not list a Phase whose Class is not held (L104)', () => {
    const state = hydrated()
    const orphan: Omit<Phase, 'phaseId'> = { ...state.phases['K1M_BR2_4'], classId: 'NOT_HELD' }
    const next = applyMessage(state, { seq: 9001, type: 'phase.updated', phaseId: 'NOT_HELD_BR1_9', fields: orphan })
    expect(next.phases['NOT_HELD_BR1_9']).toBeDefined()
    expect(listRaces(next, DEFAULT_TABLET_POLICY).map((r) => r.id)).not.toContain('NOT_HELD_BR1_9')
    expect(listRaces(next, DEFAULT_TABLET_POLICY)).toHaveLength(4)
  })
})
