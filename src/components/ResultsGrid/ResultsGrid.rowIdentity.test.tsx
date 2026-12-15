import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { ClockProvider } from '../../clock/clockContext'
import { createFakeClock, type FakeClock } from '../../clock/fakeClock'
import type { GridCourse, GridRow } from '../../view/tabletView'
import { ResultsGrid } from './ResultsGrid'

// Tier 3 on the DOM of the grid (#229): the rows are rebuilt and re-sorted on every store update, so
// the open context menu and the keyboard focus belong to an attempt (the row key), not to a position.

HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()
let clock: FakeClock
beforeEach(() => {
  clock = createFakeClock(Date.parse('2027-04-04T10:30:00.000Z'))
})

const course: GridCourse = { gates: [11, 12].map((number) => ({ number, upstream: false })) }

function row(key: string, bib: string): GridRow {
  return {
    key,
    bib,
    name: `Racer ${bib}`,
    startOrder: 1,
    rank: 1,
    resultText: '90.00s',
    penaltyText: '0',
    gates: [0, 0],
    disabled: false,
    gateStates: course.gates.map(() => ({ check: 'plain' as const, openFlag: null, write: null })),
  }
}

const A = row('a', '1')
const B = row('b', '2')
const C = row('c', '3')

function setup(rows: GridRow[]) {
  const onPenaltySubmit = vi.fn()
  const element = (r: GridRow[]) => (
    <ClockProvider clock={clock}>
      <ResultsGrid
        rows={r}
        course={course}
        activeGateGroup={null}
        allGateGroups={[]}
        onPenaltySubmit={onPenaltySubmit}
      />
    </ClockProvider>
  )
  const view = render(element(rows))
  return { onPenaltySubmit, update: (r: GridRow[]) => view.rerender(element(r)) }
}

const cellOf = (bib: string) => screen.getByRole('gridcell', { name: new RegExp(`^Gate 11, Bib ${bib},`) })
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key })

describe('the context menu belongs to the attempt it was opened on', () => {
  it('a re-sort while it is open: the pick goes to the same athlete', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.contextMenu(cellOf('2'))
    update([C, A, B])
    fireEvent.click(screen.getByRole('menuitem', { name: /Touch/ }))
    expect(onPenaltySubmit).toHaveBeenCalledTimes(1)
    expect(onPenaltySubmit).toHaveBeenCalledWith('b', 11, 2)
  })

  it('its row removed while it is open: nothing is written and the menu closes', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.contextMenu(cellOf('2'))
    update([A, C])
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(onPenaltySubmit).not.toHaveBeenCalled()
  })
})

describe('keyboard focus belongs to the attempt it is on', () => {
  it('a re-sort while a cell is focused: the digit goes to the same athlete', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    act(() => clock.advance(500))
    update([B, C, A])
    press('2')
    expect(onPenaltySubmit).toHaveBeenCalledTimes(1)
    expect(onPenaltySubmit).toHaveBeenCalledWith('b', 11, 2)
  })

  it('another row removed above it: the digit still goes to the focused athlete', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('3'))
    act(() => clock.advance(500))
    update([B, C])
    press('2')
    expect(onPenaltySubmit).toHaveBeenCalledTimes(1)
    expect(onPenaltySubmit).toHaveBeenCalledWith('c', 11, 2)
  })

  it('the focused row removed: focus moves to a neighbour and the digit is not written to a stranger', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    act(() => clock.advance(500))
    update([A, C])
    expect(onPenaltySubmit).not.toHaveBeenCalled()
    // focus is on a row that exists, and it is the one the judge sees marked
    const focused = screen.getAllByRole('gridcell').filter((c) => /Focused/.test(c.className))
    expect(focused).toHaveLength(1)
    press('2')
    expect(onPenaltySubmit.mock.calls.every(([key]) => key === 'a' || key === 'c')).toBe(true)
  })
})
