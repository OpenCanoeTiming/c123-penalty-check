import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { ResultsGrid } from './ResultsGrid'
import { ClockProvider } from '../../clock/clockContext'
import { createFakeClock } from '../../clock/fakeClock'
import type { GateGroup } from '../../types/ui'
import type { GateCheckState, GridCourse, GridRow } from '../../view/tabletView'

// jsdom doesn't implement scrollBy - the grid calls it on every focus-position
// change to keep the focused cell in view.
HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()

const course: GridCourse = {
  gates: [1, 2, 3, 4, 5, 6].map((number) => ({ number, upstream: false })),
}

function buildRow(
  overrides: Partial<GridRow> = {},
  check: GateCheckState = 'plain'
): GridRow {
  return {
    key: '42',
    bib: '42',
    name: 'Result Competitor',
    startOrder: 5,
    rank: 1,
    resultText: '95.21s',
    penaltyText: '+2',
    gates: [0, 0, 0, 2, 0, 0],
    disabled: false,
    gateStates: course.gates.map(() => ({ check, openFlag: null, write: null })),
    ...overrides,
  }
}

// Gate 4 (index 3) has no value at all - an unscored gate.
const rowWithEmptyGate = buildRow({
  gates: [0, 0, 0, null, 0, 2],
})

// Gate 1 carries a team-race cumulative value (two boats each penalized:
// 2 + 50 = 52). Not 0/2/50, but very much not empty.
const rowWithTeamValueGate = buildRow({
  gates: [52, 0, 0, 2, 0, 0],
})

// Every gate already verified
const verifiedRow = buildRow({}, 'verified')

interface RenderGridOptions {
  onToggleCheck?: (rowKey: string, gate: number) => void
  onVerifySection?: (rowKey: string, gates: number[]) => void
  activeGateGroup?: GateGroup | null
  allGateGroups?: GateGroup[]
  rows?: GridRow[]
}

function renderGrid(options: RenderGridOptions = {}) {
  const {
    onToggleCheck,
    onVerifySection,
    activeGateGroup = null,
    // Defaults allGateGroups to [activeGateGroup] so tests that only set an
    // active group (as the task brief's examples do) still resolve a section
    // via sectionGatesFor, which looks the gate up in allGateGroups.
    allGateGroups = activeGateGroup ? [activeGateGroup] : [],
    rows = [buildRow()],
  } = options

  return render(
    <ResultsGrid
      rows={rows}
      course={course}
      activeGateGroup={activeGateGroup}
      allGateGroups={allGateGroups}
      onPenaltySubmit={vi.fn()}
      onToggleCheck={onToggleCheck}
      onVerifySection={onVerifySection}
    />
  )
}

// Space/Shift+Space are handled by the grid's onKeyDown, which fires once DOM
// focus is inside it. Clicking a cell moves focus to the scrollable content
// pane (not the outer role="grid" div), so events must be dispatched at
// document.activeElement - the currently focused element - to bubble up to
// the handler, exactly as a real keypress would. Dispatching on `document`
// itself does not bubble down into the tree and never reaches the handler.
function pressKey(key: string, options: { shiftKey?: boolean } = {}) {
  fireEvent.keyDown(document.activeElement!, { key, ...options })
}

describe('ResultsGrid keyboard verification', () => {
  it('toggles a check on Space', () => {
    const onToggleCheck = vi.fn()
    renderGrid({ onToggleCheck })

    const cell = screen.getAllByRole('gridcell')[0]
    fireEvent.click(cell)
    pressKey(' ')

    expect(onToggleCheck).toHaveBeenCalledWith('42', 1)
  })

  it('verifies the whole section on Shift+Space', () => {
    const onVerifySection = vi.fn()
    renderGrid({
      onVerifySection,
      activeGateGroup: { id: 'g1', name: 'A', gates: [1, 2, 3] },
    })

    fireEvent.click(screen.getAllByRole('gridcell')[0])
    pressKey(' ', { shiftKey: true })

    expect(onVerifySection).toHaveBeenCalledWith('42', [1, 2, 3])
  })

  it('falls back to a single-gate section when no gate groups are defined (Rule 1)', () => {
    const onVerifySection = vi.fn()
    renderGrid({ onVerifySection, activeGateGroup: null, allGateGroups: [] })

    fireEvent.click(screen.getAllByRole('gridcell')[0])
    pressKey(' ', { shiftKey: true })

    expect(onVerifySection).toHaveBeenCalledWith('42', [1])
  })

  it('does nothing on Space over an empty gate, and announces why (Rule 3)', () => {
    const onToggleCheck = vi.fn()
    renderGrid({ onToggleCheck, rows: [rowWithEmptyGate] })

    // Cell clicks are debounced (multi-tap detection), so drive focus to
    // gate 4 (index 3, no value in rowWithEmptyGate) via arrow keys instead
    // of relying on the click's delayed position update.
    pressKey('ArrowRight')
    pressKey('ArrowRight')
    pressKey('ArrowRight')
    pressKey(' ')

    expect(onToggleCheck).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent(/gate 4.*empty/i)
  })

  it('still toggles a non-empty gate that is already verified (unverify is the consumer’s call)', () => {
    const onToggleCheck = vi.fn()
    renderGrid({ onToggleCheck, rows: [verifiedRow] })

    fireEvent.click(screen.getAllByRole('gridcell')[0])
    pressKey(' ')

    expect(onToggleCheck).toHaveBeenCalledWith('42', 1)
  })

  it('Shift+Space never falls through to the toggle callback, even on an already-verified gate', () => {
    const onToggleCheck = vi.fn()
    const onVerifySection = vi.fn()
    renderGrid({
      onToggleCheck,
      onVerifySection,
      rows: [verifiedRow],
      activeGateGroup: { id: 'g1', name: 'A', gates: [1, 2, 3] },
    })

    fireEvent.click(screen.getAllByRole('gridcell')[0])
    pressKey(' ', { shiftKey: true })

    expect(onVerifySection).toHaveBeenCalledWith('42', [1, 2, 3])
    expect(onToggleCheck).not.toHaveBeenCalled()
  })
})

describe('ResultsGrid section boundary click target', () => {
  it('verifies the section when the boundary handle is clicked', () => {
    const onVerifySection = vi.fn()
    const onPenaltySubmit = vi.fn()
    render(
      <ResultsGrid
        rows={[buildRow()]}
        course={course}
        activeGateGroup={null}
        allGateGroups={[{ id: 'g1', name: 'A', gates: [1, 2, 3] }]}
        onPenaltySubmit={onPenaltySubmit}
        onVerifySection={onVerifySection}
      />
    )

    // The handle is aria-hidden (see M-3: fully reachable via Shift+Space,
    // not independently focusable/activatable, so it isn't announced as a
    // button to assistive tech) - query it by its title tooltip instead.
    const handle = screen.getByTitle('Verify section ending at gate 3')
    fireEvent.click(handle)

    expect(onVerifySection).toHaveBeenCalledWith('42', [1, 2, 3])
    // The handle's click must not fall through to the cell's own click
    // handling (multi-tap penalty entry) underneath it.
    expect(onPenaltySubmit).not.toHaveBeenCalled()
  })

  it('does not render a section handle when no gate groups are defined (Rule 1)', () => {
    renderGrid({ activeGateGroup: null, allGateGroups: [] })

    expect(screen.queryByTitle(/verify section/i)).not.toBeInTheDocument()
  })

  it('renders a handle for every section end in the row, including the last one (I-1)', () => {
    // groupBoundaries (the visual separator line) never includes the last
    // visible gate - correct for a separator, but the handle must not be
    // driven by that set, or the last section in every row has no click
    // target at all.
    renderGrid({
      activeGateGroup: null,
      allGateGroups: [
        { id: 'gA', name: 'A', gates: [1, 2, 3] },
        { id: 'gB', name: 'B', gates: [4, 5, 6] },
      ],
    })

    expect(
      screen.getByTitle('Verify section ending at gate 3')
    ).toBeInTheDocument()
    expect(
      screen.getByTitle('Verify section ending at gate 6')
    ).toBeInTheDocument()
  })

  it('still renders a handle in a filtered single-group view (I-1)', () => {
    // groupBoundaries is empty whenever only one group's gates are visible
    // (nothing differs from a "next" gate within the filtered set). A judge
    // filtered to one section is exactly who needs the handle most.
    const groupB = { id: 'gB', name: 'B', gates: [4, 5, 6] }
    renderGrid({
      activeGateGroup: groupB,
      allGateGroups: [{ id: 'gA', name: 'A', gates: [1, 2, 3] }, groupB],
    })

    expect(
      screen.getByTitle('Verify section ending at gate 6')
    ).toBeInTheDocument()
  })

  it('verifies the active group, not the first overlapping one, on Shift+Space and on the handle', () => {
    // The judge looks at gates 3-4 only; a section verified beyond that would
    // mark gates as compared that nobody compared.
    const wide: GateGroup = { id: 'wide', name: 'Wide', gates: [1, 2, 3, 4, 5, 6] }
    const narrow: GateGroup = { id: 'narrow', name: 'Narrow', gates: [3, 4] }
    const onVerifySection = vi.fn()
    renderGrid({ onVerifySection, activeGateGroup: narrow, allGateGroups: [wide, narrow] })

    fireEvent.click(screen.getAllByRole('gridcell')[0])
    pressKey(' ', { shiftKey: true })
    expect(onVerifySection).toHaveBeenLastCalledWith('42', [3, 4])

    fireEvent.click(screen.getByTitle('Verify section ending at gate 4'))
    expect(onVerifySection).toHaveBeenLastCalledWith('42', [3, 4])
  })

  it('with a group selected, draws only that group\'s handle and it checks exactly the gates on screen', () => {
    // Selecting a group hides every other gate. A handle of another group would
    // check gates the judge cannot see (here 1 and 2 of the sector 1-3).
    const s1: GateGroup = { id: 's1', name: 'S1', gates: [1, 2, 3] }
    const s2: GateGroup = { id: 's2', name: 'S2', gates: [4, 5, 6] }
    const own: GateGroup = { id: 'own', name: 'Own', gates: [3, 4, 5, 6] }
    const onVerifySection = vi.fn()
    renderGrid({ onVerifySection, activeGateGroup: own, allGateGroups: [s1, s2, own] })

    expect(screen.getAllByTitle(/verify section/i)).toHaveLength(1)
    expect(screen.queryByTitle('Verify section ending at gate 3')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTitle('Verify section ending at gate 6'))
    expect(onVerifySection).toHaveBeenLastCalledWith('42', own.gates)
  })

  it('with no group selected, keeps a handle per group and each checks the group that ends there', () => {
    const s1: GateGroup = { id: 's1', name: 'S1', gates: [1, 2, 3] }
    const s2: GateGroup = { id: 's2', name: 'S2', gates: [4, 5, 6] }
    const own: GateGroup = { id: 'own', name: 'Own', gates: [2, 3, 4, 5, 6] }
    const onVerifySection = vi.fn()
    renderGrid({ onVerifySection, activeGateGroup: null, allGateGroups: [s1, s2, own] })

    fireEvent.click(screen.getByTitle('Verify section ending at gate 3'))
    expect(onVerifySection).toHaveBeenLastCalledWith('42', s1.gates)
  })

  it('does not let a populated "all gates" pseudo-group hijack a real section (M-1)', () => {
    // useGateGroups builds allGroups as [ALL_GATES_GROUP, ...segments,
    // ...custom], with the all-gates group first. Its gates array is empty
    // today, but sectionGatesFor must resolve through customGroups (which
    // strips id 'all'), not allGateGroups directly - otherwise the moment
    // that pseudo-group's gates were ever populated, .find() would match it
    // before any real section and a click/Shift+Space would verify the
    // entire course in one press.
    const onVerifySection = vi.fn()
    const allGatesPseudoGroup: GateGroup = {
      id: 'all',
      name: 'All Gates',
      gates: [1, 2, 3, 4, 5, 6],
    }
    const realGroup: GateGroup = { id: 'g1', name: 'A', gates: [1, 2, 3] }
    render(
      <ResultsGrid
        rows={[buildRow()]}
        course={course}
        activeGateGroup={null}
        allGateGroups={[allGatesPseudoGroup, realGroup]}
        onPenaltySubmit={vi.fn()}
        onVerifySection={onVerifySection}
      />
    )

    fireEvent.click(screen.getByTitle('Verify section ending at gate 3'))

    expect(onVerifySection).toHaveBeenCalledWith('42', [1, 2, 3])
  })

  it('a long-press+click on the handle opens no context menu, verifies once, and does not block the next plain tap (C-2)', () => {
    const clock = createFakeClock(0)
    {
      const onVerifySection = vi.fn()
      const onPenaltySubmit = vi.fn()
      render(
        <ClockProvider clock={clock}>
        <ResultsGrid
          rows={[buildRow()]}
          course={course}
          activeGateGroup={null}
          allGateGroups={[{ id: 'g1', name: 'A', gates: [1, 2, 3] }]}
          onPenaltySubmit={onPenaltySubmit}
          onVerifySection={onVerifySection}
        />
        </ClockProvider>
      )

      const handle = screen.getByTitle('Verify section ending at gate 3')
      // mousedown must not bubble to the cell's own long-press handling -
      // if it did, holding past LONG_PRESS_DURATION (500ms) would open the
      // penalty context menu underneath what looks like a single tap.
      fireEvent.mouseDown(handle)
      clock.advance(600)
      expect(
        screen.queryByRole('menu', { name: /penalty options/i })
      ).not.toBeInTheDocument()

      fireEvent.click(handle)
      expect(onVerifySection).toHaveBeenCalledWith('42', [1, 2, 3])

      // An unrelated cell's own double-tap must still register normally -
      // the handle interaction must not leave stray long-press state
      // (longPressTriggered) behind that swallows the next tap anywhere
      // in the grid.
      const otherCell = screen.getAllByRole('gridcell')[4] // gate 5, outside the section
      fireEvent.click(otherCell)
      fireEvent.click(otherCell)
      clock.advance(400) // past the 300ms multi-tap debounce

      expect(onPenaltySubmit).toHaveBeenCalledWith('42', 5, 0)
    }
  })
})

describe('ResultsGrid empty-gate announcement', () => {
  it('re-announces on repeated Space presses over the same empty gate (M-2)', () => {
    renderGrid({ rows: [rowWithEmptyGate] })

    pressKey('ArrowRight')
    pressKey('ArrowRight')
    pressKey('ArrowRight')
    pressKey(' ')
    const first = screen.getByRole('status').textContent

    pressKey(' ')
    const second = screen.getByRole('status').textContent

    // A screen reader only re-announces an aria-live region on an actual
    // text change - an identical string is a no-op.
    expect(second).not.toBe(first)
    expect(first).toMatch(/gate 4.*empty/i)
    expect(second).toMatch(/gate 4.*empty/i)
  })
})

describe('ResultsGrid context menu verify wiring', () => {
  // The context menu's checkStatus/canVerify/onToggleCheck/onVerifySection
  // props are derived from the row's gate states and the grid's onToggleCheck/
  // onVerifySection - the same plumbing the keyboard route already uses -
  // so a right-click reaches the same verify actions as Space/Shift+Space.
  it('shows Un-verify when the clicked cell is already verified', () => {
    renderGrid({ rows: [verifiedRow] })

    fireEvent.contextMenu(screen.getAllByRole('gridcell')[0])

    expect(screen.getByText('Un-verify gate')).toBeInTheDocument()
  })

  it('disables Verify gate in the menu for an empty gate', () => {
    renderGrid({ rows: [rowWithEmptyGate] })

    fireEvent.contextMenu(screen.getAllByRole('gridcell')[3]) // gate 4, empty in this fixture

    expect(screen.getByRole('menuitem', { name: /Verify gate/ })).toBeDisabled()
  })

  it('does not disable Verify gate for a team-race cumulative value (e.g. 52) - matches the keyboard route', () => {
    // canVerify must come from the same raw-value check handleVerifyKeyDown
    // uses, not the narrowed 0/2/50 PenaltyValue - a gate holding 52 is not
    // empty, and getContextMenuValue() collapsing it to null would
    // wrongly disable Verify here while Space still verifies it fine.
    renderGrid({ rows: [rowWithTeamValueGate] })

    fireEvent.contextMenu(screen.getAllByRole('gridcell')[0]) // gate 1, value 52

    expect(
      screen.getByRole('menuitem', { name: /Verify gate/ })
    ).not.toBeDisabled()
  })

  it("routes the menu's Verify gate action to onToggleCheck for the clicked cell", () => {
    const onToggleCheck = vi.fn()
    renderGrid({ onToggleCheck })

    fireEvent.contextMenu(screen.getAllByRole('gridcell')[0])
    fireEvent.click(screen.getByRole('menuitem', { name: /Verify gate/ }))

    expect(onToggleCheck).toHaveBeenCalledWith('42', 1)
  })

  it("routes the menu's Verify section action to onVerifySection for the clicked cell's section", () => {
    const onVerifySection = vi.fn()
    renderGrid({
      onVerifySection,
      activeGateGroup: { id: 'g1', name: 'A', gates: [1, 2, 3] },
    })

    fireEvent.contextMenu(screen.getAllByRole('gridcell')[0])
    fireEvent.click(screen.getByText('Verify section'))

    expect(onVerifySection).toHaveBeenCalledWith('42', [1, 2, 3])
  })
})

describe('ResultsGrid renders the view rows as given', () => {
  it("shows the row's result and penalty text, and marks upstream gates", () => {
    render(
      <ResultsGrid
        rows={[buildRow({ resultText: '101.10s', penaltyText: '+52' })]}
        course={{ gates: [{ number: 1, upstream: false }, { number: 2, upstream: true }] }}
        activeGateGroup={null}
        allGateGroups={[]}
        onPenaltySubmit={vi.fn()}
      />
    )

    expect(screen.getByText('101.10s')).toBeInTheDocument()
    expect(screen.getByText('+52')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Gate 2 (reverse)' })).toBeInTheDocument()
  })

  it('passes the row key, not the bib, back from a penalty entry', () => {
    const clock = createFakeClock(0)
    {
      const onPenaltySubmit = vi.fn()
      render(
        <ClockProvider clock={clock}>
        <ResultsGrid
          rows={[buildRow({ key: 'row-a' })]}
          course={course}
          activeGateGroup={null}
          allGateGroups={[]}
          onPenaltySubmit={onPenaltySubmit}
        />
        </ClockProvider>
      )
      const cell = screen.getAllByRole('gridcell')[1]
      fireEvent.click(cell)
      fireEvent.click(cell)
      clock.advance(400)

      expect(onPenaltySubmit).toHaveBeenCalledWith('row-a', 2, 0)
    }
  })

  it("paints a gate's check state from the row", () => {
    const row = buildRow()
    row.gateStates[0] = { check: 'flagged', openFlag: null, write: null }
    renderGrid({ rows: [row] })

    expect(screen.getAllByRole('gridcell')[0].className).toMatch(/flagged/)
    expect(screen.getAllByRole('gridcell')[1].className).not.toMatch(/flagged|verified|stale/)
  })
})

describe('ResultsGrid long press and multi-tap on the Clock (CO L120, L124, L129)', () => {
  const menu = () => screen.queryByRole('menu', { name: /penalty options/i })

  function renderOnClock() {
    const clock = createFakeClock(0)
    const onPenaltySubmit = vi.fn()
    render(
      <ClockProvider clock={clock}>
        <ResultsGrid
          rows={[buildRow()]}
          course={course}
          activeGateGroup={null}
          allGateGroups={[]}
          onPenaltySubmit={onPenaltySubmit}
        />
      </ClockProvider>
    )
    return { clock, onPenaltySubmit }
  }

  it('opens the context menu 500 ms after a mouse press and not before', () => {
    const { clock } = renderOnClock()
    fireEvent.mouseDown(screen.getAllByRole('gridcell')[1], { button: 0 })

    act(() => clock.advance(499))
    expect(menu()).not.toBeInTheDocument()
    act(() => clock.advance(1))
    expect(menu()).toBeInTheDocument()
  })

  it('opens the context menu 500 ms after a touch start and not before', () => {
    const { clock } = renderOnClock()
    fireEvent.touchStart(screen.getAllByRole('gridcell')[1], { touches: [{ clientX: 10, clientY: 10 }] })

    act(() => clock.advance(499))
    expect(menu()).not.toBeInTheDocument()
    act(() => clock.advance(1))
    expect(menu()).toBeInTheDocument()
  })

  it('opens no menu when the press is released before the duration', () => {
    const { clock } = renderOnClock()
    const cell = screen.getAllByRole('gridcell')[1]
    fireEvent.mouseDown(cell, { button: 0 })
    clock.advance(300)
    fireEvent.mouseUp(cell)
    clock.advance(1000)

    expect(menu()).not.toBeInTheDocument()
  })

  it('completes a double tap 300 ms after the last tap and not before', () => {
    const { clock, onPenaltySubmit } = renderOnClock()
    const cell = screen.getAllByRole('gridcell')[1]
    fireEvent.click(cell)
    fireEvent.click(cell)

    clock.advance(299)
    expect(onPenaltySubmit).not.toHaveBeenCalled()
    clock.advance(1)
    expect(onPenaltySubmit).toHaveBeenCalledWith('42', 2, 0)
  })
})
