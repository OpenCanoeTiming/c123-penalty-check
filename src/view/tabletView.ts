/**
 * Presentation types the tablet's components render.
 *
 * The components import these and no wire type: whatever produces the data
 * (today the legacy adapter, later the view-model) turns its source into
 * these shapes, and the components only lay them out.
 */

/** Verification state of one gate cell, loudest first. Doubles as its CSS class name. */
export type GateCheckState = 'flagged' | 'stale' | 'verified' | 'plain'

/**
 * State of a penalty write on one gate cell. Nothing fills it yet: the write
 * path brings its statuses later, until then every cell carries `null`.
 */
export type GateWriteState = null

/** A flag on a gate, as the context menu and the flag dialog show it. */
export interface FlagView {
  id: string
  comment: string
  suggestedValue?: number | null
  resolved: boolean
}

/** What the grid shows for one gate of one row, beyond the penalty value. */
export interface GridGateState {
  check: GateCheckState
  /** The gate's open flag, or null when it has none. */
  openFlag: FlagView | null
  write: GateWriteState
}

/** One row of the penalty grid, in the order the grid shows it. */
export interface GridRow {
  /** Opaque identity of the row; every grid callback passes it back. */
  key: string
  bib: string
  name: string
  startOrder: number | null
  rank: number | null
  /** The result time as shown, or the row's status mark. */
  resultText: string
  /** The penalty sum as shown, empty when there is none to show. */
  penaltyText: string
  /** Penalty value per gate, by gate position; null for an empty gate. */
  gates: (number | null)[]
  /** A row that takes no penalty (a status mark instead of a result). */
  disabled: boolean
  /** Per gate position: check state, open flag, write state. */
  gateStates: GridGateState[]
}

/** One gate of the course. */
export interface GridGate {
  number: number
  upstream: boolean
}

/** The course the grid lays its columns out from. */
export interface GridCourse {
  gates: GridGate[]
}

/** Verification counts of one race. */
export interface CheckProgressView {
  checked: number
  total: number
  /** Open flags on gates that count toward progress. */
  openFlags: number
}

/** One race in the race selector. */
export interface RaceOption {
  id: string
  label: string
  running: boolean
  /**
   * Check progress; 'not-loaded' when the race's results are not loaded yet;
   * null when no indicator is shown at all.
   */
  progress: CheckProgressView | 'not-loaded' | null
}
