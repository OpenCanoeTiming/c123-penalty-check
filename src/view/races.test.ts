import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Class, Phase } from '@opencanoetiming/c123-contract'
import { loadFixture, startHarness } from '../fixture/harness'
import { applyMessage } from '../store/store'
import { listRaces } from './races'
import { DEFAULT_TABLET_POLICY } from './tabletPolicy'

// #194 choice 11: a Kayak Cross race is not listed. CLIENT-OBLIGATIONS L28: structure from Class.discipline.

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
