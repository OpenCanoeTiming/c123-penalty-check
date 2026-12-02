// The step loop over a fixture (TEST-ARCHITECTURE §3.3 step 3), shared by the tier-3 harness and the
// fixture source so the two stay in step. It holds no clock: the caller waits `gapToNext` (the harness
// by advancing its fake clock, the fixture source through its Clock), then calls `apply`.
import type {
  ClassEntriesResponse,
  ClassPhasesResponse,
  ClassStandingsResponse,
  EventCurrentResponse,
  OnCourseResponse,
  PhaseAttemptsResponse,
  PhaseChecksResponse,
  WsMessage,
} from '@opencanoetiming/c123-contract'
import { applyMessage, hydrate, type Hydration, type StoreState } from '../store/store'
import type { Fixture } from './harness'

/**
 * The store's hydration from a hydration step's §7.1 bodies, keyed by their GET path, as the handshake
 * reads them. Throws on a path the store does not hydrate from, or a missing event or on-course body.
 */
export function hydrationFrom(fixtureId: string, responses: Record<string, unknown>): Hydration {
  let event: EventCurrentResponse | undefined
  let onCourse: OnCourseResponse | undefined
  const phases: ClassPhasesResponse[] = []
  const entries: ClassEntriesResponse[] = []
  const attempts: PhaseAttemptsResponse[] = []
  const standings: ClassStandingsResponse[] = []
  const checks: PhaseChecksResponse[] = []
  for (const [path, body] of Object.entries(responses)) {
    if (path === '/api/events/current') event = body as EventCurrentResponse
    else if (path === '/api/oncourse') onCourse = body as OnCourseResponse
    else if (/^\/api\/classes\/[^/]+\/phases$/.test(path)) phases.push(body as ClassPhasesResponse)
    else if (/^\/api\/classes\/[^/]+\/entries$/.test(path)) entries.push(body as ClassEntriesResponse)
    else if (/^\/api\/classes\/[^/]+\/standings$/.test(path)) standings.push(body as ClassStandingsResponse)
    else if (/^\/api\/phases\/[^/]+\/attempts$/.test(path)) attempts.push(body as PhaseAttemptsResponse)
    else if (/^\/api\/phases\/[^/]+\/checks$/.test(path)) checks.push(body as PhaseChecksResponse)
    else throw new Error(`fixture ${fixtureId}: the hydration step has a response under ${path}, which the store does not hydrate from`)
  }
  if (!event) throw new Error(`fixture ${fixtureId}: the hydration step needs /api/events/current`)
  if (!onCourse) throw new Error(`fixture ${fixtureId}: the hydration step needs /api/oncourse`)
  return { event, phases, entries, attempts, standings, onCourse, checks }
}

export type Stepper = {
  readonly state: StoreState
  readonly done: boolean
  /** Milliseconds from the previous step's observedAt to the next one's. */
  readonly gapToNext: number
  /** Applies the next delta as the transport would and returns the new state. */
  apply(): StoreState
}

/** Starts from the hydration step's store. */
export function createStepper(fixture: Fixture): Stepper {
  const [hydration, ...deltas] = fixture.steps
  let state = hydrate(hydrationFrom(fixture.fixtureId, hydration.responses))
  let previousAt = hydration.observedAt
  let index = 0

  const pending = () => {
    if (index >= deltas.length) throw new Error(`fixture ${fixture.fixtureId}: no step left`)
    return deltas[index]
  }

  return {
    get state() {
      return state
    },
    get done() {
      return index >= deltas.length
    },
    get gapToNext() {
      return Date.parse(pending().observedAt) - Date.parse(previousAt)
    },
    apply() {
      const { observedAt, ...message } = pending()
      index++
      previousAt = observedAt
      state = applyMessage(state, message as WsMessage) // the wire message carries no observedAt
      return state
    },
  }
}
