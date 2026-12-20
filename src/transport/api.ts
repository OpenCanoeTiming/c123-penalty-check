// The one place that reads a server response (CONTRACTS §1.4). A failure becomes { status, code, details }:
// callers branch on `code`, `message` never leaves this file, and `details` exists only on the codes whose
// shape the contract fixes for this audience.
import type { ErrorCode, WriteNotPossibleReason } from '@opencanoetiming/c123-contract'
import type { Clock } from '../clock/clock'

export type FetchInit = { method: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }

/** A request with no answer by then is aborted and reads as not having reached the server (`status` 0). */
export const REQUEST_TIMEOUT_MS = 5_000

/** The part of `fetch` the tablet uses. */
export type FetchLike = (
  url: string,
  init?: FetchInit
) => Promise<{ status: number; json(): Promise<unknown> }>

/**
 * A failed request. `code` is `null` when no error envelope came back: the request did not reach the
 * server (`status` 0) or the body was not an envelope.
 */
export type ApiError =
  | { status: number; code: 'validation-failed'; details: { field: string; issue: string }[] }
  | { status: number; code: 'write-not-possible'; details: { reason: WriteNotPossibleReason } }
  | { status: number; code: Exclude<ErrorCode, 'validation-failed' | 'write-not-possible'> | null; details?: never }

export type ApiResult<T> = { ok: true; status: number; body: T } | { ok: false; error: ApiError }

export type RequestOptions = { body?: unknown; headers?: Record<string, string> }

export type Api = {
  request<T>(method: string, path: string, options?: RequestOptions): Promise<ApiResult<T>>
}

/** The `code` values of the contract package's `error.schema.json` (held equal by a test). */
export const ERROR_CODES: readonly ErrorCode[] = [
  'event-not-found',
  'class-not-found',
  'course-not-found',
  'phase-not-found',
  'attempt-not-found',
  'write-not-found',
  'flag-not-found',
  'image-not-found',
  'write-not-possible',
  'validation-failed',
  'vendor-payload-rejected',
  'unauthorized',
  'forbidden',
  'rate-limited',
  'source-unavailable',
  'payload-too-large',
  'internal-error',
]

function toError(status: number, body: unknown): ApiError {
  const error = (body as { error?: { code?: unknown; details?: unknown } } | null)?.error
  const code = ERROR_CODES.includes(error?.code as ErrorCode) ? (error!.code as ErrorCode) : null
  if (code === 'validation-failed')
    return { status, code, details: error!.details as { field: string; issue: string }[] }
  if (code === 'write-not-possible')
    return { status, code, details: error!.details as { reason: WriteNotPossibleReason } }
  return { status, code }
}

/** With a `clock`, a request that has no answer after `REQUEST_TIMEOUT_MS` on it is aborted. */
export function createApi(serverUrl: string, fetch: FetchLike, clock?: Clock): Api {
  const base = serverUrl.replace(/\/+$/, '')
  return {
    async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
      const init: FetchInit = { method }
      if (options.body !== undefined) {
        init.headers = { 'Content-Type': 'application/json', ...options.headers }
        init.body = JSON.stringify(options.body)
      } else if (options.headers) {
        init.headers = { ...options.headers }
      }

      const read = async (): Promise<ApiResult<T>> => {
        let res: Awaited<ReturnType<FetchLike>>
        try {
          res = await fetch(base + path, init)
        } catch {
          return { ok: false, error: { status: 0, code: null } }
        }
        let body: unknown = null
        try {
          body = await res.json()
        } catch {
          body = null
        }
        if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status, body: body as T }
        return { ok: false, error: toError(res.status, body) }
      }
      if (!clock) return read()

      const abort = new AbortController()
      init.signal = abort.signal
      let timer = 0
      const timedOut = new Promise<ApiResult<T>>((done) => {
        timer = clock.setTimeout(() => {
          abort.abort()
          done({ ok: false, error: { status: 0, code: null } })
        }, REQUEST_TIMEOUT_MS)
      })
      try {
        return await Promise.race([read(), timedOut])
      } finally {
        clock.clearTimeout(timer)
      }
    },
  }
}
