import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ErrorEnvelope, WriteRequest } from '@opencanoetiming/c123-contract'
import { loadFixture, startHarness } from '../fixture/harness'
import { createApi, type FetchInit, type FetchLike } from '../transport/api'
import { createCorrections } from './corrections'

// Tier 3: an injected fetch fake typed by the contract package, and the on-course set stepped through
// the harness (TEST-ARCHITECTURE §3.3) on slalom-k1m-one-run: bib 3 finishes at 1041 and stays
// listed; 1042 is the closure. Bodies written from CONTRACTS §1.4, §1.5, §2.9 and §7.3, no recording.
// CLIENT-OBLIGATIONS L185, L186, L187, L188, L189, L191.

const SERVER = 'http://tablet-host:27123'
const BIB3 = { attemptId: 'K1M_BR1_6:3', phaseId: 'K1M_BR1_6', bib: '3' }

type Reply = { status: 202 | 200; body: WriteRequest } | { status: 400 | 404 | 409; body: ErrorEnvelope }
type Call = { url: string; init: FetchInit | undefined }

function scripted(replies: Reply[], calls: Call[]): FetchLike {
  return (url, init) => {
    calls.push({ url, init })
    const reply = replies.shift()
    if (reply === undefined) throw new Error(`no reply scripted for ${url}`)
    return Promise.resolve({ status: reply.status, json: () => Promise.resolve(structuredClone(reply.body)) })
  }
}

const write = (writeId: string, value: number): WriteRequest => ({
  writeId,
  target: { phaseId: 'K1M_BR1_6', bib: '3', run: 1, field: 'gate-penalty' },
  requestedValue: { gate: 4, value },
  submittedAt: '2026-09-15T10:14:20.000Z',
  status: 'pending',
})

const refusal = (reason: 'run-not-closed' | 'team-boat' | 'cross' | 'upstream-disconnected'): Reply => ({
  status: 409,
  body: { error: { code: 'write-not-possible', message: 'reworded at any time', details: { reason } } },
})

function setup(replies: Reply[]) {
  const h = startHarness(
    loadFixture(
      JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/synthetic/slalom-k1m-one-run.json'), 'utf8'))
    ),
    { offsetMs: 1_234 }
  )
  const calls: Call[] = []
  const accepted: WriteRequest[] = []
  let n = 0
  const corrections = createCorrections({
    api: createApi(SERVER, scripted(replies, calls)),
    clock: h.clock,
    newKey: () => `key-${++n}`,
    onAccepted: (w) => accepted.push(w),
  })
  const keys = () => calls.map((c) => c.init?.headers?.['Idempotency-Key'])
  const values = () => calls.map((c) => JSON.parse(c.init?.body ?? 'null').value)
  return { h, calls, accepted, corrections, keys, values }
}

/** Lets every settled promise run its continuation. */
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

describe('corrections: keys, waiting for the run to close, refusals', () => {
  it('hands an accepted WriteRequest on and keeps nothing of its own for the cell', async () => {
    const { h, corrections, accepted } = setup([{ status: 202, body: write('w-1', 2) }])
    corrections.observe(h.state)
    await corrections.submit(BIB3, 4, 2)
    expect(accepted).toEqual([write('w-1', 2)])
    expect(corrections.at(BIB3.attemptId, 4)).toBeUndefined()
  })

  it('takes a new key for a revised correction of the same cell', async () => {
    const { corrections, keys } = setup([
      { status: 202, body: write('w-1', 2) },
      { status: 202, body: write('w-2', 50) },
    ])
    await corrections.submit(BIB3, 4, 2)
    await corrections.submit(BIB3, 4, 50)
    expect(keys()).toEqual(['key-1', 'key-2'])
  })

  it('keeps a run-not-closed correction waiting and sends it again once, on the closure, not on the finish', async () => {
    const { h, corrections, calls, accepted, values } = setup([refusal('run-not-closed'), { status: 202, body: write('w-1', 2) }])
    h.next() // 1041: the finish; bib 3 is still listed
    corrections.observe(h.state)
    await corrections.submit(BIB3, 4, 2)
    expect(corrections.at(BIB3.attemptId, 4)).toMatchObject({ value: 2, state: 'waiting-for-close' })

    corrections.observe(h.state)
    await flush()
    expect(calls).toHaveLength(1)

    h.next() // 1042: oncourse.updated without bib 3
    corrections.observe(h.state)
    corrections.observe(h.state)
    await flush()
    h.next() // 1043: a later change of the same Attempt
    corrections.observe(h.state)
    await flush()

    expect(calls).toHaveLength(2)
    expect(values()).toEqual([2, 2])
    expect(accepted).toEqual([write('w-1', 2)])
    expect(corrections.at(BIB3.attemptId, 4)).toBeUndefined()
  })

  it('lets only the latest correction of a cell wait', async () => {
    const { h, corrections, calls, values } = setup([
      refusal('run-not-closed'),
      refusal('run-not-closed'),
      { status: 202, body: write('w-1', 50) },
    ])
    h.next()
    corrections.observe(h.state)
    await corrections.submit(BIB3, 4, 2)
    await corrections.submit(BIB3, 4, 50)
    expect(corrections.at(BIB3.attemptId, 4)).toMatchObject({ value: 50, state: 'waiting-for-close' })
    h.next()
    corrections.observe(h.state)
    await flush()
    expect(calls).toHaveLength(3)
    expect(values()).toEqual([2, 50, 50])
  })

  it('sends nothing for a waiting correction the judge withdrew', async () => {
    const { h, corrections, calls } = setup([refusal('run-not-closed')])
    h.next()
    corrections.observe(h.state)
    await corrections.submit(BIB3, 4, 2)
    corrections.withdraw(BIB3.attemptId, 4)
    expect(corrections.at(BIB3.attemptId, 4)).toBeUndefined()
    h.next()
    corrections.observe(h.state)
    await flush()
    expect(calls).toHaveLength(1)
  })

  it.each(['upstream-disconnected', 'team-boat', 'cross'] as const)(
    'ends a correction refused as %s with its reason and never sends it again by itself',
    async (reason) => {
      const { h, corrections, calls } = setup([refusal(reason)])
      h.next()
      corrections.observe(h.state)
      await corrections.submit(BIB3, 4, 2)
      expect(corrections.at(BIB3.attemptId, 4)).toMatchObject({ value: 2, state: 'failed', reason })
      h.next()
      corrections.observe(h.state)
      h.clock.advance(60_000)
      await flush()
      expect(calls).toHaveLength(1)
    }
  )

  it('ends a correction refused as validation-failed with its details', async () => {
    const details = [{ field: 'value', issue: 'not in {0, 2, 50}' }]
    const { corrections } = setup([
      { status: 400, body: { error: { code: 'validation-failed', message: 'bad value', details } } },
    ])
    await corrections.submit(BIB3, 4, 2)
    expect(corrections.at(BIB3.attemptId, 4)).toMatchObject({ state: 'failed', reason: 'validation-failed', details })
  })

  it('ends a correction for a competitor no longer in the race as attempt-not-found', async () => {
    const { corrections } = setup([{ status: 404, body: { error: { code: 'attempt-not-found', message: 'gone' } } }])
    await corrections.submit(BIB3, 4, 2)
    expect(corrections.at(BIB3.attemptId, 4)).toMatchObject({ state: 'failed', reason: 'attempt-not-found' })
  })
})
