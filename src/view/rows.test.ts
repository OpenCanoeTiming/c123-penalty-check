import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ResultsSortOption } from '../types/ui'
import { loadFixture, startHarness, type Harness } from '../fixture/harness'
import { applyMessage } from '../store/store'
import { toGridRow } from './rows'
import { selectTabletView } from './selectTabletView'
import { DEFAULT_TABLET_POLICY } from './tabletPolicy'
import type { GridRow } from './tabletView'

// Tier 3 through the harness (TEST-ARCHITECTURE §3.3): the grid rows of the TabletView.
// CLIENT-OBLIGATIONS L39, L40, L41, L50, L52, L57, L58, L62, L67, L68, L69, L70, L75, L77, L81, L84, L86,
// L96, L114, L116, L117, L194.

const fixture = (name: string) =>
  loadFixture(JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/synthetic/${name}.json`), 'utf8')))
const harness = (name: string) => startHarness(fixture(name), { offsetMs: 1_234 })
const view = (h: Harness, sortBy?: ResultsSortOption) =>
  selectTabletView(h.state, { judgeChoice: null }, DEFAULT_TABLET_POLICY, sortBy)
const rows = (h: Harness, sortBy?: ResultsSortOption): GridRow[] => {
  const { content } = view(h, sortBy)
  if (content.kind !== 'grid') throw new Error(`no grid: ${content.reason}`)
  return content.rows
}
const row = (h: Harness, bib: string) => {
  const found = rows(h).find((r) => r.bib === bib)
  if (!found) throw new Error(`no row for bib ${bib}`)
  return found
}
const pick = (r: GridRow) => ({
  name: r.name,
  rank: r.rank,
  resultText: r.resultText,
  penaltyText: r.penaltyText,
  gates: r.gates,
  disabled: r.disabled,
})

const MARKS = 'slalom-k1m-marks-unranked'
const CHANGES = 'slalom-k1m-retraction-contradicted-rerun'
const NO_COURSE = 'slalom-k1m-course-not-configured'
const TEAM = 'slalom-k1mt-team-boat'

describe('grid rows: who, result, penalty, rank, gates', () => {
  it('shows a placed finisher with its name, rank, own time, delivered penalty and gate cells', () => {
    expect(pick(row(harness(MARKS), '1'))).toEqual({
      name: 'NOVAK Jan',
      rank: 2,
      resultText: '88.12s',
      penaltyText: '+2',
      gates: [0, 2, 0, 0],
      disabled: false,
    })
  })

  it('leaves the penalty column empty for a clean finished run, as the legacy tablet did', () => {
    expect(row(harness(MARKS), '2').penaltyText).toBe('')
    expect(row(harness(MARKS), '10').penaltyText).toBe('')
  })

  it('renders a null gate as an empty cell, never 0', () => {
    expect(row(harness(MARKS), '9').gates).toEqual([0, 2, null, null])
    expect(row(harness(MARKS), '4').gates).toEqual([null, null, null, null])
  })

  it('shows a no-result as its mark, disabled, and no time or penalty', () => {
    const h = harness(MARKS)
    expect(pick(row(h, '3'))).toEqual({
      name: 'DVORAK Tomas',
      rank: null,
      resultText: 'DSQ',
      penaltyText: '',
      gates: [0, 50, 0, 0],
      disabled: true,
    })
    expect(row(h, '4').resultText).toBe('DNS')
  })

  it('shows RAL as its mark where its placement puts it', () => {
    const r = row(harness(MARKS), '7')
    expect([r.resultText, r.rank, r.disabled]).toEqual(['RAL', 4, true])
  })

  it('shows non-ranked as raced and timed, with no rank', () => {
    const r = row(harness(MARKS), '5')
    expect([r.resultText, r.penaltyText, r.rank, r.disabled]).toEqual(['91.50s', '+4', null, false])
  })

  it('shows a placed untimed row with its rank and no time', () => {
    const r = row(harness(MARKS), '6')
    expect([r.resultText, r.penaltyText, r.rank]).toEqual(['', '', 3])
  })

  it('shows no time for a left-without-finish, and no mark until status carries one', () => {
    const r = row(harness(MARKS), '8')
    expect([r.resultText, r.rank, r.disabled]).toEqual(['', null, false])
  })

  it('shows no running time on course, also when the running time turns into decimals (no finish from it)', () => {
    const h = harness(MARKS)
    expect([row(h, '9').resultText, row(h, '9').penaltyText, row(h, '9').rank]).toEqual(['', '+2', null])
    h.next() // a split hold: elapsedSeconds 40 -> 41.37, status still on-course
    expect([row(h, '9').resultText, row(h, '9').rank, row(h, '9').disabled]).toEqual(['', null, false])
  })

  it('shows the bib alone while the Entry is not held', () => {
    const r = row(harness(MARKS), '10')
    expect([r.bib, r.name, r.resultText, r.gates]).toEqual(['10', '', '', [null, null, null, null]])
  })
})

describe('grid rows: order', () => {
  const bibs = (h: Harness, sortBy?: ResultsSortOption) => rows(h, sortBy).map((r) => r.bib)

  it('by rank: the delivered order, unplaced rows last by start order', () => {
    expect(bibs(harness(MARKS), 'rank')).toEqual(['2', '1', '6', '7', '3', '4', '5', '8', '9', '10'])
  })

  it('by rank sorts by the delivered order, not by rank (L41)', () => {
    const h = harness(MARKS)
    const placed = (rank: number, order: number) => ({
      state: 'known' as const,
      value: { rank, order },
      observedAt: '2027-04-03T10:00:00.000Z',
      source: 'tcp' as const,
      confidence: 'authoritative' as const,
      provisional: false,
    })
    // Bib 2 is delivered first (order 1) with rank 2; bib 1 second (order 2) with rank 1.
    let state = applyMessage(h.state, { seq: 9001, type: 'attempt.updated', attemptId: 'K1M_BR1_7:2', fields: { placement: placed(2, 1) } })
    state = applyMessage(state, { seq: 9002, type: 'attempt.updated', attemptId: 'K1M_BR1_7:1', fields: { placement: placed(1, 2) } })
    const { content } = selectTabletView(state, { judgeChoice: null }, DEFAULT_TABLET_POLICY, 'rank')
    if (content.kind !== 'grid') throw new Error('no grid')
    expect(content.rows.map((r) => r.bib).slice(0, 4)).toEqual(['2', '1', '6', '7'])
  })

  it('by start order, the default', () => {
    expect(bibs(harness(MARKS))).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
    expect(bibs(harness(MARKS), 'startOrder')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
  })

  it('by bib, numerically', () => {
    expect(bibs(harness(MARKS), 'bib')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
  })
})

describe('grid rows: changes the server states', () => {
  it('shows a retraction at once: the result, rank and cells gone', () => {
    const h = harness(CHANGES)
    expect(pick(row(h, '1'))).toMatchObject({ rank: 1, resultText: '80.50s', gates: [0, 0, 0, 0] })
    h.next() // retraction
    expect(pick(row(h, '1'))).toEqual({
      name: 'NOVAK Jan',
      rank: null,
      resultText: '',
      penaltyText: '',
      gates: [null, null, null, null],
      disabled: false,
    })
  })

  it('shows a contradicted finish as running again: no time, no rank', () => {
    const h = harness(CHANGES)
    h.next()
    h.next()
    expect(row(h, '2').rank).toBe(2)
    h.next() // contradicted finish
    expect(pick(row(h, '2'))).toEqual({
      name: 'SVOBODA Petr',
      rank: null,
      resultText: '',
      penaltyText: '+2',
      gates: [0, 2, 0, 0],
      disabled: false,
    })
  })

  it('shows a new run generation as if the run had not happened', () => {
    const h = harness(CHANGES)
    for (let i = 0; i < 5; i++) h.next()
    expect(row(h, '3').resultText).toBe('84.10s')
    h.next() // run 2
    expect(pick(row(h, '3'))).toEqual({
      name: 'DVORAK Tomas',
      rank: null,
      resultText: '',
      penaltyText: '',
      gates: [null, null, null, null],
      disabled: false,
    })
  })

  it('changes the name when the entry is re-pointed', () => {
    const h = harness(CHANGES)
    expect(row(h, '4').name).toBe('KRAL Martin')
    h.runToEnd()
    expect([row(h, '4').bib, row(h, '4').name, row(h, '4').resultText]).toEqual(['4', 'HORAK Pavel', '86.00s'])
  })
})

describe('grid rows: course', () => {
  it('lays out the columns from the Course of the Phase, upstream gates marked', () => {
    const { content } = view(harness(MARKS))
    expect(content.kind === 'grid' && content.course.gates).toEqual([
      { number: 1, upstream: false },
      { number: 2, upstream: false },
      { number: 3, upstream: true },
      { number: 4, upstream: false },
    ])
  })

  it('gives "no course configured" and no grid for a course that is not configured', () => {
    expect(view(harness(NO_COURSE)).content).toEqual({ kind: 'none', reason: 'no-course' })
  })

  it('takes the penalty column from the delivered sum, not from the cells, when there are no cells', () => {
    const h = harness(NO_COURSE)
    const finisher = h.state.attempts['K1M_BR1_7:1']
    const onCourse = h.state.attempts['K1M_BR1_7:2']
    expect(pick(toGridRow(h.state, finisher, { gates: [] }))).toEqual({
      name: 'NOVAK Jan',
      rank: 1,
      resultText: '90.00s',
      penaltyText: '+4',
      gates: [],
      disabled: false,
    })
    expect(toGridRow(h.state, onCourse, { gates: [] }).penaltyText).toBe('+2')
  })

  it('leaves every cell empty when the gates are not known, whatever the penalty sum', () => {
    const h = harness(NO_COURSE)
    const finisher = h.state.attempts['K1M_BR1_7:1']
    const course = { gates: [1, 2, 3].map((number) => ({ number, upstream: false })) }
    const r = toGridRow(h.state, finisher, course)
    expect([r.gates, r.penaltyText]).toEqual([[null, null, null], '+4'])
  })

  it("shows a team boat's member sums as delivered, null as empty, and the delivered penalty sum", () => {
    const h = harness(TEAM)
    expect(pick(row(h, '1'))).toEqual({
      name: 'CZE 1',
      rank: 1,
      resultText: '95.00s',
      penaltyText: '+306',
      gates: [0, 4, 52, 100, 150, 0],
      disabled: false,
    })
    expect(row(h, '2').gates).toEqual([2, 0, null, null, null, null])
  })
})
