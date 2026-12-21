// Connects the store to a c123-server on-site process (CONTRACTS §1.6, §7.1, §7.2): the hydration
// handshake, the same handshake after every reconnection or on request, and the liveness watch on the
// injected Clock. `fetch`, the WebSocket and the Clock are injected; nothing here reads real time.
import type {
  ClassEntriesResponse,
  ClassPhasesResponse,
  ClassStandingsResponse,
  EventCurrentResponse,
  OnCourseResponse,
  PhaseAttemptsResponse,
  PhaseChecksResponse,
  WsMessage,
} from '@opencanoetiming/c123-contract'
import type { Clock, TimerHandle } from '../clock/clock'
import { applyMessage, hydrate, type Hydration, type StoreState } from '../store/store'
import { createApi, type Api, type ApiError, type FetchLike } from './api'

/** §7.2 `heartbeatSeconds`: `sources.updated` arrives at least this often. */
export const HEARTBEAT_MS = 10_000
/** Two missed heartbeat intervals: the connection is dead (§7.2 Liveness). */
export const LIVENESS_TIMEOUT_MS = 2 * HEARTBEAT_MS
/** Pause before a new handshake after the stream closed or a read failed. */
export const RECONNECT_DELAY_MS = 1_000

export type SocketHandlers = { open(): void; message(data: string): void; close(): void }
/** Opens a WebSocket to `url`, reporting to `on`. */
export type OpenSocket = (url: string, on: SocketHandlers) => { close(): void }

/**
 * `connecting`: nothing hydrated yet, no attempt failed yet; `unreachable`: no connection was ever made and an
 * attempt failed (it stays so over the retries); `stale`: what is held stays shown, marked stale, while the
 * handshake repeats.
 */
export type TransportStatus = 'connecting' | 'unreachable' | 'live' | 'stale'

export type TransportOptions = {
  /** The server's HTTP origin, e.g. `http://192.168.1.50:27123`. */
  serverUrl: string
  fetch: FetchLike
  openSocket: OpenSocket
  clock: Clock
  /** `null`: no event configured yet (§7.1 `404 event-not-found`), not an error. */
  onState(state: StoreState | null): void
  /**
   * `lastFrameAt`: when, on the injected Clock, the last frame (a heartbeat included) or hydration arrived; null before any.
   * Never a server timestamp.
   */
  onStatus(status: TransportStatus, lastFrameAt: number | null): void
}

export type Transport = {
  /** Repeats the whole handshake (§1.6), e.g. when the store asks for a new hydration. */
  rehydrate(): void
  stop(): void
}

/** The browser WebSocket behind `OpenSocket`. */
export const browserSocket: OpenSocket = (url, on) => {
  const ws = new WebSocket(url)
  ws.onopen = () => on.open()
  ws.onmessage = (ev) => on.message(String(ev.data))
  ws.onclose = () => on.close()
  return { close: () => ws.close() }
}

class HandshakeFailed extends Error {
  constructor(path: string, failure: ApiError) {
    super(`GET ${path}: ${failure.status} ${failure.code ?? ''}`)
  }
}

/** A §7.1 body the tablet can read at all: an object with a finite numeric `asOfSeq`. */
function checkBody<T>(path: string, body: unknown): T {
  const asOfSeq = (body as { asOfSeq?: unknown } | null)?.asOfSeq
  if (typeof body !== 'object' || body === null || typeof asOfSeq !== 'number' || !Number.isFinite(asOfSeq))
    throw new Error(`GET ${path}: not a usable body`)
  return body as T
}

/** One frame: JSON, an object, `type` a string, `seq` a non-negative integer; otherwise the reason it is not. */
function parseFrame(data: string): { msg: WsMessage } | { reason: string; type?: unknown; seq?: unknown } {
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return { reason: 'not JSON' }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { reason: 'not an object' }
  const { type, seq } = value as { type?: unknown; seq?: unknown }
  if (typeof type !== 'string') return { reason: 'no string type', seq }
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) return { reason: 'no valid seq', type, seq }
  return { msg: value as WsMessage }
}

/** Step 3 of §1.6: every §7.1 body the tablet needs; `null` when no event is configured yet. */
async function readSnapshot(api: Api): Promise<Hydration | null> {
  const get = async <T>(path: string): Promise<T> => {
    const r = await api.request<T>('GET', path)
    if (!r.ok) throw new HandshakeFailed(path, r.error)
    return checkBody<T>(path, r.body)
  }
  // A Phase removed during the handshake is skipped (§7.1: 404 phase-not-found).
  const getPhase = async <T>(path: string): Promise<T | null> => {
    const r = await api.request<T>('GET', path)
    if (r.ok) return checkBody<T>(path, r.body)
    if (r.error.code === 'phase-not-found') return null
    throw new HandshakeFailed(path, r.error)
  }

  const current = await api.request<EventCurrentResponse>('GET', '/api/events/current')
  if (!current.ok) {
    if (current.error.code === 'event-not-found') return null
    throw new HandshakeFailed('/api/events/current', current.error)
  }
  const event = checkBody<EventCurrentResponse>('/api/events/current', current.body)
  const cls = (id: string, kind: string) => `/api/classes/${encodeURIComponent(id)}/${kind}`

  const [phases, entries, standings, onCourse] = await Promise.all([
    Promise.all(event.classes.map((c) => get<ClassPhasesResponse>(cls(c.classId, 'phases')))),
    Promise.all(event.classes.map((c) => get<ClassEntriesResponse>(cls(c.classId, 'entries')))),
    Promise.all(event.classes.map((c) => get<ClassStandingsResponse>(cls(c.classId, 'standings')))),
    get<OnCourseResponse>('/api/oncourse'),
  ])

  const phaseIds = new Set<string>()
  for (const body of phases) for (const p of body.phases) phaseIds.add(p.phaseId)
  for (const id of event.pendingPhaseIds) phaseIds.add(id)
  const phasePath = (id: string, kind: string) => `/api/phases/${encodeURIComponent(id)}/${kind}`

  const [attempts, checks] = await Promise.all([
    Promise.all([...phaseIds].map((id) => getPhase<PhaseAttemptsResponse>(phasePath(id, 'attempts')))),
    Promise.all([...phaseIds].map((id) => getPhase<PhaseChecksResponse>(phasePath(id, 'checks')))),
  ])

  return {
    event,
    phases,
    entries,
    standings,
    onCourse,
    attempts: attempts.filter((b) => b !== null),
    checks: checks.filter((b) => b !== null),
  }
}

/** Starts the transport. */
export function startTransport(o: TransportOptions): Transport {
  const base = o.serverUrl.replace(/\/+$/, '')
  const wsUrl = `${base.replace(/^http/, 'ws')}/ws`
  const api = createApi(base, o.fetch, o.clock)

  let generation = 0 // a connection's handlers act only while theirs is current
  let socket: { close(): void } | null = null
  let liveness: TimerHandle | null = null
  let retry: TimerHandle | null = null
  let hydrated = false // something (an event or "no event yet") has been delivered
  let held: StoreState | null = null
  let lastSeq = -Infinity // the last applied seq; used only to discard what was already applied (§1.6)
  let status: TransportStatus | null = null
  let lastFrameAt: number | null = null

  const setStatus = (next: TransportStatus) => {
    if (next === status) return
    status = next
    o.onStatus(next, lastFrameAt)
  }

  const drop = () => {
    generation++
    if (liveness !== null) o.clock.clearTimeout(liveness)
    liveness = null
    if (retry !== null) o.clock.clearTimeout(retry)
    retry = null
    socket?.close()
    socket = null
  }

  // Nothing held is cleared: it stays shown, marked stale, until the next hydration.
  const dead = () => setStatus(hydrated ? 'stale' : 'unreachable')

  const failed = () => {
    drop()
    dead()
    retry = o.clock.setTimeout(() => {
      retry = null
      connect()
    }, RECONNECT_DELAY_MS)
  }

  const armLiveness = () => {
    if (liveness !== null) o.clock.clearTimeout(liveness)
    liveness = o.clock.setTimeout(() => {
      liveness = null
      drop()
      dead()
      connect()
    }, LIVENESS_TIMEOUT_MS)
  }

  const rehydrate = () => {
    drop()
    connect()
  }

  function connect() {
    const gen = ++generation
    const current = () => gen === generation
    let buffer: Map<number, WsMessage> | null = new Map() // §1.6 step 2, until hydrated

    armLiveness()
    socket = o.openSocket(wsUrl, {
      open() {
        if (!current()) return
        readSnapshot(api).then(
          (hydration) => {
            if (!current() || !buffer) return
            try {
              const pending = [...buffer.values()].sort((a, b) => a.seq - b.seq)
              if (hydration === null) {
                // no event configured yet (§7.1): wait for event.changed
                buffer = null
                hydrated = true
                lastFrameAt = o.clock.now()
                held = null
                lastSeq = -Infinity
                o.onState(null)
                setStatus('live')
                if (pending.some((m) => m.type === 'event.changed')) rehydrate()
                return
              }
              let state = hydrate(hydration)
              let seq = state.asOfSeq
              for (const msg of pending) {
                if (msg.seq <= seq) continue // §1.6 step 4
                state = applyMessage(state, msg)
                seq = msg.seq
              }
              buffer = null
              hydrated = true
              lastFrameAt = o.clock.now()
              lastSeq = seq
              held = state
              o.onState(state)
              setStatus('live')
              if (state.hydrationRequested) rehydrate() // event.changed to another event (§7.2)
            } catch (e) {
              console.warn(`c123 hydration unusable: ${e instanceof Error ? e.message : 'error'}`)
              failed()
            }
          },
          () => {
            if (current()) failed()
          }
        )
      },
      message(data) {
        if (!current()) return
        armLiveness()
        const frame = parseFrame(data)
        if (!('msg' in frame)) {
          console.warn(`c123 frame rejected: ${frame.reason}, type ${String(frame.type)}, seq ${String(frame.seq)}`)
          failed()
          return
        }
        lastFrameAt = o.clock.now()
        const msg = frame.msg
        if (msg.type === 'diagnostics.updated') return // admin audience only (§7.2)
        if (buffer) {
          buffer.set(msg.seq, msg)
          return
        }
        if (held === null) {
          if (msg.type === 'event.changed') rehydrate()
          return
        }
        if (msg.seq <= lastSeq) return
        let next: StoreState
        try {
          next = applyMessage(held, msg)
        } catch {
          console.warn(`c123 frame rejected: apply threw, type ${msg.type}, seq ${msg.seq}`)
          failed()
          return
        }
        lastSeq = msg.seq
        if (next === held) return // outside the store's scope, e.g. the sources.updated heartbeat
        held = next
        o.onState(held)
        if (held.hydrationRequested) rehydrate() // event.changed to another event (§7.2)
      },
      close() {
        if (current()) failed()
      },
    })
  }

  setStatus('connecting')
  connect()

  return {
    rehydrate,
    stop: drop,
  }
}
