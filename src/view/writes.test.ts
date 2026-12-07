import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadFixture, startHarness } from '../fixture/harness'
import type { Correction } from '../write/corrections'
import { cellWriteState, writeEntries } from './writes'

// Tier 3 over the harness: the list entries and the cell marks by lookup from the WriteRequest
// (CONTRACTS §2.9, §4, §7.3; #194 choice 4). CLIENT-OBLIGATIONS L199-L205, L222.

const run = (name: string, steps?: number) => {
  const h = startHarness(
    loadFixture(JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/synthetic/${name}.json`), 'utf8'))),
    { offsetMs: 500 }
  )
  if (steps === undefined) h.runToEnd()
  else for (let i = 0; i < steps; i++) h.next()
  return h
}

const BIB1 = 'K1M_BR1_6:1'

describe('writeEntries', () => {
  it('lists only this tablet’s own writes; a pending one with its age in whole seconds from its receipt, not from submittedAt', () => {
    const h = run('slalom-k1m-write-stays-pending')
    const receivedAt = Date.parse('2026-01-01T00:00:00.000Z') // far from submittedAt 2026-09-15T10:14:30Z
    const now = receivedAt + 14_900
    expect(writeEntries(h.state, [], [], now, { 'w-0001': receivedAt })).toEqual([])
    expect(writeEntries(h.state, ['w-0001'], [], now, { 'w-0001': receivedAt })).toEqual([
      {
        id: 'write:w-0001',
        status: 'pending',
        rowKey: BIB1,
        bib: '1',
        gate: 4,
        value: 2,
        text: 'pending 14 s',
        actions: ['send-again', 'dismiss'],
      },
    ])
  })

  it('a pending write not received yet is 0 s old', () => {
    const h = run('slalom-k1m-write-stays-pending')
    expect(writeEntries(h.state, ['w-0001'], [], Date.parse('2026-12-31T00:00:00Z'), {})[0].text).toBe('pending 0 s')
  })

  it.each([
    ['slalom-k1m-write-mismatched', 'mismatched', 'Canoe123 holds 50'],
    ['slalom-k1m-write-retraction', 'mismatched', 'the result is gone in Canoe123'],
    ['slalom-k1m-write-rerun', 'superseded', 'the run was started again; the correction was not applied'],
  ])('%s: %s, "%s", dismiss only', (name, status, text) => {
    const h = run(name)
    expect(writeEntries(h.state, ['w-0001'], [], h.clock.now())).toEqual([
      expect.objectContaining({ status, text, actions: ['dismiss'] }),
    ])
  })

  it('marks the entry of a clear, which an entry with a value or none is not (CONTRACTS §7.3)', () => {
    const clear = run('slalom-k1m-clear-pending-confirmed', 3) // pending, gate 2 of bib 2
    const [entry] = writeEntries(clear.state, ['w-0001'], [], clear.clock.now())
    expect(entry).toMatchObject({ status: 'pending', bib: '2', gate: 2, value: null, clear: true })
    const value = run('slalom-k1m-write-stays-pending')
    expect(writeEntries(value.state, ['w-0001'], [], value.clock.now())[0].clear).toBeFalsy()
    const held: Correction[] = [{ attemptId: BIB1, gate: 5, value: null, state: 'waiting-for-close' }]
    expect(writeEntries(value.state, [], held, value.clock.now())[0]).toMatchObject({ gate: 5, value: null, clear: true })
  })

  it('a clear that resolved mismatched reads what Canoe123 holds, or that it holds no penalty', () => {
    const h = run('slalom-k1m-clear-pending-confirmed', 3)
    const write = h.state.writes['w-0001']
    const mismatched = (confirmedValue: unknown) => ({
      ...h.state,
      writes: { 'w-0001': { ...write, status: 'mismatched', confirmedValue } as typeof write },
    })
    expect(writeEntries(mismatched({ gate: 2, value: 2 }), ['w-0001'], [], 0)[0].text).toBe('Canoe123 holds 2')
    // a correction to 2 that Canoe123 answers with an empty gate
    const toTwo = {
      ...h.state,
      writes: { 'w-0001': { ...write, requestedValue: { gate: 2, value: 2 }, status: 'mismatched', confirmedValue: { gate: 2, value: null } } as typeof write },
    }
    expect(writeEntries(toTwo, ['w-0001'], [], 0)[0].text).toBe('Canoe123 holds no penalty')
  })

  it('does not list a confirmed write', () => {
    const h = run('slalom-k1m-write-confirmed-later-change')
    expect(writeEntries(h.state, ['w-0001'], [], h.clock.now())).toEqual([])
  })

  it('names a removed competitor once attempt.deleted has arrived, the result before', () => {
    const before = run('slalom-k1m-bib-removed-returns', 5)
    expect(writeEntries(before.state, ['w-0001'], [], before.clock.now())[0].text).toBe('the result is gone in Canoe123')
    const after = run('slalom-k1m-bib-removed-returns', 6)
    expect(writeEntries(after.state, ['w-0001'], [], after.clock.now())[0]).toMatchObject({
      text: 'competitor removed in Canoe123',
      rowKey: null,
    })
  })

  it('lists corrections waiting for the run to close and refusals, not one being sent', () => {
    const h = run('slalom-k1m-write-stays-pending', 0)
    const corrections: Correction[] = [
      { attemptId: BIB1, gate: 1, value: 2, state: 'sending' },
      { attemptId: BIB1, gate: 2, value: 50, state: 'waiting-for-close' },
      { attemptId: BIB1, gate: 3, value: 0, state: 'failed', reason: 'team-boat' },
    ]
    expect(writeEntries(h.state, [], corrections, h.clock.now())).toEqual([
      expect.objectContaining({ status: 'waiting-for-close', gate: 2, value: 50, text: 'waiting for the run to close', actions: ['withdraw'] }),
      expect.objectContaining({ status: 'refused', gate: 3, value: 0, actions: ['dismiss'] }),
    ])
  })
})

describe('cellWriteState', () => {
  it('marks the cell of any pending write, its own run only, and of a waiting correction', () => {
    const h = run('slalom-k1m-write-stays-pending')
    const attempt = h.state.attempts[BIB1]
    expect(cellWriteState(h.state, attempt, 4, [])).toBe('pending')
    expect(cellWriteState(h.state, attempt, 3, [])).toBeNull()
    expect(cellWriteState(h.state, attempt, 3, [{ attemptId: BIB1, gate: 3, value: 2, state: 'waiting-for-close' }])).toBe(
      'waiting-for-close'
    )
    const rerun = run('slalom-k1m-write-rerun', 3) // run 2 presented, the write of run 1 still pending
    expect(cellWriteState(rerun.state, rerun.state.attempts[BIB1], 4, [])).toBeNull()
  })
})
