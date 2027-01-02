/**
 * ResultsGrid - 4-quadrant layout with synced scrolling
 *
 * Layout:
 * +------------------------+------------------------+
 * | CORNER (fixed)         | COL HEADERS (h-sync)   |
 * | #, Bib, Name, Time, Pen| Gate numbers           |
 * +------------------------+------------------------+
 * | ROW HEADERS (v-sync)   | CONTENT (scrolls)      |
 * | Competitor info        | Penalty cells          |
 * +------------------------+------------------------+
 */

import {
  useRef,
  useLayoutEffect,
  useEffect,
  useCallback,
  useMemo,
  useState,
  type UIEvent,
} from 'react'
import type { GateGroup } from '../../types/ui'
import type { PenaltyValue } from '../../types/scoring'
import { NOT_WRITABLE_TEXTS } from '../../view/labels'
import type { FlagView, GridCourse, GridRow } from '../../view/tabletView'
import { useClock } from '../../clock/clockContext'
import type { TimerHandle } from '../../clock/clock'
import { useFocusNavigation, useKeyboardInput, useMultiTap } from '../../hooks'
import { sectionGatesFor, sectionEndingAt } from '../../utils'
import { PenaltyContextMenu } from './PenaltyContextMenu'
import { PenaltyCell } from './PenaltyCell'
import styles from './ResultsGrid.module.css'

interface ResultsGridProps {
  /** Rows in display order; each carries its gate values and per-gate states */
  rows: GridRow[]
  course: GridCourse
  activeGateGroup: GateGroup | null
  allGateGroups: GateGroup[]
  onGroupSelect?: (groupId: string | null) => void
  onPenaltySubmit: (rowKey: string, gate: number, value: PenaltyValue) => void
  /** Whether Delete clears a penalty (key and menu entry); `offerClearPenalty` of the tablet's policy; default true. */
  offerClearPenalty?: boolean
  /** Toggle verification of a single gate (Space) */
  onToggleCheck?: (rowKey: string, gate: number) => void
  /** Verify every gate in a section at once (Shift+Space, or the boundary click target) */
  onVerifySection?: (rowKey: string, gates: number[]) => void
  /** Open the create-flag dialog for a gate */
  onAddFlag?: (rowKey: string, gate: number) => void
  /** Open the resolve-flag dialog for an existing flag */
  onResolveFlag?: (flag: FlagView) => void
}

// Scroll constants for auto-scrolling focused cell into view
const SCROLL_PADDING = 4 // Padding when cell is at edge
const SCROLLBAR_WIDTH = 14 // Approximate scrollbar width
const SCROLL_BUFFER = 18 // Extra buffer to ensure visibility

/** Class of a row in the cell table: result mark, read-only, and the loud run-open variant. */
function contentRowClass(row: GridRow, isDisabled: boolean): string | undefined {
  const classes = [
    isDisabled && styles.disabled,
    readOnlyReasonOf(row) !== null && styles.readOnly,
    row.writable && !row.writable.writable && row.writable.reason === 'run-open' && styles.runOpen,
  ].filter(Boolean)
  return classes.length > 0 ? classes.join(' ') : undefined
}

function readOnlyReasonOf(row: GridRow): string | null {
  return row.writable && !row.writable.writable ? NOT_WRITABLE_TEXTS[row.writable.reason] : null
}

// Long press duration for context menu (ms)
const LONG_PRESS_DURATION = 500

// Invisible marker toggled onto repeat identical live-region announcements
// so the text actually changes and gets re-announced (see handleVerifyKeyDown).
// Built from a char code, not a literal, so the source has no invisible
// characters in it.
// Same window as the second digit of 50 in useKeyboardInput
const FIVE_WINDOW = 300
const ZERO_WIDTH_SPACE = String.fromCharCode(8203)
// How long an announcement stays readable next to the cell (ms)
const NOTICE_DURATION = 3000

/** What was last announced, and which announcement it was: two in a row can carry the same text. */
type Announcement = { text: string; count: number }

/**
 * The next announcement. An invisible, inaudible zero-width space is toggled at its end: a screen
 * reader re-announces a repeated message only when the text actually changes.
 */
function announced(prev: Announcement, message: string): Announcement {
  return {
    text: prev.text.endsWith(ZERO_WIDTH_SPACE) ? message : message + ZERO_WIDTH_SPACE,
    count: prev.count + 1,
  }
}

export function ResultsGrid({
  rows: sortedRows,
  course,
  activeGateGroup,
  allGateGroups,
  onGroupSelect,
  onPenaltySubmit,
  offerClearPenalty = true,
  onToggleCheck,
  onVerifySection,
  onAddFlag,
  onResolveFlag,
}: ResultsGridProps) {
  // Refs for scroll sync
  const groupsHeaderRef = useRef<HTMLDivElement>(null)
  const colHeadersRef = useRef<HTMLDivElement>(null)
  const rowHeadersRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    rowKey: string
    col: number
  } | null>(null)

  // Announcement for keyboard actions that intentionally do nothing (e.g.
  // Space on an empty gate) - screen-reader-only, so silence doesn't read as
  // a dropped keystroke
  const [announcement, setAnnouncement] = useState<Announcement>({ text: '', count: 0 })

  const clock = useClock()
  // Every announcement is also shown for a moment next to the focused cell, each for its own full time
  const [expiredNotice, setExpiredNotice] = useState(0)
  useEffect(() => {
    if (announcement.count === 0) return
    const timer = clock.setTimeout(() => setExpiredNotice(announcement.count), NOTICE_DURATION)
    return () => clock.clearTimeout(timer)
  }, [announcement.count, clock])
  const showNotice = announcement.count !== expiredNotice
  // Under the cell focused when it was announced, above it near the lower edge, inside the right edge.
  // It goes with that cell when the grid scrolls and hides while the cell is out of view.
  const noticeRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = noticeRef.current
    const content = contentRef.current
    const cell = content?.querySelector(`.${styles.penaltyCellFocused}`)
    if (!showNotice || !el || !content || !cell) return
    const place = () => {
      const at = cell.getBoundingClientRect()
      const size = el.getBoundingClientRect()
      const edge = content.getBoundingClientRect()
      const below = at.bottom + 6 + size.height < edge.bottom
      el.style.top = `${below ? at.bottom + 6 : at.top - 6 - size.height}px`
      el.style.left = `${Math.max(edge.left + 8, Math.min(at.left, edge.right - size.width - 8))}px`
      const inView =
        at.top >= edge.top - 1 && at.bottom <= edge.bottom + 1 && at.right > edge.left && at.left < edge.right
      el.style.visibility = inView ? 'visible' : 'hidden'
    }
    place()
    content.addEventListener('scroll', place)
    return () => content.removeEventListener('scroll', place)
  }, [showNotice, announcement.count])
  // Long press timer ref
  const longPressTimer = useRef<TimerHandle | null>(null)
  const longPressTriggered = useRef(false)

  // Filter gate groups (exclude 'all' group)
  const customGroups = useMemo(
    () => allGateGroups.filter((g) => g.id !== 'all' && g.gates.length > 0),
    [allGateGroups]
  )
  // The selected group, if it is a real section (never the "all gates" one).
  const activeSection = useMemo(
    () => customGroups.find((g) => g.id === activeGateGroup?.id) ?? null,
    [customGroups, activeGateGroup]
  )

  // Course
  const nrGates = course.gates.length

  // The Course's gate number of a column position (the number the server addresses a gate by)
  const numberAt = useCallback(
    (gateIndex: number) => course.gates[gateIndex]?.number ?? gateIndex + 1,
    [course]
  )

  // Visible gates (filtered by active group)
  const visibleGateIndices = useMemo(() => {
    if (!activeGateGroup || activeGateGroup.gates.length === 0) {
      return Array.from({ length: nrGates }, (_, i) => i)
    }
    return activeGateGroup.gates
      .map((g) => course.gates.findIndex((cg) => cg.number === g))
      .filter((i) => i >= 0)
  }, [activeGateGroup, nrGates, course])

  // Detect group boundaries for visual separators
  const groupBoundaries = useMemo(() => {
    const boundaries = new Set<number>()
    if (customGroups.length === 0) return boundaries

    for (let i = 0; i < visibleGateIndices.length - 1; i++) {
      const currentGate = numberAt(visibleGateIndices[i])
      const nextGate = numberAt(visibleGateIndices[i + 1])

      for (const group of customGroups) {
        const currentInGroup = group.gates.includes(currentGate)
        const nextInGroup = group.gates.includes(nextGate)

        if (currentInGroup && !nextInGroup) {
          boundaries.add(currentGate)
        }
      }
    }

    return boundaries
  }, [visibleGateIndices, customGroups, numberAt])

  // Gates that end a section (the highest gate number in a group), among the
  // currently visible gates - independent of groupBoundaries. groupBoundaries
  // only marks a *separator line* between two differently-grouped adjacent
  // columns, so it never includes the last visible column and is empty
  // whenever a single group is the active filter (nothing differs to the
  // "next" gate because there is no next visible gate at all, or only one
  // group is shown). A section-verify handle has to exist for those cases
  // too - the last group in an unfiltered view, and every gate in a filtered
  // single-group view - or the click route to that section vanishes.
  // While a group is selected only that group's handle is drawn: the other
  // gates are hidden, and a handle must never check gates the judge cannot see.
  const sectionEndGates = useMemo(() => {
    const ends = new Set<number>()
    if (customGroups.length === 0) return ends

    const visibleGateSet = new Set(visibleGateIndices.map(numberAt))
    for (const group of activeSection ? [activeSection] : customGroups) {
      if (group.gates.length === 0) continue
      const lastGate = Math.max(...group.gates)
      if (visibleGateSet.has(lastGate)) {
        ends.add(lastGate)
      }
    }
    return ends
  }, [visibleGateIndices, customGroups, activeSection, numberAt])

  // Focus navigation
  const {
    position,
    setPosition,
    handleKeyDown: handleNavKeyDown,
  } = useFocusNavigation({
    rowCount: sortedRows.length,
    columnCount: visibleGateIndices.length,
  })

  // Focus and the open menu belong to an attempt (the row key), not to a position: the rows are rebuilt
  // and re-sorted on every store update. The hook keeps an index, so the index follows the focused
  // attempt. When that attempt is gone nothing is focused: digits write to nobody until the judge
  // selects a cell or presses an arrow key (which starts from where the row was). undefined = the judge has not
  // moved yet: the initial focus is just the first cell.
  const [focusKey, setFocusKey] = useState<string | null | undefined>(undefined)
  const [seenPosition, setSeenPosition] = useState(position)
  // Own-state adjustment during render, the pattern React allows in place of an effect
  if (seenPosition !== position) {
    setSeenPosition(position)
    setFocusKey(sortedRows[position.row]?.key ?? null) // a click or an arrow key (re)focuses
  } else if (focusKey) {
    const at = sortedRows.findIndex((r) => r.key === focusKey)
    if (at < 0) {
      setFocusKey(null)
      setAnnouncement((prev) =>
        announced(prev, 'The focused row is no longer in the list - select a cell.')
      )
    } else if (at !== position.row) {
      setPosition({ row: at, column: position.column })
    }
  }
  // Timers (the second digit of 50) and handlers read the attempt, never an index of an older render
  const focusKeyRef = useRef<string | null>(null)
  useLayoutEffect(() => {
    focusKeyRef.current =
      focusKey === undefined ? (sortedRows[position.row]?.key ?? null) : focusKey
  }, [focusKey, sortedRows, position.row])
  // The newest rows, for callbacks that run later from an older render (the multi-tap timer)
  const rowsRef = useRef(sortedRows)
  useLayoutEffect(() => {
    rowsRef.current = sortedRows
  }, [sortedRows])
  // The attempt and gate a half-typed 5 was typed on: the 50 is written there, wherever the focus
  // or the row has gone meanwhile, and to nobody when the attempt is gone.
  const fiveTarget = useRef<{ rowKey: string | null; column: number; at: number } | null>(null)
  const focusRow = focusKey === null ? -1 : position.row
  const focusColumn = focusKey === null ? -1 : position.column

  // Announce a refused action
  const announce = useCallback((message: string) => {
    setAnnouncement((prev) => announced(prev, message))
  }, [])

  // Submit penalty for a specific cell. A row the server would not take a write for gets none: the
  // reason is announced instead (CLIENT-OBLIGATIONS L187, L190).
  const submitPenalty = useCallback(
    (rowKey: string | undefined, colIndex: number, value: PenaltyValue) => {
      const row = rowsRef.current.find((r) => r.key === rowKey)
      if (!row) return
      const reason = readOnlyReasonOf(row)
      if (reason !== null) {
        announce(`Bib ${row.bib}: ${reason}`)
        return
      }
      if (value === null) {
        // a clear: only where there is a penalty to cancel (0 is one), and only when it is offered
        if (!offerClearPenalty || row.gates[visibleGateIndices[colIndex]] == null) return
      }
      onPenaltySubmit(row.key, numberAt(visibleGateIndices[colIndex]), value)
    },
    [visibleGateIndices, onPenaltySubmit, numberAt, announce, offerClearPenalty]
  )

  // Keyboard input for penalty values (0, 2, 5; Delete and Backspace clear the gate)
  const { handleKeyDown: handleInputKeyDown } = useKeyboardInput({
    onCancel: () => {
      fiveTarget.current = null // Escape drops the half-typed 5 and the attempt it was bound to
    },
    onPenaltyInput: (value: PenaltyValue) => {
      const target = fiveTarget.current
      fiveTarget.current = null
      if (value === 50 && target) {
        submitPenalty(target.rowKey ?? undefined, target.column, 50)
        return
      }
      submitPenalty(focusKeyRef.current ?? undefined, position.column, value)
    },
  })

  // Space verifies the focused gate; Shift+Space verifies its whole section.
  // Checked ahead of the digit/nav handlers so it can't be shadowed by them.
  const handleVerifyKeyDown = useCallback(
    (e: React.KeyboardEvent): boolean => {
      if (e.key !== ' ') return false
      e.preventDefault()

      const row = sortedRows.find((r) => r.key === focusKeyRef.current)
      if (!row) return true

      const gateIndex = visibleGateIndices[position.column]
      const gate = numberAt(gateIndex)

      if (e.shiftKey) {
        // Shift+Space only ever verifies - it must never be able to toggle a
        // gate (and so a whole section) back to unverified on a stray press.
        // customGroups, not allGateGroups: allGateGroups can carry the
        // synthetic "all gates" pseudo-group (id 'all'), which today has an
        // empty gates array but isn't guaranteed to stay that way - were it
        // ever populated, it sits first in allGroups and .find() would match
        // it before any real section, verifying the entire course on one
        // press. customGroups already excludes it.
        onVerifySection?.(row.key, sectionGatesFor(gate, customGroups, activeSection))
        return true
      }

      if (row.gates[gateIndex] == null) {
        // An empty gate has nothing to verify against the paper protocol -
        // report why instead of silently eating the keystroke.
        announce(`Gate ${gate} is empty - nothing to verify.`)
        return true
      }

      onToggleCheck?.(row.key, gate)
      return true
    },
    [
      sortedRows,
      position.column,
      visibleGateIndices,
      customGroups,
      activeSection,
      numberAt,
      onVerifySection,
      onToggleCheck,
      announce,
    ]
  )

  // Combined keyboard handler
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (handleVerifyKeyDown(e)) return
      if (e.key === '5' || e.key === 'Numpad5') {
        // the first 5 binds the pending value; a second 5 inside the window completes that one
        const now = clock.now()
        if (!fiveTarget.current || now - fiveTarget.current.at > FIVE_WINDOW) {
          fiveTarget.current = { rowKey: focusKeyRef.current, column: position.column, at: now }
        }
      }
      const inputHandled = handleInputKeyDown(e)
      if (!inputHandled) {
        handleNavKeyDown(e)
      }
    },
    [handleVerifyKeyDown, handleInputKeyDown, handleNavKeyDown, clock, position.column]
  )

  // Scroll sync
  const handleContentScroll = useCallback((e: UIEvent<HTMLDivElement>) => {
    const target = e.target as HTMLDivElement
    if (groupsHeaderRef.current) {
      groupsHeaderRef.current.scrollLeft = target.scrollLeft
    }
    if (colHeadersRef.current) {
      colHeadersRef.current.scrollLeft = target.scrollLeft
    }
    if (rowHeadersRef.current) {
      rowHeadersRef.current.scrollTop = target.scrollTop
    }
  }, [])

  // Scroll focused cell into view
  useEffect(() => {
    const content = contentRef.current
    if (!content) return

    const cell = content.querySelector(
      `.${styles.penaltyCellFocused}`
    ) as HTMLElement
    if (!cell) return

    const cellRect = cell.getBoundingClientRect()
    const contentRect = content.getBoundingClientRect()

    let scrollX = 0
    let scrollY = 0

    if (cellRect.left < contentRect.left) {
      scrollX = cellRect.left - contentRect.left - SCROLL_PADDING
    } else if (cellRect.right > contentRect.right - SCROLLBAR_WIDTH) {
      scrollX = cellRect.right - contentRect.right + SCROLL_BUFFER
    }

    if (cellRect.top < contentRect.top) {
      scrollY = cellRect.top - contentRect.top - SCROLL_PADDING
    } else if (cellRect.bottom > contentRect.bottom - SCROLLBAR_WIDTH) {
      scrollY = cellRect.bottom - contentRect.bottom + SCROLL_BUFFER
    }

    if (scrollX !== 0 || scrollY !== 0) {
      content.scrollBy({ left: scrollX, top: scrollY, behavior: 'auto' })
    }
  }, [position])

  // Auto-focus
  const hasRows = sortedRows.length > 0
  useEffect(() => {
    if (hasRows) {
      contentRef.current?.focus()
    }
  }, [hasRows])

  // Verify the section a gate ends - the click counterpart to Shift+Space,
  // bound to the section handle: the selected group when there is one (its
  // handle is the only one drawn), otherwise the section that ends at the gate
  // (see sectionEndGates / isSectionEnd).
  // customGroups, not allGateGroups - see the matching comment in
  // handleVerifyKeyDown.
  const handleSectionVerify = useCallback(
    (rowKey: string, gate: number) => {
      onVerifySection?.(
        rowKey,
        activeSection ? activeSection.gates : sectionEndingAt(gate, customGroups)
      )
    },
    [onVerifySection, customGroups, activeSection]
  )

  // Multi-tap handler: 1=select, 2=0, 3=2, 4=50
  const handleMultiTap = useCallback(
    (count: number, rowKey: string, colIndex: number) => {
      // The row may have moved or gone since the tap: nothing is selected or written for a row that is gone
      const rowIndex = rowsRef.current.findIndex((r) => r.key === rowKey)
      if (rowIndex < 0) return
      // Always select the cell first
      setPosition({ row: rowIndex, column: colIndex })
      contentRef.current?.focus()

      // Apply penalty based on tap count
      switch (count) {
        case 2:
          submitPenalty(rowKey, colIndex, 0)
          break
        case 3:
          submitPenalty(rowKey, colIndex, 2)
          break
        case 4:
          submitPenalty(rowKey, colIndex, 50)
          break
        // case 1: just select (no penalty change)
      }
    },
    [setPosition, submitPenalty]
  )

  // Use multi-tap hook
  const handleCellTap = useMultiTap(handleMultiTap)

  // Handle cell click - now uses multi-tap detection
  const handleCellClick = useCallback(
    (_e: React.MouseEvent, rowKey: string, colIndex: number) => {
      // Ignore if long press was triggered
      if (longPressTriggered.current) {
        longPressTriggered.current = false
        return
      }
      handleCellTap(rowKey, colIndex)
    },
    [handleCellTap]
  )

  // Clear long press timer
  const clearLongPress = useCallback(() => {
    if (longPressTimer.current) {
      clock.clearTimeout(longPressTimer.current)
      longPressTimer.current = null
    }
  }, [clock])

  // Long press / right-click opens context menu
  const openContextMenu = useCallback(
    (rowKey: string, colIndex: number, x: number, y: number) => {
      // The row may have moved or gone since the press: it is found by key in the newest rows
      const rowIndex = rowsRef.current.findIndex((r) => r.key === rowKey)
      if (rowIndex < 0) return
      setPosition({ row: rowIndex, column: colIndex })
      setContextMenu({ x, y, rowKey, col: colIndex })
      longPressTriggered.current = true
    },
    [setPosition]
  )

  // Mouse down - start long press timer
  const handleCellMouseDown = useCallback(
    (e: React.MouseEvent, rowKey: string, colIndex: number) => {
      if (e.button !== 0) return // Only left button
      clearLongPress()
      longPressTriggered.current = false
      longPressTimer.current = clock.setTimeout(() => {
        openContextMenu(rowKey, colIndex, e.clientX, e.clientY)
      }, LONG_PRESS_DURATION)
    },
    [clearLongPress, openContextMenu, clock]
  )

  // Mouse up - clear long press timer
  const handleCellMouseUp = useCallback(() => {
    clearLongPress()
  }, [clearLongPress])

  // Mouse leave - clear long press timer
  const handleCellMouseLeave = useCallback(() => {
    clearLongPress()
  }, [clearLongPress])

  // Touch start - start long press timer
  const handleCellTouchStart = useCallback(
    (e: React.TouchEvent, rowKey: string, colIndex: number) => {
      clearLongPress()
      longPressTriggered.current = false
      const touch = e.touches[0]
      longPressTimer.current = clock.setTimeout(() => {
        openContextMenu(rowKey, colIndex, touch.clientX, touch.clientY)
      }, LONG_PRESS_DURATION)
    },
    [clearLongPress, openContextMenu, clock]
  )

  // Touch end - clear long press timer
  const handleCellTouchEnd = useCallback(() => {
    clearLongPress()
  }, [clearLongPress])

  // Right-click opens context menu
  const handleCellContextMenu = useCallback(
    (e: React.MouseEvent, rowKey: string, colIndex: number) => {
      e.preventDefault()
      openContextMenu(rowKey, colIndex, e.clientX, e.clientY)
    },
    [openContextMenu]
  )

  // Handle context menu selection
  const handleContextMenuSelect = useCallback(
    (value: PenaltyValue) => {
      if (contextMenu) {
        submitPenalty(contextMenu.rowKey, contextMenu.col, value)
      }
    },
    [contextMenu, submitPenalty]
  )

  // Close context menu
  const handleContextMenuClose = useCallback(() => {
    setContextMenu(null)
    contentRef.current?.focus()
  }, [])

  // Handle group click
  const handleGroupClick = useCallback(
    (groupId: string) => {
      if (!onGroupSelect) return
      if (activeGateGroup?.id === groupId) {
        onGroupSelect(null) // Deselect
      } else {
        onGroupSelect(groupId)
      }
    },
    [onGroupSelect, activeGateGroup]
  )

  // Get current cell value for context menu
  const getContextMenuValue = (): PenaltyValue => {
    if (!contextMenu) return null
    const row = sortedRows.find((r) => r.key === contextMenu.rowKey)
    if (!row) return null
    const gateIndex = visibleGateIndices[contextMenu.col]
    const value = row.gates[gateIndex]
    // Cast to PenaltyValue - in practice only 0, 2, 50, or null
    if (value === 0 || value === 2 || value === 50) return value
    return null
  }

  // Row/gate under the context menu, if any - shared by the verify/flag
  // wiring below so each doesn't re-derive them from contextMenu.row/col.
  const contextMenuRow = contextMenu
    ? (sortedRows.find((r) => r.key === contextMenu.rowKey) ?? null)
    : null
  // The attempt the menu was opened on is gone: the menu closes and nothing is written
  const contextMenuGone = contextMenu !== null && contextMenuRow === null
  if (contextMenuGone) setContextMenu(null)
  const contextMenuKey = contextMenuRow?.key ?? null
  const contextMenuGateIndex = contextMenu
    ? visibleGateIndices[contextMenu.col]
    : undefined
  const contextMenuGate =
    contextMenuGateIndex !== undefined ? numberAt(contextMenuGateIndex) : null

  // Whether the context menu's gate shows a penalty to clear (0 is one)
  const contextMenuHasPenalty =
    contextMenuRow !== null &&
    contextMenuGateIndex !== undefined &&
    contextMenuRow.gates[contextMenuGateIndex] != null

  // Whether the context menu's gate can be verified - mirrors
  // handleVerifyKeyDown's own check (raw value, not narrowed to
  // 0/2/50) so the menu and the keyboard agree on team-race gates, which
  // carry cumulative values like 52/100/150 that getContextMenuValue()
  // collapses to null. An empty gate is not verifiable; a 52 gate is not
  // empty.
  const contextMenuCanVerify =
    contextMenuRow !== null && contextMenuGateIndex !== undefined
      ? contextMenuRow.gates[contextMenuGateIndex] != null
      : false

  // Per-gate state under the context menu
  const contextMenuGateState =
    contextMenuRow !== null && contextMenuGateIndex !== undefined
      ? contextMenuRow.gateStates[contextMenuGateIndex]
      : undefined

  if (sortedRows.length === 0 || nrGates === 0) {
    return <div className={styles.gridContainer}>No data</div>
  }

  return (
    <div
      className={styles.gridContainer}
      role="grid"
      aria-label="Penalty grid"
      onKeyDown={handleKeyDown}
      tabIndex={0}
    >
      {/* Screen-reader-only feedback for keyboard actions that intentionally
          do nothing, e.g. Space on an empty gate */}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement.text}
      </div>

      {/* GATE GROUPS - Row 1 (always render for consistent grid) */}
      <div className={styles.groupsCorner}>
        {/* Seen only: the live region above already speaks it */}
        {showNotice && (
          <div ref={noticeRef} key={announcement.count} className={styles.notice} aria-hidden="true" data-testid="grid-notice">
            {announcement.text}
          </div>
        )}
      </div>
      <div className={styles.groupsHeader} ref={groupsHeaderRef}>
        {customGroups.length > 0 &&
          visibleGateIndices.map((gateIndex) => {
            const gateNum = numberAt(gateIndex)
            const group = customGroups.find((g) => g.gates.includes(gateNum))
            const isFirstInGroup = group && group.gates[0] === gateNum
            const isActive = group && activeGateGroup?.id === group.id

            if (isFirstInGroup) {
              return (
                <button
                  key={gateIndex}
                  className={`${styles.groupBtn} ${isActive ? styles.groupBtnActive : ''}`}
                  onClick={() => handleGroupClick(group.id)}
                  style={{ flex: `0 0 ${group.gates.length * 36}px` }}
                  title={`${group.name}: Gates ${group.gates.join(', ')}`}
                >
                  {group.name}
                </button>
              )
            }
            if (group) return null
            return (
              <div
                key={gateIndex}
                className={styles.groupBtn}
                style={{ visibility: 'hidden' }}
              />
            )
          })}
      </div>

      {/* CORNER - Fixed column headers */}
      <div className={styles.corner}>
        <table>
          <thead>
            <tr>
              <th className={styles.colBib}>Bib</th>
              <th className={styles.colName}>Name</th>
              <th className={styles.colTime}>Time</th>
              <th className={styles.colPen}>Pen</th>
            </tr>
          </thead>
        </table>
      </div>

      {/* COLUMN HEADERS - Gate numbers */}
      <div className={styles.colHeaders} ref={colHeadersRef}>
        <table>
          <thead>
            <tr>
              {visibleGateIndices.map((gateIndex, colIndex) => {
                const gateNum = numberAt(gateIndex)
                const isReverse = course.gates[gateIndex]?.upstream ?? false
                const isFocused = colIndex === focusColumn
                const isBoundary = groupBoundaries.has(gateNum)

                let className = ''
                if (isReverse) className += ` ${styles.reverse}`
                if (isFocused) className += ` ${styles.focused}`
                if (isBoundary) className += ` ${styles.boundary}`

                return (
                  <th
                    key={gateIndex}
                    className={className}
                    role="columnheader"
                    aria-label={`Gate ${gateNum}${isReverse ? ' (reverse)' : ''}`}
                  >
                    {gateNum}
                  </th>
                )
              })}
              {/* Spacer for scrollbar */}
              <th className={styles.scrollbarSpacer} />
            </tr>
          </thead>
        </table>
      </div>

      {/* ROW HEADERS - Competitor info */}
      <div className={styles.rowHeaders} ref={rowHeadersRef}>
        <table>
          <tbody>
            {sortedRows.map((row, rowIndex) => {
              const isFocused = rowIndex === focusRow
              const isDisabled = row.disabled
              const reason = readOnlyReasonOf(row)
              const rowClasses = [
                isFocused && styles.focused,
                isDisabled && styles.disabled,
                reason !== null && styles.readOnly,
                row.writable && !row.writable.writable && row.writable.reason === 'run-open' && styles.runOpen,
              ]
                .filter(Boolean)
                .join(' ')

              return (
                <tr
                  key={row.key}
                  className={rowClasses || undefined}
                  role="row"
                  title={reason ?? undefined}
                >
                  <td
                    className={styles.colBib}
                    role="rowheader"
                    aria-label={`Bib ${row.bib}`}
                  >
                    {row.bib}
                  </td>
                  <td className={styles.colName}>{row.name}</td>
                  <td
                    className={`${styles.colTime} ${isDisabled ? styles.colStatus : ''}`}
                  >
                    {row.resultText}
                  </td>
                  <td className={styles.colPen}>{row.penaltyText}</td>
                </tr>
              )
            })}
            {/* Spacer row for scrollbar */}
            <tr className={styles.scrollbarSpacerRow}>
              <td colSpan={4} />
            </tr>
          </tbody>
        </table>
      </div>

      {/* CONTENT - Penalty cells */}
      <div
        className={styles.content}
        ref={contentRef}
        onScroll={handleContentScroll}
        tabIndex={-1}
      >
        <table>
          <tbody>
            {sortedRows.map((row, rowIndex) => {
              const isDisabled = row.disabled
              return (
                <tr
                  key={row.key}
                  className={contentRowClass(row, isDisabled)}
                  title={readOnlyReasonOf(row) ?? undefined}
                >
                  {visibleGateIndices.map((gateIndex, colIndex) => {
                    const gateNum = numberAt(gateIndex)
                    const isFocused =
                      rowIndex === focusRow && colIndex === focusColumn
                    const isColFocus =
                      colIndex === focusColumn && rowIndex !== focusRow
                    const isRowFocus =
                      rowIndex === focusRow && colIndex !== focusColumn
                    const isBoundary = groupBoundaries.has(gateNum)
                    const isSectionEnd = sectionEndGates.has(gateNum)
                    const isReverse = course.gates[gateIndex]?.upstream ?? false

                    return (
                      <PenaltyCell
                        key={gateIndex}
                        penalty={row.gates[gateIndex] ?? null}
                        colIndex={colIndex}
                        gateNumber={gateNum}
                        rowKey={row.key}
                        competitorBib={row.bib}
                        isReverse={isReverse}
                        isFocused={isFocused}
                        isColFocus={isColFocus}
                        isRowFocus={isRowFocus}
                        isBoundary={isBoundary}
                        isSectionEnd={isSectionEnd}
                        checkState={row.gateStates[gateIndex]?.check ?? 'plain'}
                        writeState={row.gateStates[gateIndex]?.write ?? null}
                        readOnly={readOnlyReasonOf(row) !== null}
                        onCellClick={handleCellClick}
                        onMouseDown={handleCellMouseDown}
                        onMouseUp={handleCellMouseUp}
                        onMouseLeave={handleCellMouseLeave}
                        onTouchStart={handleCellTouchStart}
                        onTouchEnd={handleCellTouchEnd}
                        onContextMenu={handleCellContextMenu}
                        onSectionVerify={handleSectionVerify}
                      />
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Context Menu */}
      {contextMenu && !contextMenuGone && (
        <PenaltyContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          currentValue={getContextMenuValue()}
          onSelect={handleContextMenuSelect}
          onClose={handleContextMenuClose}
          checkStatus={
            contextMenuKey && contextMenuGate
              ? (contextMenuGateState?.check ?? 'plain')
              : 'plain'
          }
          canVerify={contextMenuCanVerify}
          readOnlyReason={contextMenuRow ? readOnlyReasonOf(contextMenuRow) : null}
          offerClear={offerClearPenalty}
          canClear={contextMenuHasPenalty}
          openFlag={
            contextMenuKey && contextMenuGate
              ? (contextMenuGateState?.openFlag ?? null)
              : null
          }
          onToggleCheck={() => {
            if (contextMenuKey && contextMenuGate) {
              onToggleCheck?.(contextMenuKey, contextMenuGate)
            }
          }}
          onVerifySection={() => {
            if (contextMenuKey && contextMenuGate) {
              onVerifySection?.(
                contextMenuKey,
                sectionGatesFor(contextMenuGate, customGroups, activeSection)
              )
            }
          }}
          onAddFlag={() => {
            if (contextMenuKey && contextMenuGate) {
              onAddFlag?.(contextMenuKey, contextMenuGate)
            }
          }}
          onResolveFlag={(flag) => onResolveFlag?.(flag)}
        />
      )}
    </div>
  )
}
