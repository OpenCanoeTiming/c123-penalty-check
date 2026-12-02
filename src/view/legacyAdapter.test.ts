import { describe, it, expect, vi } from 'vitest'
import {
  bibOfRowKey,
  toFlagView,
  toGridCourse,
  toGridRows,
  toNoGridReason,
  toRaceOptions,
  toVerificationView,
  toWriteViews,
} from './legacyAdapter'
import type { C123ResultRow } from '../types/c123server'
import type { FlagEntry } from '../types/checks'
import type { ProcessedRace } from '../hooks/useSchedule'
import { sampleGateConfig, sampleGatesStrings, sampleResultsRow, sampleResultsRowDNS } from '../test/fixtures/sample-data'

function buildRow(overrides: Partial<C123ResultRow> = {}): C123ResultRow {
  return {
    givenName: '',
    familyName: '',
    startTime: '',
    ...sampleResultsRow,
    ...overrides,
  }
}

function buildRace(overrides: Partial<ProcessedRace> = {}): ProcessedRace {
  return {
    raceId: 'race-001',
    order: 1,
    mainTitle: 'K1m',
    subTitle: 'střední trať',
    shortTitle: 'K1m - 1. jízda',
    displayTitle: 'K1m - 1. jízda',
    date: null,
    courseNr: null,
    raceStatus: 5,
    startTime: '10:00:00',
    isActive: true,
    isRunning: false,
    isFinished: true,
    ...overrides,
  }
}

const flag: FlagEntry = {
  id: 'f1',
  bib: '42',
  gate: 4,
  createdAt: '2026-05-01T10:00:00Z',
  comment: 'Touch on video?',
  suggestedValue: 0,
  resolved: false,
}

describe('toGridCourse', () => {
  it('numbers the gates from 1 and marks the upstream ones', () => {
    const course = toGridCourse({ nrSplits: 0, nrGates: 4, gateConfig: 'NNRN', gateCaptions: '1,2,3,4' })
    expect(course.gates).toEqual([
      { number: 1, upstream: false },
      { number: 2, upstream: false },
      { number: 3, upstream: true },
      { number: 4, upstream: false },
    ])
  })

  it('has no gates without a race config', () => {
    expect(toGridCourse(null).gates).toEqual([])
  })

  it('reads a full course config', () => {
    const course = toGridCourse({ nrSplits: 0, nrGates: 24, gateConfig: sampleGateConfig.normal24, gateCaptions: '' })
    expect(course.gates.filter((g) => g.upstream).map((g) => g.number)).toEqual([3, 6, 8, 12, 15, 17, 20, 23])
  })
})

describe('toGridRows', () => {
  it('parses the gate string into per-gate values, empty gates as null', () => {
    const [row] = toGridRows([buildRow({ gates: sampleGatesStrings.results.fixedWidthWithEmpty })], 'rank', 24)
    expect(row.gates.slice(0, 9)).toEqual([0, 0, 0, null, 0, 0, 2, 0, 50])
  })

  it('shows the time in seconds and the penalty sum', () => {
    const [row] = toGridRows([buildRow()], 'rank', 24)
    expect(row.resultText).toBe('95.21s')
    expect(row.penaltyText).toBe('+4')
    expect(row.disabled).toBe(false)
  })

  it('shows no penalty sum for a clean run', () => {
    const [row] = toGridRows([buildRow({ gates: sampleGatesStrings.results.allClear })], 'rank', 24)
    expect(row.penaltyText).toBe('')
  })

  it('shows the status mark, no penalty sum, and disables a row with a status', () => {
    const [row] = toGridRows([buildRow(sampleResultsRowDNS)], 'rank', 24)
    expect(row.resultText).toBe('DNS')
    expect(row.penaltyText).toBe('')
    expect(row.disabled).toBe(true)
  })

  it('keys a row by its bib and resolves the key back to the bib', () => {
    const [row] = toGridRows([buildRow()], 'rank', 24)
    expect(row.key).toBe('42')
    expect(row.bib).toBe('42')
    expect(bibOfRowKey(row.key)).toBe('42')
    expect(row).toMatchObject({ name: 'Result Competitor', startOrder: 5, rank: 1 })
  })

  it.each([
    ['rank', ['2', '1', '3']],
    ['startOrder', ['3', '2', '1']],
    ['bib', ['1', '2', '3']],
  ] as const)('orders the rows by %s', (sortBy, expected) => {
    const rows = [
      buildRow({ bib: '2', rank: 1, startOrder: 2 }),
      buildRow({ bib: '1', rank: 2, startOrder: 3 }),
      buildRow({ bib: '3', rank: 3, startOrder: 1 }),
    ]
    expect(toGridRows(rows, sortBy, 24).map((r) => r.bib)).toEqual(expected)
  })

  it('gives every gate of the course a plain state with no flag and no write when verification is off', () => {
    const [row] = toGridRows([buildRow({ gates: '0 2' })], 'rank', 3)
    expect(row.gateStates).toEqual([
      { check: 'plain', openFlag: null, write: null },
      { check: 'plain', openFlag: null, write: null },
      { check: 'plain', openFlag: null, write: null },
    ])
  })

  it('asks for the check state with the live value at gate - 1', () => {
    const checkState = vi.fn(() => 'verified' as const)
    const [row] = toGridRows([buildRow({ gates: '0 2 50' })], 'rank', 3, { checkState })
    expect(checkState).toHaveBeenCalledWith('42', 1, 0)
    expect(checkState).toHaveBeenCalledWith('42', 2, 2)
    expect(checkState).toHaveBeenCalledWith('42', 3, 50)
    expect(row.gateStates.map((s) => s.check)).toEqual(['verified', 'verified', 'verified'])
  })

  it("carries a gate's open flag as a flag view", () => {
    const openFlag = vi.fn((_bib: string, gate: number) => (gate === 4 ? flag : null))
    const [row] = toGridRows([buildRow()], 'rank', 6, { openFlag })
    expect(row.gateStates[3].openFlag).toEqual({
      id: 'f1',
      comment: 'Touch on video?',
      suggestedValue: 0,
      resolved: false,
    })
    expect(row.gateStates[2].openFlag).toBeNull()
  })
})

describe('toFlagView', () => {
  it('keeps what the menu and the dialog show', () => {
    expect(toFlagView({ ...flag, resolved: true, suggestedValue: undefined })).toEqual({
      id: 'f1',
      comment: 'Touch on video?',
      suggestedValue: undefined,
      resolved: true,
    })
  })
})

describe('toRaceOptions', () => {
  it('turns a race into an option with its label and running flag', () => {
    const [option] = toRaceOptions([buildRace({ isRunning: true })])
    expect(option).toEqual({ id: 'race-001', label: 'K1m - 1. jízda', running: true, progress: null })
  })

  it('looks up the check progress per race', () => {
    const getRaceCheckState = vi.fn((raceId: string) =>
      raceId === 'race-001' ? { checked: 8, total: 8, openFlags: 0 } : { checked: 2, total: 5, openFlags: 1 }
    )
    const options = toRaceOptions(
      [buildRace({ raceId: 'race-001' }), buildRace({ raceId: 'race-002' })],
      getRaceCheckState
    )
    expect(options.map((o) => o.progress)).toEqual([
      { checked: 8, total: 8, openFlags: 0 },
      { checked: 2, total: 5, openFlags: 1 },
    ])
  })

  it('reports a race the lookup has no results for as not loaded', () => {
    const [option] = toRaceOptions([buildRace()], () => null)
    expect(option.progress).toBe('not-loaded')
  })
})

describe('toNoGridReason', () => {
  const ready = { connection: 'connected', raceCount: 1, raceSelected: true, rowCount: 1, courseKnown: true } as const

  it('gives no reason when everything for the grid is there', () => {
    expect(toNoGridReason(ready)).toBeNull()
  })

  it('names the first thing missing, in the order the tablet checked them', () => {
    expect(toNoGridReason({ ...ready, connection: 'connecting', raceCount: 0 })).toBe('connecting')
    expect(toNoGridReason({ ...ready, connection: 'disconnected' })).toBe('disconnected')
    expect(toNoGridReason({ ...ready, connection: 'error' })).toBe('disconnected')
    expect(toNoGridReason({ ...ready, raceCount: 0, raceSelected: false })).toBe('no-races')
    expect(toNoGridReason({ ...ready, raceSelected: false, rowCount: 0 })).toBe('select-race')
    expect(toNoGridReason({ ...ready, rowCount: 0, courseKnown: false })).toBe('no-competitors')
    expect(toNoGridReason({ ...ready, courseKnown: false })).toBe('loading-course')
  })
})

describe('toVerificationView', () => {
  it('is available whenever the checks are', () => {
    expect(toVerificationView(true, true, null)).toEqual({ state: 'available' })
  })

  it('is pending while the checks still load', () => {
    expect(toVerificationView(false, true, null)).toEqual({ state: 'pending' })
  })

  it("carries the server's reason, or the default one", () => {
    expect(toVerificationView(false, false, { message: 'Load an XML file into the server first.' })).toEqual({
      state: 'unavailable',
      reason: 'Load an XML file into the server first.',
    })
    expect(toVerificationView(false, false, null)).toEqual({
      state: 'unavailable',
      reason: 'This server does not support penalty verification.',
    })
  })
})

describe('toWriteViews', () => {
  it('lists the operations in flight as pending entries with their bib, nothing to act on', () => {
    const pending = new Map([
      ['a', { id: 'a', type: 'scoring' as const, bib: '1', timestamp: 1 }],
      ['b', { id: 'b', type: 'scoring' as const, bib: '2', timestamp: 2 }],
    ])
    const entry = { status: 'pending', rowKey: null, gate: null, value: null, text: 'pending', actions: [] }
    expect(toWriteViews(pending)).toEqual([
      { id: 'a', bib: '1', ...entry },
      { id: 'b', bib: '2', ...entry },
    ])
  })
})
