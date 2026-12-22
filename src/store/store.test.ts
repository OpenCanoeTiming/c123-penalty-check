import { describe, expect, it } from 'vitest'
import type {
  Attempt,
  Class,
  Course,
  Observed,
  OnsiteEntry,
  Phase,
  Standing,
  WsMessage,
  WsPayload,
} from '@opencanoetiming/c123-contract'
import { applyMessage, hydrate, type Hydration } from './store'

// Synthetic fixtures (RULINGS R-27), written from CONTRACTS §1.2, §1.6, §7.1 and §7.2
// and the CLIENT-OBLIGATIONS rows the store follows.

const AT = '2026-09-15T10:14:02.083Z'
const LATER = '2026-09-15T10:14:30.000Z'
const NOT_YET = { state: 'not-yet' } as const
const NA = { state: 'unavailable', reason: 'not-applicable' } as const

function known<T>(value: T): Observed<T> {
  return {
    state: 'known',
    value,
    observedAt: AT,
    source: 'tcp',
    confidence: 'authoritative',
    provisional: false,
  }
}

const CLASS = 'K1M'
const PHASE_1 = 'K1M_BR1_5'
const PHASE_2 = 'K1M_BR2_6'

function attempt(
  phaseId: string,
  bib: string,
  over: Partial<Attempt> = {}
): Attempt {
  return {
    attemptId: `${phaseId}:${bib}`,
    phaseId,
    bib,
    entry: known({ entryId: `E${bib}` }),
    run: known(1),
    startOrder: known(Number(bib)),
    scheduledStart: NOT_YET,
    heat: NA,
    startLane: NA,
    status: known('not-started'),
    outcome: known({ kind: 'pending' }),
    gates: NOT_YET,
    splits: NA,
    faults: NA,
    courseOrder: NOT_YET,
    timeToBeat: NOT_YET,
    placement: NOT_YET,
    pairTotal: NA,
    countingRun: NA,
    underReview: known(false),
    qualified: NA,
    ...over,
  }
}

function phase(phaseId: string, over: Partial<Phase> = {}): Phase {
  return {
    phaseId,
    classId: CLASS,
    format: 'BR1',
    kind: 'race',
    scoringKind: 'duration',
    pair: null,
    heats: false,
    stage: 'run',
    date: '2026-09-15',
    courseId: known('1'),
    scheduledStart: NOT_YET,
    programmeOrder: known(5),
    title: NOT_YET,
    status: known('running'),
    ...over,
  }
}

function entry(entryId: string, over: Partial<OnsiteEntry> = {}): OnsiteEntry {
  return {
    entryId,
    classId: CLASS,
    displayName: known(`Paddler ${entryId}`),
    members: known([
      {
        givenName: 'Jan',
        familyName: 'Novak',
        birthYear: 2001,
        externalId: null,
      },
    ]),
    club: known('Club'),
    nation: known('CZE'),
    ageCategoryId: NA,
    eventBib: NA,
    isTeam: known(false),
    ...over,
  }
}

function klass(over: Partial<Class> = {}): Class {
  return {
    classId: CLASS,
    eventId: 'EV1',
    code: CLASS,
    name: known('K1 Men'),
    discipline: 'slalom',
    ageCategories: known([]),
    ...over,
  }
}

function course(over: Partial<Course> = {}): Course {
  return {
    courseId: '1',
    eventId: 'EV1',
    layout: known('DDU'),
    gates: known([
      { number: 1, kind: 'downstream' },
      { number: 2, kind: 'downstream' },
      { number: 3, kind: 'upstream' },
    ]),
    slots: NOT_YET,
    sectorEndsAfterGate: known([2]),
    splitsAfterGate: known([]),
    captions: NOT_YET,
    ...over,
  }
}

function standing(over: Partial<Standing> = {}): Standing {
  return {
    standingKey: `phase:${PHASE_1}`,
    classId: CLASS,
    scope: { kind: 'phase', phaseId: PHASE_1 },
    ageCategoryId: null,
    asOf: AT,
    entries: [
      {
        entryId: 'E1',
        bib: '1',
        rank: 1,
        order: 1,
        result: {
          kind: 'duration',
          runSeconds: 90,
          penaltySeconds: 2,
          totalSeconds: 92,
        },
        behindSeconds: 0,
        provisional: false,
        underReview: false,
      },
      {
        entryId: 'E2',
        bib: '2',
        rank: 2,
        order: 2,
        result: {
          kind: 'duration',
          runSeconds: 95,
          penaltySeconds: 0,
          totalSeconds: 95,
        },
        behindSeconds: 3,
        provisional: false,
        underReview: false,
      },
    ],
    anomalies: [],
    ...over,
  }
}

const ASOF = 100

function hydration(over: Partial<Hydration> = {}): Hydration {
  return {
    event: {
      asOfSeq: ASOF,
      event: { eventId: 'EV1', name: 'Spring slalom', details: NOT_YET },
      classes: [klass()],
      courses: [course()],
      pendingPhaseIds: [],
    },
    phases: [
      {
        asOfSeq: ASOF,
        phases: [phase(PHASE_1), phase(PHASE_2, { format: 'BR2' })],
      },
    ],
    entries: [{ asOfSeq: ASOF, entries: [entry('E1'), entry('E2')] }],
    attempts: [
      {
        asOfSeq: ASOF,
        attempts: [attempt(PHASE_1, '1'), attempt(PHASE_1, '2')],
      },
      { asOfSeq: ASOF, attempts: [attempt(PHASE_2, '1')] },
    ],
    standings: [{ asOfSeq: ASOF, standings: [standing()] }],
    onCourse: {
      asOfSeq: ASOF,
      attempts: [attempt(PHASE_1, '2', { status: known('on-course') })],
      featuredByUpstream: null,
      asOf: AT,
    },
    checks: [],
    ...over,
  }
}

let seq = ASOF
function msg(payload: WsPayload): WsMessage {
  seq += 1
  return { ...payload, seq }
}

describe('hydrate', () => {
  it('keys every entity by its own id', () => {
    const s = hydrate(hydration())
    expect(s.event?.eventId).toBe('EV1')
    expect(Object.keys(s.classes)).toEqual([CLASS])
    expect(Object.keys(s.courses)).toEqual(['1'])
    expect(Object.keys(s.phases).sort()).toEqual([PHASE_1, PHASE_2])
    expect(Object.keys(s.entries).sort()).toEqual(['E1', 'E2'])
    expect(Object.keys(s.attempts).sort()).toEqual([
      `${PHASE_1}:1`,
      `${PHASE_1}:2`,
      `${PHASE_2}:1`,
    ])
    expect(Object.keys(s.standings)).toEqual([`phase:${PHASE_1}`])
  })

  it('keeps the on-course set as sent, with featuredByUpstream and asOf', () => {
    const s = hydrate(
      hydration({
        onCourse: {
          asOfSeq: ASOF,
          attempts: [attempt(PHASE_1, '2'), attempt(PHASE_1, '1')],
          featuredByUpstream: `${PHASE_1}:1`,
          asOf: AT,
        },
      })
    )
    expect(s.onCourse).toEqual({
      attemptIds: [`${PHASE_1}:2`, `${PHASE_1}:1`],
      featuredByUpstream: `${PHASE_1}:1`,
      asOf: AT,
    })
  })

  it('holds the on-course Attempts by attemptId, even of a Phase whose attempts were not requested', () => {
    const s = hydrate(
      hydration({
        attempts: [],
        onCourse: {
          asOfSeq: ASOF,
          attempts: [attempt(PHASE_2, '7')],
          featuredByUpstream: null,
          asOf: null,
        },
      })
    )
    expect(s.attempts[`${PHASE_2}:7`]?.bib).toBe('7')
    expect(s.onCourse.asOf).toBeNull()
  })

  it('takes asOfSeq as the smallest asOfSeq among the bodies', () => {
    const h = hydration()
    const s = hydrate({ ...h, entries: [{ ...h.entries[0], asOfSeq: 97 }] })
    expect(s.asOfSeq).toBe(97)
  })

  it('keeps two Phases with the same bib as two Attempts', () => {
    const s = hydrate(hydration())
    expect(s.attempts[`${PHASE_1}:1`]?.phaseId).toBe(PHASE_1)
    expect(s.attempts[`${PHASE_2}:1`]?.phaseId).toBe(PHASE_2)
  })

  it('keeps a null gate penalty null and an absent memberPenalties absent', () => {
    const s = hydrate(
      hydration({
        attempts: [
          {
            asOfSeq: ASOF,
            attempts: [
              attempt(PHASE_1, '1', {
                gates: known([
                  { number: 1, penalty: null },
                  { number: 2, penalty: 0 },
                ]),
              }),
            ],
          },
        ],
      })
    )
    const gates = s.attempts[`${PHASE_1}:1`]?.gates
    expect(gates?.state).toBe('known')
    if (gates?.state !== 'known') return
    expect(gates.value[0].penalty).toBeNull()
    expect(gates.value[1].penalty).toBe(0)
    expect('memberPenalties' in gates.value[0]).toBe(false)
  })
})

describe('per-field deltas', () => {
  it('leaves an omitted field untouched', () => {
    const s0 = hydrate(hydration())
    const before = s0.attempts[`${PHASE_1}:1`]
    const s = applyMessage(
      s0,
      msg({
        type: 'attempt.updated',
        attemptId: `${PHASE_1}:1`,
        fields: { status: known('on-course') },
      })
    )
    const after = s.attempts[`${PHASE_1}:1`]
    expect(after.status).toEqual(known('on-course'))
    expect(after.entry).toEqual(before.entry)
    expect(after.startOrder).toEqual(before.startOrder)
    expect(after.underReview).toEqual(before.underReview)
    expect(after.phaseId).toBe(PHASE_1)
    expect(after.bib).toBe('1')
  })

  it('resets a field on an explicit not-yet', () => {
    const s0 = hydrate(
      hydration({
        attempts: [
          {
            asOfSeq: ASOF,
            attempts: [
              attempt(PHASE_1, '1', {
                gates: known([{ number: 1, penalty: 2 }]),
                placement: known({ rank: 1, order: 1 }),
              }),
            ],
          },
        ],
      })
    )
    const s = applyMessage(
      s0,
      msg({
        type: 'attempt.updated',
        attemptId: `${PHASE_1}:1`,
        fields: { gates: NOT_YET, placement: NOT_YET },
      })
    )
    expect(s.attempts[`${PHASE_1}:1`].gates).toEqual(NOT_YET)
    expect(s.attempts[`${PHASE_1}:1`].placement).toEqual(NOT_YET)
  })

  it('keeps a null gate penalty null through a delta', () => {
    const s = applyMessage(
      hydrate(hydration()),
      msg({
        type: 'attempt.updated',
        attemptId: `${PHASE_1}:1`,
        fields: {
          gates: known([
            { number: 1, penalty: null },
            { number: 2, penalty: 0 },
            { number: 3, penalty: 50 },
          ]),
        },
      })
    )
    const gates = s.attempts[`${PHASE_1}:1`].gates
    expect(gates).toEqual(
      known([
        { number: 1, penalty: null },
        { number: 2, penalty: 0 },
        { number: 3, penalty: 50 },
      ])
    )
  })

  it("updates one Phase's Attempt without touching another Phase's with the same bib", () => {
    const s0 = hydrate(hydration())
    const other = s0.attempts[`${PHASE_2}:1`]
    const s = applyMessage(
      s0,
      msg({
        type: 'attempt.updated',
        attemptId: `${PHASE_1}:1`,
        fields: { status: known('finished') },
      })
    )
    expect(s.attempts[`${PHASE_1}:1`].status).toEqual(known('finished'))
    expect(s.attempts[`${PHASE_2}:1`]).toBe(other)
  })

  it('creates an unknown Attempt from fields, under its attemptId', () => {
    const whole = attempt(PHASE_2, '1')
    const { attemptId, ...fields } = attempt(PHASE_1, '9')
    const s = applyMessage(
      hydrate(hydration({ attempts: [{ asOfSeq: ASOF, attempts: [whole] }] })),
      msg({ type: 'attempt.updated', attemptId, fields })
    )
    expect(s.attempts[attemptId]).toEqual(attempt(PHASE_1, '9'))
    expect(s.attempts[`${PHASE_2}:1`]).toBe(whole)
  })

  it('applies a known-to-known entry change as an ordinary field update', () => {
    const s = applyMessage(
      hydrate(hydration()),
      msg({
        type: 'attempt.updated',
        attemptId: `${PHASE_1}:1`,
        fields: { entry: known({ entryId: 'E2' }) },
      })
    )
    expect(s.attempts[`${PHASE_1}:1`].entry).toEqual(known({ entryId: 'E2' }))
    expect(s.attempts[`${PHASE_1}:1`].bib).toBe('1')
  })

  it('applies phase.updated per field and creates an unknown Phase', () => {
    const s1 = applyMessage(
      hydrate(hydration()),
      msg({
        type: 'phase.updated',
        phaseId: PHASE_1,
        fields: { status: known('unofficial') },
      })
    )
    expect(s1.phases[PHASE_1].status).toEqual(known('unofficial'))
    expect(s1.phases[PHASE_1].format).toBe('BR1')
    expect(s1.phases[PHASE_1].courseId).toEqual(known('1'))

    const { phaseId, ...fields } = phase('K1W_BR1_7')
    const s2 = applyMessage(s1, msg({ type: 'phase.updated', phaseId, fields }))
    expect(s2.phases[phaseId]).toEqual(phase('K1W_BR1_7'))
  })

  it('applies entry.updated per field, resets on not-yet and creates an unknown Entry', () => {
    const s1 = applyMessage(
      hydrate(hydration()),
      msg({ type: 'entry.updated', entryId: 'E1', fields: { club: NOT_YET } })
    )
    expect(s1.entries.E1.club).toEqual(NOT_YET)
    expect(s1.entries.E1.displayName).toEqual(known('Paddler E1'))

    const { entryId, ...fields } = entry('E9')
    const s2 = applyMessage(s1, msg({ type: 'entry.updated', entryId, fields }))
    expect(s2.entries.E9).toEqual(entry('E9'))
  })

  it('applies class.updated per field and creates an unknown Class', () => {
    const s1 = applyMessage(
      hydrate(hydration()),
      msg({
        type: 'class.updated',
        classId: CLASS,
        fields: { name: known('K1 Men Open') },
      })
    )
    expect(s1.classes[CLASS].name).toEqual(known('K1 Men Open'))
    expect(s1.classes[CLASS].ageCategories).toEqual(known([]))

    const { classId, ...fields } = klass({ classId: 'C1W', code: 'C1W' })
    const s2 = applyMessage(s1, msg({ type: 'class.updated', classId, fields }))
    expect(s2.classes.C1W).toEqual(klass({ classId: 'C1W', code: 'C1W' }))
  })

  it('keeps null, an absent key and 0 distinct', () => {
    const s = applyMessage(
      hydrate(hydration()),
      msg({
        type: 'attempt.updated',
        attemptId: `${PHASE_1}:1`,
        fields: {
          pairTotal: known(null),
          startOrder: known(0),
          gates: known([
            { number: 1, penalty: null, memberPenalties: [null, 0] },
          ]),
        },
      })
    )
    const a = s.attempts[`${PHASE_1}:1`]
    expect(a.pairTotal).toEqual(known(null))
    expect(a.startOrder).toEqual(known(0))
    expect(a.gates).toEqual(
      known([{ number: 1, penalty: null, memberPenalties: [null, 0] }])
    )
  })
})

describe('whole-resource replacement', () => {
  it('replaces a standing on standing.updated instead of merging it', () => {
    const replacement = standing({
      asOf: LATER,
      entries: [standing().entries[1]],
    })
    const s = applyMessage(
      hydrate(hydration()),
      msg({ type: 'standing.updated', standing: replacement })
    )
    expect(s.standings[`phase:${PHASE_1}`]).toEqual(replacement)
    expect(s.standings[`phase:${PHASE_1}`].entries).toHaveLength(1)
  })

  it('creates a standing it does not hold, by standingKey', () => {
    const other = standing({
      standingKey: `phase:${PHASE_2}`,
      scope: { kind: 'phase', phaseId: PHASE_2 },
    })
    const s = applyMessage(
      hydrate(hydration()),
      msg({ type: 'standing.updated', standing: other })
    )
    expect(Object.keys(s.standings).sort()).toEqual([
      `phase:${PHASE_1}`,
      `phase:${PHASE_2}`,
    ])
  })

  it('replaces a course on course.updated instead of merging it', () => {
    const { captions: _omitted, ...withoutCaptions } = course()
    void _omitted
    const replacement = {
      ...withoutCaptions,
      gates: known([{ number: 1, kind: 'upstream' as const }]),
    }
    const s = applyMessage(
      hydrate(hydration()),
      msg({ type: 'course.updated', course: replacement as Course })
    )
    expect(s.courses['1']).toEqual(replacement)
    expect('captions' in s.courses['1']).toBe(false)
  })

  it("replaces the on-course set in the message's order", () => {
    const s0 = hydrate(hydration())
    const ids = [`${PHASE_1}:2`, `${PHASE_2}:1`, `${PHASE_1}:1`]
    const s = applyMessage(
      s0,
      msg({
        type: 'oncourse.updated',
        attemptIds: ids,
        featuredByUpstream: `${PHASE_2}:1`,
        asOf: LATER,
      })
    )
    expect(s.onCourse).toEqual({
      attemptIds: ids,
      featuredByUpstream: `${PHASE_2}:1`,
      asOf: LATER,
    })

    const s2 = applyMessage(
      s,
      msg({
        type: 'oncourse.updated',
        attemptIds: [],
        featuredByUpstream: null,
        asOf: LATER,
      })
    )
    expect(s2.onCourse.attemptIds).toEqual([])
    expect(s2.onCourse.featuredByUpstream).toBeNull()
  })
})

describe('seq', () => {
  it('discards a message at or below the hydration asOfSeq', () => {
    const s0 = hydrate(hydration())
    const at = applyMessage(s0, {
      seq: ASOF,
      type: 'attempt.updated',
      attemptId: `${PHASE_1}:1`,
      fields: { status: known('finished') },
    })
    expect(at).toBe(s0)
    const below = applyMessage(s0, {
      seq: ASOF - 5,
      type: 'standing.updated',
      standing: standing({ entries: [] }),
    })
    expect(below).toBe(s0)
  })

  it('applies a message above asOfSeq', () => {
    const s0 = hydrate(hydration())
    const s = applyMessage(s0, {
      seq: ASOF + 1,
      type: 'attempt.updated',
      attemptId: `${PHASE_1}:1`,
      fields: { status: known('finished') },
    })
    expect(s.attempts[`${PHASE_1}:1`].status).toEqual(known('finished'))
  })
})
