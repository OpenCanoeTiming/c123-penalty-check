/**
 * Scoring-specific Types
 *
 * Penalty values and check progress.
 */

// =============================================================================
// Penalty Values
// =============================================================================

/**
 * Valid penalty values in slalom
 * - 0: Clean pass
 * - 2: Touch (2 seconds)
 * - 50: Missed gate (50 seconds)
 * - null: Delete penalty (empty cell)
 */
export type PenaltyValue = 0 | 2 | 50 | null

// =============================================================================
// Protocol Check Types
// =============================================================================

/**
 * Progress statistics for protocol checking
 */
export interface CheckProgress {
  /** Number of checked competitors */
  checked: number
  /** Total number of competitors to check */
  total: number
  /** Percentage complete (0-100) */
  percentage: number
  /** Open flags on gates that count toward progress. */
  openFlags: number
}
