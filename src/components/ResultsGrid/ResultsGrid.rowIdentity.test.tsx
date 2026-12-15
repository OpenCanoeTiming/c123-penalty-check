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

  it('the focused row removed: no cell is focused, digits write to nobody, the judge is told', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    act(() => clock.advance(500))
    update([A, C])
    expect(screen.getAllByRole('gridcell').filter((c) => /Focused/.test(c.className))).toHaveLength(0)
    expect(screen.getByRole('status')).toHaveTextContent(/no longer/i)
    press('2')
    press('0')
    expect(onPenaltySubmit).not.toHaveBeenCalled()
  })

  it('a half-typed 5 is dropped when the focused row is removed: 50 goes to nobody', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    act(() => clock.advance(500))
    press('5')
    update([A, C])
    press('0')
    act(() => clock.advance(500))
    expect(onPenaltySubmit).not.toHaveBeenCalled()
  })

  it('a half-typed 5 follows its athlete through a re-sort', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    act(() => clock.advance(500))
    press('5')
    update([C, A, B])
    press('0')
    expect(onPenaltySubmit).toHaveBeenCalledTimes(1)
    expect(onPenaltySubmit).toHaveBeenCalledWith('b', 11, 50)
  })

  it('after the removal an arrow key or a click focuses a row again and a digit writes to it', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    act(() => clock.advance(500))
    update([A, C])
    press('ArrowRight')
    press('2')
    expect(onPenaltySubmit).toHaveBeenLastCalledWith('c', 12, 2)
    update([A])
    press('2')
    expect(onPenaltySubmit).toHaveBeenCalledTimes(1) // C removed in turn: nothing focused again
    fireEvent.click(cellOf('1'))
    act(() => clock.advance(500))
    press('2')
    expect(onPenaltySubmit).toHaveBeenLastCalledWith('a', 11, 2)
  })
})

describe('a half-typed 5 belongs to the attempt it was typed on', () => {
  it('moving the focus inside the 300 ms window does not redirect it', () => {
    const { onPenaltySubmit } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    act(() => clock.advance(500))
    press('5')
    act(() => clock.advance(100))
    press('ArrowDown')
    act(() => clock.advance(400))
    expect(onPenaltySubmit.mock.calls).toEqual([['b', 11, 50]])
  })

  it('the attempt removed, then an arrow key inside the window: written to nobody', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    act(() => clock.advance(500))
    press('5')
    update([A, C])
    press('ArrowDown')
    act(() => clock.advance(500))
    expect(onPenaltySubmit).not.toHaveBeenCalled()
  })
})

describe('multi-tap counts and focuses by attempt', () => {
  it('a tap on another athlete after a re-sort starts a new count', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    update([B, C, A])
    fireEvent.click(cellOf('3')) // now at the index bib 2 had
    act(() => clock.advance(500))
    expect(onPenaltySubmit).not.toHaveBeenCalled()
  })

  it('a single tap followed by a re-sort inside the window focuses the tapped athlete', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    update([B, C, A])
    act(() => clock.advance(500))
    press('2')
    expect(onPenaltySubmit.mock.calls).toEqual([['b', 11, 2]])
  })
})

describe('a long press focuses the attempt that was pressed', () => {
  const touchOf = (bib: string) => ({ touches: [{ clientX: 10, clientY: 10 }], targetTouches: [] as unknown[], bib })

  it('a re-sort inside the 500 ms window: the focus and a later digit stay on the pressed athlete', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.mouseDown(cellOf('2'), { button: 0 })
    act(() => clock.advance(200))
    update([B, C, A])
    act(() => clock.advance(400))
    press('Escape') // closes the menu
    press('2')
    expect(onPenaltySubmit.mock.calls).toEqual([['b', 11, 2]])
  })

  it('the same on a touch', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.touchStart(cellOf('2'), touchOf('2'))
    act(() => clock.advance(200))
    update([B, C, A])
    act(() => clock.advance(400))
    press('Escape')
    press('2')
    expect(onPenaltySubmit.mock.calls).toEqual([['b', 11, 2]])
  })

  it('the pressed row gone inside the window: no menu and the focus stays where it was', () => {
    const { onPenaltySubmit, update } = setup([A, B, C])
    fireEvent.click(cellOf('1'))
    act(() => clock.advance(500))
    fireEvent.mouseDown(cellOf('2'), { button: 0 })
    act(() => clock.advance(200))
    update([A, C])
    act(() => clock.advance(400))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    press('2')
    expect(onPenaltySubmit.mock.calls).toEqual([['a', 11, 2]])
  })
})

describe('Escape drops the half-typed 5 and its target', () => {
  it('a 5 typed after an Escape and an arrow key belongs to the row focused then', () => {
    const { onPenaltySubmit } = setup([A, B, C])
    fireEvent.click(cellOf('2'))
    act(() => clock.advance(500))
    press('5')
    press('Escape')
    press('ArrowDown')
    press('5')
    press('0')
    expect(onPenaltySubmit.mock.calls).toEqual([['c', 11, 50]])
  })
})
