import { describe, expect, it } from 'vitest'
import type { ErrorEnvelope, GateFlag } from '@opencanoetiming/c123-contract'
import { createApi, type FetchInit, type FetchLike } from '../transport/api'
import { failureText, raiseFlag, resolveFlag } from './flags'

// Synthetic: the paths, bodies, headers and answers below are CONTRACTS §1.4, §1.5 and §7.4 (flags), no
// recording. CLIENT-OBLIGATIONS L213, L214, L215, L216.

const SERVER = 'http://tablet-host:27123'
type Call = { url: string; init: FetchInit | undefined }

function answer<T>(status: number, body: T, calls: Call[]): FetchLike {
  return (url, init) => {
    calls.push({ url, init })
    return Promise.resolve({ status, json: () => Promise.resolve(body) })
  }
}

const OPEN: GateFlag = {
  flagId: 'f-0002',
  attemptId: 'K1M_BR1_6:1',
  run: 1,
  gate: 3,
  createdAt: '2026-09-15T10:14:20.000Z',
  comment: 'touch on 3?',
  suggestedValue: 2,
}
const RESOLVED: GateFlag = { ...OPEN, resolution: { resolvedAt: '2026-09-15T10:14:50.000Z', note: 'video: clean' } }

describe('flag commands (§7.4)', () => {
  it('raises a flag with POST on the Attempt path, the Idempotency-Key, gate, comment and suggested value only', async () => {
    const calls: Call[] = []
    const result = await raiseFlag(
      createApi(SERVER, answer(201, OPEN, calls)),
      'K1M_BR1_6',
      '1',
      { gate: 3, comment: 'touch on 3?', suggestedValue: 2 },
      'key-1'
    )
    expect(result).toEqual({ ok: true, status: 201, body: OPEN })
    expect(calls).toEqual([
      {
        url: `${SERVER}/api/attempts/K1M_BR1_6/1/flags`,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'key-1' },
          body: JSON.stringify({ gate: 3, comment: 'touch on 3?', suggestedValue: 2 }),
        },
      },
    ])
  })

  it('resolves a flag with POST on the flag path, the note only', async () => {
    const calls: Call[] = []
    const result = await resolveFlag(createApi(SERVER, answer(200, RESOLVED, calls)), 'f-0002', { note: 'video: clean' })
    expect(result).toEqual({ ok: true, status: 200, body: RESOLVED })
    expect(calls).toEqual([
      {
        url: `${SERVER}/api/flags/f-0002/resolution`,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: 'video: clean' }),
        },
      },
    ])
  })
})

describe('flag failure texts, looked up from error.code', () => {
  const textOf = async (status: number, envelope: ErrorEnvelope) => {
    const result = await resolveFlag(createApi(SERVER, answer(status, envelope, [])), 'f-0002', {})
    if (result.ok) throw new Error('expected a failure')
    return failureText(result.error)
  }

  it('says the competitor is no longer in the race on attempt-not-found', async () => {
    expect(await textOf(404, { error: { code: 'attempt-not-found', message: 'x' } })).toBe(
      'The competitor is no longer in the race.'
    )
  })

  it('says the flag no longer exists on flag-not-found', async () => {
    expect(await textOf(404, { error: { code: 'flag-not-found', message: 'x' } })).toBe('The flag no longer exists.')
  })

  it('says the input was refused on validation-failed', async () => {
    expect(
      await textOf(400, {
        error: { code: 'validation-failed', message: 'x', details: [{ field: 'comment', issue: 'missing' }] },
      })
    ).toBe('The server did not accept the input.')
  })

  it('says the server could not be reached when the request did not get there', () => {
    expect(failureText({ status: 0, code: null })).toBe(
      'Could not reach the server - it may be offline or blocking the request.'
    )
  })
})
