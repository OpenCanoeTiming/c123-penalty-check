import { describe, expect, it } from 'vitest'
import type { ErrorEnvelope, PenaltyWriteRequest, WriteRequest } from '@opencanoetiming/c123-contract'
import { createFakeClock } from '../clock/fakeClock'
import { createApi, type FetchInit, type FetchLike } from '../transport/api'
import { RETRIES, RETRY_DELAY_MS, sendPenalty, type PenaltyCommand } from './penalty'

// Tier 3 with an injected fetch fake typed by the contract package. Synthetic: every body is written
// from CONTRACTS §1.4 (envelope, codes), §1.5 (Idempotency-Key), §2.9 (WriteRequest) and §7.3 (the
// command, its first response, its retry and its refusals), no recording.
// CLIENT-OBLIGATIONS L32, L181, L185, L186, L189, L191, L192, L193.

const SERVER = 'http://tablet-host:27123'

/** One scripted server answer; `no-answer` is a request that never reached the server. */
type Reply =
  | { status: 202; headers: { Location: string }; body: WriteRequest }
  | { status: 200; body: WriteRequest }
  | { status: 400 | 404 | 409; body: ErrorEnvelope }
  | 'no-answer'

type Call = { url: string; init: FetchInit | undefined }

function scripted(replies: Reply[], calls: Call[]): FetchLike {
  return (url, init) => {
    calls.push({ url, init })
    const reply = replies.shift()
    if (reply === undefined) throw new Error(`no reply scripted for ${url}`)
    if (reply === 'no-answer') return Promise.reject(new TypeError('Failed to fetch'))
    return Promise.resolve({ status: reply.status, json: () => Promise.resolve(structuredClone(reply.body)) })
  }
}

const pending: WriteRequest = {
  writeId: 'w-8f3a',
  target: { phaseId: 'K1M_BR1_6', bib: '9', run: 1, field: 'gate-penalty' },
  requestedValue: { gate: 4, value: 2 },
  submittedAt: '2026-09-15T14:02:11.000Z',
  status: 'pending',
}

const command: PenaltyCommand = { phaseId: 'K1M_BR1_6', bib: '9', gate: 4, value: 2, idempotencyKey: 'key-1' }

const refusal = (reason: 'run-not-closed' | 'team-boat' | 'cross' | 'upstream-disconnected', message = 'reworded at any time'): Reply => ({
  status: 409,
  body: { error: { code: 'write-not-possible', message, details: { reason } } },
})

/** Lets every settled promise run its continuation. */
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

function setup(replies: Reply[]) {
  const calls: Call[] = []
  const clock = createFakeClock(Date.parse('2026-09-15T14:02:11.000Z') + 1_234)
  const api = createApi(SERVER, scripted(replies, calls))
  return { calls, clock, api }
}

describe('the penalty write: one command (§7.3)', () => {
  it('posts { gate, value } to the Attempt with the Idempotency-Key and takes the 202 WriteRequest', async () => {
    const { calls, clock, api } = setup([{ status: 202, headers: { Location: '/api/writes/w-8f3a' }, body: pending }])
    const outcome = await sendPenalty(api, clock, command)
    expect(outcome).toEqual({ kind: 'accepted', write: pending })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(`${SERVER}/api/attempts/K1M_BR1_6/9/penalty`)
    expect(calls[0].init?.method).toBe('POST')
    expect(calls[0].init?.headers?.['Idempotency-Key']).toBe('key-1')
    const body: PenaltyWriteRequest = JSON.parse(calls[0].init?.body ?? 'null')
    expect(body).toEqual({ gate: 4, value: 2 })
  })

  it('encodes the phaseId and bib as path segments', async () => {
    const { calls, clock, api } = setup([{ status: 202, headers: { Location: '/api/writes/w-8f3a' }, body: pending }])
    await sendPenalty(api, clock, { ...command, phaseId: 'K1 M/BR1', bib: '9 ' })
    expect(calls[0].url).toBe(`${SERVER}/api/attempts/K1%20M%2FBR1/9%20/penalty`)
  })

  it('retries a request that got no answer with the same key, on the Clock, and takes the 200 WriteRequest', async () => {
    const { calls, clock, api } = setup(['no-answer', { status: 200, body: pending }])
    let outcome: unknown = null
    void sendPenalty(api, clock, command).then((o) => (outcome = o))
    await flush()
    expect(calls).toHaveLength(1)
    clock.advance(RETRY_DELAY_MS - 1)
    await flush()
    expect(calls).toHaveLength(1)
    clock.advance(1)
    await flush()
    expect(calls).toHaveLength(2)
    expect(calls.map((c) => c.init?.headers?.['Idempotency-Key'])).toEqual(['key-1', 'key-1'])
    expect(calls[1].init?.body).toBe(calls[0].init?.body)
    expect(outcome).toEqual({ kind: 'accepted', write: pending })
  })

  it('retries as often as before (two retries) and then ends the correction as unanswered', async () => {
    const { calls, clock, api } = setup(['no-answer', 'no-answer', 'no-answer'])
    let outcome: unknown = null
    void sendPenalty(api, clock, command).then((o) => (outcome = o))
    for (let i = 0; i < 10; i++) {
      await flush()
      clock.advance(RETRY_DELAY_MS)
    }
    await flush()
    expect(RETRIES).toBe(2)
    expect(calls).toHaveLength(1 + RETRIES)
    expect(new Set(calls.map((c) => c.init?.headers?.['Idempotency-Key']))).toEqual(new Set(['key-1']))
    expect(outcome).toEqual({ kind: 'failed', reason: 'no-answer' })
  })

  it('returns run-not-closed as its own outcome, never as a failure', async () => {
    const { clock, api } = setup([refusal('run-not-closed')])
    expect(await sendPenalty(api, clock, command)).toEqual({ kind: 'run-not-closed' })
  })

  it.each(['upstream-disconnected', 'team-boat', 'cross'] as const)(
    'ends the correction on 409 %s and does not retry it by itself',
    async (reason) => {
      const { calls, clock, api } = setup([refusal(reason)])
      const outcome = await sendPenalty(api, clock, command)
      clock.advance(60_000)
      await flush()
      expect(outcome).toEqual({ kind: 'failed', reason })
      expect(calls).toHaveLength(1)
    }
  )

  it('reads the reason from details, never from message', async () => {
    const { clock, api } = setup([refusal('team-boat', 'run-not-closed')])
    expect(await sendPenalty(api, clock, command)).toEqual({ kind: 'failed', reason: 'team-boat' })
  })

  it('ends the correction on 404 attempt-not-found', async () => {
    const { calls, clock, api } = setup([
      { status: 404, body: { error: { code: 'attempt-not-found', message: 'no bib 9 in K1M_BR1_6' } } },
    ])
    expect(await sendPenalty(api, clock, command)).toEqual({ kind: 'failed', reason: 'attempt-not-found' })
    expect(calls).toHaveLength(1)
  })

  it('ends the correction on 400 validation-failed with its details', async () => {
    const details = [{ field: 'gate', issue: 'outside the course' }]
    const { calls, clock, api } = setup([
      { status: 400, body: { error: { code: 'validation-failed', message: 'gate 25 is not on course 1', details } } },
    ])
    expect(await sendPenalty(api, clock, command)).toEqual({ kind: 'failed', reason: 'validation-failed', details })
    expect(calls).toHaveLength(1)
  })
})
