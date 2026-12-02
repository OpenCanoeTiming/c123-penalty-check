import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createFakeClock, type FakeClock } from '../clock/fakeClock'
import { loadFixture } from '../fixture/harness'
import { playFixture } from '../fixture/FixtureSource'
import type { Settings } from '../hooks/useSettings'
import type { ResultsSortOption } from '../types/ui'
import { TabletProvider } from './TabletProvider'

// Tier 3: a fixture played by FixtureSource on a fake Clock, through the store and the view-model, into
// the DOM of the grid (TEST-ARCHITECTURE §3.3). CLIENT-OBLIGATIONS L52, L68, L75, L77, L114, L116, L117.

HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()

let clock: FakeClock

function mount(name: string, sortBy: ResultsSortOption = 'startOrder') {
  localStorage.clear()
  const fixture = loadFixture(
    JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/synthetic/${name}.json`), 'utf8'))
  )
  clock = createFakeClock(Date.parse(fixture.steps[0].observedAt) + 1_234)
  const settings: Settings = {
    serverUrl: 'ws://localhost:27123/ws',
    serverHistory: [],
    clientId: 'test-client',
    theme: 'auto',
    sortBy,
  }
  render(
    <TabletProvider
      source={(onState) => playFixture(fixture, clock, onState)}
      settings={settings}
      onSettingsChange={() => {}}
      onTestConnection={() => {}}
    />
  )
}
afterEach(() => localStorage.clear())

const advance = (ms: number) => act(() => clock.advance(ms))
/** bib, name, result, penalty as the row header shows them. */
const header = (bib: string) => {
  const tr = screen.getByRole('rowheader', { name: `Bib ${bib}` }).closest('tr')
  if (!tr) throw new Error(`no row for bib ${bib}`)
  return Array.from(tr.querySelectorAll('td'), (td) => td.textContent)
}
const cells = (bib: string, count: number) =>
  Array.from({ length: count }, (_, i) => screen.getByRole('gridcell', { name: new RegExp(`^Gate ${i + 1}, Bib ${bib},`) }).textContent)
const bibs = () => screen.queryAllByRole('rowheader').map((cell) => cell.textContent)

describe('grid rows in the DOM', () => {
  it('shows name, own time and delivered penalty, and a null gate as an empty cell, never 0', () => {
    mount('slalom-k1m-marks-unranked')
    expect(header('1')).toEqual(['1', 'NOVAK Jan', '88.12s', '+2'])
    expect(cells('9', 4)).toEqual(['0', '2', '', ''])
    expect(cells('4', 4)).toEqual(['', '', '', ''])
  })

  it('shows a mark, never a time, for a no-result row', () => {
    mount('slalom-k1m-marks-unranked')
    expect(header('3')).toEqual(['3', 'DVORAK Tomas', 'DSQ', ''])
    expect(header('7')).toEqual(['7', 'FIALA Ondrej', 'RAL', ''])
  })

  it('shows no running time and the bib alone while the Entry is not held', () => {
    mount('slalom-k1m-marks-unranked')
    advance(1_000) // the running time turns into decimals
    expect(header('9')).toEqual(['9', 'RUZICKA Filip', '', '+2'])
    expect(header('10')).toEqual(['10', '', '', ''])
  })

  it('orders by the delivered placement when sorted by rank, unplaced rows last by start order', () => {
    mount('slalom-k1m-marks-unranked', 'rank')
    expect(bibs()).toEqual(['2', '1', '6', '7', '3', '4', '5', '8', '9', '10'])
  })

  it('shows a retraction, a contradicted finish, a new run and a re-pointed entry as the server states them', () => {
    mount('slalom-k1m-retraction-contradicted-rerun')
    expect(header('1')).toEqual(['1', 'NOVAK Jan', '80.50s', '0'])
    advance(15_000) // retraction
    expect(header('1')).toEqual(['1', 'NOVAK Jan', '', ''])
    expect(cells('1', 4)).toEqual(['', '', '', ''])
    expect(header('2')).toEqual(['2', 'SVOBODA Petr', '82.30s', '+2'])
    advance(10_000) // contradicted finish
    expect(header('2')).toEqual(['2', 'SVOBODA Petr', '', '+2'])
    expect(header('3')).toEqual(['3', 'DVORAK Tomas', '84.10s', '+50'])
    advance(10_000) // run 2
    expect(header('3')).toEqual(['3', 'DVORAK Tomas', '', ''])
    expect(cells('3', 4)).toEqual(['', '', '', ''])
    expect(header('4')).toEqual(['4', 'KRAL Martin', '86.00s', '+4'])
    advance(10_000) // entry re-pointed
    expect(header('4')).toEqual(['4', 'HORAK Pavel', '86.00s', '+4'])
  })

  it('shows no grid for a course that is not configured', () => {
    mount('slalom-k1m-course-not-configured')
    expect(screen.queryAllByRole('rowheader')).toEqual([])
    expect(screen.queryAllByRole('gridcell')).toEqual([])
  })
})
