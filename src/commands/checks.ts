// Gate check commands (CONTRACTS §7.4). No `run` in any path: a write targets the Attempt's current
// generation. `checkedBy` is not sent.
import type { GateCheck, GateCheckRequest } from '@opencanoetiming/c123-contract'
import type { Api, ApiError, ApiResult } from '../transport/api'
import type { PenaltyFailure } from './penalty'

/** `/api/attempts/{phaseId}/{bib}`, both as path segments. */
export const attemptPath = (phaseId: string, bib: string) =>
  `/api/attempts/${encodeURIComponent(phaseId)}/${encodeURIComponent(bib)}`

const checkPath = (phaseId: string, bib: string, gate: number) => `${attemptPath(phaseId, bib)}/checks/${gate}`

/** Checks a gate, or re-verifies it; the `200` body is the server's GateCheck. */
export function putCheck(api: Api, phaseId: string, bib: string, gate: number): Promise<ApiResult<GateCheck>> {
  const body: GateCheckRequest = {}
  return api.request<GateCheck>('PUT', checkPath(phaseId, bib, gate), { body })
}

/** Removes a check; `204` whether or not one existed. */
export function removeCheck(api: Api, phaseId: string, bib: string, gate: number): Promise<ApiResult<unknown>> {
  return api.request<unknown>('DELETE', checkPath(phaseId, bib, gate))
}

/** Why a check command was not taken, in the words of a refused correction. */
export function checkFailure(error: ApiError): PenaltyFailure {
  if (error.status === 0) return 'no-answer'
  return error.code === 'attempt-not-found' ? 'attempt-not-found' : 'unexpected-response'
}
