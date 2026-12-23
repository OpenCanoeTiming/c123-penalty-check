import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ErrorEnvelope, GateCheck, GateFlag } from '@opencanoetiming/c123-contract'
import { createFakeClock, type FakeClock } from '../clock/fakeClock'
import { playFixture } from '../fixture/FixtureSource'
import { loadFixture, type Fixture } from '../fixture/harness'
import { createApi, type FetchInit, type FetchLike } from '../transport/api'
import { DEFAULT_TABLET_POLICY } from './tabletPolicy'
import type { TabletView } from './tabletView'
import { useTabletView, type StoreSource } from './useTabletView'

// Tier 3: a fixture played by FixtureSource on a fake Clock through the store and the view-model, with the
// judge's check and flag actions sent through an injected fetch fake whose answers are typed by the
// contract package (TEST-ARCHITECTURE §3.3; CONTRACTS §1.5, §7.4). A check shows when the server has
// answered, never before. CLIENT-OBLIGATIONS L211-L218.

const SERVER = 'http://tablet-host:27123'
const PHASE = 'K1M_BR1_6'
const BIB1 = 'K1M_BR1_6:1' // finished clean, no check
const BIB2 = 'K1M_BR1_6:2' // finished, a verified check on gate 1
const BIB3 = 'K1M_BR1_6:3' // on course: gates 0, 0, 2, then empty

type Answer = GateCheck | GateFlag | ErrorEnvelope | null
type Call = {
  url: string
  init: FetchInit | undefined
  reply(status: number, body: Answer): Promise<void>
  drop(): Promise<void>
}

/** A fetch whose every request waits until the test answers it. */
function fakeServer() {
  const calls: Call[] = []
  const fetch: FetchLike = (url, init) =>
    new Promise((res, rej) => {
      calls.push({
        url,
        init,
        reply: (status, body) =>
          act(async () => {
            res({ status, json: () => (body === null ? Promise.reject(new SyntaxError()) : Promise.resolve(body)) })
          }),
        drop: () =>
          act(async () => {
            rej(new TypeError('network down'))
          }),
      })
    })
  return { calls, api: createApi(SERVER, fetch) }
}

function mount(name: string) {
  const fixture: Fixture = loadFixture(
    JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/synthetic/${name}.json`), 'utf8'))
  )
  const clock: FakeClock = createFakeClock(Date.parse(fixture.steps[0].observedAt) + 1_234)
  const source: StoreSource = (onState) => playFixture(fixture, clock, onState)
  const server = fakeServer()
  localStorage.setItem('c123-penalty-check-selected-race', PHASE)
  const hook = renderHook(() => useTabletView(source, DEFAULT_TABLET_POLICY, 'startOrder', server.api))
  /** Plays the fixture up to and including step `n`. */
  const playTo = (n: number) =>
    act(() => clock.advance(Date.parse(fixture.steps[n].observedAt) - Date.parse(fixture.steps[0].observedAt)))
  return { hook, server, playTo }
}

const cell = (view: TabletView, rowKey: string, gate: number) => {
  if (view.content.kind !== 'grid') throw new Error(`no grid: ${view.content.reason}`)
  const row = view.content.rows.find((r) => r.key === rowKey)
  if (!row) throw new Error(`no row ${rowKey}`)
  return row.gateStates[gate - 1]
}

const STALE = 'slalom-k1m-check-stale-reverified'

const checkOf = (attemptId: string, gate: number, valueAtCheck: number | null): GateCheck => ({
  attemptId,
  run: 1,
  gate,
  checkedAt: '2026-09-15T10:20:00.000Z',
  valueAtCheck,
  status: 'verified',
})
const OPEN: GateFlag = {
  flagId: 'f-0100',
  attemptId: BIB1,
  run: 1,
  gate: 3,
  createdAt: '2026-09-15T10:20:00.000Z',
  comment: 'touch on 3?',
  suggestedValue: 2,
}

describe('toggle a gate', () => {
  it('checks a plain gate with one PUT and shows the check only on the server’s 200', async () => {
    const { hook, server } = mount(STALE)
    act(() => hook.result.current.actions.toggleCheck(BIB1, 3))
    expect(server.calls.map((c) => [c.init?.method, c.url])).toEqual([
      ['PUT', `${SERVER}/api/attempts/${PHASE}/1/checks/3`],
    ])
    expect(cell(hook.result.current.view, BIB1, 3).check).toBe('plain')
    await server.calls[0].reply(200, checkOf(BIB1, 3, 0))
    expect(cell(hook.result.current.view, BIB1, 3).check).toBe('verified')
  })

  it('leaves the cell plain when the PUT fails', async () => {
    const { hook, server } = mount(STALE)
    act(() => hook.result.current.actions.toggleCheck(BIB1, 3))
    await server.calls[0].reply(404, { error: { code: 'attempt-not-found', message: 'gone' } })
    expect(cell(hook.result.current.view, BIB1, 3).check).toBe('plain')
    act(() => hook.result.current.actions.toggleCheck(BIB1, 4))
    await server.calls[1].drop()
    expect(cell(hook.result.current.view, BIB1, 4).check).toBe('plain')
  })

  it('lists a failed check PUT once, with the corrections wording, and leaves the cell as the server has it', async () => {
    const { hook, server } = mount(STALE)
    act(() => hook.result.current.actions.toggleCheck(BIB1, 3))
    await server.calls[0].drop()
    expect(hook.result.current.view.writes).toEqual([
      expect.objectContaining({
        status: 'refused',
        bib: '1',
        gate: 3,
        text: 'check not saved: no answer from the server; it may not have been sent',
        actions: ['dismiss'],
      }),
    ])
    expect(cell(hook.result.current.view, BIB1, 3).check).toBe('plain')
    act(() => hook.result.current.actions.toggleCheck(BIB1, 3))
    await server.calls[1].reply(404, { error: { code: 'attempt-not-found', message: 'gone' } })
    expect(hook.result.current.view.writes).toHaveLength(1)
    expect(hook.result.current.view.writes[0].text).toBe('check not saved: the competitor is no longer in the race')
    act(() => hook.result.current.actions.toggleCheck(BIB1, 3))
    await server.calls[2].reply(200, checkOf(BIB1, 3, 0))
    expect(hook.result.current.view.writes).toEqual([])
    expect(cell(hook.result.current.view, BIB1, 3).check).toBe('verified')
  })

  it('lists a failed check DELETE and keeps the check the server holds; dismiss removes the entry', async () => {
    const { hook, server } = mount(STALE)
    act(() => hook.result.current.actions.toggleCheck(BIB2, 1))
    await server.calls[0].reply(500, null)
    expect(hook.result.current.view.writes).toEqual([
      expect.objectContaining({
        status: 'refused',
        bib: '2',
        gate: 1,
        text: 'check removal not saved: unexpected answer from the server',
        actions: ['dismiss'],
      }),
    ])
    expect(cell(hook.result.current.view, BIB2, 1).check).toBe('verified')
    act(() => hook.result.current.actions.writeAction(hook.result.current.view.writes[0].id, 'dismiss'))
    expect(hook.result.current.view.writes).toEqual([])
  })

  it('removes a verified check with DELETE and shows the removal only on the 204', async () => {
    const { hook, server } = mount(STALE)
    act(() => hook.result.current.actions.toggleCheck(BIB2, 1))
    expect(server.calls.map((c) => [c.init?.method, c.url])).toEqual([
      ['DELETE', `${SERVER}/api/attempts/${PHASE}/2/checks/1`],
    ])
    expect(cell(hook.result.current.view, BIB2, 1).check).toBe('verified')
    await server.calls[0].reply(204, null)
    expect(cell(hook.result.current.view, BIB2, 1).check).toBe('plain')
  })

  it('re-verifies a stale check with PUT', async () => {
    const { hook, server, playTo } = mount(STALE)
    playTo(4) // gate 2 of bib 1 checked, corrected, pushed stale
    expect(cell(hook.result.current.view, BIB1, 2).check).toBe('stale')
    act(() => hook.result.current.actions.toggleCheck(BIB1, 2))
    expect(server.calls.map((c) => [c.init?.method, c.url])).toEqual([
      ['PUT', `${SERVER}/api/attempts/${PHASE}/1/checks/2`],
    ])
    await server.calls[0].reply(200, checkOf(BIB1, 2, 2))
    expect(cell(hook.result.current.view, BIB1, 2).check).toBe('verified')
  })

  it('keeps the server’s later word: a stale push after the answer shows stale', async () => {
    const { hook, server, playTo } = mount(STALE)
    act(() => hook.result.current.actions.toggleCheck(BIB1, 2))
    await server.calls[0].reply(200, { ...checkOf(BIB1, 2, 0), checkedAt: '2026-09-15T10:14:10.000Z' })
    playTo(4) // the server pushes its check, then the same check as stale
    expect(cell(hook.result.current.view, BIB1, 2).check).toBe('stale')
  })

  it('sends nothing for an empty gate', () => {
    const { hook, server } = mount(STALE)
    act(() => hook.result.current.actions.toggleCheck(BIB3, 4))
    expect(server.calls).toEqual([])
  })
})

describe('verify a section', () => {
  it('checks every non-empty gate of the section, one PUT each, and none of the empty ones', () => {
    const { hook, server } = mount(STALE)
    act(() => hook.result.current.actions.verifySection(BIB3, [1, 2, 3, 4, 5]))
    expect(server.calls.map((c) => [c.init?.method, c.url])).toEqual([
      ['PUT', `${SERVER}/api/attempts/${PHASE}/3/checks/1`],
      ['PUT', `${SERVER}/api/attempts/${PHASE}/3/checks/2`],
      ['PUT', `${SERVER}/api/attempts/${PHASE}/3/checks/3`],
    ])
  })
})

describe('flags', () => {
  it('raises a flag with a key, the same key when the submit is retried after a network failure, a new key for the next submit', async () => {
    const { hook, server } = mount(STALE)
    let failure: Promise<string | null> = Promise.resolve(null)
    act(() => {
      failure = hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    await server.calls[0].drop()
    expect(await failure).toBe('Could not reach the server - it may be offline or blocking the request.')
    expect(cell(hook.result.current.view, BIB1, 3).openFlag).toBeNull()

    let success: Promise<string | null> = Promise.resolve('pending')
    act(() => {
      success = hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    await server.calls[1].reply(201, OPEN)
    expect(await success).toBeNull()
    expect(cell(hook.result.current.view, BIB1, 3).check).toBe('flagged')

    act(() => {
      void hook.result.current.actions.raiseFlag(PHASE, BIB1, 4, 'touch on 4?', null)
    })
    const keys = server.calls.map((c) => c.init?.headers?.['Idempotency-Key'])
    expect(keys[0]).toEqual(expect.any(String))
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).toEqual(expect.any(String))
    expect(keys[2]).not.toBe(keys[0])
    expect(server.calls.map((c) => [c.url, c.init?.body])).toEqual([
      [`${SERVER}/api/attempts/${PHASE}/1/flags`, JSON.stringify({ gate: 3, comment: 'touch on 3?', suggestedValue: 2 })],
      [`${SERVER}/api/attempts/${PHASE}/1/flags`, JSON.stringify({ gate: 3, comment: 'touch on 3?', suggestedValue: 2 })],
      [`${SERVER}/api/attempts/${PHASE}/1/flags`, JSON.stringify({ gate: 4, comment: 'touch on 4?' })],
    ])
  })

  it('sends a different flag on the same gate with a new key after a failed submit, since the first may have arrived', async () => {
    const { hook, server } = mount(STALE)
    let failure: Promise<string | null> = Promise.resolve(null)
    act(() => {
      failure = hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    await server.calls[0].drop()
    await failure

    let success: Promise<string | null> = Promise.resolve('pending')
    act(() => {
      success = hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'pole moved on 3', null)
    })
    await server.calls[1].reply(201, OPEN)
    expect(await success).toBeNull()

    const keys = server.calls.map((c) => c.init?.headers?.['Idempotency-Key'])
    expect(keys[1]).toEqual(expect.any(String))
    expect(keys[1]).not.toBe(keys[0])
  })

  it('sends a flag that differs only in its suggested value with a new key', async () => {
    const { hook, server } = mount(STALE)
    let failure: Promise<string | null> = Promise.resolve(null)
    act(() => {
      failure = hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    await server.calls[0].drop()
    await failure
    act(() => {
      void hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 50)
    })
    const keys = server.calls.map((c) => c.init?.headers?.['Idempotency-Key'])
    expect(keys[1]).not.toBe(keys[0])
  })

  const RAISED = 'slalom-k1m-flag-raised-resolved' // step 1: a flag on gate 3 of bib 1 arrives, step 2: it is resolved

  /** A first submit that fails on the network, which may still have reached the server. */
  async function failFirst(hook: ReturnType<typeof mount>['hook'], server: ReturnType<typeof mount>['server']) {
    let failure: Promise<string | null> = Promise.resolve(null)
    act(() => {
      failure = hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    await server.calls[0].drop()
    await failure
  }
  const keyOf = (server: ReturnType<typeof mount>['server'], n: number) => server.calls[n].init?.headers?.['Idempotency-Key']

  it('takes a new key for the same flag once the dialog was closed, since closing ends that attempt', async () => {
    const { hook, server } = mount(RAISED)
    await failFirst(hook, server)
    act(() => hook.result.current.actions.abandonFlag(BIB1, 3))
    act(() => {
      void hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    expect(keyOf(server, 1)).not.toBe(keyOf(server, 0))
  })

  it('takes a new key for the same flag once a flag for that gate has reached the tablet, raised or resolved', async () => {
    const { hook, server, playTo } = mount(RAISED)
    await failFirst(hook, server)
    playTo(1)
    act(() => {
      void hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    expect(keyOf(server, 1)).not.toBe(keyOf(server, 0))
    await server.calls[1].drop()
    playTo(2)
    act(() => {
      void hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    expect(keyOf(server, 2)).not.toBe(keyOf(server, 1))
  })

  it('does not report success for a 200 that answers with an already resolved flag, and sends the next try with a new key', async () => {
    const { hook, server } = mount(RAISED)
    let result: Promise<string | null> = Promise.resolve('pending')
    act(() => {
      result = hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    await server.calls[0].reply(200, { ...OPEN, resolution: { resolvedAt: '2026-09-15T10:21:00.000Z' } })
    expect(await result).toBe('The server answered with an earlier flag, not this one. Send it again.')
    expect(cell(hook.result.current.view, BIB1, 3).openFlag).toBeNull()
    act(() => {
      void hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    expect(keyOf(server, 1)).not.toBe(keyOf(server, 0))
  })

  it('does not report success for a 200 that answers with a flag of another run', async () => {
    const { hook, server } = mount(RAISED)
    let result: Promise<string | null> = Promise.resolve('pending')
    act(() => {
      result = hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    await server.calls[0].reply(200, { ...OPEN, run: 2 })
    expect(await result).toBe('The server answered with an earlier flag, not this one. Send it again.')
    expect(cell(hook.result.current.view, BIB1, 3).openFlag).toBeNull()
  })

  it('reports success for a 201 whose flag is of a run the tablet does not present yet, since a 201 is always the judge’s own new flag', async () => {
    const { hook, server } = mount(RAISED)
    let result: Promise<string | null> = Promise.resolve('pending')
    act(() => {
      result = hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    await server.calls[0].reply(201, { ...OPEN, run: 2 })
    expect(await result).toBeNull()
  })

  it('resolves a flag and shows the cell plain on the server’s answer; sends no penalty and no run', async () => {
    const { hook, server } = mount(STALE)
    act(() => {
      void hook.result.current.actions.raiseFlag(PHASE, BIB1, 3, 'touch on 3?', 2)
    })
    await server.calls[0].reply(201, OPEN)
    let result: Promise<string | null> = Promise.resolve('pending')
    act(() => {
      result = hook.result.current.actions.resolveFlag(PHASE, 'f-0100', 'video: clean')
    })
    expect(cell(hook.result.current.view, BIB1, 3).check).toBe('flagged')
    await server.calls[1].reply(200, { ...OPEN, resolution: { resolvedAt: '2026-09-15T10:21:00.000Z', note: 'video: clean' } })
    expect(await result).toBeNull()
    expect(cell(hook.result.current.view, BIB1, 3).check).toBe('plain')
    expect(server.calls.map((c) => [c.url, c.init?.body])).toEqual([
      [`${SERVER}/api/attempts/${PHASE}/1/flags`, JSON.stringify({ gate: 3, comment: 'touch on 3?', suggestedValue: 2 })],
      [`${SERVER}/api/flags/f-0100/resolution`, JSON.stringify({ note: 'video: clean' })],
    ])
    for (const c of server.calls) {
      expect(c.url).not.toMatch(/run|writes/)
      expect(JSON.parse(c.init?.body ?? '{}')).not.toHaveProperty('value')
    }
  })

  it('returns the reason looked up from error.code when the server refuses', async () => {
    const { hook, server } = mount(STALE)
    let result: Promise<string | null> = Promise.resolve(null)
    act(() => {
      result = hook.result.current.actions.resolveFlag(PHASE, 'f-0100', undefined)
    })
    await server.calls[0].reply(404, { error: { code: 'flag-not-found', message: 'no such flag' } })
    expect(await result).toBe('The flag no longer exists.')
  })
})
