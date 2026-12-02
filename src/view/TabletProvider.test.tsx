import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createFakeClock, type FakeClock } from '../clock/fakeClock'
import { loadFixture, type Fixture } from '../fixture/harness'
import { playFixture } from '../fixture/FixtureSource'
import type { Settings } from '../hooks/useSettings'
import { TabletProvider } from './TabletProvider'
import type { StoreSource } from './useTabletView'

// Tier 3: a fixture played by FixtureSource on a fake Clock, through the store and the view-model, into
// the DOM of the real TabletShell (TEST-ARCHITECTURE §3.3). CLIENT-OBLIGATIONS L73, L144, L225; #194 choice 1.

HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()

const FIXTURE = resolve(process.cwd(), 'tests/fixtures/synthetic/slalom-two-classes-two-days.json')
const REMEMBERED = 'c123-penalty-check-selected-race'
const settings: Settings = {
  serverUrl: 'ws://localhost:27123/ws',
  serverHistory: [],
  clientId: 'test-client',
  theme: 'auto',
  sortBy: 'startOrder',
}

let fixture: Fixture
let clock: FakeClock
let source: StoreSource

beforeEach(() => {
  localStorage.clear()
  fixture = loadFixture(JSON.parse(readFileSync(FIXTURE, 'utf8')))
  clock = createFakeClock(Date.parse(fixture.steps[0].observedAt) + 1_234)
  source = (onState) => playFixture(fixture, clock, onState)
})
afterEach(() => localStorage.clear())

const mount = () =>
  render(<TabletProvider source={source} settings={settings} onSettingsChange={() => {}} onTestConnection={() => {}} />)
const select = () => screen.getByRole('combobox', { name: 'Select race' }) as HTMLSelectElement
const options = () => within(select()).getAllByRole('option').map((o) => o.textContent)
const bibs = () => screen.queryAllByRole('rowheader').map((cell) => cell.textContent)
const advance = (ms: number) => act(() => clock.advance(ms))

describe('TabletProvider', () => {
  it('renders the race list with its labels, the running marker and the check progress, no classification, an unknown format verbatim', () => {
    mount()
    expect(options()).toEqual([
      'Select race...',
      'K1 Men - 1st run (3.4.) 0/12',
      'C1 Women Qualification (4.4.)',
      '● K1 Men - 2nd run (4.4.) 0/4',
      'C1 Women - ZZ9 (3.4.) 0/4',
    ])
  })

  it('opens on the Phase of the first on-course Attempt and shows its rows by bib', () => {
    mount()
    expect(select().value).toBe('K1M_BR2_4')
    expect(bibs()).toEqual(['12', '3', '7'])
  })

  it('follows the default as the fixture plays while the judge has chosen nothing', () => {
    mount()
    advance(20_000 + 21_000) // the finisher leaves the on-course set
    expect(select().value).toBe('C1W_ZZ9_2')
    expect(bibs()).toEqual(['31'])
    advance(1_000) // a standing of the second run changes
    expect(select().value).toBe('K1M_BR2_4')
  })

  it("keeps the judge's choice over the default, and remembers it", () => {
    mount()
    fireEvent.change(select(), { target: { value: 'C1W_BR1_3' } })
    expect(select().value).toBe('C1W_BR1_3')
    expect(bibs()).toEqual(['21', '22'])
    advance(60_000)
    expect(select().value).toBe('C1W_BR1_3')
    expect(localStorage.getItem(REMEMBERED)).toBe('C1W_BR1_3')
  })

  it("opens on the judge's remembered choice while that Phase exists", () => {
    localStorage.setItem(REMEMBERED, 'C1W_BR2_1')
    mount()
    expect(select().value).toBe('C1W_BR2_1')
  })

  it('opens on the default when the remembered choice names no listed Phase', () => {
    localStorage.setItem(REMEMBERED, 'K1M_SLER_9')
    mount()
    expect(select().value).toBe('K1M_BR2_4')
  })
})
