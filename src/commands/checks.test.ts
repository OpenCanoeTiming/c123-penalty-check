import { describe, expect, it } from 'vitest'
import type { GateCheck } from '@opencanoetiming/c123-contract'
import { createApi, type FetchInit, type FetchLike } from '../transport/api'
import { putCheck, removeCheck } from './checks'

// Synthetic: the paths, bodies and answers below are CONTRACTS §7.4 (gate checks), no recording.
// CLIENT-OBLIGATIONS L211, L212, L215.

const SERVER = 'http://tablet-host:27123'
type Call = { url: string; init: FetchInit | undefined }

function answer<T>(status: number, body: T | null, calls: Call[]): FetchLike {
  return (url, init) => {
    calls.push({ url, init })
    return Promise.resolve({ status, json: () => (body === null ? Promise.reject(new SyntaxError()) : Promise.resolve(body)) })
  }
}

const CHECK: GateCheck = {
  attemptId: 'K1M_BR1_6:1',
  run: 1,
  gate: 2,
  checkedAt: '2026-09-15T10:14:10.000Z',
  valueAtCheck: 0,
  status: 'verified',
}

describe('check commands (§7.4)', () => {
  it('checks a gate with PUT on the Attempt path, no run, no checkedBy, and returns the server’s GateCheck', async () => {
    const calls: Call[] = []
    const result = await putCheck(createApi(SERVER, answer(200, CHECK, calls)), 'K1M_BR1_6', '1', 2)
    expect(result).toEqual({ ok: true, status: 200, body: CHECK })
    expect(calls).toEqual([
      {
        url: `${SERVER}/api/attempts/K1M_BR1_6/1/checks/2`,
        init: { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      },
    ])
  })

  it('removes a check with DELETE on the same path, a 204 with no body being success', async () => {
    const calls: Call[] = []
    const result = await removeCheck(createApi(SERVER, answer(204, null, calls)), 'K1M_BR1_6', '1', 2)
    expect(result.ok).toBe(true)
    expect(calls).toEqual([{ url: `${SERVER}/api/attempts/K1M_BR1_6/1/checks/2`, init: { method: 'DELETE' } }])
  })

  it('encodes the Phase id and the bib as path segments', async () => {
    const calls: Call[] = []
    await putCheck(createApi(SERVER, answer(200, CHECK, calls)), 'K1 M/1', '1 A', 3)
    expect(calls[0].url).toBe(`${SERVER}/api/attempts/K1%20M%2F1/1%20A/checks/3`)
  })

  it('returns the failure as the api reads it', async () => {
    const result = await putCheck(
      createApi(SERVER, answer(404, { error: { code: 'attempt-not-found', message: 'gone' } }, [])),
      'K1M_BR1_6',
      '1',
      2
    )
    expect(result).toEqual({ ok: false, error: { status: 404, code: 'attempt-not-found' } })
  })
})
