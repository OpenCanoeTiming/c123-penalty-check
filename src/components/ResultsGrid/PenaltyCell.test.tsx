import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { PenaltyCell } from './PenaltyCell'
import styles from './ResultsGrid.module.css'

type Props = React.ComponentProps<typeof PenaltyCell>

function renderCell(overrides: Partial<Props> = {}) {
  const props: Props = {
    penalty: null,
    colIndex: 3,
    gateNumber: 5,
    rowKey: 'r1',
    competitorBib: '10',
    isReverse: false,
    isFocused: false,
    isColFocus: false,
    isRowFocus: false,
    isBoundary: false,
    isSectionEnd: false,
    checkState: 'plain',
    writeState: null,
    readOnly: false,
    onCellClick: vi.fn(),
    onMouseDown: vi.fn(),
    onMouseUp: vi.fn(),
    onMouseLeave: vi.fn(),
    onTouchStart: vi.fn(),
    onTouchEnd: vi.fn(),
    onContextMenu: vi.fn(),
    onSectionVerify: vi.fn(),
    ...overrides,
  }
  render(
    <table>
      <tbody>
        <tr>
          <PenaltyCell {...props} />
        </tr>
      </tbody>
    </table>
  )
  return { cell: screen.getByRole('gridcell'), props }
}

describe('PenaltyCell value', () => {
  it.each([
    [0, '0', 'clear', styles.penaltyClear],
    [2, '2', '2 seconds touch', styles.penaltyTouch],
    [50, '50', '50 seconds miss', styles.penaltyMiss],
    [4, '4', '4 seconds', styles.penaltyOther],
    [null, '', 'empty', styles.penaltyEmpty],
  ])('renders %s', (penalty, text, label, cls) => {
    const { cell } = renderCell({ penalty })
    expect(cell.textContent).toBe(text)
    expect(cell.getAttribute('aria-label')).toBe(`Gate 5, Bib 10, ${label}`)
    expect(cell.classList.contains(styles.penaltyCell)).toBe(true)
    expect(cell.classList.contains(cls)).toBe(true)
  })
})

describe('PenaltyCell states', () => {
  it('marks check states', () => {
    const { cell } = renderCell({ penalty: 0, checkState: 'flagged' })
    expect(cell.classList.contains(styles.flagged)).toBe(true)
  })

  it('marks a pending write and names it', () => {
    const { cell } = renderCell({ penalty: 2, writeState: 'pending' })
    expect(cell.classList.contains(styles.writePending)).toBe(true)
    expect(cell.getAttribute('aria-label')).toBe(
      'Gate 5, Bib 10, 2 seconds touch, correction pending'
    )
  })

  it('marks a write waiting for the run to close', () => {
    const { cell } = renderCell({ penalty: 2, writeState: 'waiting-for-close' })
    expect(cell.classList.contains(styles.writeWaiting)).toBe(true)
    expect(cell.getAttribute('aria-label')).toContain(
      ', correction waiting for the run to close'
    )
  })

  it('is read-only', () => {
    const { cell } = renderCell({ readOnly: true })
    expect(cell.getAttribute('aria-readonly')).toBe('true')
  })

  it('is focusable only when focused', () => {
    expect(renderCell({ isFocused: true }).cell.tabIndex).toBe(0)
  })
})

describe('PenaltyCell handlers', () => {
  it('passes its row key and column to the handlers', () => {
    const { cell, props } = renderCell({ isSectionEnd: true })
    fireEvent.click(cell)
    fireEvent.contextMenu(cell)
    expect(props.onCellClick).toHaveBeenCalledWith(expect.anything(), 'r1', 3)
    expect(props.onContextMenu).toHaveBeenCalledWith(expect.anything(), 'r1', 3)
  })

  it('verifies the section from its handle with the row key and gate', () => {
    const { cell, props } = renderCell({ isSectionEnd: true })
    fireEvent.click(cell.querySelector('span')!)
    expect(props.onSectionVerify).toHaveBeenCalledWith('r1', 5)
    expect(props.onCellClick).not.toHaveBeenCalled()
  })
})
