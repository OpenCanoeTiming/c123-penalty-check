import { describe, expect, it } from 'vitest'
import errorSchema from '@opencanoetiming/c123-contract/schemas/error.schema.json'
import { createFakeClock } from '../clock/fakeClock'
import { ERROR_CODES, REQUEST_TIMEOUT_MS, createApi, type ApiError, type FetchInit, type FetchLike } from './api'

// Synthetic: every body below is written from CONTRACTS §1.4 (the error envelope and its codes) and
// §7.3 (a write's Idempotency-Key), no recording.

const SERVER = 'http://tablet-host:27123'

type Call = { url: string; init: FetchInit | undefined }

function respond(status: number, body: unknown, calls: Call[] = []): FetchLike {
  return (url, init) => {
    calls.push({ url, init })
    return Promise.resolve({ status, json: () => Promise.resolve(structuredClone(body)) })
  }
}

async function failure(fetch: FetchLike): Promise<ApiError> {
  const result = await createApi(SERVER, fetch).request('GET', '/api/phases/X/attempts')
  if (result.ok) throw new Error('expected a failure')
  return result.error
}

describe('api: the one place that reads a response (§1.4)', () => {
  it('returns a 2xx body as it came', async () => {
    const body = { asOfSeq: 7, attempts: [] }
    const result = await createApi(SERVER, respond(200, body)).request('GET', '/api/phases/X/attempts')
    expect(result).toEqual({ ok: true, status: 200, body })
  })

  it('turns an error envelope into { status, code } without message or details on other codes', async () => {
    const error = await failure(
      respond(404, { error: { code: 'phase-not-found', message: 'no Phase X in this event' } })
    )
    expect(error).toEqual({ status: 404, code: 'phase-not-found' })
    expect('message' in error).toBe(false)
    expect('details' in error).toBe(false)
  })

  it('reads details as [{field, issue}] on validation-failed', async () => {
    const error = await failure(
      respond(400, {
        error: {
          code: 'validation-failed',
          message: 'Idempotency-Key is missing',
          details: [{ field: 'Idempotency-Key', issue: 'missing' }],
        },
      })
    )
    expect(error).toEqual({
      status: 400,
      code: 'validation-failed',
      details: [{ field: 'Idempotency-Key', issue: 'missing' }],
    })
    expect('message' in error).toBe(false)
  })

  it('reads details as { reason } on write-not-possible', async () => {
    const error = await failure(
      respond(409, {
        error: { code: 'write-not-possible', message: 'run still open', details: { reason: 'run-not-closed' } },
      })
    )
    expect(error).toEqual({ status: 409, code: 'write-not-possible', details: { reason: 'run-not-closed' } })
    expect('message' in error).toBe(false)
  })

  it('never lets a caller reach error.message', async () => {
    const error = await failure(respond(404, { error: { code: 'event-not-found', message: 'no event yet' } }))
    // @ts-expect-error: ApiError has no message (§1.4: message is not the contract)
    expect(error.message).toBeUndefined()
    expect(Object.keys(error).sort()).toEqual(['code', 'status'])
  })

  it('gives code null when the body is not an error envelope', async () => {
    const error = await failure((url, init) => {
      void url
      void init
      return Promise.resolve({ status: 502, json: () => Promise.reject(new SyntaxError('not JSON')) })
    })
    expect(error).toEqual({ status: 502, code: null })
  })

  it('gives status 0 and code null when the request does not reach the server', async () => {
    const error = await failure(() => Promise.reject(new TypeError('network down')))
    expect(error).toEqual({ status: 0, code: null })
  })

  it('sends method, JSON body and the caller headers to the server path', async () => {
    const calls: Call[] = []
    const api = createApi(`${SERVER}/`, respond(202, { writeId: 'w1' }, calls))
    await api.request('POST', '/api/writes', {
      body: { field: 'gates' },
      headers: { 'Idempotency-Key': 'k-1' },
    })
    expect(calls).toEqual([
      {
        url: `${SERVER}/api/writes`,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'k-1' },
          body: JSON.stringify({ field: 'gates' }),
        },
      },
    ])
  })

  it('gives up after the request timeout on the Clock with status 0 and aborts the request (#189)', async () => {
    const clock = createFakeClock(0)
    const calls: Call[] = []
    const hung: FetchLike = (url, init) => {
      calls.push({ url, init })
      return new Promise(() => {})
    }
    let settled: unknown = 'not yet'
    void createApi(SERVER, hung, clock)
      .request('POST', '/api/attempts/P/1/penalty', { body: { gate: 1, value: 2 } })
      .then((r) => (settled = r))
    clock.advance(REQUEST_TIMEOUT_MS - 1)
    await Promise.resolve()
    expect(settled).toBe('not yet')
    clock.advance(1)
    for (let i = 0; i < 5; i++) await Promise.resolve()
    expect(settled).toEqual({ ok: false, error: { status: 0, code: null } })
    expect(calls[0].init?.signal?.aborted).toBe(true)
  })
})

describe('api: error codes (§1.4)', () => {
  const schemaCodes = (errorSchema as { properties: { error: { properties: { code: { enum: string[] } } } } }).properties
    .error.properties.code.enum

  it('holds the client list equal to the contract package schema enum', () => {
    expect([...ERROR_CODES].sort()).toEqual([...schemaCodes].sort())
  })

  it.each(schemaCodes.filter((c) => c !== 'validation-failed' && c !== 'write-not-possible'))(
    'returns %s as itself',
    async (code) => {
      expect((await failure(respond(400, { error: { code, message: 'x' } }))).code).toBe(code)
    }
  )

  it('reads a code outside the list as no code', async () => {
    expect(await failure(respond(400, { error: { code: 'no-such-code', message: 'x' } }))).toEqual({
      status: 400,
      code: null,
    })
  })
})
