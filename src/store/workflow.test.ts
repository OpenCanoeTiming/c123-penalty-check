import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { GateFlag, WriteRequest } from '@opencanoetiming/c123-contract'
import { loadFixture, startHarness, type Harness } from '../fixture/harness'
import { checkAt, flagsAt, putWrite } from './workflow'

// Tier 3 through the harness (TEST-ARCHITECTURE §3.3) over synthetic fixtures (RULINGS R-27) written
// from CONTRACTS §2.9, §2.10, §4 rule 4, §7.1, §7.2, §9.7 and ADR-013; CLIENT-OBLIGATIONS rows
// L149 (store half), L198 (push half), L209 (store half), L210, L219, L220.

const DIR = resolve(process.cwd(), 'tests/fixtures/synthetic')
const P = 'K1M_BR1_6'
const A1 = `${P}:1`
const A2 = `${P}:2`
const OFFSET = 41_000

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

const value = <T,>(o: { state: string; value?: T }) => (o.state === 'known' ? o.value : o.state)

describe('gate checks (CONTRACTS §2.10, §7.1, §7.2)', () => {
  const NAME = 'slalom-k1m-check-stale-reverified'

  it('hydrates checks from GET /api/phases/{phaseId}/checks, keyed by (attemptId, run, gate)', () => {
    const h = harness(NAME)
    expect(checkAt(h.state, A2, 1, 1)).toMatchObject({ attemptId: A2, run: 1, gate: 1, status: 'verified', valueAtCheck: 0 })
    expect(checkAt(h.state, A2, 1, 2)).toBeUndefined()
    expect(checkAt(h.state, A2, 2, 1)).toBeUndefined()
  })

  it('takes the server status whole on each check.updated: made, stale after a correction, re-verified', () => {
    const h = harness(NAME)
    steps(h, 2)
    expect(checkAt(h.state, A1, 1, 2)).toMatchObject({ status: 'verified', valueAtCheck: 0 })
    expect(checkAt(h.state, A1, 1, 5)).toMatchObject({ status: 'verified', valueAtCheck: 0 })

    steps(h, 2) // the correction in Canoe123, and the check pushed stale in the same unit
    expect(value(h.state.attempts[A1].gates)).toMatchObject([{ penalty: 0 }, { penalty: 2 }, {}, {}, {}, {}])
    expect(checkAt(h.state, A1, 1, 2)).toMatchObject({ status: 'stale', valueAtCheck: 0 })

    h.next() // the judge re-verifies by repeating the PUT
    expect(checkAt(h.state, A1, 1, 2)).toEqual({
      attemptId: A1, run: 1, gate: 2, checkedAt: '2026-09-15T10:14:40.000Z', checkedBy: 'Gate 2', valueAtCheck: 2, status: 'verified',
    })
  })

  it('removes a check on check.updated with check: null', () => {
    const h = harness(NAME)
    steps(h, 6)
    expect(checkAt(h.state, A1, 1, 5)).toBeUndefined()
    expect(checkAt(h.state, A1, 1, 2)).toBeDefined()
  })

  it('keeps a check through a retraction and through a re-pointed entry', () => {
    const h = harness(NAME)
    steps(h, 7) // the retraction, explicit not-yet
    expect(value(h.state.attempts[A1].gates)).toBe('not-yet')
    expect(checkAt(h.state, A1, 1, 2)).toMatchObject({ status: 'verified', valueAtCheck: 2 })

    h.next() // the server turns it stale; it stays
    expect(checkAt(h.state, A1, 1, 2)).toMatchObject({ status: 'stale', valueAtCheck: 2 })

    h.next() // bib 2's entry re-pointed
    expect(value(h.state.attempts[A2].entry)).toEqual({ entryId: 'E4' })
    expect(checkAt(h.state, A2, 1, 1)).toMatchObject({ status: 'verified', valueAtCheck: 0 })
    expect(h.done).toBe(true)
  })
})

describe('a re-run (CONTRACTS §2.10, ADR-013)', () => {
  const NAME = 'slalom-k1m-rerun-check-on-run-1'

  it('keeps run 1 checks and flags under run 1 and starts run 2 with none', () => {
    const h = harness(NAME)
    expect(checkAt(h.state, A1, 1, 3)).toMatchObject({ status: 'verified' })
    expect(flagsAt(h.state, A1, 1, 4).map((f) => f.flagId)).toEqual(['f-0003'])

    steps(h, 2) // run 2 with explicit not-yet, then run 1's check pushed stale
    expect(value(h.state.attempts[A1].run)).toBe(2)
    expect(checkAt(h.state, A1, 2, 3)).toBeUndefined()
    expect(flagsAt(h.state, A1, 2, 4)).toEqual([])
    expect(checkAt(h.state, A1, 1, 3)).toMatchObject({ run: 1, status: 'stale', valueAtCheck: 0 })
    expect(flagsAt(h.state, A1, 1, 4).map((f) => f.flagId)).toEqual(['f-0003'])

    h.runToEnd()
    expect(checkAt(h.state, A1, 2, 1)).toMatchObject({ run: 2, status: 'verified' })
    expect(checkAt(h.state, A1, 2, 3)).toBeUndefined()
    expect(checkAt(h.state, A1, 1, 3)).toMatchObject({ run: 1, status: 'stale' })
  })
})

describe('gate flags (CONTRACTS §2.10, §7.1, §7.2)', () => {
  const NAME = 'slalom-k1m-flag-raised-resolved'

  it('hydrates flags, raised and resolved, by flagId and by (attemptId, run, gate)', () => {
    const h = harness(NAME)
    expect(h.state.flags['f-0001']).toMatchObject({ attemptId: A2, gate: 4, resolution: { resolvedBy: 'Chief judge' } })
    expect(flagsAt(h.state, A2, 1, 4).map((f) => f.flagId)).toEqual(['f-0001'])

    h.next()
    expect(flagsAt(h.state, A1, 1, 3)).toEqual([h.state.flags['f-0002']])
    expect(h.state.flags['f-0002'].resolution).toBeUndefined()

    h.next()
    expect(h.state.flags['f-0002'].resolution).toEqual({
      resolvedAt: '2026-09-15T10:14:50.000Z', resolvedBy: 'Chief judge', note: 'video: clean',
    })
    expect(flagsAt(h.state, A1, 1, 3)).toHaveLength(1)
  })

  it('replaces the flag whole on flag.updated, never merges it', () => {
    // The same fixture with suggestedValue absent from the resolved version: §7.2's whole GateFlag.
    const h = harness(NAME, (f) => delete (f.steps[2].flag as Partial<GateFlag>).suggestedValue)
    h.next()
    expect(h.state.flags['f-0002'].suggestedValue).toBe(2)
    h.next()
    expect(h.state.flags['f-0002']).not.toHaveProperty('suggestedValue')
  })
})

describe('write requests (CONTRACTS §2.9, §4 rule 4, §7.2, §9.7)', () => {
  const NAME = 'slalom-k1m-write-pending-confirmed'

  it('applies the optimistic gates value and the pending WriteRequest independently', () => {
    const h = harness(NAME)
    h.next()
    const gates = h.state.attempts[A1].gates
    expect(gates).toMatchObject({ source: 'operator-write', provisional: true })
    expect(value(gates)).toMatchObject([{}, {}, {}, { penalty: 2 }, {}, {}])
    expect(h.state.writes).toEqual({})

    h.next()
    expect(h.state.writes['w-0001']).toMatchObject({ status: 'pending', requestedValue: { gate: 4, value: 2 } })
  })

  it('holds a write.updated pushed alone, with no gates push, at once', () => {
    const h = harness(NAME)
    steps(h, 2)
    const gates = h.state.attempts[A1].gates
    h.next()
    expect(h.state.writes['w-0002']).toMatchObject({ status: 'pending', submittedAt: '2026-09-15T10:14:31.000Z' })
    expect(h.state.attempts[A1].gates).toBe(gates)
  })

  it('takes confirmed over pending, and a late pending never replaces a resolved write', () => {
    const h = harness(NAME)
    h.runToEnd()
    expect(h.state.writes['w-0001']).toMatchObject({ status: 'confirmed', confirmedValue: { gate: 4, value: 2 } })
    expect(h.state.writes['w-0002']).toMatchObject({ status: 'confirmed' })
    expect(value(h.state.attempts[A1].gates)).toMatchObject([{}, {}, {}, { penalty: 2 }, {}, {}])
    expect(h.state.attempts[A1].gates).toMatchObject({ source: 'tcp', provisional: false })

    // The 202 body or a GET /api/writes/{writeId} answered before the echo, arriving after it (#186).
    const pending: WriteRequest = {
      writeId: 'w-0001',
      target: { phaseId: P, bib: '1', run: 1, field: 'gate-penalty' },
      requestedValue: { gate: 4, value: 2 },
      submittedAt: '2026-09-15T10:14:30.000Z',
      status: 'pending',
    }
    const after = putWrite(h.state, pending)
    expect(after.writes['w-0001']).toMatchObject({ status: 'confirmed', confirmedAt: '2026-09-15T10:14:33.000Z' })
  })

  it('keeps a write put in from a 202 or a GET by writeId, the later status winning', () => {
    const h = harness(NAME)
    const pending: WriteRequest = {
      writeId: 'w-0009',
      target: { phaseId: P, bib: '2', run: 1, field: 'gate-penalty' },
      requestedValue: { gate: 2, value: 0 },
      submittedAt: '2026-09-15T10:14:00.000Z',
      status: 'pending',
    }
    const s1 = putWrite(h.state, pending)
    expect(s1.writes['w-0009']).toEqual(pending)
    const mismatched: WriteRequest = { ...pending, status: 'mismatched', confirmedValue: { gate: 2, value: 2 }, confirmedAt: '2026-09-15T10:14:05.000Z' }
    const s2 = putWrite(s1, mismatched)
    expect(s2.writes['w-0009']).toEqual(mismatched)
    expect(putWrite(s2, pending).writes['w-0009']).toEqual(mismatched)
  })
})
