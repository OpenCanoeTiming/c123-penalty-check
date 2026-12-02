// The tablet's domain state and one pure function per input (CONTRACTS §1.6, §7.1, §7.2).
// No React, no timers, no network: the caller fetches, buffers by seq and renders.
import type {
  Attempt,
  Class,
  ClassEntriesResponse,
  ClassPhasesResponse,
  ClassStandingsResponse,
  Course,
  EventCurrentResponse,
  OnCourseResponse,
  OnsiteEntry,
  OnsiteEvent,
  Phase,
  PhaseAttemptsResponse,
  PhaseChecksResponse,
  Standing,
  Timestamp,
  WsMessage,
} from '@opencanoetiming/c123-contract'
import { applyCheck, applyFlag, hydrateWorkflow, putWrite, type WorkflowState } from './workflow'

export type OnCourseSet = {
  attemptIds: string[] // upstream's order, as sent
  featuredByUpstream: string | null
  asOf: Timestamp | null
}

export type StoreState = WorkflowState & {
  event: OnsiteEvent | null
  classes: Readonly<Record<string, Class>> // by classId
  courses: Readonly<Record<string, Course>> // by courseId
  phases: Readonly<Record<string, Phase>> // by phaseId
  entries: Readonly<Record<string, OnsiteEntry>> // by entryId
  attempts: Readonly<Record<string, Attempt>> // by attemptId, never by bib alone
  standings: Readonly<Record<string, Standing>> // by standingKey; held for their asOf
  onCourse: OnCourseSet
  asOfSeq: number // the hydration's; a message at or below it is already incorporated (§1.6)
}

/** The §7.1 bodies of one hydration step. */
export type Hydration = {
  event: EventCurrentResponse
  phases: ClassPhasesResponse[]
  entries: ClassEntriesResponse[]
  attempts: PhaseAttemptsResponse[]
  standings: ClassStandingsResponse[]
  onCourse: OnCourseResponse
  checks: PhaseChecksResponse[] // GET /api/phases/{phaseId}/checks
}

function byKey<T>(items: T[], key: (item: T) => string): Record<string, T> {
  const out: Record<string, T> = {}
  for (const item of items) out[key(item)] = item
  return out
}

/** Builds the store from one hydration step; its `asOfSeq` is the smallest among the bodies (§1.6). */
export function hydrate(h: Hydration): StoreState {
  const attempts = [
    ...h.attempts.flatMap((b) => b.attempts),
    ...h.onCourse.attempts,
  ]
  const asOfSeqs = [
    h.event,
    h.onCourse,
    ...h.phases,
    ...h.entries,
    ...h.attempts,
    ...h.standings,
    ...h.checks,
  ].map((b) => b.asOfSeq)
  return {
    event: h.event.event,
    classes: byKey(h.event.classes, (c) => c.classId),
    courses: byKey(h.event.courses, (c) => c.courseId),
    phases: byKey(
      h.phases.flatMap((b) => b.phases),
      (p) => p.phaseId
    ),
    entries: byKey(
      h.entries.flatMap((b) => b.entries),
      (e) => e.entryId
    ),
    attempts: byKey(attempts, (a) => a.attemptId),
    standings: byKey(
      h.standings.flatMap((b) => b.standings),
      (s) => s.standingKey
    ),
    onCourse: {
      attemptIds: h.onCourse.attempts.map((a) => a.attemptId),
      featuredByUpstream: h.onCourse.featuredByUpstream,
      asOf: h.onCourse.asOf,
    },
    ...hydrateWorkflow(h.checks),
    asOfSeq: Math.min(...asOfSeqs),
  }
}

// Per-field delta (§7.2): an omitted field is untouched; a delivered one, `not-yet` and `null`
// included, replaces the held value. The first message for an unknown id carries the whole resource.
function merge<T>(
  held: T | undefined,
  identity: Partial<T>,
  fields: Partial<T>
): T {
  return { ...(held ?? {}), ...fields, ...identity } as T
}

/** Applies one `/ws` message (§7.2). Types outside this store's scope leave it unchanged. */
export function applyMessage(state: StoreState, msg: WsMessage): StoreState {
  if (msg.seq <= state.asOfSeq) return state
  switch (msg.type) {
    case 'attempt.updated': {
      const id = msg.attemptId
      const next = merge<Attempt>(
        state.attempts[id],
        { attemptId: id },
        msg.fields
      )
      return { ...state, attempts: { ...state.attempts, [id]: next } }
    }
    case 'phase.updated': {
      const id = msg.phaseId
      const next = merge<Phase>(state.phases[id], { phaseId: id }, msg.fields)
      return { ...state, phases: { ...state.phases, [id]: next } }
    }
    case 'entry.updated': {
      const id = msg.entryId
      const next = merge<OnsiteEntry>(
        state.entries[id],
        { entryId: id },
        msg.fields
      )
      return { ...state, entries: { ...state.entries, [id]: next } }
    }
    case 'class.updated': {
      const id = msg.classId
      const next = merge<Class>(state.classes[id], { classId: id }, msg.fields)
      return { ...state, classes: { ...state.classes, [id]: next } }
    }
    case 'standing.updated':
      return {
        ...state,
        standings: {
          ...state.standings,
          [msg.standing.standingKey]: msg.standing,
        },
      }
    case 'course.updated':
      return {
        ...state,
        courses: { ...state.courses, [msg.course.courseId]: msg.course },
      }
    case 'oncourse.updated':
      return {
        ...state,
        onCourse: {
          attemptIds: msg.attemptIds,
          featuredByUpstream: msg.featuredByUpstream,
          asOf: msg.asOf,
        },
      }
    case 'check.updated':
      return applyCheck(state, msg.attemptId, msg.run, msg.gate, msg.check)
    case 'flag.updated':
      return applyFlag(state, msg.flag)
    case 'write.updated':
      return putWrite(state, msg.write)
    default:
      return state
  }
}
