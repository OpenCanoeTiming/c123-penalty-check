/**
 * The grid's rows: one per Attempt of the selected Phase, every value as the server delivers it
 * (CLIENT-OBLIGATIONS L39-L41, L68-L70, L75, L77, L84, L86). The tablet computes no finish, no
 * penalty sum and no rank; a retraction, a contradicted finish or a new run shows as the fields say.
 */
import type { Attempt } from '@opencanoetiming/c123-contract'
import type { StoreState } from '../store/store'
import type { ResultsSortOption } from '../types/ui'
import type { Correction } from '../write/corrections'
import { writable } from '../write/writable'
import { gateStatesOf } from './gateState'
import { markLabel } from './labels'
import type { GridCourse, GridRow } from './tabletView'
import { cellWriteState } from './writes'

const startOrder = (a: Attempt) => (a.startOrder.state === 'known' ? a.startOrder.value : null)
const placement = (a: Attempt) => (a.placement.state === 'known' ? a.placement.value : null)

/** Who raced: the name of the Entry `entry` points to now; empty while that Entry is not held. */
function nameOf(state: StoreState, attempt: Attempt): string {
  if (attempt.entry.state !== 'known') return ''
  const name = state.entries[attempt.entry.value.entryId]?.displayName
  return name?.state === 'known' ? name.value : ''
}

/** The run's own time, in today's format. */
const formatTime = (seconds: number) => `${seconds.toFixed(2)}s`

/** The delivered penalty sum; a known 0 stays visible, unlike no sum at all. */
/** A clean run (0 s) leaves the column empty, as the legacy tablet did. */
const formatPenalty = (seconds: number) => (seconds === 0 ? '' : `+${seconds}`)

/** The result column: a mark for a no-result, the run's own time for a duration, else empty. */
function resultTextOf(attempt: Attempt): string {
  if (attempt.outcome.state !== 'known') return ''
  const outcome = attempt.outcome.value
  if (outcome.kind === 'no-result') return markLabel(outcome.status)
  if (outcome.kind === 'duration') return formatTime(outcome.runSeconds)
  return ''
}

/** The penalty column: `outcome.penaltySeconds` as delivered, never a sum of the cells. */
function penaltyTextOf(attempt: Attempt): string {
  if (attempt.outcome.state !== 'known') return ''
  const outcome = attempt.outcome.value
  return outcome.kind === 'duration' || outcome.kind === 'running' ? formatPenalty(outcome.penaltySeconds) : ''
}

/** The cells by the course's gate numbers; `null` an empty cell; all empty while `gates` is not known. */
function gatesOf(attempt: Attempt, course: GridCourse): (number | null)[] {
  const gates = attempt.gates.state === 'known' ? attempt.gates.value : []
  return course.gates.map((g) => gates.find((cell) => cell.number === g.number)?.penalty ?? null)
}

/** One row of the grid; a cell's write state from the store's writes and this tablet's `corrections`. */
export function toGridRow(
  state: StoreState,
  attempt: Attempt,
  course: GridCourse,
  corrections: readonly Correction[] = []
): GridRow {
  const outcome = attempt.outcome.state === 'known' ? attempt.outcome.value : null
  return {
    key: attempt.attemptId,
    bib: attempt.bib,
    name: nameOf(state, attempt),
    startOrder: startOrder(attempt),
    rank: placement(attempt)?.rank ?? null,
    resultText: resultTextOf(attempt),
    penaltyText: penaltyTextOf(attempt),
    gates: gatesOf(attempt, course),
    disabled: outcome?.kind === 'no-result',
    gateStates: gateStatesOf(state, attempt, course).map((g, i) => ({
      ...g,
      write: cellWriteState(state, attempt, course.gates[i].number, corrections),
    })),
    writable: writable(state, attempt.attemptId),
  }
}

const byBib = (a: Attempt, b: Attempt) => a.bib.localeCompare(b.bib, undefined, { numeric: true })

function byStartOrder(a: Attempt, b: Attempt): number {
  const sa = startOrder(a)
  const sb = startOrder(b)
  if (sa !== null && sb !== null && sa !== sb) return sa - sb
  if (sa === null && sb !== null) return 1
  if (sa !== null && sb === null) return -1
  return byBib(a, b)
}

/** By the delivered order; unplaced rows last, by start order. */
function byPlacement(a: Attempt, b: Attempt): number {
  const pa = placement(a)
  const pb = placement(b)
  if (pa !== null && pb !== null && pa.order !== pb.order) return pa.order - pb.order
  if (pa === null && pb !== null) return 1
  if (pa !== null && pb === null) return -1
  return byStartOrder(a, b)
}

const ORDER: Record<ResultsSortOption, (a: Attempt, b: Attempt) => number> = {
  startOrder: byStartOrder,
  rank: byPlacement,
  bib: byBib,
}

/** The rows of `attempts`, in the order the judge chose. */
export function toGridRows(
  state: StoreState,
  attempts: Attempt[],
  course: GridCourse,
  sortBy: ResultsSortOption,
  corrections: readonly Correction[] = []
): GridRow[] {
  return [...attempts].sort(ORDER[sortBy]).map((a) => toGridRow(state, a, course, corrections))
}
