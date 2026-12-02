/**
 * The view-model: a pure function from the store to what the tablet shell renders: the race list,
 * the Phase choice and the grid of the selected Phase.
 */
import type { StoreState } from '../store/store'
import type { ResultsSortOption } from '../types/ui'
import { choosePhase } from './phaseChoice'
import { listRaces } from './races'
import { toGridRows } from './rows'
import type { TabletPolicy } from './tabletPolicy'
import type { GridCourse, TabletContent, TabletView } from './tabletView'

/** What the judge has chosen on this tablet. */
export type TabletSelection = {
  /** The Phase the judge picked, remembered while that Phase is listed; null when none. */
  judgeChoice: string | null
}

/**
 * The course the selected Phase runs on; 'not-configured' when the Phase has no course or its course
 * no gates (CONTRACTS §2.12); null while it is not known yet.
 */
function courseOf(state: StoreState, phaseId: string): GridCourse | 'not-configured' | null {
  const courseId = state.phases[phaseId].courseId
  if (courseId.state === 'unavailable') return 'not-configured'
  const course = courseId.state === 'known' ? state.courses[courseId.value] : undefined
  if (course === undefined || course.gates.state === 'not-yet') return null
  if (course.gates.state === 'unavailable') return 'not-configured'
  return { gates: course.gates.value.map((g) => ({ number: g.number, upstream: g.kind === 'upstream' })) }
}

function content(
  state: StoreState,
  raceCount: number,
  selected: string | null,
  sortBy: ResultsSortOption
): TabletContent {
  if (raceCount === 0) return { kind: 'none', reason: 'no-races' }
  if (selected === null) return { kind: 'none', reason: 'select-race' }
  const attempts = Object.values(state.attempts).filter((a) => a.phaseId === selected)
  if (attempts.length === 0) return { kind: 'none', reason: 'no-competitors' }
  const course = courseOf(state, selected)
  if (course === null) return { kind: 'none', reason: 'loading-course' }
  if (course === 'not-configured') return { kind: 'none', reason: 'no-course' }
  return { kind: 'grid', course, rows: toGridRows(state, attempts, course, sortBy) }
}

/** The TabletView of `store`; a null store is a tablet still connecting. Rows by `sortBy`. */
export function selectTabletView(
  store: StoreState | null,
  selection: TabletSelection,
  policy: TabletPolicy,
  sortBy: ResultsSortOption = 'startOrder'
): TabletView {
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
    content: content(store, races.length, selectedRaceId, sortBy),
    ...empty,
  }
}
