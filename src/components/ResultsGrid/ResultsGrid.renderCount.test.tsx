import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { memo } from 'react'
import type { GridCourse, GridRow } from '../../view/tabletView'

// Counts the renders of every PenaltyCell, keyed by row and gate. The wrapper is memoised
// like the real cell, so it renders exactly when the real one would.
const renders = new Map<string, number>()

vi.mock('./PenaltyCell', async () => {
  const actual = await vi.importActual<typeof import('./PenaltyCell')>('./PenaltyCell')
  const Real = actual.PenaltyCell
  const Counted = memo(function Counted(props: React.ComponentProps<typeof Real>) {
    const id = `${props.rowKey}:${props.gateNumber}`
    renders.set(id, (renders.get(id) ?? 0) + 1)
    return <Real {...props} />
  })
  return { ...actual, PenaltyCell: Counted }
})

import { ResultsGrid } from './ResultsGrid'

HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()

const GATES = 8
const course: GridCourse = {
  gates: Array.from({ length: GATES }, (_, i) => ({ number: i + 1, upstream: false })),
}

// Every call builds fresh row objects and fresh arrays, as the view does on every store update.
function buildRows(changed?: { row: number; gate: number; value: number }): GridRow[] {
  return Array.from({ length: 10 }, (_, r) => ({
    key: `r${r}`,
    bib: String(r + 1),
    name: `Competitor ${r}`,
    startOrder: r + 1,
    rank: r + 1,
    resultText: '90.00s',
    penaltyText: '+0',
    gates: Array.from({ length: GATES }, (_, g) =>
      changed && changed.row === r && changed.gate === g ? changed.value : 0
    ),
    disabled: false,
    gateStates: course.gates.map(() => ({ check: 'plain' as const, openFlag: null, write: null })),
  }))
}

// Stable like the props the screen passes: a new array each render would churn the handlers.
const noGroups: never[] = []
const onPenaltySubmit = vi.fn()

function grid(rows: GridRow[]) {
  return (
    <ResultsGrid
      rows={rows}
      course={course}
      activeGateGroup={null}
      allGateGroups={noGroups}
      onPenaltySubmit={onPenaltySubmit}
    />
  )
}

function rendered(): string[] {
  return [...renders.entries()].filter(([, n]) => n > 0).map(([id]) => id).sort()
}

beforeEach(() => renders.clear())

describe('ResultsGrid penalty cell renders', () => {
  it('renders every cell once on mount', () => {
    render(grid(buildRows()))
    expect(renders.size).toBe(10 * GATES)
    expect([...renders.values()].every((n) => n === 1)).toBe(true)
  })

  it('re-renders only the cell whose gate changed on a new store state', () => {
    const { rerender } = render(grid(buildRows()))
    renders.clear()

    rerender(grid(buildRows({ row: 4, gate: 2, value: 2 })))

    expect(rendered()).toEqual(['r4:3'])
    expect(renders.get('r4:3')).toBe(1)
  })

  it('re-renders only the cells whose focus flags changed when the focus moves a column', () => {
    render(grid(buildRows()))
    // The focus starts on the first row, first column (gate 1); move one column right.
    renders.clear()

    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })

    const expected: string[] = []
    // the two columns, in every row: the focused row's two cells and the column-focus marks of the rest
    for (let r = 0; r < 10; r++) {
      expected.push(`r${r}:1`, `r${r}:2`)
    }
    expect(rendered()).toEqual(expected.sort())
    expect([...renders.values()].every((n) => n === 1)).toBe(true)
  })
})
