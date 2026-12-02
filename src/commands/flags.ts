// Flag commands (CONTRACTS §1.5, §7.4). A flag never changes a penalty; `createdBy` and `resolvedBy` are
// not sent.
import type { FlagResolutionRequest, GateFlag, GateFlagCreateRequest } from '@opencanoetiming/c123-contract'
import type { Api, ApiError, ApiResult } from '../transport/api'
import { attemptPath } from './checks'

/** Raises a flag; `key` is the dialog submit's Idempotency-Key, the same on a retry of that submit. */
export function raiseFlag(
  api: Api,
  phaseId: string,
  bib: string,
  body: GateFlagCreateRequest,
  key: string
): Promise<ApiResult<GateFlag>> {
  return api.request<GateFlag>('POST', `${attemptPath(phaseId, bib)}/flags`, {
    body,
    headers: { 'Idempotency-Key': key },
  })
}

/** Resolves a flag; repeating it is safe. */
export function resolveFlag(api: Api, flagId: string, body: FlagResolutionRequest): Promise<ApiResult<GateFlag>> {
  return api.request<GateFlag>('POST', `/api/flags/${encodeURIComponent(flagId)}/resolution`, { body })
}

/** What the flag dialog says when a flag command fails, by `error.code`. */
export function failureText(error: ApiError): string {
  switch (error.code) {
    case 'attempt-not-found':
      return 'The competitor is no longer in the race.'
    case 'flag-not-found':
      return 'The flag no longer exists.'
    case 'validation-failed':
      return 'The server did not accept the input.'
    default:
      return error.status === 0
        ? 'Could not reach the server - it may be offline or blocking the request.'
        : `The server rejected the request (HTTP ${error.status}).`
  }
}
