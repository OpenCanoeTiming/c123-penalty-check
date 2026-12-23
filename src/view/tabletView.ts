/**
 * Presentation types the tablet's components render.
 *
 * The components import these and no wire type: the view-model turns its
 * source into these shapes, and the components only lay them out.
 */

import type { PenaltyValue } from '../types/scoring'
import type { Writability } from '../write/writable'

/** Verification state of one gate cell, loudest first. Doubles as its CSS class name. */
export type GateCheckState = 'flagged' | 'stale' | 'verified' | 'plain'

/**
 * State of a penalty write on one gate cell: the target of a `pending` write (this tablet's or
 * another's), of a correction waiting for its run to close, or neither. The value the cell shows is
 * the server's either way.
 */
export type GateWriteState = 'pending' | 'waiting-for-close' | null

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
  /** Whether a penalty write is offered for the row, and why not; absent when a row is built without it. */
  writable?: Writability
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

/** State of the connection to the server. */
export type ConnectionView = 'disconnected' | 'connecting' | 'connected' | 'error'

/** Why there is no grid to show, in the order these are checked. */
export type NoGridReason =
  | 'connecting'
  | 'no-event'
  | 'disconnected'
  | 'no-races'
  | 'select-race'
  | 'no-competitors'
  | 'loading-course'
  | 'no-course'

/** The main area: the grid of the selected race, or the reason there is none. */
export type TabletContent =
  | { kind: 'grid'; course: GridCourse; rows: GridRow[] }
  | { kind: 'none'; reason: NoGridReason }

/** Whether verification is available, and why not when it is not. */
export type VerificationView =
  | { state: 'available' }
  | { state: 'pending' }
  | { state: 'unavailable'; reason: string }

/**
 * Status of an entry in the corrections list: a write of this tablet's own by its
 * WriteRequest's status, or a correction that did not become a write. A confirmed write is not listed.
 */
export type WriteEntryStatus = 'pending' | 'mismatched' | 'superseded' | 'waiting-for-close' | 'refused'

/** What the judge can do with an entry. */
export type WriteEntryAction = 'send-again' | 'dismiss' | 'withdraw'

/** One entry of the corrections list. */
export interface WriteView {
  id: string
  status: WriteEntryStatus
  /** The row the entry is about; null when its Attempt is not held. */
  rowKey: string | null
  bib: string
  /** The target gate and the requested value; null where the source does not carry them. */
  gate: number | null
  value: number | null
  /** The entry is a clear of the gate (`value: null` requested), not an entry without a value. */
  clear?: true
  /** The status as the judge reads it. */
  text: string
  actions: WriteEntryAction[]
}

/** What the judge's gate groups are kept under: the event, and the course of the selected Phase. */
export interface GateGroupScope {
  eventId: string | null
  /** Null when the Phase's course is not known. */
  courseId: string | null
  /** `sectorEndsAfterGate` of that course; null while it is not known. */
  sectorEnds: number[] | null
}

/** Everything the tablet shell renders. */
export interface TabletView {
  connection: ConnectionView
  /** While the data stands during an outage: when its last message arrived, on the Clock; otherwise null. */
  staleSince: number | null
  races: RaceOption[]
  selectedRaceId: string | null
  gateGroupScope: GateGroupScope
  content: TabletContent
  /** Check progress of the selected race; zeros when there is none. */
  progress: CheckProgressView
  writes: WriteView[]
  verification: VerificationView
}

/**
 * Everything the tablet shell can ask for. Grid actions name a row by its
 * key and act on the selected race; the flag actions carry the race the
 * dialog was opened in, since a dialog can outlive the selection.
 */
export interface TabletActions {
  selectRace: (raceId: string) => void
  submitPenalty: (rowKey: string, gate: number, value: PenaltyValue) => void
  toggleCheck: (rowKey: string, gate: number) => void
  verifySection: (rowKey: string, gates: number[]) => void
  /** Resolves to null on success, or to the reason to show the operator. */
  raiseFlag: (
    raceId: string,
    rowKey: string,
    gate: number,
    comment: string,
    suggestedValue?: number | null
  ) => Promise<string | null>
  /** The flag dialog was closed: a later flag on the gate is a new attempt with a new key. */
  abandonFlag: (rowKey: string, gate: number) => void
  /** Resolves to null on success, or to the reason to show the operator. */
  resolveFlag: (raceId: string, flagId: string, resolution?: string) => Promise<string | null>
  /** An action on an entry of the corrections list; absent where the entries offer none. */
  writeAction?: (entryId: string, action: WriteEntryAction) => void
}
