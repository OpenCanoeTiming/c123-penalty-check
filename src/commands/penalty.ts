// The tablet's one write (CONTRACTS §7.3): a gate penalty on a closed run, through the request helper.
// `value: null` clears the gate (not 0, which judges it clean). There is no status or mark write and no
// removal from the course.
import type { PenaltyWriteRequest, WriteRequest } from '@opencanoetiming/c123-contract'
import type { Clock } from '../clock/clock'
import type { Api } from '../transport/api'

/** Retries of a request that got no answer, and their spacing (delay × attempt), as before the rebuild. */
export const RETRIES = 2
export const RETRY_DELAY_MS = 500

export type PenaltyCommand = PenaltyWriteRequest & {
  phaseId: string
  bib: string
  /** Generated once per correction; the same on every retry of it (§1.5). */
  idempotencyKey: string
}

/** Why a correction ended: a refusal of §7.3, or no answer after the retries. */
export type PenaltyFailure =
  | 'upstream-disconnected'
  | 'team-boat'
  | 'cross'
  | 'attempt-not-found'
  | 'validation-failed'
  | 'no-answer'
  | 'unexpected-response'

export type PenaltyOutcome =
  | { kind: 'accepted'; write: WriteRequest } // 202 on submit, 200 on a retry of the same key
  | { kind: 'run-not-closed' } // 409: the Attempt is still in the on-course set
  | { kind: 'failed'; reason: PenaltyFailure; details?: { field: string; issue: string }[] }

const wait = (clock: Clock, ms: number) => new Promise<void>((done) => clock.setTimeout(done, ms))

/** Sends one correction; a request that got no answer is retried with the same key, on the Clock. */
export async function sendPenalty(api: Api, clock: Clock, command: PenaltyCommand): Promise<PenaltyOutcome> {
  const { phaseId, bib, gate, value, idempotencyKey } = command
  const path = `/api/attempts/${encodeURIComponent(phaseId)}/${encodeURIComponent(bib)}/penalty`
  const body: PenaltyWriteRequest = { gate, value }

  for (let attempt = 0; ; attempt++) {
    const r = await api.request<WriteRequest>('POST', path, { body, headers: { 'Idempotency-Key': idempotencyKey } })
    if (r.ok) return { kind: 'accepted', write: r.body }
    const error = r.error
    if (error.status === 0) {
      if (attempt >= RETRIES) return { kind: 'failed', reason: 'no-answer' }
      await wait(clock, RETRY_DELAY_MS * (attempt + 1))
      continue
    }
    if (error.code === 'write-not-possible') {
      const { reason } = error.details
      return reason === 'run-not-closed' ? { kind: 'run-not-closed' } : { kind: 'failed', reason }
    }
    if (error.code === 'validation-failed') return { kind: 'failed', reason: 'validation-failed', details: error.details }
    if (error.code === 'attempt-not-found') return { kind: 'failed', reason: 'attempt-not-found' }
    return { kind: 'failed', reason: 'unexpected-response' }
  }
}
