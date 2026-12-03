import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { WsMessage } from '@opencanoetiming/c123-contract'
import { createFakeClock } from '../clock/fakeClock'
import { loadFixture, type DeltaStep, type Fixture } from '../fixture/harness'
import type { StoreState } from '../store/store'
import type { FetchLike } from './api'
import { startTransport, type OpenSocket, type SocketHandlers } from './transport'

// Tier 3 (TEST-ARCHITECTURE §3.3) through the transport: a tablet holding ev1 when the operator starts a
// new event (CONTRACTS §1.6, §7.2; CLIENT-OBLIGATIONS "On-site clients", event.changed). The server is
// held in memory: it answers the fixture's hydration bodies while ev1 is current and, once the first
// step names ev2, the new event as it stands right after the action, before any of its classes is
// observed; it sends every later step on the stream the tablet has open.

const SERVER = 'http://tablet-host:27123'
const fixture: Fixture = loadFixture(
  JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/synthetic/slalom-event-change-rehydrate.json'), 'utf8'))
)

/** A step as the server sends it: without the fixture's own `observedAt`. */
const wire = (step: DeltaStep): WsMessage => {
  const msg: Partial<DeltaStep> = { ...step }
  delete msg.observedAt
  return msg as WsMessage
}

/** `/api/events/current` and `/api/oncourse` of the event `changed` names, before anything of it is observed. */
function freshEvent(changed: WsMessage): Record<string, unknown> {
  if (changed.type !== 'event.changed') throw new Error('the first step must be event.changed')
  return {
    '/api/events/current': { asOfSeq: changed.seq, event: changed.event, classes: [], courses: [], pendingPhaseIds: [] },
    '/api/oncourse': { asOfSeq: changed.seq, attempts: [], featuredByUpstream: null, asOf: null },
  }
}

const noChecks = { asOfSeq: fixture.steps[0].asOfSeq, checks: [], flags: [] }

function fakeServer() {
  let routes: Record<string, unknown> = { ...fixture.steps[0].responses }
  const reads: string[] = []
  const sockets: SocketHandlers[] = []
  const fetch: FetchLike = (url) => {
    const path = url.slice(SERVER.length)
    reads.push(path)
    // the fixture holds no checks: a Phase it holds has none (§7.1)
    const body = path in routes ? routes[path] : /^\/api\/phases\/[^/]+\/checks$/.test(path) ? noChecks : undefined
    if (body === undefined) return Promise.reject(new Error(`unexpected request ${path}`))
    return Promise.resolve({ status: 200, json: () => Promise.resolve(structuredClone(body)) })
  }
  const openSocket: OpenSocket = (_url, on) => {
    sockets.push(on)
    return { close() {} }
  }
  return {
    fetch,
    openSocket,
    reads,
    sockets,
    socket: () => sockets[sockets.length - 1],
    switchTo: (next: Record<string, unknown>) => {
      routes = next
    },
  }
}

async function settle() {
  for (let i = 0; i < 50; i++) await Promise.resolve()
}

describe('transport across an event change (CONTRACTS §1.6, §7.2)', () => {
  it('re-hydrates on event.changed to another event and keeps it on the second event.changed of that event', async () => {
    const server = fakeServer()
    const states: (StoreState | null)[] = []
    startTransport({
      serverUrl: SERVER,
      fetch: server.fetch,
      openSocket: server.openSocket,
      clock: createFakeClock(Date.parse(fixture.steps[0].observedAt) + 1_000),
      onState: (s) => states.push(s),
      onStatus: () => {},
    })
    server.socket().open()
    await settle()
    expect(states[states.length - 1]?.event?.eventId).toBe('ev1')

    const [changed, ...rest] = fixture.steps.slice(1).map((s) => wire(s as DeltaStep))
    server.switchTo(freshEvent(changed))
    server.socket().message(JSON.stringify(changed))
    await settle()
    if (server.sockets.length > 1) server.socket().open() // the new stream, if the tablet opened one
    const [buffered, live] = [rest.slice(0, 2), rest.slice(2)]
    for (const msg of buffered) server.socket().message(JSON.stringify(msg))
    await settle()
    for (const msg of live) server.socket().message(JSON.stringify(msg))
    await settle()

    expect(server.reads.filter((p) => p === '/api/events/current')).toHaveLength(2)
    const held = states[states.length - 1]
    expect(held?.event?.eventId).toBe('ev2')
    expect(held?.event?.details.state).toBe('known')
    expect(Object.keys(held?.classes ?? {}).sort()).toEqual(['C1W', 'K1W'])
    expect(Object.keys(held?.phases ?? {}).sort()).toEqual(['C1W_BR1_1', 'C1W_BR2_2', 'K1W_BR1_3'])
    expect(held?.hydrationRequested).toBeNull()
  })
})
