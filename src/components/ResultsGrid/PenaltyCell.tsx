import { memo } from 'react'
import type { GateCheckState, GateWriteState } from '../../view/tabletView'
import styles from './ResultsGrid.module.css'

/** Props for memoized PenaltyCell component */
interface PenaltyCellProps {
  /** This cell's own value: null when the gate has none */
  penalty: number | null
  colIndex: number
  gateNumber: number
  rowKey: string
  competitorBib: string
  isReverse: boolean
  isFocused: boolean
  isColFocus: boolean
  isRowFocus: boolean
  isBoundary: boolean
  /** This gate is the last gate of a section (independent of isBoundary - see sectionEndGates) */
  isSectionEnd: boolean
  checkState: GateCheckState
  writeState: GateWriteState
  readOnly: boolean
  onCellClick: (e: React.MouseEvent, rowKey: string, colIndex: number) => void
  onMouseDown: (e: React.MouseEvent, rowKey: string, colIndex: number) => void
  onMouseUp: () => void
  onMouseLeave: () => void
  onTouchStart: (
    e: React.TouchEvent,
    rowKey: string,
    colIndex: number
  ) => void
  onTouchEnd: () => void
  onContextMenu: (
    e: React.MouseEvent,
    rowKey: string,
    colIndex: number
  ) => void
  /** Verify the whole section ending at this gate - the click counterpart to Shift+Space */
  onSectionVerify: (rowKey: string, gate: number) => void
}

/** Memoized penalty cell - only re-renders when its specific props change */
export const PenaltyCell = memo(function PenaltyCell({
  penalty: pen,
  colIndex,
  gateNumber,
  rowKey,
  competitorBib,
  isReverse,
  isFocused,
  isColFocus,
  isRowFocus,
  isBoundary,
  isSectionEnd,
  checkState,
  writeState,
  readOnly,
  onCellClick,
  onMouseDown,
  onMouseUp,
  onMouseLeave,
  onTouchStart,
  onTouchEnd,
  onContextMenu,
  onSectionVerify,
}: PenaltyCellProps) {
  // Build class name based on penalty value
  let className = styles.penaltyCell
  let value = ''
  let penaltyLabel = 'empty'

  if (pen === 0) {
    className += ` ${styles.penaltyClear}`
    value = '0'
    penaltyLabel = 'clear'
  } else if (pen === 2) {
    className += ` ${styles.penaltyTouch}`
    value = '2'
    penaltyLabel = '2 seconds touch'
  } else if (pen === 50) {
    className += ` ${styles.penaltyMiss}`
    value = '50'
    penaltyLabel = '50 seconds miss'
  } else if (typeof pen === 'number') {
    // Any other delivered value (a team boat's member sum, e.g. 4, 52, 100) is shown as it is.
    className += ` ${styles.penaltyOther}`
    value = String(pen)
    penaltyLabel = `${pen} seconds`
  } else {
    className += ` ${styles.penaltyEmpty}`
  }

  if (isReverse) {
    className += ` ${styles.penaltyReverse}`
  }

  // Focus states
  if (isFocused) {
    className += ` ${styles.penaltyCellFocused}`
  } else if (isColFocus) {
    className += ` ${styles.penaltyCellColFocus}`
  } else if (isRowFocus) {
    className += ` ${styles.penaltyCellRowFocus}`
  }

  if (isBoundary) {
    className += ` ${styles.penaltyBoundary}`
  }

  // Verification state - flagged > stale > verified > plain (loudest first)
  if (checkState !== 'plain') className += ` ${styles[checkState]}`

  // Build aria-label: "Gate 5, Bib 10, clear" or "Gate 5, Bib 10, empty"
  // Write state: marked apart from every check state, and named for screen readers.
  let writeLabel = ''
  if (writeState === 'pending') {
    className += ` ${styles.writePending}`
    writeLabel = ', correction pending'
  } else if (writeState === 'waiting-for-close') {
    className += ` ${styles.writeWaiting}`
    writeLabel = ', correction waiting for the run to close'
  }

  const ariaLabel = `Gate ${gateNumber}, Bib ${competitorBib}, ${penaltyLabel}${writeLabel}`

  return (
    <td
      role="gridcell"
      aria-label={ariaLabel}
      aria-readonly={readOnly || undefined}
      tabIndex={isFocused ? 0 : -1}
      className={className}
      onClick={(e) => onCellClick(e, rowKey, colIndex)}
      onMouseDown={(e) => onMouseDown(e, rowKey, colIndex)}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseLeave}
      onTouchStart={(e) => onTouchStart(e, rowKey, colIndex)}
      onTouchEnd={onTouchEnd}
      onContextMenu={(e) => onContextMenu(e, rowKey, colIndex)}
    >
      {value}
      {isSectionEnd && (
        <span
          className={styles.sectionHandle}
          // Not a real button: not focusable, no keyboard activation - the
          // section-verify action is fully reachable via Shift+Space, so
          // this is a redundant mouse/touch shortcut, not its own a11y
          // affordance. Hidden from assistive tech rather than announced as
          // an unusable button; the title tooltip still serves sighted
          // mouse users.
          aria-hidden="true"
          title={`Verify section ending at gate ${gateNumber}`}
          // Stop every pointer-interaction event the cell itself listens
          // for, not just click: mousedown/touchstart bubbling up would
          // otherwise start the cell's long-press timer, which fires the
          // penalty context menu out from under a tap meant to verify a
          // section, and leaves longPressTriggered stuck true (the cell's
          // own onClick guard that clears it never runs, because this
          // handle's click never reaches it - see task-8 review C-2).
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onSectionVerify(rowKey, gateNumber)
          }}
        />
      )}
    </td>
  )
})
