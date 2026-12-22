import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ErrorEnvelope, GateCheck, WriteRequest } from '@opencanoetiming/c123-contract'
import { createFakeClock, type FakeClock } from '../clock/fakeClock'
import { playFixture } from '../fixture/FixtureSource'
import { loadFixture, type Fixture } from '../fixture/harness'
import type { Settings } from '../hooks/useSettings'
import { createApi, type FetchInit, type FetchLike } from '../transport/api'
import { TRACKED_WRITES_KEY, createWriteTracker } from '../write/tracker'
import { DEFAULT_TABLET_POLICY, TICK_PERIOD_MS, type TabletPolicy } from './tabletPolicy'
import { TabletProvider } from './TabletProvider'
import type { TabletView, WriteView } from './tabletView'
import { useTabletView, type StoreSource } from './useTabletView'

// Tier 3: a fixture played by FixtureSource on a fake Clock through the store and the view-model, and into
// the DOM of the real shell, with the judge's corrections sent through an injected fetch fake whose
// answers are typed by the contract package (TEST-ARCHITECTURE §3.3, §5; CONTRACTS §2.9, §4, §7.3).
// The operator choices: the own correction checks its gate, how a correction reads until settled, and a
// result deleted under a pending correction. CLIENT-OBLIGATIONS L121, L126, L129, L149, L197, L199-L205, L222, L223.

HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()

const SERVER = 'http://tablet-host:27123'
const PHASE = 'K1M_BR1_6'
const BIB1 = 'K1M_BR1_6:1' // finished, off course; the fixtures' write targets gate 4 of it
const BIB2 = 'K1M_BR1_6:2'
const BIB3 = 'K1M_BR1_6:3' // on course
const HOUR = 3_600_000

type Answer = WriteRequest | GateCheck | ErrorEnvelope | null
type Call = { url: string; init: FetchInit | undefined; reply(status: number, body: Answer): Promise<void> }

/** A fetch whose every request waits until the test answers it. */
function fakeServer() {
  const calls: Call[] = []
  const fetch: FetchLike = (url, init) =>
    new Promise((res) => {
      calls.push({
        url,
        init,
        reply: (status, body) =>
          act(async () => {
            res({ status, json: () => (body === null ? Promise.reject(new SyntaxError()) : Promise.resolve(body)) })
          }),
      })
    })
  const sent = () => calls.map((c) => [c.init?.method, c.url.slice(SERVER.length)])
  return { calls, sent, api: createApi(SERVER, fetch) }
}

const read = (name: string): Fixture =>
  loadFixture(JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/synthetic/${name}.json`), 'utf8')))

/** The fixture's first WriteRequest, as the server's `202` body. */
function acceptedBody(fixture: Fixture): WriteRequest {
  for (const step of fixture.steps) if ('type' in step && step.type === 'write.updated') return step.write
  throw new Error(`fixture ${fixture.fixtureId} has no write`)
}

function setup(name: string) {
  const fixture = read(name)
  const clock: FakeClock = createFakeClock(Date.parse(fixture.steps[0].observedAt) + 1_234)
  let live: (() => void) | undefined
  const source: StoreSource = (onState, onLive) => {
    live = onLive
    return playFixture(fixture, clock, onState)
  }
  const server = fakeServer()
  /** Plays the fixture up to and including step `n`. */
  const playTo = (n: number) =>
    act(() => clock.advance(Date.parse(fixture.steps[n].observedAt) + 1_234 - clock.now()))
  const advance = (ms: number) => act(() => clock.advance(ms))
  return { fixture, clock, source, server, playTo, advance, goLive: () => act(() => live?.()) }
}

function mountHook(name: string, policy: TabletPolicy = DEFAULT_TABLET_POLICY) {
  const s = setup(name)
  const hook = renderHook(() =>
    useTabletView(s.source, policy, 'startOrder', s.server.api, { clock: s.clock, storage: localStorage })
  )
  return { ...s, hook, view: () => hook.result.current.view, actions: () => hook.result.current.actions }
}

const rowOf = (view: TabletView, rowKey: string) => {
  if (view.content.kind !== 'grid') throw new Error(`no grid: ${view.content.reason}`)
  const row = view.content.rows.find((r) => r.key === rowKey)
  if (!row) throw new Error(`no row ${rowKey}`)
  return row
}
const valueAt = (view: TabletView, rowKey: string, gate: number) => rowOf(view, rowKey).gates[gate - 1]
const writeAt = (view: TabletView, rowKey: string, gate: number) => rowOf(view, rowKey).gateStates[gate - 1].write
const texts = (view: TabletView) => view.writes.map((w) => w.text)
const entry = (view: TabletView): WriteView => {
  expect(view.writes).toHaveLength(1)
  return view.writes[0]
}

/** The judge corrects gate 4 of bib 1 to 2, and the server accepts it with the fixture's WriteRequest. */
async function submitAccepted(m: ReturnType<typeof mountHook>, rowKey = BIB1, gate = 4, value: 0 | 2 | 50 = 2) {
  act(() => m.actions().submitPenalty(rowKey, gate, value))
  const post = m.server.calls.at(-1)!
  await post.reply(202, acceptedBody(m.fixture))
  return post
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('c123-penalty-check-selected-race', PHASE)
})
afterEach(() => localStorage.clear())

describe('the value is always the server’s', () => {
  it('shows the old value until the server pushes the optimistic one, marks the cell pending, then confirmed clears it', async () => {
    const m = mountHook('slalom-k1m-write-pending-confirmed')
    act(() => m.actions().submitPenalty(BIB1, 4, 2))
    expect(m.server.sent()).toEqual([['POST', `/api/attempts/${PHASE}/1/penalty`]])
    expect(valueAt(m.view(), BIB1, 4)).toBe(0)
    expect(writeAt(m.view(), BIB1, 4)).toBeNull()

    await m.server.calls[0].reply(202, acceptedBody(m.fixture))
    expect(valueAt(m.view(), BIB1, 4)).toBe(0) // the 202 carries no value; only a push does
    expect(writeAt(m.view(), BIB1, 4)).toBe('pending')

    m.playTo(2) // the optimistic value and the pending WriteRequest, one unit
    expect(valueAt(m.view(), BIB1, 4)).toBe(2)
    expect(writeAt(m.view(), BIB1, 4)).toBe('pending')
    expect(entry(m.view())).toMatchObject({ status: 'pending', bib: '1', gate: 4, value: 2 })

    m.playTo(6) // the echo confirms it
    expect(valueAt(m.view(), BIB1, 4)).toBe(2)
    expect(writeAt(m.view(), BIB1, 4)).toBeNull()
    expect(m.view().writes).toEqual([])
  })

  it('marks the cell of another tablet’s pending write the same way, and does not list it', () => {
    const m = mountHook('slalom-k1m-write-pending-confirmed')
    m.playTo(2)
    expect(writeAt(m.view(), BIB1, 4)).toBe('pending')
    expect(m.view().writes).toEqual([])
    m.playTo(6)
    expect(writeAt(m.view(), BIB1, 4)).toBeNull()
  })
})

describe('pending', () => {
  it('shows its age from its own receipt, growing on the Clock alone, and no amount of time resolves or removes it', async () => {
    const m = mountHook('slalom-k1m-write-stays-pending')
    await submitAccepted(m)
    const receivedAt = m.clock.now()
    expect(entry(m.view())).toMatchObject({ status: 'pending', text: 'pending 0 s' })
    m.playTo(2) // the push of the same pending write keeps the first receipt time
    const sinceReceipt = Math.floor((m.clock.now() - receivedAt) / 1000)
    expect(entry(m.view())).toMatchObject({ status: 'pending', text: `pending ${sinceReceipt} s` })

    m.advance(13 * TICK_PERIOD_MS) // no new data
    expect(entry(m.view()).text).toBe(`pending ${sinceReceipt + 13} s`)

    m.advance(HOUR + TICK_PERIOD_MS)
    expect(entry(m.view())).toMatchObject({ status: 'pending', text: `pending ${sinceReceipt + 13 + 3601} s` })
    expect(writeAt(m.view(), BIB1, 4)).toBe('pending')
  })

  it.each([
    ['hours ahead of the Clock', 5 * HOUR],
    ['hours behind the Clock', -5 * HOUR],
  ])('a submittedAt %s does not move the age: 0 on receipt, then the Clock alone (CONTRACTS §2.6, §2.9)', async (_, skew) => {
    const m = mountHook('slalom-k1m-write-stays-pending')
    const body = acceptedBody(m.fixture)
    const skewed = { ...body, submittedAt: new Date(m.clock.now() + skew).toISOString() }
    act(() => m.actions().submitPenalty(BIB1, 4, 2))
    await m.server.calls.at(-1)!.reply(202, skewed)
    expect(entry(m.view()).text).toBe('pending 0 s')
    m.advance(13 * TICK_PERIOD_MS)
    expect(entry(m.view()).text).toBe('pending 13 s')
    m.advance(HOUR + TICK_PERIOD_MS)
    expect(entry(m.view()).text).toBe('pending 3614 s')
  })

  it('offers send again, a new correction with a new key, and dismiss, which removes the entry', async () => {
    const m = mountHook('slalom-k1m-write-stays-pending')
    const first = await submitAccepted(m)
    m.playTo(2)
    const pending = entry(m.view())
    expect(pending.actions).toEqual(['send-again', 'dismiss'])

    act(() => m.actions().writeAction!(pending.id, 'send-again'))
    const again = m.server.calls.at(-1)!
    expect([again.init?.method, again.url, again.init?.body]).toEqual([
      'POST',
      `${SERVER}/api/attempts/${PHASE}/1/penalty`,
      JSON.stringify({ gate: 4, value: 2 }),
    ])
    expect(again.init?.headers?.['Idempotency-Key']).toEqual(expect.any(String))
    expect(again.init?.headers?.['Idempotency-Key']).not.toBe(first.init?.headers?.['Idempotency-Key'])
    expect(m.view().writes.map((w) => w.id)).not.toContain(pending.id) // the old entry leaves the list

    const m2 = mountHook('slalom-k1m-write-stays-pending')
    await submitAccepted(m2)
    m2.playTo(2)
    expect(JSON.parse(localStorage.getItem(TRACKED_WRITES_KEY) ?? '[]')).toEqual(['w-0001'])
    act(() => m2.actions().writeAction!(entry(m2.view()).id, 'dismiss'))
    expect(m2.view().writes).toEqual([])
    // after a reload, a new tracker over the same storage does not read the dismissed write again
    const reloaded = createWriteTracker({ api: m2.server.api, storage: localStorage, onWrite: () => {} })
    expect(reloaded.ids()).toEqual([])
  })
})

describe('confirmed', () => {
  it('is not turned back by a later change of the cell: the cell shows the new value, unmarked, and nothing is listed', async () => {
    const m = mountHook('slalom-k1m-write-confirmed-later-change')
    await submitAccepted(m)
    m.playTo(4)
    expect(m.view().writes).toEqual([])
    m.playTo(5) // the operator sets 50 on gate 4 in Canoe123
    expect(valueAt(m.view(), BIB1, 4)).toBe(50)
    expect(writeAt(m.view(), BIB1, 4)).toBeNull()
    expect(m.view().writes).toEqual([])
  })
})

describe('mismatched and superseded stay until the judge dismisses them', () => {
  it('mismatched with a value: "Canoe123 holds 50", the cell shows 50', async () => {
    const m = mountHook('slalom-k1m-write-mismatched')
    await submitAccepted(m)
    m.playTo(4)
    expect(entry(m.view())).toMatchObject({ status: 'mismatched', text: 'Canoe123 holds 50', actions: ['dismiss'] })
    expect(valueAt(m.view(), BIB1, 4)).toBe(50)
    expect(writeAt(m.view(), BIB1, 4)).toBeNull()
    m.advance(HOUR + TICK_PERIOD_MS)
    expect(texts(m.view())).toEqual(['Canoe123 holds 50'])
    act(() => m.actions().writeAction!(entry(m.view()).id, 'dismiss'))
    expect(m.view().writes).toEqual([])
  })

  it('mismatched after a retraction: the result is gone, no value', async () => {
    const m = mountHook('slalom-k1m-write-retraction')
    await submitAccepted(m)
    m.playTo(4)
    expect(entry(m.view())).toMatchObject({ status: 'mismatched', text: 'the result is gone in Canoe123' })
    expect(valueAt(m.view(), BIB1, 4)).toBeNull()
    m.advance(HOUR + TICK_PERIOD_MS)
    expect(texts(m.view())).toEqual(['the result is gone in Canoe123'])
  })

  it('mismatched under a removed bib: competitor removed in Canoe123', async () => {
    const m = mountHook('slalom-k1m-bib-removed-returns')
    await submitAccepted(m, BIB2, 2, 0)
    m.playTo(6) // mismatched without confirmedValue, then attempt.deleted, one unit
    expect(entry(m.view())).toMatchObject({ status: 'mismatched', text: 'competitor removed in Canoe123', bib: '2' })
    m.advance(20_000 + TICK_PERIOD_MS) // the bib returns 30 s later
    expect(texts(m.view())).toEqual(['competitor removed in Canoe123'])
  })

  it('mismatched under a removed race: race removed in Canoe123', async () => {
    const m = mountHook('slalom-k1m-phase-removed-returns')
    await submitAccepted(m, BIB2, 4, 2)
    m.playTo(3)
    expect(entry(m.view())).toMatchObject({ status: 'mismatched', text: 'race removed in Canoe123' })
  })

  it('superseded: the run was started again; the correction was not applied', async () => {
    const m = mountHook('slalom-k1m-write-rerun')
    await submitAccepted(m)
    m.playTo(4)
    expect(entry(m.view())).toMatchObject({
      status: 'superseded',
      text: 'the run was started again; the correction was not applied',
      actions: ['dismiss'],
    })
    expect(writeAt(m.view(), BIB1, 4)).toBeNull()
    m.advance(HOUR + TICK_PERIOD_MS)
    expect(m.view().writes).toHaveLength(1)
  })
})

describe('corrections that did not become a write', () => {
  it('waits for the run to close with withdraw, marks the cell, and is sent again on the next store state', async () => {
    const m = mountHook('slalom-k1m-write-pending-confirmed')
    act(() => m.actions().submitPenalty(BIB1, 4, 2))
    await m.server.calls[0].reply(409, {
      error: { code: 'write-not-possible', message: 'still listed', details: { reason: 'run-not-closed' } },
    } as ErrorEnvelope)
    expect(entry(m.view())).toMatchObject({ status: 'waiting-for-close', text: 'waiting for the run to close', actions: ['withdraw'] })
    expect(writeAt(m.view(), BIB1, 4)).toBe('waiting-for-close')

    m.playTo(1) // a store state with bib 1 off course
    expect(m.server.sent()).toEqual([
      ['POST', `/api/attempts/${PHASE}/1/penalty`],
      ['POST', `/api/attempts/${PHASE}/1/penalty`],
    ])
    expect(m.server.calls[1].init?.headers?.['Idempotency-Key']).toBe(m.server.calls[0].init?.headers?.['Idempotency-Key'])
  })

  it('withdraw removes a waiting correction', async () => {
    const m = mountHook('slalom-k1m-write-pending-confirmed')
    act(() => m.actions().submitPenalty(BIB1, 4, 2))
    await m.server.calls[0].reply(409, {
      error: { code: 'write-not-possible', message: 'still listed', details: { reason: 'run-not-closed' } },
    } as ErrorEnvelope)
    act(() => m.actions().writeAction!(entry(m.view()).id, 'withdraw'))
    expect(m.view().writes).toEqual([])
    expect(writeAt(m.view(), BIB1, 4)).toBeNull()
  })

  it('lists a refusal with its text: upstream-disconnected says nothing was sent', async () => {
    const m = mountHook('slalom-k1m-write-pending-confirmed')
    act(() => m.actions().submitPenalty(BIB1, 4, 2))
    await m.server.calls[0].reply(409, {
      error: { code: 'write-not-possible', message: 'no upstream', details: { reason: 'upstream-disconnected' } },
    } as ErrorEnvelope)
    expect(entry(m.view())).toMatchObject({
      status: 'refused',
      text: 'the server has no connection to Canoe123; nothing was sent',
      actions: ['dismiss'],
    })
    expect(writeAt(m.view(), BIB1, 4)).toBeNull()
    act(() => m.actions().writeAction!(entry(m.view()).id, 'dismiss'))
    expect(m.view().writes).toEqual([])
  })
})

describe('the judge’s own correction checks the gate', () => {
  it('on-accept: the check is sent when the server accepts the correction, never before', async () => {
    const m = mountHook('slalom-k1m-write-pending-confirmed')
    expect(DEFAULT_TABLET_POLICY.checkOnOwnWrite).toBe('on-accept')
    act(() => m.actions().submitPenalty(BIB1, 4, 2))
    expect(m.server.sent()).toEqual([['POST', `/api/attempts/${PHASE}/1/penalty`]])
    await m.server.calls[0].reply(202, acceptedBody(m.fixture))
    expect(m.server.sent()).toEqual([
      ['POST', `/api/attempts/${PHASE}/1/penalty`],
      ['PUT', `/api/attempts/${PHASE}/1/checks/4`],
    ])
  })

  it('sends no check for a refused correction', async () => {
    const m = mountHook('slalom-k1m-write-pending-confirmed')
    act(() => m.actions().submitPenalty(BIB1, 4, 2))
    await m.server.calls[0].reply(409, {
      error: { code: 'write-not-possible', message: 'no upstream', details: { reason: 'upstream-disconnected' } },
    } as ErrorEnvelope)
    expect(m.server.sent()).toEqual([['POST', `/api/attempts/${PHASE}/1/penalty`]])
  })

  it('on-confirmed: the check is sent when the write is confirmed', async () => {
    const m = mountHook('slalom-k1m-write-pending-confirmed', { ...DEFAULT_TABLET_POLICY, checkOnOwnWrite: 'on-confirmed' })
    await submitAccepted(m)
    m.playTo(2)
    expect(m.server.sent()).toEqual([['POST', `/api/attempts/${PHASE}/1/penalty`]])
    m.playTo(6)
    expect(m.server.sent()).toEqual([
      ['POST', `/api/attempts/${PHASE}/1/penalty`],
      ['PUT', `/api/attempts/${PHASE}/1/checks/4`],
    ])
  })

  it('never: no check', async () => {
    const m = mountHook('slalom-k1m-write-pending-confirmed', { ...DEFAULT_TABLET_POLICY, checkOnOwnWrite: 'never' })
    await submitAccepted(m)
    m.playTo(6)
    expect(m.server.sent()).toEqual([['POST', `/api/attempts/${PHASE}/1/penalty`]])
  })
})

describe('a clear: Delete is a correction with value null (CONTRACTS §7.3)', () => {
  const CLEAR = 'slalom-k1m-clear-pending-confirmed'
  const CHECK_URL = `/api/attempts/${PHASE}/2/checks/2`
  const checkAt2 = (view: TabletView) => rowOf(view, BIB2).gateStates[1].check

  /** The judge clears gate 2 of bib 2 (a 2), and the server accepts it with the fixture's pending WriteRequest. */
  async function clearAccepted(m: ReturnType<typeof mountHook>) {
    act(() => m.actions().submitPenalty(BIB2, 2, null))
    await m.server.calls.at(-1)!.reply(202, acceptedBody(m.fixture))
  }

  it('is on by default, and sends { gate, value: null } with a new Idempotency-Key for each clear', () => {
    expect(DEFAULT_TABLET_POLICY.offerClearPenalty).toBe(true)
    const m = mountHook(CLEAR)
    expect(valueAt(m.view(), BIB2, 2)).toBe(2)
    act(() => m.actions().submitPenalty(BIB2, 2, null))
    act(() => m.actions().submitPenalty(BIB2, 2, null))
    expect(m.server.sent()).toEqual([
      ['POST', `/api/attempts/${PHASE}/2/penalty`],
      ['POST', `/api/attempts/${PHASE}/2/penalty`],
    ])
    const [a, b] = m.server.calls
    expect(a.init?.body).toBe(JSON.stringify({ gate: 2, value: null }))
    expect(JSON.parse(String(a.init?.body))).toHaveProperty('value', null)
    expect(a.init?.headers?.['Idempotency-Key']).toEqual(expect.any(String))
    expect(a.init?.headers?.['Idempotency-Key']).not.toBe(b.init?.headers?.['Idempotency-Key'])
  })

  it('shows the cell empty at once with the pending marker, lists the clear with its age, and the confirmation clears the marker only', async () => {
    const m = mountHook(CLEAR)
    await clearAccepted(m)
    expect(valueAt(m.view(), BIB2, 2)).toBe(2) // the 202 carries no value; only a push does
    m.playTo(2) // the optimistic null and the pending WriteRequest, one unit
    expect(valueAt(m.view(), BIB2, 2)).toBeNull()
    expect(writeAt(m.view(), BIB2, 2)).toBe('pending')
    expect(entry(m.view())).toMatchObject({ status: 'pending', bib: '2', gate: 2, value: null, clear: true, text: expect.stringMatching(/^pending \d+ s$/) })
    expect(entry(m.view()).actions).toEqual(['send-again', 'dismiss'])

    m.playTo(4) // the echo carries the gate blank
    expect(valueAt(m.view(), BIB2, 2)).toBeNull()
    expect(writeAt(m.view(), BIB2, 2)).toBeNull()
    expect(m.view().writes).toEqual([])
  })

  it('an entry with a value is not a clear', async () => {
    const m = mountHook('slalom-k1m-write-stays-pending')
    await submitAccepted(m)
    m.playTo(2)
    expect(entry(m.view()).clear).toBeFalsy()
  })

  it('send again of a clear sends null with a new key, and dismisses the old entry', async () => {
    const m = mountHook(CLEAR)
    await clearAccepted(m)
    m.playTo(2)
    const pending = entry(m.view())
    act(() => m.actions().writeAction!(pending.id, 'send-again'))
    const again = m.server.calls.at(-1)!
    expect([again.init?.method, again.url, again.init?.body]).toEqual([
      'POST',
      `${SERVER}/api/attempts/${PHASE}/2/penalty`,
      JSON.stringify({ gate: 2, value: null }),
    ])
    expect(again.init?.headers?.['Idempotency-Key']).not.toBe(m.server.calls[0].init?.headers?.['Idempotency-Key'])
    expect(m.view().writes.map((w) => w.id)).not.toContain(pending.id)
  })

  it('a clear for a run that is still open is sent again on the closure, with the same key', async () => {
    const m = mountHook(CLEAR)
    act(() => m.actions().submitPenalty(BIB2, 2, null))
    await m.server.calls[0].reply(409, {
      error: { code: 'write-not-possible', message: 'still listed', details: { reason: 'run-not-closed' } },
    } as ErrorEnvelope)
    expect(entry(m.view())).toMatchObject({ status: 'waiting-for-close', gate: 2, value: null, clear: true, actions: ['withdraw'] })
    m.playTo(1)
    expect(m.server.sent()).toHaveLength(2)
    expect(m.server.calls[1].init?.body).toBe(JSON.stringify({ gate: 2, value: null }))
    expect(m.server.calls[1].init?.headers?.['Idempotency-Key']).toBe(m.server.calls[0].init?.headers?.['Idempotency-Key'])
  })

  it('a clear refused as upstream-disconnected is listed and not retried by itself', async () => {
    const m = mountHook(CLEAR)
    act(() => m.actions().submitPenalty(BIB2, 2, null))
    await m.server.calls[0].reply(409, {
      error: { code: 'write-not-possible', message: 'no upstream', details: { reason: 'upstream-disconnected' } },
    } as ErrorEnvelope)
    expect(entry(m.view())).toMatchObject({ status: 'refused', clear: true })
    m.playTo(4)
    m.advance(HOUR)
    expect(m.server.sent()).toHaveLength(1)
  })

  it('with offerClearPenalty false nothing is sent', () => {
    const m = mountHook(CLEAR, { ...DEFAULT_TABLET_POLICY, offerClearPenalty: false })
    act(() => m.actions().submitPenalty(BIB2, 2, null))
    expect(m.server.calls).toEqual([])
    act(() => m.actions().submitPenalty(BIB2, 2, 0)) // a correction is unaffected
    expect(m.server.calls).toHaveLength(1)
  })

  it('is refused on a row that may not be written', () => {
    const m = mountHook(CLEAR)
    act(() => m.actions().submitPenalty(BIB3, 3, null))
    expect(m.server.calls).toEqual([])
  })

  describe('the check on the gate when the judge clears a penalty', () => {
    it('on-accept: the gate’s check is removed when the server accepts the clear, never before', async () => {
      const m = mountHook(CLEAR)
      expect(checkAt2(m.view())).toBe('verified')
      act(() => m.actions().submitPenalty(BIB2, 2, null))
      expect(m.server.sent()).toEqual([['POST', `/api/attempts/${PHASE}/2/penalty`]])
      await m.server.calls[0].reply(202, acceptedBody(m.fixture))
      expect(m.server.sent()).toEqual([
        ['POST', `/api/attempts/${PHASE}/2/penalty`],
        ['DELETE', CHECK_URL],
      ])
      expect(checkAt2(m.view())).toBe('verified') // shown on the server's answer
      await m.server.calls[1].reply(204, null)
      expect(checkAt2(m.view())).toBe('plain')
    })

    it('sets no check on the empty gate', async () => {
      const m = mountHook(CLEAR)
      await clearAccepted(m)
      expect(m.server.sent().filter(([method]) => method === 'PUT')).toEqual([])
    })

    it('removes none for a clear the server refused', async () => {
      const m = mountHook(CLEAR)
      act(() => m.actions().submitPenalty(BIB2, 2, null))
      await m.server.calls[0].reply(409, {
        error: { code: 'write-not-possible', message: 'no upstream', details: { reason: 'upstream-disconnected' } },
      } as ErrorEnvelope)
      expect(m.server.sent()).toEqual([['POST', `/api/attempts/${PHASE}/2/penalty`]])
    })

    it('on-confirmed: removed when the clear is confirmed', async () => {
      const m = mountHook(CLEAR, { ...DEFAULT_TABLET_POLICY, checkOnOwnWrite: 'on-confirmed' })
      await clearAccepted(m)
      m.playTo(2)
      expect(m.server.sent()).toEqual([['POST', `/api/attempts/${PHASE}/2/penalty`]])
      m.playTo(4)
      expect(m.server.sent()).toEqual([
        ['POST', `/api/attempts/${PHASE}/2/penalty`],
        ['DELETE', CHECK_URL],
      ])
    })

    it('never: the check is left', async () => {
      const m = mountHook(CLEAR, { ...DEFAULT_TABLET_POLICY, checkOnOwnWrite: 'never' })
      await clearAccepted(m)
      m.playTo(4)
      expect(m.server.sent()).toEqual([['POST', `/api/attempts/${PHASE}/2/penalty`]])
    })
  })
})

describe('who may be written', () => {
  it('goes into each row with its reason; a correction of a row that may not be written is not sent', () => {
    const m = mountHook('slalom-k1m-write-pending-confirmed')
    expect(rowOf(m.view(), BIB1).writable).toEqual({ writable: true })
    expect(rowOf(m.view(), BIB3).writable).toEqual({ writable: false, reason: 'not-finished' })
    act(() => m.actions().submitPenalty(BIB3, 1, 2))
    act(() => m.actions().submitPenalty('K1M_BR1_6:999', 1, 2)) // no such Attempt: no throw, nothing sent
    expect(m.server.calls).toEqual([])
  })
})

describe('across a reload', () => {
  it('reads this tablet’s kept writes again each time the transport reports live, and lists them', async () => {
    localStorage.setItem(TRACKED_WRITES_KEY, JSON.stringify(['w-0001']))
    const m = mountHook('slalom-k1m-write-stays-pending')
    m.goLive()
    expect(m.server.sent()).toEqual([['GET', '/api/writes/w-0001']])
    await m.server.calls[0].reply(200, acceptedBody(m.fixture))
    expect(entry(m.view())).toMatchObject({ status: 'pending', bib: '1', gate: 4 })
    m.goLive()
    expect(m.server.sent()).toEqual([
      ['GET', '/api/writes/w-0001'],
      ['GET', '/api/writes/w-0001'],
    ])
  })
})

describe('the list in the shell', () => {
  const settings: Settings = {
    serverUrl: 'ws://localhost:27123/ws',
    serverHistory: [],
    theme: 'auto',
    sortBy: 'startOrder',
  }

  function mountShell(name: string) {
    const s = setup(name)
    render(
      <TabletProvider
        source={s.source}
        api={s.server.api}
        clock={s.clock}
        storage={localStorage}
        settings={settings}
        onSettingsChange={() => {}}
        onTestConnection={() => {}}
      />
    )
    return s
  }

  const openList = () => fireEvent.click(screen.getByRole('button', { name: /corrections/i }))
  const list = () => screen.getByRole('dialog', { name: 'Corrections' })

  it('opens from the footer indicator; a pending entry’s age, from its receipt, grows on the Clock alone and it never leaves by itself', async () => {
    localStorage.setItem(TRACKED_WRITES_KEY, JSON.stringify(['w-0001']))
    const s = mountShell('slalom-k1m-write-stays-pending')
    s.playTo(2)
    s.goLive()
    await s.server.calls[0].reply(200, acceptedBody(s.fixture))
    expect(screen.getByTitle('1 pending write')).toHaveTextContent('1')
    openList()
    expect(within(list()).getByText('pending 0 s')).toBeInTheDocument()
    s.advance(13 * TICK_PERIOD_MS)
    expect(within(list()).getByText('pending 13 s')).toBeInTheDocument()
    s.advance(HOUR + TICK_PERIOD_MS)
    expect(within(list()).getByText('pending 3614 s')).toBeInTheDocument()
    expect(within(list()).getByRole('button', { name: 'Send again' })).toBeInTheDocument()
    fireEvent.click(within(list()).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(/^pending/)).toBeNull()
  })

  it('shows a mismatched entry with what Canoe123 holds, kept over time until dismissed', async () => {
    localStorage.setItem(TRACKED_WRITES_KEY, JSON.stringify(['w-0001']))
    const s = mountShell('slalom-k1m-write-mismatched')
    s.goLive()
    await s.server.calls[0].reply(200, acceptedBody(s.fixture))
    s.playTo(4)
    openList()
    expect(within(list()).getByText('Canoe123 holds 50')).toBeInTheDocument()
    s.advance(HOUR + TICK_PERIOD_MS)
    expect(within(list()).getByText('Canoe123 holds 50')).toBeInTheDocument()
    fireEvent.click(within(list()).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('Canoe123 holds 50')).toBeNull()
  })

  it('lists a clear as "Bib 2 · gate 2 · delete" with its age, Send again and Dismiss', async () => {
    localStorage.setItem(TRACKED_WRITES_KEY, JSON.stringify(['w-0001']))
    const s = mountShell('slalom-k1m-clear-pending-confirmed')
    s.playTo(2)
    s.goLive()
    await s.server.calls[0].reply(200, acceptedBody(s.fixture))
    openList()
    expect(within(list()).getByText('Bib 2 · gate 2 · delete')).toBeInTheDocument()
    expect(within(list()).getByText('pending 0 s')).toBeInTheDocument()
    expect(within(list()).getByRole('button', { name: 'Send again' })).toBeInTheDocument()
    expect(within(list()).getByRole('button', { name: 'Dismiss' })).toBeInTheDocument()
    expect(within(list()).queryByText(/· null|· 0$/)).toBeNull()
    const cell = screen.getByRole('gridcell', { name: /^Gate 2, Bib 2,/ })
    expect(cell.textContent).toBe('')
    expect(cell.getAttribute('aria-label')).toMatch(/correction pending/)
  })

  it('shows the removed-bib text', async () => {
    localStorage.setItem(TRACKED_WRITES_KEY, JSON.stringify(['w-0001']))
    const s = mountShell('slalom-k1m-bib-removed-returns')
    s.goLive()
    await s.server.calls[0].reply(200, acceptedBody(s.fixture))
    s.playTo(6)
    openList()
    expect(within(list()).getByText('competitor removed in Canoe123')).toBeInTheDocument()
  })
})
