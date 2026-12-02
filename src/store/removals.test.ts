import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Attempt, Standing } from '@opencanoetiming/c123-contract'
import { loadFixture, startHarness, type Harness } from '../fixture/harness'
import { hydrationFrom } from '../fixture/stepper'
import { hydrate, type StoreState } from './store'
import { checkAt, flagsAt } from './workflow'

// Tier 3 through the harness (TEST-ARCHITECTURE §3.3) over synthetic fixtures (RULINGS R-27) written
// from CONTRACTS §1.6, §2.4, §2.6, §2.10, §4, §7.2 and §9.12; CLIENT-OBLIGATIONS rows L53, L109, L110,
// L111, L115, L141, L221, L222 (store half), L223 (store half).

const DIR = resolve(process.cwd(), 'tests/fixtures/synthetic')
const P1 = 'K1M_BR1_6'
const P2 = 'K1M_BR2_6'
const id = (phaseId: string, bib: string) => `${phaseId}:${bib}`
const OFFSET = 37_000

type FixtureJson = { steps: Record<string, unknown>[] }

function read(name: string): FixtureJson {
  return JSON.parse(readFileSync(resolve(DIR, `${name}.json`), 'utf8'))
}

function harness(name: string, change?: (f: FixtureJson) => void): Harness {
  const json = read(name)
  change?.(json)
  return startHarness(loadFixture(json), { offsetMs: OFFSET })
}

function steps(h: Harness, n: number) {
  for (let i = 0; i < n; i++) h.next()
}

function hydrated(name: string): StoreState {
  const json = read(name)
  return hydrate(hydrationFrom(name, json.steps[0].responses as Record<string, unknown>))
}

const attemptsOf = (s: StoreState, phaseId: string) =>
  Object.values(s.attempts)
    .filter((a) => a.phaseId === phaseId)
    .map((a) => a.attemptId)
    .sort()

const value = <T,>(o: { state: string; value?: T }) => (o.state === 'known' ? o.value : o.state)

describe('attempt.deleted (CONTRACTS §2.6, §7.2, §9.12)', () => {
  const NAME = 'slalom-k1m-bib-removed-returns'
  const A1 = id(P1, '1')
  const A2 = id(P1, '2')
  const A4 = id(P1, '4')

  it('takes a re-bib that arrives as attempt.updated as a re-pointed entry, never as a removal', () => {
    const h = harness(NAME)
    steps(h, 4)
    expect(value(h.state.attempts[A1].entry)).toEqual({ entryId: 'E4' })
    expect(value(h.state.attempts[A4].entry)).toEqual({ entryId: 'E1' })
    expect(checkAt(h.state, A1, 1, 4)).toMatchObject({ status: 'verified', valueAtCheck: 0 })
    expect(attemptsOf(h.state, P1)).toHaveLength(5)
  })

  it('removes the Attempt with its checks and flags, keeps its Entry and holds its resolved write', () => {
    const h = harness(NAME)
    steps(h, 5)
    expect(h.state.writes['w-0001']).toMatchObject({ status: 'mismatched' })
    expect(h.state.writes['w-0001']).not.toHaveProperty('confirmedValue')
    expect(checkAt(h.state, A2, 1, 2)).toBeDefined()

    h.next() // attempt.deleted
    expect(h.state.attempts[A2]).toBeUndefined()
    expect(checkAt(h.state, A2, 1, 2)).toBeUndefined()
    expect(flagsAt(h.state, A2, 1, 4)).toEqual([])
    expect(h.state.flags['f-0001']).toBeUndefined()
    expect(h.state.entries.E2).toBeDefined()
    expect(h.state.writes['w-0001']).toMatchObject({ status: 'mismatched', target: { bib: '2' } })
    expect(checkAt(h.state, A1, 1, 4)).toMatchObject({ status: 'verified' })
    expect(attemptsOf(h.state, P1)).toEqual([A1, id(P1, '3'), A4, id(P1, '5')])
    expect(h.state.standings[`phase:${P1}/all`].entries.map((e) => e.entryId)).toEqual(['E4'])

    h.next() // the standing that held it, in the same unit
    expect(h.state.standings[`phase:${P1}/all`].entries.map((e) => e.bib)).toEqual(['1'])
  })

  it('creates a returning Attempt whole, its check and flag back only by their pushes', () => {
    const h = harness(NAME)
    const before = hydrated(NAME).attempts[A2]
    steps(h, 8) // attempt.updated creates bib 2 again
    expect(h.state.attempts[A2]).toEqual<Attempt>(before)
    expect(checkAt(h.state, A2, 1, 2)).toBeUndefined()
    expect(flagsAt(h.state, A2, 1, 4)).toEqual([])

    h.runToEnd()
    expect(checkAt(h.state, A2, 1, 2)).toMatchObject({ status: 'verified', valueAtCheck: 2 })
    expect(flagsAt(h.state, A2, 1, 4).map((f) => f.flagId)).toEqual(['f-0001'])
    expect(h.state.writes['w-0001']).toMatchObject({ status: 'mismatched' })
    expect(h.state.standings[`phase:${P1}/all`].entries.map((e) => e.bib)).toEqual(['1', '2'])
  })
})

describe("attempt.deleted: the Attempt's standing entries (CONTRACTS §7.2)", () => {
  const NAME = 'slalom-k1m-phase-removed-returns'
  const PAIR = `pair:${P2}/all`
  const deleting = (attemptId: string, before: Record<string, unknown>[] = []) =>
    harness(NAME, (f) => {
      f.steps = [
        f.steps[0],
        ...before,
        { seq: 1041 + before.length, observedAt: '2026-09-15T10:15:00.000Z', type: 'attempt.deleted', attemptId },
      ]
    })

  it("removes its entry from the Standings of its own Phase, a second run's from the pair it feeds", () => {
    const h = deleting(id(P2, '1'))
    h.runToEnd()
    expect(h.state.standings[`phase:${P2}/all`].entries).toEqual([])
    expect(h.state.standings[PAIR].entries).toEqual([])
    expect(h.state.standings[`phase:${P1}/all`].entries.map((e) => e.entryId)).toEqual(['E1', 'E2'])
  })

  it("leaves another Phase's Standings, the pair a first run does not own included", () => {
    const h = deleting(id(P1, '1'))
    h.runToEnd()
    expect(h.state.standings[`phase:${P1}/all`].entries.map((e) => e.entryId)).toEqual(['E2'])
    expect(h.state.standings[PAIR].entries.map((e) => e.entryId)).toEqual(['E1'])
    expect(h.state.standings[`phase:${P2}/all`].entries.map((e) => e.entryId)).toEqual(['E1'])
  })

  it('removes nothing from Standings when its entry is not known', () => {
    const h = deleting(id(P2, '1'), [
      { seq: 1041, observedAt: '2026-09-15T10:14:50.000Z', type: 'attempt.updated', attemptId: id(P2, '1'), fields: { entry: { state: 'not-yet' } } },
    ])
    h.runToEnd()
    expect(h.state.attempts[id(P2, '1')]).toBeUndefined()
    expect(h.state.standings[PAIR].entries.map((e) => e.entryId)).toEqual(['E1'])
    expect(h.state.standings[`phase:${P2}/all`].entries.map((e) => e.entryId)).toEqual(['E1'])
  })
})

describe('phase.deleted (CONTRACTS §2.4, §7.2, §9.12)', () => {
  const NAME = 'slalom-k1m-phase-removed-returns'

  it('removes the Phase, its Attempts with their checks and flags, and every Standing naming it', () => {
    const h = harness(NAME)
    steps(h, 3)
    const s = h.state
    expect(s.phases[P1]).toBeUndefined()
    expect(attemptsOf(s, P1)).toEqual([])
    expect(checkAt(s, id(P1, '1'), 1, 4)).toBeUndefined()
    expect(s.flags['f-0001']).toBeUndefined()
    expect(s.standings[`phase:${P1}/all`]).toBeUndefined()
    expect(s.standings[`pair:${P2}/all`]).toBeUndefined() // a pair naming it as the first run
    expect(s.writes['w-0001']).toMatchObject({ status: 'mismatched', target: { phaseId: P1, bib: '2' } })
  })

  it('keeps its Class, the Entries, the Courses and the other Phase with its Attempts, check and standing', () => {
    const h = harness(NAME)
    const s0 = h.state
    steps(h, 3)
    const s = h.state
    expect(s.classes).toBe(s0.classes)
    expect(s.entries).toBe(s0.entries)
    expect(s.courses).toBe(s0.courses)
    expect(s.phases[P2]).toBe(s0.phases[P2])
    expect(attemptsOf(s, P2)).toEqual([id(P2, '1'), id(P2, '2')])
    expect(checkAt(s, id(P2, '1'), 1, 1)).toMatchObject({ status: 'verified' })
    expect(s.standings[`phase:${P2}/all`]).toBe(s0.standings[`phase:${P2}/all`])

    h.next() // the second run presents siblingPhaseId null
    expect(h.state.phases[P2].pair).toEqual({ role: 'second', siblingPhaseId: null, combination: 'best' })
  })

  it('creates a returning Phase and its Attempts whole; checks, flags and standings come back by push', () => {
    const h = harness(NAME)
    const s0 = h.state
    steps(h, 10) // the Phase and its five Attempts again
    expect(h.state.phases[P1]).toEqual(s0.phases[P1])
    for (const a of attemptsOf(s0, P1)) expect(h.state.attempts[a]).toEqual(s0.attempts[a])
    expect(checkAt(h.state, id(P1, '1'), 1, 4)).toBeUndefined()

    h.runToEnd()
    expect(checkAt(h.state, id(P1, '1'), 1, 4)).toEqual(checkAt(s0, id(P1, '1'), 1, 4))
    expect(h.state.flags['f-0001']).toEqual(s0.flags['f-0001'])
    expect(h.state.phases[P2].pair).toEqual(s0.phases[P2].pair)
    expect(Object.keys(h.state.standings).sort()).toEqual(Object.keys(s0.standings).sort())
    expect(h.state.writes['w-0001']).toMatchObject({ status: 'mismatched' })
  })
})

describe('scope.replaced (CONTRACTS §2.10, §4, §7.2)', () => {
  const NAME = 'slalom-k1m-rebaseline-drops-attempt'

  it('replaces the scope: the removed Attempt is gone, the carried ones are taken whole', () => {
    const h = harness(NAME)
    const s0 = h.state
    steps(h, 3)
    const s = h.state
    expect(attemptsOf(s, P1)).toEqual(['1', '2', '3', '4'].map((b) => id(P1, b)))
    expect(value(s.attempts[id(P1, '3')].gates)).toMatchObject([{}, {}, {}, { penalty: 0 }, {}, {}])
    expect(s.attempts[id(P1, '1')]).toEqual(s0.attempts[id(P1, '1')])
    expect(checkAt(s, id(P1, '5'), 1, 2)).toBeUndefined() // dropped with attempt.deleted
    expect(s.standings[`phase:${P1}/all`].asOf).toBe('2026-09-15T10:15:00.000Z')
  })

  it('leaves Phases, Entries, Classes, Courses, checks, flags and write requests untouched', () => {
    const h = harness(NAME)
    const s0 = h.state
    steps(h, 2)
    const before = h.state
    h.next()
    const s = h.state
    expect(s.phases).toBe(s0.phases)
    expect(s.entries).toBe(s0.entries)
    expect(s.classes).toBe(s0.classes)
    expect(s.courses).toBe(s0.courses)
    expect(s.checks).toBe(before.checks)
    expect(s.flags).toBe(before.flags)
    expect(s.writes).toBe(before.writes)
    expect(checkAt(s, id(P1, '1'), 1, 4)).toMatchObject({ status: 'verified' })
    expect(s.flags['f-0001']).toBeDefined()
    expect(s.writes['w-0001']).toMatchObject({ status: 'pending' })
  })

  it('removes an Attempt of the scope the message does not carry, never merging', () => {
    // The same re-baseline without the preceding attempt.deleted: the replace alone removes bib 5.
    const h = harness(NAME, (f) => f.steps.splice(2, 1))
    steps(h, 2)
    expect(h.state.attempts[id(P1, '5')]).toBeUndefined()
    expect(attemptsOf(h.state, P1)).toHaveLength(4)
    expect(h.state.writes['w-0001']).toMatchObject({ status: 'pending' })
  })

  it('removes a Standing of the scope the message does not carry', () => {
    const h = harness(NAME, (f) => {
      f.steps[3].standings = []
    })
    h.runToEnd()
    expect(h.state.standings[`phase:${P1}/all`]).toBeUndefined()
  })

  it("replaces only the scope's Phase: another Phase's Attempts and standing stay, a pair naming it goes", () => {
    const s0 = hydrated('slalom-k1m-phase-removed-returns')
    const carried = attemptsOf(s0, P1).map((a) => s0.attempts[a]).filter((a) => a.bib !== '5')
    const h = harness('slalom-k1m-phase-removed-returns', (f) => {
      f.steps = [
        f.steps[0],
        {
          seq: 1041, observedAt: '2026-09-15T10:15:00.000Z', type: 'scope.replaced', scope: { kind: 'phase', phaseId: P1 },
          attempts: carried, standings: [s0.standings[`phase:${P1}/all`]],
        },
      ]
    })
    h.next()
    expect(attemptsOf(h.state, P1)).toEqual(carried.map((a) => a.attemptId).sort())
    expect(attemptsOf(h.state, P2)).toEqual([id(P2, '1'), id(P2, '2')])
    expect(h.state.standings[`phase:${P2}/all`]).toEqual(s0.standings[`phase:${P2}/all`])
    expect(h.state.standings[`pair:${P2}/all`]).toBeUndefined()
    expect(h.state.phases).toEqual(s0.phases)
  })

  it('replaces every Attempt and Standing of the event for an event scope', () => {
    const s0 = hydrated('slalom-k1m-phase-removed-returns')
    const kept: Standing = s0.standings[`phase:${P2}/all`]
    const h = harness('slalom-k1m-phase-removed-returns', (f) => {
      f.steps = [
        f.steps[0],
        {
          seq: 1041, observedAt: '2026-09-15T10:15:00.000Z', type: 'scope.replaced', scope: { kind: 'event' },
          attempts: [s0.attempts[id(P2, '1')]], standings: [kept],
        },
      ]
    })
    h.next()
    expect(Object.keys(h.state.attempts)).toEqual([id(P2, '1')])
    expect(Object.keys(h.state.standings)).toEqual([kept.standingKey])
    expect(h.state.phases).toEqual(s0.phases)
    expect(h.state.checks).toEqual(s0.checks)
  })
})

describe('event.changed (CONTRACTS §1.6, §7.2, RULINGS R-25)', () => {
  const NAME = 'slalom-k1m-event-changed'

  it('hydrates with no hydration requested', () => {
    expect(harness(NAME).state.hydrationRequested).toBeNull()
  })

  it('replaces the held Event whole on its own eventId and keeps everything else', () => {
    const h = harness(NAME)
    const s0 = h.state
    h.next()
    const s = h.state
    expect(s.event).toEqual({
      eventId: 'ev1',
      name: 'Autumn Slalom 2026',
      details: {
        state: 'known', value: { venue: 'Troja', startDate: '2026-09-15', endDate: '2026-09-15' },
        observedAt: '2026-09-15T10:14:30.000Z', source: 'xml', confidence: 'authoritative', provisional: false,
      },
    })
    for (const key of ['classes', 'courses', 'phases', 'entries', 'attempts', 'standings', 'onCourse', 'checks', 'flags', 'writes'] as const) {
      expect(s[key]).toBe(s0[key])
    }
    expect(s.hydrationRequested).toBeNull()
  })

  it('discards everything on another eventId and asks for a new hydration', () => {
    const h = harness(NAME)
    h.runToEnd()
    const s = h.state
    expect(s.event).toBeNull()
    expect(s.classes).toEqual({})
    expect(s.courses).toEqual({})
    expect(s.phases).toEqual({})
    expect(s.entries).toEqual({})
    expect(s.attempts).toEqual({})
    expect(s.standings).toEqual({})
    expect(s.onCourse).toEqual({ attemptIds: [], featuredByUpstream: null, asOf: null })
    expect(s.checks).toEqual({})
    expect(s.flags).toEqual({})
    expect(s.writes).toEqual({})
    expect(s.hydrationRequested).toEqual({ eventId: 'ev2' })
  })
})
