import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ClockProvider } from '../../clock/clockContext'
import { createFakeClock, type FakeClock } from '../../clock/fakeClock'
import { loadFixture } from '../../fixture/harness'
import { playFixture } from '../../fixture/FixtureSource'
import type { Settings } from '../../hooks/useSettings'
import { createApi, type FetchLike } from '../../transport/api'
import { TabletProvider } from '../../view/TabletProvider'
import type { GridCourse, GridRow } from '../../view/tabletView'
import { ResultsGrid } from './ResultsGrid'

// Tier 3 on the DOM of the grid: the write states as the judge meets them (CLIENT-OBLIGATIONS
// L181, L187, L190, L199; who can be corrected, and that a penalty is cleared), and the delivered value and
// the Course's gate numbers.

HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()
// Time is the injected fake Clock, never a global fake-timer patch (CLIENT-OBLIGATIONS L123).
let gridClock: FakeClock
beforeEach(() => {
  gridClock = createFakeClock(Date.parse('2027-04-04T10:30:00.000Z'))
})
afterEach(() => {
  localStorage.clear()
})

const course: GridCourse = { gates: [11, 12, 13, 14].map((number) => ({ number, upstream: false })) }

function row(overrides: Partial<GridRow> = {}): GridRow {
  return {
    key: 'r1',
    bib: '7',
    name: 'Test Racer',
    startOrder: 1,
    rank: 1,
    resultText: '90.00s',
    penaltyText: '0',
    gates: [0, 0, 0, 0],
    disabled: false,
    gateStates: course.gates.map(() => ({ check: 'plain' as const, openFlag: null, write: null })),
    ...overrides,
  }
}

function renderGrid(rows: GridRow[], offerClearPenalty?: boolean) {
  const onPenaltySubmit = vi.fn()
  render(
    <ClockProvider clock={gridClock}>
      <ResultsGrid
        rows={rows}
        course={course}
        activeGateGroup={null}
        allGateGroups={[]}
        onPenaltySubmit={onPenaltySubmit}
        {...(offerClearPenalty === undefined ? {} : { offerClearPenalty })}
      />
    </ClockProvider>
  )
  return onPenaltySubmit
}

const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key })
const focusFirstCell = () => fireEvent.click(screen.getAllByRole('gridcell')[0])
// A single tap selects once the multi-tap window has passed on the injected Clock.
const select = (cell: HTMLElement, clock: FakeClock = gridClock) => {
  fireEvent.click(cell)
  act(() => clock.advance(500))
}

describe('the delivered value and the Course gate numbers', () => {
  it('shows every delivered value as it is, a team boat sum included, and only null as empty', () => {
    renderGrid([row({ gates: [4, 52, 100, null] })])
    const text = screen.getAllByRole('gridcell').map((c) => c.textContent)
    expect(text).toEqual(['4', '52', '100', ''])
    expect(screen.getByRole('gridcell', { name: 'Gate 12, Bib 7, 52 seconds' })).toBeInTheDocument()
  })

  it('labels columns and cells by the Course gate number and submits that number', () => {
    const onPenaltySubmit = renderGrid([row()])
    expect(screen.getAllByRole('columnheader', { name: /^Gate/ }).map((h) => h.textContent)).toEqual(['11', '12', '13', '14'])
    const cell = screen.getByRole('gridcell', { name: /^Gate 13, Bib 7,/ })
    select(cell)
    press('2')
    expect(onPenaltySubmit).toHaveBeenCalledWith('r1', 13, 2)
  })
})

describe('pending cells', () => {
  it('marks a pending and a waiting cell apart from each other, from a check state and from a settled cell', () => {
    const r = row()
    r.gateStates[0] = { check: 'plain', openFlag: null, write: 'pending' }
    r.gateStates[1] = { check: 'plain', openFlag: null, write: 'waiting-for-close' }
    r.gateStates[2] = { check: 'verified', openFlag: null, write: null }
    renderGrid([r])
    const [pending, waiting, verified, settled] = screen.getAllByRole('gridcell')

    expect(pending.getAttribute('aria-label')).toMatch(/correction pending/)
    expect(waiting.getAttribute('aria-label')).toMatch(/correction waiting for the run to close/)
    expect(verified.getAttribute('aria-label')).not.toMatch(/correction/)
    expect(settled.getAttribute('aria-label')).not.toMatch(/correction/)
    expect(pending.className).toMatch(/writePending/)
    expect(waiting.className).toMatch(/writeWaiting/)
    expect(pending.className).not.toBe(waiting.className)
    expect(pending.className).not.toMatch(/verified|stale|flagged/)
    expect(verified.className).not.toMatch(/writePending|writeWaiting/)
    expect(settled.className).not.toMatch(/writePending|writeWaiting/)
    expect(pending.textContent).toBe('0') // the digit is the server's value
  })
})

describe('read-only rows', () => {
  it.each([
    ['run-open', 'run still open'],
    ['not-finished', 'not finished'],
    ['team-boat', 'team boat: correct in Canoe123'],
    ['no-course', 'no course'],
  ] as const)('%s: digits send nothing and the reason is announced', (reason, text) => {
    const onPenaltySubmit = renderGrid([row({ writable: { writable: false, reason } })])
    focusFirstCell()
    for (const key of ['0', '2', '5']) press(key)
    expect(onPenaltySubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent(text)
    expect(screen.getAllByRole('gridcell')[0]).toHaveAttribute('aria-readonly', 'true')
  })

  it('sends nothing from a multi-tap and offers no penalty in the menu, which names the reason', () => {
    const onPenaltySubmit = renderGrid([row({ writable: { writable: false, reason: 'team-boat' } })])
    const cell = screen.getAllByRole('gridcell')[1]
    for (let i = 0; i < 3; i++) fireEvent.click(cell)
    act(() => gridClock.advance(500))
    expect(onPenaltySubmit).not.toHaveBeenCalled()

    fireEvent.contextMenu(cell)
    expect(screen.getByText('Touch (2s)').closest('button')).toBeDisabled()
    expect(screen.getByRole('menu')).toHaveTextContent('team boat: correct in Canoe123')
    expect(screen.getByText('Verify gate').closest('button')).toBeEnabled()
  })

  it('looks different for run-open than for a settled row, and a writable row is plain', () => {
    renderGrid([
      row({ key: 'a', bib: '1', writable: { writable: false, reason: 'run-open' } }),
      row({ key: 'b', bib: '2', writable: { writable: true } }),
      row({ key: 'c', bib: '3' }),
    ])
    const rowOf = (bib: string) => screen.getByRole('gridcell', { name: new RegExp(`^Gate 11, Bib ${bib},`) }).closest('tr')!
    expect(rowOf('1').className).toMatch(/runOpen/)
    expect(rowOf('2').className).not.toMatch(/runOpen|readOnly/)
    expect(rowOf('3').className).not.toMatch(/runOpen|readOnly/)
  })

  it.each(['Delete', 'Backspace'])('%s: sends the gate with null, which is not 0', (key) => {
    const onPenaltySubmit = renderGrid([row({ gates: [2, 0, 0, 0], writable: { writable: true } })])
    focusFirstCell()
    press(key)
    expect(onPenaltySubmit).toHaveBeenCalledTimes(1)
    expect(onPenaltySubmit).toHaveBeenCalledWith('r1', 11, null)
    press('2')
    expect(onPenaltySubmit).toHaveBeenLastCalledWith('r1', 11, 2)
  })

  it.each(['Delete', 'Backspace'])('%s on a read-only row sends nothing and the reason is announced', (key) => {
    const onPenaltySubmit = renderGrid([row({ writable: { writable: false, reason: 'run-open' } })])
    focusFirstCell()
    press(key)
    expect(onPenaltySubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('run still open')
  })

  it('Delete on a cell that shows no penalty sends nothing: there is nothing to cancel', () => {
    const onPenaltySubmit = renderGrid([row({ gates: [null, 0, 0, 0], writable: { writable: true } })])
    focusFirstCell()
    press('Delete')
    press('Backspace')
    expect(onPenaltySubmit).not.toHaveBeenCalled()
  })

  it('Delete on a cell that shows 0 clears it: a judged 0 is a penalty to cancel', () => {
    const onPenaltySubmit = renderGrid([row({ writable: { writable: true } })])
    focusFirstCell()
    press('Delete')
    expect(onPenaltySubmit).toHaveBeenCalledWith('r1', 11, null)
  })

  it('with offerClearPenalty false Delete and Backspace send nothing, and the menu has no Delete', () => {
    const onPenaltySubmit = renderGrid([row({ gates: [2, 0, 0, 0], writable: { writable: true } })], false)
    focusFirstCell()
    press('Delete')
    press('Backspace')
    expect(onPenaltySubmit).not.toHaveBeenCalled()
    fireEvent.contextMenu(screen.getAllByRole('gridcell')[0])
    expect(screen.queryByRole('menuitem', { name: /Delete/ })).toBeNull()
  })

  it('does not turn two, three or four taps into a clear', () => {
    const onPenaltySubmit = renderGrid([row({ gates: [2, 2, 2, 2], writable: { writable: true } })])
    const cells = screen.getAllByRole('gridcell')
    for (const [i, taps] of [[0, 2], [1, 3], [2, 4]]) {
      for (let t = 0; t < taps; t++) fireEvent.click(cells[i])
      act(() => gridClock.advance(500))
    }
    expect(onPenaltySubmit.mock.calls.map((c) => c[2])).toEqual([0, 2, 50])
  })

  it('the cell menu lists Delete (Del) below 0, 2 and 50, and it sends null', () => {
    const onPenaltySubmit = renderGrid([row({ gates: [2, 0, 0, 0], writable: { writable: true } })])
    fireEvent.contextMenu(screen.getAllByRole('gridcell')[0])
    const items = screen.getAllByRole('menuitem').map((i) => i.textContent)
    expect(items.slice(0, 4)).toEqual(['Clear (0)0', 'Touch (2s)2', 'Missed (50s)5', 'DeleteDel'])
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }))
    expect(onPenaltySubmit).toHaveBeenCalledWith('r1', 11, null)
  })

  it('the menu Delete is disabled on a read-only row', () => {
    const onPenaltySubmit = renderGrid([row({ writable: { writable: false, reason: 'team-boat' } })])
    fireEvent.contextMenu(screen.getAllByRole('gridcell')[0])
    const item = screen.getByRole('menuitem', { name: /Delete/ })
    expect(item).toBeDisabled()
    fireEvent.click(item)
    expect(onPenaltySubmit).not.toHaveBeenCalled()
  })

  it('the menu Delete is disabled on a cell that shows no penalty', () => {
    const onPenaltySubmit = renderGrid([row({ gates: [null, 2, 0, 0], writable: { writable: true } })])
    fireEvent.contextMenu(screen.getAllByRole('gridcell')[0])
    const item = screen.getByRole('menuitem', { name: /Delete/ })
    expect(item).toBeDisabled()
    fireEvent.click(item)
    expect(onPenaltySubmit).not.toHaveBeenCalled()
  })

  it('still sends 2 from a writable row', () => {
    const onPenaltySubmit = renderGrid([row({ writable: { writable: true } })])
    focusFirstCell()
    press('2')
    expect(onPenaltySubmit).toHaveBeenCalledWith('r1', 11, 2)
  })
})

describe('write states from a played fixture', () => {
  function mount(name: string) {
    localStorage.clear()
    const fixture = loadFixture(
      JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/synthetic/${name}.json`), 'utf8'))
    )
    const clock = createFakeClock(Date.parse(fixture.steps[0].observedAt) + 1_234)
    const fetch = vi.fn<FetchLike>(() => Promise.reject(new Error('no request expected')))
    const settings: Settings = {
      serverUrl: 'ws://localhost:27123/ws',
      serverHistory: [],
      theme: 'auto',
      sortBy: 'startOrder',
    }
    render(
      <TabletProvider
        source={(onState) => playFixture(fixture, clock, onState)}
        api={createApi('http://tablet-host:27123', fetch)}
        clock={clock}
        storage={localStorage}
        settings={settings}
        onSettingsChange={() => {}}
        onTestConnection={() => {}}
      />
    )
    return { fetch, clock, advance: (ms: number) => act(() => clock.advance(ms)) }
  }
  const cell = (bib: string, gate: number) => screen.getByRole('gridcell', { name: new RegExp(`^Gate ${gate}, Bib ${bib},`) })

  it('marks the target cell of a pending write and no other cell', () => {
    const m = mount('slalom-k1m-write-stays-pending')
    expect(cell('1', 4).getAttribute('aria-label')).not.toMatch(/pending/)
    m.advance(41_000) // the write.updated of another tablet
    expect(cell('1', 4).getAttribute('aria-label')).toMatch(/correction pending/)
    expect(cell('1', 3).getAttribute('aria-label')).not.toMatch(/pending/)
  })

  it('a row in the on-course set after its finish is read-only until the step that removes it', () => {
    const m = mount('slalom-k1m-one-run')
    // bib 3 is on course: not finished
    select(cell('3', 1), m.clock)
    press('2')
    expect(screen.getByRole('status')).toHaveTextContent('not finished')

    m.advance(107_500) // bib 3 finishes, stays listed
    expect(cell('3', 1).closest('tr')!.className).toMatch(/runOpen/)
    press('2')
    expect(screen.getByRole('status')).toHaveTextContent('run still open')
    expect(m.fetch).not.toHaveBeenCalled()

    m.advance(700) // oncourse.updated without bib 3
    expect(cell('3', 1).closest('tr')!.className).not.toMatch(/runOpen|readOnly/)
    expect(cell('3', 1)).not.toHaveAttribute('aria-readonly', 'true')
    press('2')
    expect(m.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('the reason a refused entry shows next to the cell', () => {
  const runOpen = () => row({ writable: { writable: false, reason: 'run-open' } })
  const notice = () => screen.queryByTestId('grid-notice')

  it('shows the announced reason for 3 s and then takes it away, while the live region keeps it', () => {
    renderGrid([runOpen()])
    focusFirstCell()
    press('2')
    expect(notice()).toHaveTextContent('run still open')
    // Seen only: the live region already speaks it, so it is not read twice
    expect(notice()).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('run still open')
    act(() => gridClock.advance(2_999))
    expect(notice()).not.toBeNull()
    act(() => gridClock.advance(1))
    expect(notice()).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('run still open')
  })

  it('gives a repeated reason its own 3 s', () => {
    renderGrid([runOpen()])
    focusFirstCell()
    press('2')
    act(() => gridClock.advance(2_000))
    press('2')
    act(() => gridClock.advance(2_000))
    expect(notice()).not.toBeNull()
    act(() => gridClock.advance(1_000))
    expect(notice()).toBeNull()
  })

  it('shows the reason for an empty gate too', () => {
    renderGrid([row({ gates: [null, 0, 0, 0], writable: { writable: true } })])
    focusFirstCell()
    press(' ')
    expect(notice()).toHaveTextContent('Gate 11 is empty - nothing to verify.')
  })

  it('does not catch taps, so an entry into another cell goes through while it shows', () => {
    const onPenaltySubmit = renderGrid([
      runOpen(),
      row({ key: 'r2', bib: '8', writable: { writable: true } }),
    ])
    focusFirstCell()
    press('2')
    expect(notice()!.className).toMatch(/notice/)
    select(screen.getAllByRole('gridcell')[4])
    press('2')
    expect(onPenaltySubmit).toHaveBeenCalledWith('r2', 11, 2)
  })
})
