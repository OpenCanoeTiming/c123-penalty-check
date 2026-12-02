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
  RebaselineScope,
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
  /** Set by `event.changed` naming another event: the store is discarded and the transport re-hydrates (§1.6, §7.2). */
  hydrationRequested: { eventId: string } | null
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
    hydrationRequested: null,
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
    case 'attempt.deleted':
      return removeStandingEntries(
        removeAttempts(state, (a) => a.attemptId === msg.attemptId),
        state.attempts[msg.attemptId]
      )
    case 'phase.deleted':
      return removePhase(state, msg.phaseId)
    case 'scope.replaced':
      return replaceScope(state, msg.scope, msg.attempts, msg.standings)
    case 'event.changed':
      if (state.event?.eventId === msg.event.eventId) return { ...state, event: msg.event }
      return discarded(msg.seq, msg.event.eventId)
    default:
      return state
  }
}

/** The phaseIds a Standing's scope names: both sides of a `pair` (§7.2). */
function standingPhases(s: Standing): string[] {
  return s.scope.kind === 'pair' ? [s.scope.firstPhaseId, s.scope.secondPhaseId] : [s.scope.phaseId]
}

/** The Phase whose Attempts feed a Standing: a `pair`'s second run (§5). */
function ownPhase(s: Standing): string {
  return s.scope.kind === 'pair' ? s.scope.secondPhaseId : s.scope.phaseId
}

// `attempt.deleted` also removes the Attempt's standing entries (§7.2): its known Entry from the
// Standings of its own Phase. The unit's `standing.updated` follows; an Entry not known removes nothing.
function removeStandingEntries(state: StoreState, removed: Attempt | undefined): StoreState {
  if (!removed || removed.entry.state !== 'known') return state
  const { entryId } = removed.entry.value
  const holds = (s: Standing) => ownPhase(s) === removed.phaseId && s.entries.some((e) => e.entryId === entryId)
  if (!Object.values(state.standings).some(holds)) return state
  const standings: Record<string, Standing> = {}
  for (const [key, s] of Object.entries(state.standings)) {
    standings[key] = holds(s) ? { ...s, entries: s.entries.filter((e) => e.entryId !== entryId) } : s
  }
  return { ...state, standings }
}

function omit<T>(items: Readonly<Record<string, T>>, drop: (item: T) => boolean): Record<string, T> {
  const out: Record<string, T> = {}
  for (const [key, item] of Object.entries(items)) if (!drop(item)) out[key] = item
  return out
}

// A removed Attempt leaves with its checks and flags; the server keeps them and sends no
// `check.updated`, and they come back by push if the Attempt does (§2.10, §7.2, §9.12). Its Entry and
// its write requests stay.
function removeAttempts(state: StoreState, drop: (a: Attempt) => boolean): StoreState {
  const gone = new Set(Object.values(state.attempts).filter(drop).map((a) => a.attemptId))
  if (gone.size === 0) return state
  return {
    ...state,
    attempts: omit(state.attempts, (a) => gone.has(a.attemptId)),
    checks: omit(state.checks, (c) => gone.has(c.attemptId)),
    flags: omit(state.flags, (f) => gone.has(f.attemptId)),
  }
}

// `phase.deleted`: the Phase, its Attempts with their checks and flags, and every Standing naming it;
// the Class, Entries and Courses stay (§7.2).
function removePhase(state: StoreState, phaseId: string): StoreState {
  const next = removeAttempts(state, (a) => a.phaseId === phaseId)
  const phases = { ...next.phases }
  delete phases[phaseId]
  return {
    ...next,
    phases,
    standings: omit(next.standings, (s) => standingPhases(s).includes(phaseId)),
  }
}

// `scope.replaced`: a replace, never a merge. Attempts and Standings of the scope the message does not
// carry are removed; Phases, Entries, Classes, Courses, checks, flags and writes are untouched (§7.2).
function replaceScope(state: StoreState, scope: RebaselineScope, attempts: Attempt[], standings: Standing[]): StoreState {
  const inAttempts = (a: Attempt) => scope.kind === 'event' || a.phaseId === scope.phaseId
  const inStandings = (s: Standing) => scope.kind === 'event' || standingPhases(s).includes(scope.phaseId)
  return {
    ...state,
    attempts: { ...omit(state.attempts, inAttempts), ...byKey(attempts, (a) => a.attemptId) },
    standings: { ...omit(state.standings, inStandings), ...byKey(standings, (s) => s.standingKey) },
  }
}

// `event.changed` naming another event: everything is discarded until the new hydration (§1.6, §7.2).
function discarded(seq: number, eventId: string): StoreState {
  return {
    event: null,
    classes: {},
    courses: {},
    phases: {},
    entries: {},
    attempts: {},
    standings: {},
    onCourse: { attemptIds: [], featuredByUpstream: null, asOf: null },
    checks: {},
    flags: {},
    writes: {},
    asOfSeq: seq,
    hydrationRequested: { eventId },
  }
}
