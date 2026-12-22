import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { WriteRequest } from '@opencanoetiming/c123-contract'
import { createFakeClock, type FakeClock } from '../clock/fakeClock'
import { loadFixture, type Fixture } from '../fixture/harness'
import type { Settings } from '../hooks/useSettings'
import type { FetchInit, FetchLike } from '../transport/api'
import { LIVENESS_TIMEOUT_MS, RECONNECT_DELAY_MS, type OpenSocket, type SocketHandlers } from '../transport/transport'
import { TRACKED_WRITES_KEY } from '../write/tracker'
import { LiveTablet } from './LiveTablet'

// Tier 3 (TEST-ARCHITECTURE §3.3): the live mount composed with an in-memory fetch and WebSocket, fed from a
// fixture's hydration responses (the §7.1 bodies by GET path) and its steps (the §7.2 messages), on a fake
// Clock; the fixture source of the same fixture is the reference. CONTRACTS §1.6, §7.1-§7.3; a correction on an open run is not offered, and an outage keeps what is held. CLIENT-OBLIGATIONS L24, L59, L66, L198.

HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()

const HOST = 'tablet-host:27123'
const SERVER = `http://${HOST}`
const REMEMBERED = 'c123-penalty-check-selected-race'
const settings: Settings = {
  serverUrl: `ws://${HOST}/ws`,
  serverHistory: [],
  theme: 'auto',
  sortBy: 'startOrder',
}

const read = (name: string): Fixture =>
  loadFixture(JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/synthetic/${name}.json`), 'utf8')))

type Call = { method: string; path: string; init: FetchInit | undefined }

/** A server held in memory: GETs answered from a fixture's hydration responses, a WebSocket the test drives. */
function fakeServer(fixture: Fixture | null) {
  const calls: Call[] = []
  const routes: Record<string, unknown> = fixture ? { ...fixture.steps[0].responses } : {}
  const posts: { status: number; body: unknown }[] = []
  const sockets: { url: string; on: SocketHandlers; closed: boolean }[] = []

  const fetch: FetchLike = (url, init) => {
    const method = init?.method ?? 'GET'
    const path = url.slice(SERVER.length)
    calls.push({ method, path, init })
    const json = (status: number, body: unknown) =>
      Promise.resolve({ status, json: () => Promise.resolve(structuredClone(body)) })
    if (method === 'POST') {
      const answer = posts.shift()
      return answer ? json(answer.status, answer.body) : new Promise(() => {})
    }
    if (path === '/api/events/current' && !(path in routes))
      return json(404, { error: { code: 'event-not-found', message: 'reworded at any time' } })
    if (path in routes) return json(200, routes[path])
    // §7.1: a Phase the fixture does not hold, or a write this server does not know
    const code = path.startsWith('/api/phases/') ? 'phase-not-found' : 'write-not-found'
    return json(404, { error: { code, message: 'reworded at any time' } })
  }
  const openSocket: OpenSocket = (url, on) => {
    const socket = { url, on, closed: false }
    sockets.push(socket)
    return {
      close() {
        socket.closed = true
      },
    }
  }
  const socket = () => sockets[sockets.length - 1]
  const reads = (path: string) => calls.filter((c) => c.method === 'GET' && c.path === path).length
  return { calls, posts, sockets, socket, fetch, openSocket, reads }
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 50; i++) await Promise.resolve()
  })
}

let clock: FakeClock

beforeEach(() => {
  localStorage.clear()
  clock = createFakeClock(Date.parse('2027-04-04T10:30:01.234Z'))
})
afterEach(() => {
  localStorage.clear()
})

/** The live mount on the fake server: opens the socket, answers the handshake. */
async function mountLive(server: ReturnType<typeof fakeServer>) {
  const view = render(
    <LiveTablet
      settings={settings}
      updateSettings={() => {}}
      fetch={server.fetch}
      openSocket={server.openSocket}
      clock={clock}
      search=""
    />
  )
  await act(async () => server.socket().on.open())
  await flush()
  return view
}

const send = async (server: ReturnType<typeof fakeServer>, msg: object) => {
  await act(async () => server.socket().on.message(JSON.stringify(msg)))
}

/** The fixture's deltas as the server sends them: without the fixture's own `observedAt`. */
const steps = (fixture: Fixture) =>
  fixture.steps.slice(1).map((step) => {
    const msg: Record<string, unknown> = { ...step }
    delete msg.observedAt
    return msg
  })
const live = () => screen.queryByText('LIVE')

describe('LiveTablet on the server', () => {
  it('renders the same DOM as the fixture source does for the same fixture', async () => {
    const fixture = read('slalom-two-classes-two-days')

    const reference = render(
      <LiveTablet
        settings={settings}
        updateSettings={() => {}}
        clock={clock}
        search="?source=fixture&fixture=slalom-two-classes-two-days"
      />
    )
    await screen.findByRole('combobox', { name: 'Select race' })
    act(() => clock.advance(Date.parse(fixture.steps[fixture.steps.length - 1].observedAt) - clock.now() + 1))
    const expected = reference.container.innerHTML
    reference.unmount()

    const server = fakeServer(fixture)
    const mounted = await mountLive(server)
    expect(server.socket().url).toBe(`ws://${HOST}/ws`)
    for (const msg of steps(fixture)) await send(server, msg)
    expect(live()).not.toBeNull()
    expect(mounted.container.innerHTML).toBe(expected)
  })

  it('shows a dropped socket in the indicator, keeps what is shown and hydrates again', async () => {
    const server = fakeServer(read('slalom-two-classes-two-days'))
    await mountLive(server)
    const bibs = () => screen.queryAllByRole('rowheader').map((cell) => cell.textContent)
    const before = bibs()
    expect(before.length).toBeGreaterThan(0)
    expect(live()).not.toBeNull()
    expect(server.reads('/api/events/current')).toBe(1)

    await act(async () => server.socket().on.close())
    expect(live()).toBeNull()
    expect(bibs()).toEqual(before)

    act(() => clock.advance(RECONNECT_DELAY_MS))
    await act(async () => server.socket().on.open())
    await flush()
    expect(server.reads('/api/events/current')).toBe(2)
    expect(live()).not.toBeNull()
  })

  it('shows 20 s of silence on an open connection as not connected, nothing cleared', async () => {
    const server = fakeServer(read('slalom-two-classes-two-days'))
    await mountLive(server)
    const before = screen.queryAllByRole('rowheader').map((cell) => cell.textContent)
    act(() => clock.advance(LIVENESS_TIMEOUT_MS))
    expect(live()).toBeNull()
    expect(screen.queryAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(before)
  })

  it('sends a correction on a closed run to the server once, with an Idempotency-Key', async () => {
    const fixture = read('slalom-k1m-write-pending-confirmed')
    localStorage.setItem(REMEMBERED, 'K1M_BR1_6')
    const server = fakeServer(fixture)
    const accepted = fixture.steps.find((s) => 'type' in s && s.type === 'write.updated') as { write: WriteRequest }
    server.posts.push({ status: 202, body: accepted.write })
    await mountLive(server)

    fireEvent.click(screen.getByRole('gridcell', { name: /^Gate 4, Bib 1,/ }))
    act(() => clock.advance(500))
    fireEvent.keyDown(document.activeElement!, { key: '2' })
    await flush()

    const posts = server.calls.filter((c) => c.method === 'POST')
    expect(posts.map((c) => c.path)).toEqual(['/api/attempts/K1M_BR1_6/1/penalty'])
    expect(JSON.parse(posts[0].init!.body!)).toEqual({ gate: 4, value: 2 })
    expect(posts[0].init!.headers!['Idempotency-Key']).toMatch(/.+/)
  })

  it("reads this tablet's unresolved writes again after every handshake", async () => {
    localStorage.setItem(TRACKED_WRITES_KEY, JSON.stringify(['w-before-reload']))
    const server = fakeServer(read('slalom-two-classes-two-days'))
    await mountLive(server)
    expect(server.reads('/api/writes/w-before-reload')).toBe(1)

    await act(async () => server.socket().on.close())
    act(() => clock.advance(RECONNECT_DELAY_MS))
    await act(async () => server.socket().on.open())
    await flush()
    expect(server.reads('/api/writes/w-before-reload')).toBe(1) // write-not-found: no longer kept
  })

  it('says so when no event is configured yet', async () => {
    const server = fakeServer(null)
    await mountLive(server)
    expect(screen.getByText('No event configured yet')).toBeInTheDocument()
  })

  it('says "no course configured" for a race whose course has no gates', async () => {
    localStorage.setItem(REMEMBERED, 'K1M_BR1_6')
    const server = fakeServer(read('slalom-k1m-course-not-configured'))
    await mountLive(server)
    expect(screen.getByText('No course configured')).toBeInTheDocument()
  })

  it('reconnects when the judge tests the connection in Settings', async () => {
    const server = fakeServer(read('slalom-two-classes-two-days'))
    await mountLive(server)
    fireEvent.click(screen.getByRole('button', { name: /settings/i }))
    fireEvent.click(screen.getByRole('tab', { name: 'Server' }))
    fireEvent.click(screen.getByRole('button', { name: /test/i }))
    await act(async () => server.socket().on.open())
    await flush()
    expect(server.reads('/api/events/current')).toBe(2)
  })

  it('shows the not-connected screen with Open Settings when the server is never reached, not Loading for good', async () => {
    const server = fakeServer(null)
    render(
      <LiveTablet
        settings={settings}
        updateSettings={() => {}}
        fetch={server.fetch}
        openSocket={server.openSocket}
        clock={clock}
        search=""
      />
    )
    expect(screen.getByTestId('empty-state')).toHaveAttribute('data-variant', 'loading')
    await act(async () => server.socket().on.close()) // nothing listens at the address
    expect(screen.getByTestId('empty-state')).toHaveAttribute('data-variant', 'disconnected')
    expect(screen.getByText('Not connected')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

describe('LiveTablet: the age of the data in an outage', () => {
  const at = (h: number, m: number, sec: number) => new Date(2027, 3, 4, h, m, sec).getTime()
  const bibs = () => screen.queryAllByRole('rowheader').map((cell) => cell.textContent)
  const stale = (text: string) => screen.queryByText(text)

  it('names the time of the last message and its age, and the age advances', async () => {
    clock = createFakeClock(at(14, 32, 5))
    const server = fakeServer(read('slalom-two-classes-two-days'))
    await mountLive(server)
    expect(screen.queryByText(/No connection/)).toBeNull()
    act(() => clock.advance(LIVENESS_TIMEOUT_MS))
    expect(live()).toBeNull()
    expect(stale('No connection · data from 14:32:05 · 20 s')).not.toBeNull()
    act(() => clock.advance(60_000))
    expect(stale('No connection · data from 14:32:05 · 1 min')).not.toBeNull()
    act(() => clock.advance(60_000))
    expect(stale('No connection · data from 14:32:05 · 2 min')).not.toBeNull()
  })

  it('keeps the rows shown before the outage', async () => {
    clock = createFakeClock(at(14, 32, 5))
    const server = fakeServer(read('slalom-two-classes-two-days'))
    await mountLive(server)
    const before = bibs()
    expect(before.length).toBeGreaterThan(0)
    act(() => clock.advance(LIVENESS_TIMEOUT_MS + 30_000))
    expect(bibs()).toEqual(before)
  })

  it('is LIVE again with no age in the render of the next handshake', async () => {
    clock = createFakeClock(at(14, 32, 5))
    const server = fakeServer(read('slalom-two-classes-two-days'))
    await mountLive(server)
    await act(async () => server.socket().on.close())
    expect(stale('No connection · data from 14:32:05 · 0 s')).not.toBeNull()
    act(() => clock.advance(RECONNECT_DELAY_MS))
    await act(async () => server.socket().on.open())
    await flush()
    expect(live()).not.toBeNull()
    expect(screen.queryByText(/No connection/)).toBeNull()
  })

  it('counts a heartbeat without data as the last message', async () => {
    clock = createFakeClock(at(14, 32, 5))
    const server = fakeServer(read('slalom-two-classes-two-days'))
    await mountLive(server)
    act(() => clock.advance(8_000))
    await send(server, { seq: 1_000_000, type: 'sources.updated', sources: {} })
    act(() => clock.advance(LIVENESS_TIMEOUT_MS))
    expect(stale('No connection · data from 14:32:13 · 20 s')).not.toBeNull()
  })

  it('does not use the age from a server timestamp', async () => {
    // observedAt of the fixture is years away from the fake Clock; the age is the Clock's alone
    clock = createFakeClock(at(14, 32, 5))
    const server = fakeServer(read('slalom-two-classes-two-days'))
    await mountLive(server)
    await send(server, { seq: 1_000_000, type: 'sources.updated', sources: {}, observedAt: '2020-01-01T00:00:00.000Z' })
    act(() => clock.advance(LIVENESS_TIMEOUT_MS))
    expect(stale('No connection · data from 14:32:05 · 20 s')).not.toBeNull()
  })
})
