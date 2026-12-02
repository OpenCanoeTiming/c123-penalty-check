/**
 * The view-model: a pure function from the store to what the tablet shell renders: the race list,
 * the Phase choice and the grid of the selected Phase.
 */
import type { StoreState } from '../store/store'
import type { ResultsSortOption } from '../types/ui'
import { choosePhase } from './phaseChoice'
import { progressOf } from './progress'
import { listRaces } from './races'
import { toGridRows } from './rows'
import type { TabletPolicy } from './tabletPolicy'
import type { CheckProgressView, GridCourse, RaceOption, TabletContent, TabletView } from './tabletView'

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

const attemptsOf = (state: StoreState, phaseId: string) =>
  Object.values(state.attempts).filter((a) => a.phaseId === phaseId)

/** A race's check progress; 'not-loaded' while its course is not known. */
function raceProgress(state: StoreState, phaseId: string, policy: TabletPolicy): RaceOption['progress'] {
  const course = courseOf(state, phaseId)
  if (course === null) return 'not-loaded'
  if (course === 'not-configured') return null
  return progressOf(state, attemptsOf(state, phaseId), course, policy)
}

const NO_PROGRESS: CheckProgressView = { checked: 0, total: 0, openFlags: 0 }

function content(
  state: StoreState,
  raceCount: number,
  selected: string | null,
  sortBy: ResultsSortOption
): TabletContent {
  if (raceCount === 0) return { kind: 'none', reason: 'no-races' }
  if (selected === null) return { kind: 'none', reason: 'select-race' }
  const attempts = attemptsOf(state, selected)
  if (attempts.length === 0) return { kind: 'none', reason: 'no-competitors' }
  const course = courseOf(state, selected)
  if (course === null) return { kind: 'none', reason: 'loading-course' }
  if (course === 'not-configured') return { kind: 'none', reason: 'no-course' }
  return { kind: 'grid', course, rows: toGridRows(state, attempts, course, sortBy) }
}

function progressOfSelected(races: RaceOption[], selected: string | null): CheckProgressView {
  const progress = races.find((r) => r.id === selected)?.progress
  return typeof progress === 'object' && progress !== null ? progress : NO_PROGRESS
}

/** The TabletView of `store`; a null store is a tablet still connecting. Rows by `sortBy`. */
export function selectTabletView(
  store: StoreState | null,
  selection: TabletSelection,
  policy: TabletPolicy,
  sortBy: ResultsSortOption = 'startOrder'
): TabletView {
  const empty = { progress: NO_PROGRESS, writes: [], verification: { state: 'pending' } as const }
  if (store === null) {
    return { connection: 'connecting', races: [], selectedRaceId: null, content: { kind: 'none', reason: 'connecting' }, ...empty }
  }
  const races = listRaces(store, policy).map((r) => ({ ...r, progress: raceProgress(store, r.id, policy) }))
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
    progress: progressOfSelected(races, selectedRaceId),
    writes: [],
    verification: { state: 'available' },
  }
}
