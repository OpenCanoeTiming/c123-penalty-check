import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadFixture, startHarness } from './harness'

// TEST-ARCHITECTURE §3.3 (harness shape), §4 (fixture format); CLIENT-OBLIGATIONS L130, L131 and the
// rows parked for a client's own synthetic fixtures (L345, L349, L350; RULINGS R-27). Until the contract
// package ships a schema for a whole fixture file, the harness checks the header and the steps itself
// and an `admitted` block against the package's schema.

const DIR = resolve(process.cwd(), 'tests/fixtures/synthetic')
const FIRST = 'slalom-k1m-one-run.json'
const P = 'K1M_BR1_6'
const FINISHER = `${P}:3`
const OFFSET = 37_000 // the stated offset of the fake clock from the hydration step's observedAt

const HYDRATED = '2026-09-15T10:13:50.000Z'
const FINISH = '2026-09-15T10:15:37.420Z'
const CLOSURE = '2026-09-15T10:15:38.100Z'
const CHANGE = '2026-09-15T10:16:05.000Z'

function read(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(resolve(DIR, name), 'utf8'))
}

type FixtureJson = {
  fixtureId?: string
  domainLayerVersion: { contract: string }
  source: { kind: string; reason?: string }
  admitted?: unknown
  steps: Record<string, unknown>[]
}

function variant(change: (f: FixtureJson) => void): unknown {
  const copy = structuredClone(read(FIRST)) as unknown as FixtureJson
  change(copy)
  return copy
}

const at = (iso: string) => Date.parse(iso) + OFFSET

const value = <T,>(o: { state: string; value?: T }) => (o.state === 'known' ? o.value : o.state)
const penalties = (o: { state: string; value?: { penalty: number | null }[] }) =>
  o.state === 'known' ? o.value?.map((g) => g.penalty) : o.state

describe('fixture files (TEST-ARCHITECTURE §4)', () => {
  const files = readdirSync(DIR).filter((n) => n.endsWith('.json'))

  it('has the first synthetic fixture', () => {
    expect(files).toContain(FIRST)
  })

  for (const name of files) {
    it(`${name} is a valid synthetic fixture with a reason`, () => {
      const fixture = loadFixture(read(name))
      expect(fixture.source.kind).toBe('synthetic')
      expect(fixture.source.reason.trim().length).toBeGreaterThan(0)
    })
  }

  it('throws, loudly, on a domainLayerVersion.contract other than the pinned package', () => {
    expect(() => loadFixture(variant((f) => (f.domainLayerVersion.contract = '0.1.0')))).toThrow(
      /domainLayerVersion\.contract 0\.1\.0 differs .* 0\.2\.0/
    )
  })

  it('rejects a fixture without a fixtureId', () => {
    expect(() => loadFixture(variant((f) => delete f.fixtureId))).toThrow(/fixtureId/)
  })

  it('rejects a recording as tier-3 input: only synthetic fixtures feed it', () => {
    expect(() => loadFixture(variant((f) => (f.source.kind = 'recording')))).toThrow(/synthetic/)
  })

  it('rejects a synthetic fixture without a reason', () => {
    expect(() => loadFixture(variant((f) => delete f.source.reason))).toThrow(/reason/)
  })

  it('rejects a file whose first step is not the hydration step', () => {
    expect(() => loadFixture(variant((f) => f.steps.shift()))).toThrow(/hydration/)
  })

  it('rejects a hydration step without observedAt', () => {
    expect(() => loadFixture(variant((f) => delete f.steps[0].observedAt))).toThrow(/observedAt/)
  })

  it('rejects a hydration response under a path the store does not hydrate from', () => {
    const misnamed = variant((f) => {
      const responses = f.steps[0].responses as Record<string, unknown>
      responses['/api/oncourse/'] = responses['/api/oncourse']
      delete responses['/api/oncourse']
    })
    expect(() => loadFixture(misnamed)).toThrow(/\/api\/oncourse\//)
  })

  it('rejects a delta whose type the contract does not define', () => {
    expect(() => loadFixture(variant((f) => (f.steps[1].type = 'attempt.changed')))).toThrow(/attempt\.changed/)
  })

  it('rejects a delta step without seq or observedAt', () => {
    expect(() => loadFixture(variant((f) => delete f.steps[1].seq))).toThrow(/seq/)
    expect(() => loadFixture(variant((f) => delete f.steps[2].observedAt))).toThrow(/observedAt/)
  })

  it('validates an admitted block against the package schema', () => {
    const block = {
      status: 'admitted',
      gate1: false,
      gate2: true,
      gate3: {
        mechanical: {
          attempts: 1, fields: 1, match: 1, mismatch: 0, changedAfterWindow: 0, changedAfterWindowEqualsWindowEnd: 0,
          noFinalRow: 0, report: { file: 'r.json', sha256: 'a'.repeat(64) }, against: 'published-results', windowSpansWholeRaces: true,
        },
        human: 'human-checked-2026-09-15 by A. Checker',
      },
      evidence: {
        gate1: { stepLogSha256: ['a'.repeat(64), 'a'.repeat(64)], finalStateSha256: ['b'.repeat(64), 'b'.repeat(64)], candidateSha256: ['c'.repeat(64), 'c'.repeat(64)] },
        gate2: { checker: 'x', violations: {}, exercised: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`P${i + 1}`, 1])) },
      },
    }
    expect(() => loadFixture(variant((f) => (f.admitted = { ...block, gate1: true })))).not.toThrow()
    expect(() => loadFixture(variant((f) => (f.admitted = block)))).toThrow(/admitted/) // gate1 false cannot be admitted
  })
})

describe('tier-3 harness (TEST-ARCHITECTURE §3.3)', () => {
  const fixture = () => loadFixture(read(FIRST))

  it('refuses a zero offset: the clock must never equal observedAt', () => {
    expect(() => startHarness(fixture(), { offsetMs: 0 })).toThrow(/offset/)
  })

  it('initialises the store from the hydration step, the clock at observedAt + the offset', () => {
    const h = startHarness(fixture(), { offsetMs: OFFSET })
    expect(h.clock.now()).toBe(at(HYDRATED))
    expect(h.clock.now()).not.toBe(Date.parse(HYDRATED))
    expect(h.state.asOfSeq).toBe(1040)
    expect(Object.keys(h.state.classes)).toEqual(['K1M'])
    expect(Object.keys(h.state.phases)).toEqual([P])
    expect(Object.keys(h.state.entries).sort()).toEqual(['E1', 'E2', 'E3', 'E4', 'E5'])
    expect(value(h.state.courses['1'].gates)).toEqual([
      { number: 1, kind: 'downstream' }, { number: 2, kind: 'downstream' }, { number: 3, kind: 'upstream' },
      { number: 4, kind: 'downstream' }, { number: 5, kind: 'downstream' }, { number: 6, kind: 'downstream' },
    ])
    const a = (bib: string) => h.state.attempts[`${P}:${bib}`]
    expect(Object.keys(h.state.attempts).sort()).toEqual([1, 2, 3, 4, 5].map((b) => `${P}:${b}`))
    expect([value(a('1').status), penalties(a('1').gates)]).toEqual(['finished', [0, 0, 0, 0, 0, 0]])
    expect([value(a('2').status), penalties(a('2').gates)]).toEqual(['finished', [0, 2, 0, 50, 0, 0]])
    expect([value(a('3').status), penalties(a('3').gates)]).toEqual(['on-course', [0, 0, 2, null, null, null]])
    expect([value(a('4').status), penalties(a('4').gates)]).toEqual(['not-started', 'not-yet'])
    expect([value(a('5').status), value(a('5').outcome)]).toEqual(['dnf', { kind: 'no-result', status: 'dnf' }])
    expect(h.state.onCourse.attemptIds).toEqual([FINISHER])
    expect(h.done).toBe(false)
  })

  it('per step, advances the clock by the gap, keeping the offset, then applies the delta', () => {
    const h = startHarness(fixture(), { offsetMs: OFFSET })
    const fired: [number, unknown][] = []
    // due exactly at the finish: it fires on the way there and still sees the state before the step
    h.clock.setTimeout(() => fired.push([h.clock.now(), value(h.state.attempts[FINISHER].status)]), 107_420)
    h.next()
    expect(fired).toEqual([[at(FINISH), 'on-course']])
    expect(h.clock.now()).toBe(at(FINISH))
    expect(value(h.state.attempts[FINISHER].status)).toBe('finished')
    expect(value(h.state.attempts[FINISHER].outcome)).toEqual({ kind: 'duration', runSeconds: 95.42, penaltySeconds: 2, totalSeconds: 97.42 })
    expect(h.state.onCourse.attemptIds).toEqual([FINISHER]) // finished, still listed until the closure

    h.next()
    expect(h.clock.now()).toBe(at(CLOSURE))
    expect(h.state.onCourse.attemptIds).toEqual([])
    expect(value(h.state.attempts[FINISHER].status)).toBe('finished')
  })

  it('after the last step: the gate penalty changed after the closure is held', () => {
    const h = startHarness(fixture(), { offsetMs: OFFSET })
    h.runToEnd()
    expect(h.done).toBe(true)
    expect(() => h.next()).toThrow()
    expect(h.clock.now()).toBe(at(CHANGE))
    expect(penalties(h.state.attempts[FINISHER].gates)).toEqual([0, 0, 2, 0, 2, 0])
    expect(value(h.state.attempts[FINISHER].outcome)).toEqual({ kind: 'duration', runSeconds: 95.42, penaltySeconds: 4, totalSeconds: 99.42 })
    expect(h.state.onCourse.attemptIds).toEqual([])
  })

  it('advancing the clock with no new step moves time alone and leaves the store as it was', () => {
    const h = startHarness(fixture(), { offsetMs: OFFSET })
    h.runToEnd()
    const before = h.state
    const fired: number[] = []
    h.clock.setTimeout(() => fired.push(h.clock.now()), 3_000)
    h.clock.advance(2_999)
    expect(fired).toEqual([])
    h.clock.advance(1)
    expect(fired).toEqual([at(CHANGE) + 3_000])
    expect(h.state).toBe(before)
  })
})
