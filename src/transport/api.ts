// The one place that reads a server response (CONTRACTS §1.4). A failure becomes { status, code, details }:
// callers branch on `code`, `message` never leaves this file, and `details` exists only on the codes whose
// shape the contract fixes for this audience.
import type { ErrorCode, WriteNotPossibleReason } from '@opencanoetiming/c123-contract'

export type FetchInit = { method: string; headers?: Record<string, string>; body?: string }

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

function toError(status: number, body: unknown): ApiError {
  const error = (body as { error?: { code?: unknown; details?: unknown } } | null)?.error
  const code = typeof error?.code === 'string' ? (error.code as ErrorCode) : null
  if (code === 'validation-failed')
    return { status, code, details: error!.details as { field: string; issue: string }[] }
  if (code === 'write-not-possible')
    return { status, code, details: error!.details as { reason: WriteNotPossibleReason } }
  return { status, code }
}

export function createApi(serverUrl: string, fetch: FetchLike): Api {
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
    },
  }
}
