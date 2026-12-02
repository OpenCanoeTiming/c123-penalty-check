/**
 * The view-model: a pure function from the store to what the tablet shell renders. In #181 the race
 * list, the Phase choice and the grid's rows with bib and start order; the rest of a row is #196.
 */
import type { Attempt } from '@opencanoetiming/c123-contract'
import type { StoreState } from '../store/store'
import { choosePhase } from './phaseChoice'
import { listRaces } from './races'
import type { TabletPolicy } from './tabletPolicy'
import type { GridCourse, GridRow, TabletContent, TabletView } from './tabletView'

/** What the judge has chosen on this tablet. */
export type TabletSelection = {
  /** The Phase the judge picked, remembered while that Phase is listed; null when none. */
  judgeChoice: string | null
}

const startOrder = (a: Attempt) => (a.startOrder.state === 'known' ? a.startOrder.value : null)

function byStartOrder(a: Attempt, b: Attempt): number {
  const sa = startOrder(a)
  const sb = startOrder(b)
  if (sa !== null && sb !== null && sa !== sb) return sa - sb
  if (sa === null && sb !== null) return 1
  if (sa !== null && sb === null) return -1
  return a.bib.localeCompare(b.bib, undefined, { numeric: true })
}

function toRow(attempt: Attempt, gateCount: number): GridRow {
  return {
    key: attempt.attemptId,
    bib: attempt.bib,
    name: '',
    startOrder: startOrder(attempt),
    rank: null,
    resultText: '',
    penaltyText: '',
    gates: Array<null>(gateCount).fill(null),
    disabled: true,
    gateStates: Array.from({ length: gateCount }, () => ({ check: 'plain' as const, openFlag: null, write: null })),
  }
}

/** The course the selected Phase runs on, or null while it is not known. */
function courseOf(state: StoreState, phaseId: string): GridCourse | null {
  const courseId = state.phases[phaseId].courseId
  const course = courseId.state === 'known' ? state.courses[courseId.value] : undefined
  if (course === undefined || course.gates.state !== 'known') return null
  return { gates: course.gates.value.map((g) => ({ number: g.number, upstream: g.kind === 'upstream' })) }
}

function content(state: StoreState, raceCount: number, selected: string | null): TabletContent {
  if (raceCount === 0) return { kind: 'none', reason: 'no-races' }
  if (selected === null) return { kind: 'none', reason: 'select-race' }
  const attempts = Object.values(state.attempts).filter((a) => a.phaseId === selected)
  if (attempts.length === 0) return { kind: 'none', reason: 'no-competitors' }
  const course = courseOf(state, selected)
  if (course === null) return { kind: 'none', reason: 'loading-course' }
  // The gate cells stay empty until the row contents come (#196).
  const rows = attempts.sort(byStartOrder).map((a) => toRow(a, course.gates.length))
  return { kind: 'grid', course, rows }
}

/** The TabletView of `store`; a null store is a tablet still connecting. */
export function selectTabletView(store: StoreState | null, selection: TabletSelection, policy: TabletPolicy): TabletView {
  const empty = { progress: { checked: 0, total: 0, openFlags: 0 }, writes: [], verification: { state: 'pending' } as const }
  if (store === null) {
    return { connection: 'connecting', races: [], selectedRaceId: null, content: { kind: 'none', reason: 'connecting' }, ...empty }
  }
  const races = listRaces(store, policy)
  const selectedRaceId = choosePhase(
    store,
    selection.judgeChoice,
    races.map((r) => r.id)
  )
  return {
    connection: 'connected',
    races,
    selectedRaceId,
    content: content(store, races.length, selectedRaceId),
    ...empty,
  }
}
