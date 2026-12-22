import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadFixture, startHarness, type Harness } from '../fixture/harness'
import type { Course } from '@opencanoetiming/c123-contract'
import { selectTabletView, type TabletSelection } from './selectTabletView'
import { DEFAULT_TABLET_POLICY } from './tabletPolicy'

// Tier 3 through the harness (TEST-ARCHITECTURE §3.3): the race list, its labels and the Phase choice
// of the TabletView. CLIENT-OBLIGATIONS L27, L28, L42, L44, L45, L47, L73, L104, L143, L144, L147, L225;
// the operator choices on the race opened on and on Kayak Cross races not listed.

const FIXTURE = resolve(process.cwd(), 'tests/fixtures/synthetic/slalom-two-classes-two-days.json')
const harness = () => startHarness(loadFixture(JSON.parse(readFileSync(FIXTURE, 'utf8'))), { offsetMs: 1_234 })
const NO_CHOICE: TabletSelection = { judgeChoice: null }
const view = (h: Harness, selection: TabletSelection = NO_CHOICE) => selectTabletView(h.state, selection, DEFAULT_TABLET_POLICY)

const K1M_RUN1 = 'C1W_BR2_1' // its id carries another class's prefix and another run's token
const K1M_RUN2 = 'K1M_BR2_4' // running; the athlete on course is in it
const C1W_UNKNOWN = 'C1W_ZZ9_2' // unknown format token, no programmeOrder
const C1W_TITLED = 'C1W_BR1_3' // organiser title
const K1M_CLASSIFICATION = 'K1M_SLER_9'

const rowsOf = (h: Harness, selection: TabletSelection = NO_CHOICE) => {
  const { content } = view(h, selection)
  return content.kind === 'grid' ? content.rows.map((r) => [r.bib, r.startOrder]) : content.reason
}

describe('selectTabletView: race list', () => {
  it('lists every race Phase of a slalom class in programme order, those without one last, and no classification', () => {
    expect(view(harness()).races.map((r) => r.id)).toEqual([K1M_RUN1, C1W_TITLED, K1M_RUN2, C1W_UNKNOWN])
  })

  it('labels from the Phase and Class fields, the run from pair.role, an unknown format verbatim, the day from Phase.date', () => {
    expect(view(harness()).races.map((r) => r.label)).toEqual([
      'K1 Men - 1st run (3.4.)',
      'C1 Women Qualification (4.4.)',
      'K1 Men - 2nd run (4.4.)',
      'C1 Women - ZZ9 (3.4.)',
    ])
  })

  it('carries no day when the listed Phases share one date, whatever the Event dates say', () => {
    const h = harness()
    const phases = Object.fromEntries(Object.entries(h.state.phases).filter(([, p]) => p.date === '2027-04-04'))
    const v = selectTabletView({ ...h.state, phases }, NO_CHOICE, DEFAULT_TABLET_POLICY)
    expect(v.races.map((r) => r.label)).toEqual(['C1 Women Qualification', 'K1 Men - 2nd run'])
  })

  it('marks as running only the Phase whose status is running', () => {
    expect(view(harness()).races.map((r) => r.running)).toEqual([false, false, true, false])
  })

  it('does not list a Phase that is not held, and nothing fails, when an on-course Attempt names one', () => {
    const h = harness()
    h.runToEnd()
    expect(h.state.onCourse.attemptIds).toEqual(['K1M_X_8:44'])
    expect(view(h).races.map((r) => r.id)).toEqual([K1M_RUN1, C1W_TITLED, K1M_RUN2, C1W_UNKNOWN])
  })

  it('is empty with no store yet, the reason being that the tablet is connecting', () => {
    const v = selectTabletView(null, NO_CHOICE, DEFAULT_TABLET_POLICY)
    expect(v.races).toEqual([])
    expect(v.selectedRaceId).toBeNull()
    expect(v.content).toEqual({ kind: 'none', reason: 'connecting' })
  })
})

describe('selectTabletView: Phase choice', () => {
  it('defaults to the Phase of the first on-course Attempt', () => {
    expect(view(harness()).selectedRaceId).toBe(K1M_RUN2)
  })

  it('with nobody on course, defaults to the Phase of the most recently changed Standing, never a classification', () => {
    const h = harness()
    h.next() // the athlete on course finishes
    expect(view(h).selectedRaceId).toBe(K1M_RUN2)
    h.next() // upstream closes the run: the on-course set is empty
    expect(view(h).selectedRaceId).toBe(C1W_UNKNOWN)
    h.next() // a standing of the second run changes
    expect(view(h).selectedRaceId).toBe(K1M_RUN2)
  })

  it('does not fall on a Phase that does not exist when the first on-course Attempt names one', () => {
    const h = harness()
    h.runToEnd()
    expect(view(h).selectedRaceId).toBe(K1M_RUN2)
  })

  it('shows "select a race" when nothing is on course and no Standing names a listed Phase', () => {
    const h = harness()
    const state = { ...h.state, onCourse: { attemptIds: [], featuredByUpstream: null, asOf: null }, standings: {} }
    const v = selectTabletView(state, NO_CHOICE, DEFAULT_TABLET_POLICY)
    expect(v.selectedRaceId).toBeNull()
    expect(v.content).toEqual({ kind: 'none', reason: 'select-race' })
  })

  it("keeps the judge's own choice over the default at every step", () => {
    const h = harness()
    const choice = { judgeChoice: C1W_TITLED }
    expect(view(h, choice).selectedRaceId).toBe(C1W_TITLED)
    while (!h.done) {
      h.next()
      expect(view(h, choice).selectedRaceId).toBe(C1W_TITLED)
    }
  })

  it("falls back to the default while the judge's choice names no listed Phase", () => {
    const h = harness()
    expect(view(h, { judgeChoice: 'GONE_1' }).selectedRaceId).toBe(K1M_RUN2)
    expect(view(h, { judgeChoice: K1M_CLASSIFICATION }).selectedRaceId).toBe(K1M_RUN2)
  })
})

describe('selectTabletView: grid', () => {
  it('shows the rows of the selected race, by start order, with bib and start order', () => {
    const h = harness()
    expect(rowsOf(h)).toEqual([['12', 1], ['3', 2], ['7', 3]])
    expect(rowsOf(h, { judgeChoice: C1W_TITLED })).toEqual([['21', 1], ['22', 2]])
  })

  it('keys a row by its attemptId', () => {
    const { content } = view(harness())
    expect(content.kind === 'grid' && content.rows.map((r) => r.key)).toEqual([`${K1M_RUN2}:12`, `${K1M_RUN2}:3`, `${K1M_RUN2}:7`])
  })
})

describe('selectTabletView: gate group scope', () => {
  it('names the event and the course of the selected Phase, for the gate groups to be kept under', () => {
    const h = harness()
    const v = view(h)
    const courseId = h.state.phases[K1M_RUN2].courseId
    expect(courseId.state).toBe('known')
    expect(v.gateGroupScope).toEqual({
      eventId: h.state.event?.eventId,
      courseId: courseId.state === 'known' ? courseId.value : null,
      sectorEnds: null, // the fixture's course carries no sector ends
    })
    expect(v.gateGroupScope.eventId).toBe('ev2')
  })

  it('has no course for a Phase whose course is not known, and nothing before the store', () => {
    const h = harness()
    const phases = { ...h.state.phases, [K1M_RUN2]: { ...h.state.phases[K1M_RUN2], courseId: { state: 'unavailable' as const } } }
    expect(selectTabletView({ ...h.state, phases }, NO_CHOICE, DEFAULT_TABLET_POLICY).gateGroupScope.courseId).toBeNull()
    expect(selectTabletView(null, NO_CHOICE, DEFAULT_TABLET_POLICY).gateGroupScope).toEqual({ eventId: null, courseId: null, sectorEnds: null })
  })

  it('carries the sector ends of the course, none while they are not known', () => {
    const h = harness()
    const phaseCourse = h.state.phases[K1M_RUN2].courseId
    const courseId = phaseCourse.state === 'known' ? phaseCourse.value : ''
    const withSectors = (sectorEndsAfterGate: Course['sectorEndsAfterGate']) => ({
      ...h.state,
      courses: { ...h.state.courses, [courseId]: { ...h.state.courses[courseId], sectorEndsAfterGate } },
    })
    const scope = (state: typeof h.state) => selectTabletView(state, NO_CHOICE, DEFAULT_TABLET_POLICY).gateGroupScope

    expect(scope(withSectors({ state: 'known', value: [3, 5] } as Course['sectorEndsAfterGate'])).sectorEnds).toEqual([3, 5])
    expect(scope(withSectors({ state: 'not-yet' } as Course['sectorEndsAfterGate'])).sectorEnds).toBeNull()
  })
})
