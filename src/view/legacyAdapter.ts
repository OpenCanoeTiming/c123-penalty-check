/**
 * Temporary bridge from the legacy wire data to the presentation types in
 * tabletView.ts. The only place that still parses a gate string, sums gate
 * penalties, orders the rows and turns the schedule into race options.
 * Deleted with the legacy path.
 */

import type { C123RaceConfigData, C123ResultRow } from '../types/c123server'
import type { FlagEntry, GateCheckStatus } from '../types/checks'
import type { ResultsSortOption } from '../types/ui'
import type { ProcessedRace } from '../hooks/useSchedule'
import type { PendingOperation } from '../hooks/useScoring'
import { parseResultsGatesString } from '../utils/gates'
import type {
  CheckProgressView,
  ConnectionView,
  FlagView,
  GridCourse,
  GridGateState,
  GridRow,
  NoGridReason,
  RaceOption,
  VerificationView,
  WriteView,
} from './tabletView'

/** Per-gate verification lookups; omitted when verification is unavailable. */
export interface LegacyGateSources {
  /** Check state of a gate, given its live value. */
  checkState?: (bib: string, gate: number, liveValue: number | null) => GateCheckStatus
  /** The gate's open flag, or null. */
  openFlag?: (bib: string, gate: number) => FlagEntry | null
}

/** The row key is the bib on the legacy path. */
export function bibOfRowKey(key: string): string {
  return key
}

export function toFlagView(flag: FlagEntry): FlagView {
  return {
    id: flag.id,
    comment: flag.comment,
    suggestedValue: flag.suggestedValue,
    resolved: flag.resolved,
  }
}

export function toGridCourse(config: C123RaceConfigData | null): GridCourse {
  const nrGates = config?.nrGates ?? 0
  const gateConfig = config?.gateConfig ?? ''
  return {
    gates: Array.from({ length: nrGates }, (_, i) => ({
      number: i + 1,
      upstream: gateConfig[i] === 'R',
    })),
  }
}

function formatTime(seconds: number | null): string {
  if (seconds == null) return ''
  return `${seconds.toFixed(2)}s`
}

function penaltyTotalText(gates: (number | null)[]): string {
  const total = gates.reduce<number>((sum, p) => sum + (p ?? 0), 0)
  if (total === 0) return ''
  return `+${total}`
}

function sortRows(rows: C123ResultRow[], sortBy: ResultsSortOption): C123ResultRow[] {
  const sorted = [...rows]
  switch (sortBy) {
    case 'startOrder':
      sorted.sort((a, b) => (a.startOrder ?? 999) - (b.startOrder ?? 999))
      break
    case 'bib':
      sorted.sort((a, b) => parseInt(a.bib) - parseInt(b.bib))
      break
    case 'rank':
    default:
      sorted.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999))
      break
  }
  return sorted
}

/**
 * Grid rows from results rows, in display order, with a gate state for each
 * of the course's `nrGates` gates.
 */
export function toGridRows(
  rows: C123ResultRow[],
  sortBy: ResultsSortOption,
  nrGates: number,
  sources: LegacyGateSources = {}
): GridRow[] {
  return sortRows(rows, sortBy).map((row) => {
    const gates = parseResultsGatesString(row.gates)
    const disabled = !!row.status
    const gateStates: GridGateState[] = Array.from({ length: nrGates }, (_, i) => {
      const gate = i + 1
      const flag = sources.openFlag?.(row.bib, gate) ?? null
      return {
        check: sources.checkState?.(row.bib, gate, gates[i] ?? null) ?? 'plain',
        openFlag: flag ? toFlagView(flag) : null,
        write: null,
      }
    })
    return {
      key: row.bib,
      bib: row.bib,
      name: row.name,
      startOrder: row.startOrder ?? null,
      rank: row.rank ?? null,
      resultText: disabled
        ? (row.status ?? '')
        : formatTime(row.time ? parseFloat(row.time) : null),
      penaltyText: disabled ? '' : penaltyTotalText(gates),
      gates,
      disabled,
      gateStates,
    }
  })
}

/**
 * Race options from the processed schedule. Without `getRaceCheckState` no
 * option shows an indicator; a race it reports as null is not loaded.
 */
export function toRaceOptions(
  races: ProcessedRace[],
  getRaceCheckState?: (raceId: string) => CheckProgressView | null
): RaceOption[] {
  return races.map((race) => {
    let progress: RaceOption['progress'] = null
    if (getRaceCheckState) {
      progress = getRaceCheckState(race.raceId) ?? 'not-loaded'
    }
    return {
      id: race.raceId,
      label: race.displayTitle,
      running: race.isRunning,
      progress,
    }
  })
}

/** What the legacy path knows about the grid's inputs. */
export interface LegacyGridInputs {
  connection: ConnectionView
  raceCount: number
  raceSelected: boolean
  rowCount: number
  courseKnown: boolean
}

/** Why there is no grid, or null when there is one to show. */
export function toNoGridReason(inputs: LegacyGridInputs): NoGridReason | null {
  if (inputs.connection === 'connecting') return 'connecting'
  if (inputs.connection === 'disconnected' || inputs.connection === 'error') return 'disconnected'
  if (inputs.raceCount === 0) return 'no-races'
  if (!inputs.raceSelected) return 'select-race'
  if (inputs.rowCount === 0) return 'no-competitors'
  if (!inputs.courseKnown) return 'loading-course'
  return null
}

export function toVerificationView(
  available: boolean,
  loading: boolean,
  unavailableReason: { message: string } | null
): VerificationView {
  if (available) return { state: 'available' }
  if (loading) return { state: 'pending' }
  return {
    state: 'unavailable',
    reason: unavailableReason?.message ?? 'This server does not support penalty verification.',
  }
}

export function toWriteViews(pending: Map<string, PendingOperation>): WriteView[] {
  return Array.from(pending.values(), (operation) => ({
    id: operation.id,
    status: 'pending' as const,
    rowKey: null,
    bib: operation.bib,
    gate: null,
    value: null,
    text: 'pending',
    actions: [],
  }))
}
