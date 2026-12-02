import { describe, expect, it } from 'vitest'
import type { ErrorEnvelope, WriteRequest } from '@opencanoetiming/c123-contract'
import { createApi, type FetchInit, type FetchLike } from '../transport/api'
import { TRACKED_WRITES_KEY, createWriteTracker } from './tracker'

// Tier 3: an injected fetch fake typed by the contract package and an in-memory storage standing in
// for local storage. Bodies written from CONTRACTS §1.4, §2.9 and §7.3 (`GET /api/writes/{writeId}`),
// no recording. CLIENT-OBLIGATIONS L198 (the GET half).

const SERVER = 'http://tablet-host:27123'

type Reply = { status: 200; body: WriteRequest } | { status: 404; body: ErrorEnvelope } | 'no-answer'
type Call = { url: string; init: FetchInit | undefined }

function routed(routes: Record<string, Reply>, calls: Call[]): FetchLike {
  return (url, init) => {
    calls.push({ url, init })
    const reply = routes[url.slice(SERVER.length)]
    if (reply === undefined) throw new Error(`no route for ${url}`)
    if (reply === 'no-answer') return Promise.reject(new TypeError('Failed to fetch'))
    return Promise.resolve({ status: reply.status, json: () => Promise.resolve(structuredClone(reply.body)) })
  }
}

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const items = new Map<string, string>()
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) }
}

const write = (writeId: string, status: WriteRequest['status']): WriteRequest => ({
  writeId,
  target: { phaseId: 'K1M_BR1_6', bib: '1', run: 1, field: 'gate-penalty' },
  requestedValue: { gate: 4, value: 2 },
  submittedAt: '2026-09-15T10:14:20.000Z',
  status,
})

const notFound: Reply = { status: 404, body: { error: { code: 'write-not-found', message: 'no such write' } } }

describe("tracker: this tablet's writes across a reload", () => {
  it('reads a write made before a reload again after the handshake', async () => {
    const storage = memoryStorage()
    const before = createWriteTracker({ api: createApi(SERVER, routed({}, [])), storage, onWrite: () => {} })
    before.remember(write('w-1', 'pending'))

    // the reload: a new tracker over the same storage
    const calls: Call[] = []
    const seen: WriteRequest[] = []
    const after = createWriteTracker({
      api: createApi(SERVER, routed({ '/api/writes/w-1': { status: 200, body: write('w-1', 'confirmed') } }, calls)),
      storage,
      onWrite: (w) => seen.push(w),
    })
    await after.refresh()
    expect(calls.map((c) => [c.init?.method, c.url])).toEqual([['GET', `${SERVER}/api/writes/w-1`]])
    expect(seen).toEqual([write('w-1', 'confirmed')])
  })

  it('reads every unresolved write again after every handshake and keeps it while pending', async () => {
    const calls: Call[] = []
    const tracker = createWriteTracker({
      api: createApi(SERVER, routed({ '/api/writes/w-1': { status: 200, body: write('w-1', 'pending') } }, calls)),
      storage: memoryStorage(),
      onWrite: () => {},
    })
    tracker.remember(write('w-1', 'pending'))
    await tracker.refresh()
    await tracker.refresh()
    expect(calls).toHaveLength(2)
    expect(tracker.ids()).toEqual(['w-1'])
  })

  it('drops a write once it is confirmed, and keeps a mismatched and a superseded one until forgotten (#187)', async () => {
    const calls: Call[] = []
    const routes: Record<string, Reply> = {
      '/api/writes/w-1': { status: 200, body: write('w-1', 'confirmed') },
      '/api/writes/w-2': { status: 200, body: write('w-2', 'mismatched') },
      '/api/writes/w-3': { status: 200, body: write('w-3', 'superseded') },
    }
    const tracker = createWriteTracker({ api: createApi(SERVER, routed(routes, calls)), storage: memoryStorage(), onWrite: () => {} })
    for (const id of ['w-1', 'w-2', 'w-3']) tracker.remember(write(id, 'pending'))
    await tracker.refresh()
    expect(tracker.ids()).toEqual(['w-2', 'w-3'])
    await tracker.refresh()
    expect(calls.map((c) => c.url.slice(SERVER.length))).toEqual([
      '/api/writes/w-1',
      '/api/writes/w-2',
      '/api/writes/w-3',
      '/api/writes/w-2',
      '/api/writes/w-3',
    ])
  })

  it('drops the id on 404 write-not-found and keeps it when there was no answer', async () => {
    const storage = memoryStorage()
    const tracker = createWriteTracker({
      api: createApi(SERVER, routed({ '/api/writes/w-1': notFound, '/api/writes/w-2': 'no-answer' }, [])),
      storage,
      onWrite: () => {},
    })
    tracker.remember(write('w-1', 'pending'))
    tracker.remember(write('w-2', 'pending'))
    await tracker.refresh()
    expect(tracker.ids()).toEqual(['w-2'])
    expect(JSON.parse(storage.getItem(TRACKED_WRITES_KEY) ?? '[]')).toEqual(['w-2'])
  })

  it('does not remember a write that is already resolved', () => {
    const tracker = createWriteTracker({ api: createApi(SERVER, routed({}, [])), storage: memoryStorage(), onWrite: () => {} })
    tracker.remember(write('w-1', 'confirmed'))
    expect(tracker.ids()).toEqual([])
  })

  it('forgets a write the judge dismissed: a new tracker over the same storage does not read it again', async () => {
    const storage = memoryStorage()
    const calls: Call[] = []
    const tracker = createWriteTracker({ api: createApi(SERVER, routed({}, calls)), storage, onWrite: () => {} })
    tracker.remember(write('w-0001', 'pending'))
    tracker.remember(write('w-0002', 'pending'))
    tracker.forget('w-0001')
    expect(tracker.ids()).toEqual(['w-0002'])
    const routes: Record<string, Reply> = { '/api/writes/w-0002': { status: 200, body: write('w-0002', 'pending') } }
    const reloaded = createWriteTracker({ api: createApi(SERVER, routed(routes, calls)), storage, onWrite: () => {} })
    await reloaded.refresh()
    expect(calls.map((c) => c.url)).toEqual([`${SERVER}/api/writes/w-0002`])
  })
})
