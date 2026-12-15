/**
 * useCellInteraction Hook
 *
 * Handles complex cell interaction patterns:
 * - Multi-tap detection (single, double, triple, quadruple)
 */

import { useCallback, useRef } from 'react'
import { useClock } from '../clock/clockContext'
import type { TimerHandle } from '../clock/clock'

// Timing constants
const MULTI_TAP_DELAY = 300 // Max time between taps to count as multi-tap

interface TapState {
  count: number
  row: string
  col: number
  timer: TimerHandle | null
}

/**
 * Hook that tracks multi-tap (click) count for cells.
 *
 * Returns a click handler that tracks rapid consecutive clicks on the same cell (the attempt's row key and the column, so a re-sort
 * between two taps never makes two athletes one cell)
 * and calls onTapComplete with the final count after the delay.
 *
 * @param onTapComplete - Called with (count, rowKey, col) after tap sequence completes
 */
export function useMultiTap(
  onTapComplete: (count: number, row: string, col: number) => void
) {
  const clock = useClock()
  const tapState = useRef<TapState>({ count: 0, row: '', col: -1, timer: null })

  const handleClick = useCallback(
    (row: string, col: number) => {
      const state = tapState.current

      // If clicking same cell, increment count
      if (state.row === row && state.col === col) {
        state.count++
        if (state.timer) {
          clock.clearTimeout(state.timer)
        }
      } else {
        // Different cell - process previous if any, then reset
        if (state.count > 0 && state.timer) {
          clock.clearTimeout(state.timer)
          onTapComplete(state.count, state.row, state.col)
        }
        state.count = 1
        state.row = row
        state.col = col
      }

      // Set timer to process taps after delay
      state.timer = clock.setTimeout(() => {
        onTapComplete(state.count, state.row, state.col)
        state.count = 0
        state.row = ''
        state.col = -1
        state.timer = null
      }, MULTI_TAP_DELAY)
    },
    [onTapComplete, clock]
  )

  return handleClick
}
