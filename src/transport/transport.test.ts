import { describe, expect, it, vi } from 'vitest'
import type { WsMessage } from '@opencanoetiming/c123-contract'
import { createFakeClock } from '../clock/fakeClock'
import { checkKey } from '../store/workflow'
import type { StoreState } from '../store/store'
import type { FetchLike } from './api'
import {
  LIVENESS_TIMEOUT_MS,
  RECONNECT_DELAY_MS,
  browserSocket,
  startTransport,
  type OpenSocket,
  type SocketHandlers,
  type TransportStatus,
} from './transport'

// Synthetic: every body and message below is written from CONTRACTS §1.4, §1.6, §7.1 and §7.2, no
// recording. Bodies carry only the fields the assertions read.

const SERVER = 'http://tablet-host:27123'

type Route = { status: number; body: unknown }
type Routes = Record<string, Route>

const notFound = (code: string): Route => ({ status: 404, body: { error: { code, message: 'reworded at any time' } } })

function eventRoutes(): Routes {
  return {
    '/api/events/current': {
      status: 200,
      body: {
        asOfSeq: 10,
        event: { eventId: 'E1', name: 'Spring slalom' },
        classes: [{ classId: 'K1M', name: 'K1 men' }],
        courses: [],
        pendingPhaseIds: ['K1M_PENDING'],
      },
    },
    '/api/classes/K1M/phases': { status: 200, body: { asOfSeq: 11, phases: [{ phaseId: 'K1M_BR1_5', classId: 'K1M' }] } },
    '/api/classes/K1M/entries': { status: 200, body: { asOfSeq: 11, entries: [] } },
    '/api/classes/K1M/standings': { status: 200, body: { asOfSeq: 11, standings: [] } },
    '/api/phases/K1M_BR1_5/attempts': {
      status: 200,
      body: { asOfSeq: 12, attempts: [{ attemptId: 'K1M_BR1_5:1', phaseId: 'K1M_BR1_5', bib: '1' }] },
    },
    '/api/phases/K1M_BR1_5/checks': {
      status: 200,
      body: { asOfSeq: 12, checks: [{ attemptId: 'K1M_BR1_5:1', run: 1, gate: 3 }], flags: [] },
    },
    '/api/phases/K1M_PENDING/attempts': {
      status: 200,
      body: { asOfSeq: 12, attempts: [{ attemptId: 'K1M_PENDING:7', phaseId: 'K1M_PENDING', bib: '7' }] },
    },
    '/api/phases/K1M_PENDING/checks': { status: 200, body: { asOfSeq: 12, checks: [], flags: [] } },
    '/api/oncourse': { status: 200, body: { asOfSeq: 12, attempts: [], featuredByUpstream: null, asOf: null } },
  }
}

function autumnRoutes(): Routes {
  return {
    '/api/events/current': {
      status: 200,
      body: {
        asOfSeq: 50,
        event: { eventId: 'E2', name: 'Autumn slalom' },
        classes: [{ classId: 'C1W', name: 'C1 women' }],
        courses: [],
        pendingPhaseIds: [],
      },
    },
    '/api/classes/C1W/phases': { status: 200, body: { asOfSeq: 50, phases: [{ phaseId: 'C1W_BR1_5', classId: 'C1W' }] } },
    '/api/classes/C1W/entries': { status: 200, body: { asOfSeq: 50, entries: [] } },
    '/api/classes/C1W/standings': { status: 200, body: { asOfSeq: 50, standings: [] } },
    '/api/phases/C1W_BR1_5/attempts': {
      status: 200,
      body: { asOfSeq: 50, attempts: [{ attemptId: 'C1W_BR1_5:3', phaseId: 'C1W_BR1_5', bib: '3' }] },
    },
    '/api/phases/C1W_BR1_5/checks': { status: 200, body: { asOfSeq: 50, checks: [], flags: [] } },
    '/api/oncourse': { status: 200, body: { asOfSeq: 50, attempts: [], featuredByUpstream: null, asOf: null } },
  }
}

const replace = (routes: Routes, next: Routes) => {
  for (const key of Object.keys(routes)) delete routes[key]
  Object.assign(routes, next)
}

type FakeSocket = { url: string; on: SocketHandlers; closed: boolean }

function setup(routes: Routes = eventRoutes()) {
  const clock = createFakeClock(Date.parse('2026-12-02T10:00:00.000Z'))
  const log: string[] = []
  const sockets: FakeSocket[] = []
  const states: (StoreState | null)[] = []
  const statuses: TransportStatus[] = []
  const stamps: (number | null)[] = []

  const fetch: FetchLike = (url, init) => {
    const path = url.slice(SERVER.length)
    log.push(`${init?.method ?? 'GET'} ${path}`)
    const route = routes[path]
    if (!route) return Promise.reject(new Error(`unexpected request ${path}`))
    return Promise.resolve({ status: route.status, json: () => Promise.resolve(structuredClone(route.body)) })
  }
  const openSocket: OpenSocket = (url, on) => {
    log.push(`WS ${url}`)
    const socket: FakeSocket = { url, on, closed: false }
    sockets.push(socket)
    return {
      close() {
        socket.closed = true
      },
    }
  }

  const transport = startTransport({
    serverUrl: SERVER,
    fetch,
    openSocket,
    clock,
    onState: (s) => states.push(s),
    onStatus: (s, at) => {
      statuses.push(s)
      stamps.push(at)
    },
  })

  const socket = () => sockets[sockets.length - 1]
  const send = (msg: object) => socket().on.message(JSON.stringify(msg))
  const last = () => states[states.length - 1]
  const held = () => {
    const s = last()
    if (!s) throw new Error('no event held')
    return s
  }
  const status = () => statuses[statuses.length - 1]
  const reads = (path: string) => log.filter((l) => l === `GET ${path}`).length
  return { clock, log, sockets, states, statuses, stamps, transport, socket, send, last, held, status, reads }
}

async function settle() {
  for (let i = 0; i < 50; i++) await Promise.resolve()
}

const className = (seq: number, name: string, classId = 'K1M') =>
  ({ seq, type: 'class.updated', classId, fields: { name } }) as unknown as WsMessage

const autumn = (seq: number) =>
  ({ seq, type: 'event.changed', event: { eventId: 'E2', name: 'Autumn slalom' } }) as unknown as WsMessage

describe('transport: the §1.6 handshake', () => {
  it('opens /ws first and requests no snapshot before the stream is open', async () => {
    const t = setup()
    expect(t.log).toEqual(['WS ws://tablet-host:27123/ws'])
    await settle()
    expect(t.log).toHaveLength(1)

    t.socket().on.open()
    await settle()
    expect(t.log[1]).toBe('GET /api/events/current')
  })

  it('hydrates every §7.1 body, pendingPhaseIds and checks included, and no admin read', async () => {
    const t = setup()
    t.socket().on.open()
    await settle()

    const reads = t.log.filter((l) => !l.startsWith('WS ')).map((l) => l.slice(4))
    expect([...reads].sort()).toEqual(
      [
        '/api/events/current',
        '/api/classes/K1M/phases',
        '/api/classes/K1M/entries',
        '/api/classes/K1M/standings',
        '/api/phases/K1M_BR1_5/attempts',
        '/api/phases/K1M_BR1_5/checks',
        '/api/phases/K1M_PENDING/attempts',
        '/api/phases/K1M_PENDING/checks',
        '/api/oncourse',
      ].sort()
    )
    expect(t.log.every((l) => !/sources|diagnostics|rebaseline|clientId/.test(l))).toBe(true)

    expect(t.held().event?.eventId).toBe('E1')
    expect(Object.keys(t.held().attempts).sort()).toEqual(['K1M_BR1_5:1', 'K1M_PENDING:7'])
    expect(Object.keys(t.held().checks)).toEqual([checkKey('K1M_BR1_5:1', 1, 3)])
    expect(t.held().asOfSeq).toBe(10)
    expect(t.status()).toBe('live')
  })

  it('discards buffered messages at or below the smallest asOfSeq and applies the rest', async () => {
    const t = setup()
    t.socket().on.open()
    // bodies carry asOfSeq 10, 11 and 12: the smallest is 10
    t.send(className(9, 'nine'))
    t.send(className(10, 'ten'))
    t.send(className(11, 'K2 women', 'K2W')) // above 10, below 12: applied again (§1.6 step 4)
    expect(t.states).toHaveLength(0) // buffered, nothing applied before hydration
    await settle()

    expect(t.held().classes.K1M.name).toBe('K1 men')
    expect(t.held().classes.K2W.name).toBe('K2 women')
  })

  it('applies the buffered messages in seq order, not in arrival order', async () => {
    const t = setup()
    t.socket().on.open()
    t.send(className(14, 'fourteen'))
    t.send(className(13, 'thirteen'))
    await settle()

    expect(t.held().classes.K1M.name).toBe('fourteen')
  })

  it('applies live messages after hydration in order, skipping a seq already applied', async () => {
    const t = setup()
    t.socket().on.open()
    t.send(className(14, 'fourteen'))
    await settle()

    t.send(className(20, 'live'))
    expect(t.held().classes.K1M.name).toBe('live')
    const count = t.states.length
    t.send(className(14, 'fourteen again'))
    expect(t.states).toHaveLength(count)
    expect(t.held().classes.K1M.name).toBe('live')
  })

  it('skips a Phase removed during the handshake (404 phase-not-found)', async () => {
    const routes = eventRoutes()
    routes['/api/phases/K1M_PENDING/attempts'] = notFound('phase-not-found')
    routes['/api/phases/K1M_PENDING/checks'] = notFound('phase-not-found')
    const t = setup(routes)
    t.socket().on.open()
    await settle()

    expect(Object.keys(t.held().attempts)).toEqual(['K1M_BR1_5:1'])
    expect(t.status()).toBe('live')
  })

  it('ignores diagnostics.updated (admin audience only)', async () => {
    const t = setup()
    t.socket().on.open()
    await settle()
    const count = t.states.length

    t.send({ seq: 21, type: 'diagnostics.updated', diagnostics: [] })
    expect(t.states).toHaveLength(count)
  })
})

describe('transport: no event configured yet', () => {
  it('treats 404 event-not-found as no event, not as an error', async () => {
    const t = setup({ '/api/events/current': notFound('event-not-found') })
    t.socket().on.open()
    await settle()

    expect(t.states).toEqual([null])
    expect(t.status()).toBe('live')
    expect(t.sockets[0].closed).toBe(false)
    t.clock.advance(RECONNECT_DELAY_MS)
    expect(t.sockets).toHaveLength(1) // no retry: nothing failed
  })

  it('branches on the code, never the message: another 404 fails the handshake', async () => {
    const t = setup({
      '/api/events/current': { status: 404, body: { error: { code: 'class-not-found', message: 'event-not-found' } } },
    })
    t.socket().on.open()
    await settle()

    expect(t.states).toHaveLength(0)
    expect(t.statuses).not.toContain('live')
    expect(t.sockets[0].closed).toBe(true)
  })

  it('runs the handshake again on event.changed', async () => {
    const routes: Routes = { '/api/events/current': notFound('event-not-found') }
    const t = setup(routes)
    t.socket().on.open()
    await settle()

    replace(routes, autumnRoutes())
    t.send(autumn(60))
    await settle()
    t.socket().on.open()
    await settle()

    expect(t.held().event?.eventId).toBe('E2')
    expect(Object.keys(t.held().attempts)).toEqual(['C1W_BR1_5:3'])
    expect(t.status()).toBe('live')
  })

  it('runs the handshake again when event.changed was buffered during it', async () => {
    const routes: Routes = { '/api/events/current': notFound('event-not-found') }
    const t = setup(routes)
    t.socket().on.open()
    t.send(autumn(60))
    replace(routes, autumnRoutes())
    await settle()
    t.socket().on.open()
    await settle()

    expect(t.held().event?.eventId).toBe('E2')
  })
})

describe('transport: reconnection', () => {
  it('repeats the whole handshake after the stream closes, keeping nothing of the old state', async () => {
    const routes = eventRoutes()
    const t = setup(routes)
    t.socket().on.open()
    await settle()
    t.send(className(20, 'before the drop'))
    const held = t.held()

    t.socket().on.close()
    expect(t.status()).toBe('stale')
    expect(t.last()).toBe(held) // nothing cleared
    t.clock.advance(RECONNECT_DELAY_MS - 1)
    expect(t.sockets).toHaveLength(1)
    t.clock.advance(1)
    expect(t.sockets).toHaveLength(2)
    expect(t.reads('/api/events/current')).toBe(1) // not before the new stream opens

    replace(routes, autumnRoutes())
    t.socket().on.open()
    t.send(className(55, 'after the drop', 'C1W'))
    expect(t.last()).toBe(held) // buffered until re-hydrated
    await settle()

    expect(t.reads('/api/events/current')).toBe(2)
    expect(t.held().event?.eventId).toBe('E2')
    expect(Object.keys(t.held().attempts)).toEqual(['C1W_BR1_5:3'])
    expect(t.held().classes.K1M).toBeUndefined()
    expect(t.held().classes.C1W.name).toBe('after the drop')
    expect(t.status()).toBe('live')
  })

  it('retries a failed handshake after the delay, on the Clock', async () => {
    const routes = eventRoutes()
    routes['/api/oncourse'] = { status: 500, body: null }
    const t = setup(routes)
    t.socket().on.open()
    await settle()

    expect(t.status()).toBe('unreachable')
    expect(t.sockets[0].closed).toBe(true)
    routes['/api/oncourse'] = eventRoutes()['/api/oncourse']
    t.clock.advance(RECONNECT_DELAY_MS)
    t.socket().on.open()
    await settle()
    expect(t.status()).toBe('live')
  })

  it('ignores whatever an abandoned stream still delivers', async () => {
    const t = setup()
    t.socket().on.open()
    await settle()
    const first = t.sockets[0]
    first.on.close()
    t.clock.advance(RECONNECT_DELAY_MS)
    const count = t.states.length

    first.on.message(JSON.stringify(className(40, 'ghost')))
    first.on.close()
    expect(t.states).toHaveLength(count)
    expect(t.sockets).toHaveLength(2)
  })

  it('rehydrate() repeats the whole handshake on request', async () => {
    const routes = eventRoutes()
    const t = setup(routes)
    t.socket().on.open()
    await settle()

    replace(routes, autumnRoutes())
    t.transport.rehydrate()
    expect(t.sockets[0].closed).toBe(true)
    expect(t.sockets).toHaveLength(2)
    t.socket().on.open()
    await settle()

    expect(t.reads('/api/events/current')).toBe(2)
    expect(t.held().event?.eventId).toBe('E2')
  })
})

describe('transport: a server never reached', () => {
  it('reports unreachable once an attempt fails before any connection, keeps it over the retries, and goes live when one succeeds', async () => {
    const t = setup()
    expect(t.status()).toBe('connecting')
    t.socket().on.close() // nothing listens at the address
    expect(t.status()).toBe('unreachable')
    t.clock.advance(RECONNECT_DELAY_MS)
    expect(t.sockets).toHaveLength(2)
    expect(t.status()).toBe('unreachable')
    t.socket().on.close()
    expect(t.status()).toBe('unreachable')
    t.clock.advance(RECONNECT_DELAY_MS)

    t.socket().on.open()
    await settle()
    expect(t.status()).toBe('live')
  })

  it('reports unreachable when a socket stays silent for 20 s before any connection', () => {
    const t = setup()
    t.clock.advance(20_000 - 1)
    expect(t.status()).toBe('connecting')
    t.clock.advance(1)
    expect(t.status()).toBe('unreachable')
  })
})

describe('transport: liveness (§7.2, two missed 10 s heartbeats)', () => {
  it('names the 20 s', () => {
    expect(LIVENESS_TIMEOUT_MS).toBe(20_000)
  })

  it('marks the connection stale at 20 s of silence and repeats the handshake, clearing nothing', async () => {
    const t = setup()
    t.socket().on.open()
    await settle()
    const held = t.held()
    const count = t.states.length

    t.clock.advance(20_000 - 1)
    expect(t.status()).toBe('live')
    t.clock.advance(1)
    expect(t.status()).toBe('stale')
    expect(t.states).toHaveLength(count)
    expect(t.last()).toBe(held)
    expect(t.sockets[0].closed).toBe(true)
    expect(t.sockets).toHaveLength(2)

    t.socket().on.open()
    await settle()
    expect(t.reads('/api/events/current')).toBe(2)
    expect(t.status()).toBe('live')
  })

  it('counts the 20 s from the last message received', async () => {
    const t = setup()
    t.socket().on.open()
    await settle()

    t.clock.advance(10_000)
    t.send({ seq: 15, type: 'sources.updated', sources: {} })
    t.clock.advance(20_000 - 1)
    expect(t.status()).toBe('live')
    t.clock.advance(1)
    expect(t.status()).toBe('stale')
  })

  it('stops: no timer, no socket and no state after stop', async () => {
    const t = setup()
    t.socket().on.open()
    await settle()
    t.transport.stop()
    expect(t.sockets[0].closed).toBe(true)
    const count = t.statuses.length
    t.clock.advance(40_000)
    expect(t.statuses).toHaveLength(count)
    expect(t.sockets).toHaveLength(1)
  })
})

describe('transport: the boundary (§1.6 Reconnection)', () => {
  const live = async () => {
    const t = setup()
    t.socket().on.open()
    await settle()
    expect(t.status()).toBe('live')
    return t
  }
  const reconnects = async (t: Awaited<ReturnType<typeof live>>) => {
    const before = t.sockets.length
    const count = t.states.length
    expect(t.status()).toBe('stale')
    expect(t.states).toHaveLength(count) // what was delivered stays
    expect(t.sockets[before - 1].closed).toBe(true)
    t.clock.advance(RECONNECT_DELAY_MS)
    expect(t.sockets).toHaveLength(before + 1)
    t.socket().on.open()
    await settle()
    expect(t.status()).toBe('live')
  }

  it.each([
    ['not json', 'zq-payload-marker'],
    ['a JSON array', '[1]'],
    ['no type', JSON.stringify({ seq: 20 })],
    ['a non-string type', JSON.stringify({ type: 5, seq: 20 })],
    ['a negative seq', JSON.stringify({ type: 'class.updated', seq: -1 })],
    ['a fractional seq', JSON.stringify({ type: 'class.updated', seq: 1.5 })],
  ])('a frame that is %s after hydration: stale, then the handshake repeats', async (_, frame) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = await live()
    expect(() => t.socket().on.message(frame)).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0].join(' '))).not.toContain('zq-payload-marker')
    await reconnects(t)
    warn.mockRestore()
  })

  it('a frame without seq during buffering restarts the handshake', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup()
    t.socket().on.open()
    t.send({ type: 'attempt.updated' })
    await settle()
    expect(t.states).toHaveLength(0)
    expect(t.sockets[0].closed).toBe(true)
    t.clock.advance(RECONNECT_DELAY_MS)
    t.socket().on.open()
    await settle()
    expect(t.status()).toBe('live')
    warn.mockRestore()
  })

  it('a frame without seq after hydration is not applied', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = await live()
    const before = t.held()
    t.send({ type: 'class.updated', classId: 'K1M', fields: { name: 'x' } })
    expect(t.held()).toBe(before)
    await reconnects(t)
    warn.mockRestore()
  })

  it('a valid frame whose apply throws ends the connection like a dead one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = await live()
    expect(() => t.send({ type: 'flag.updated', seq: 30 })).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    await reconnects(t)
    warn.mockRestore()
  })

  it('a hydration body that is unusable repeats the handshake instead of staying connecting', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const routes = eventRoutes()
    routes['/api/events/current'] = { status: 200, body: {} }
    const t = setup(routes)
    t.socket().on.open()
    await settle()
    expect(t.status()).toBe('unreachable')
    expect(t.sockets[0].closed).toBe(true)
    routes['/api/events/current'] = eventRoutes()['/api/events/current']
    t.clock.advance(RECONNECT_DELAY_MS)
    t.socket().on.open()
    await settle()
    expect(t.status()).toBe('live')
    warn.mockRestore()
  })

  it('a buffered frame whose replay throws at hydration repeats the handshake', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup()
    t.socket().on.open()
    t.send({ type: 'flag.updated', seq: 30 })
    await settle()
    expect(t.status()).toBe('unreachable')
    expect(t.states).toHaveLength(0)
    expect(t.sockets[0].closed).toBe(true)
    t.clock.advance(RECONNECT_DELAY_MS)
    t.socket().on.open()
    await settle()
    expect(t.status()).toBe('live')
    warn.mockRestore()
  })

  it('a body without a numeric asOfSeq fails the handshake', async () => {
    const routes = eventRoutes()
    routes['/api/oncourse'] = { status: 200, body: { attempts: [], featuredByUpstream: null, asOf: null } }
    const t = setup(routes)
    t.socket().on.open()
    await settle()
    expect(t.status()).toBe('unreachable')
    expect(t.states).toHaveLength(0)
  })

  it('a frame of a type the store does not know changes nothing and does not reconnect', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = await live()
    const before = t.held()
    const sockets = t.sockets.length
    t.send({ type: 'x.updated', seq: 40 })
    expect(t.held()).toBe(before)
    expect(t.status()).toBe('live')
    expect(t.sockets).toHaveLength(sockets)
    expect(t.sockets[sockets - 1].closed).toBe(false)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('browserSocket', () => {
  it('adapts the browser WebSocket to the handlers', () => {
    const instances: FakeWebSocket[] = []
    class FakeWebSocket {
      onopen: (() => void) | null = null
      onmessage: ((ev: { data: unknown }) => void) | null = null
      onclose: (() => void) | null = null
      closed = false
      readonly url: string
      constructor(url: string) {
        this.url = url
        instances.push(this)
      }
      close() {
        this.closed = true
      }
    }
    vi.stubGlobal('WebSocket', FakeWebSocket)
    try {
      const seen: string[] = []
      const socket = browserSocket('ws://tablet-host:27123/ws', {
        open: () => seen.push('open'),
        message: (d) => seen.push(d),
        close: () => seen.push('close'),
      })
      const ws = instances[0]
      expect(ws.url).toBe('ws://tablet-host:27123/ws')
      ws.onopen?.()
      ws.onmessage?.({ data: '{"seq":1}' })
      ws.onclose?.()
      socket.close()
      expect(seen).toEqual(['open', '{"seq":1}', 'close'])
      expect(ws.closed).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('transport: when the last frame arrived (#240)', () => {
  const stampOfStale = (t: ReturnType<typeof setup>) => t.stamps[t.statuses.lastIndexOf('stale')]

  it('reports the time of the last data frame, on the Clock, when it turns stale', async () => {
    const t = setup()
    t.socket().on.open()
    await settle()
    t.clock.advance(5_000)
    const at = t.clock.now()
    t.send(className(20, 'data'))
    t.clock.advance(LIVENESS_TIMEOUT_MS)
    expect(t.status()).toBe('stale')
    expect(stampOfStale(t)).toBe(at)
  })

  it('counts a heartbeat without data as the last frame', async () => {
    const t = setup()
    t.socket().on.open()
    await settle()
    t.clock.advance(5_000)
    t.send(className(20, 'data'))
    t.clock.advance(3_000)
    const at = t.clock.now()
    t.send({ seq: 21, type: 'sources.updated', sources: {} })
    t.clock.advance(LIVENESS_TIMEOUT_MS)
    expect(stampOfStale(t)).toBe(at)
  })

  it('counts the hydration as a frame when nothing arrived after it', async () => {
    const t = setup()
    t.clock.advance(2_000)
    t.socket().on.open()
    await settle()
    const at = t.clock.now()
    t.clock.advance(LIVENESS_TIMEOUT_MS)
    expect(stampOfStale(t)).toBe(at)
  })

  it('does not move the time while the handshake repeats during the outage', async () => {
    const t = setup()
    t.socket().on.open()
    await settle()
    const at = t.clock.now()
    t.clock.advance(LIVENESS_TIMEOUT_MS)
    t.clock.advance(LIVENESS_TIMEOUT_MS) // a second cycle without an answer
    expect(t.statuses.filter((s) => s === 'stale')).toHaveLength(1)
    expect(stampOfStale(t)).toBe(at)
  })
})
