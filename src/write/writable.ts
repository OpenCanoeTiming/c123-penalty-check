// Who may be written (CONTRACTS §2.5, §7.1, §7.3): a finished single boat whose run is closed, in a
// race with a configured course. Whether the race is closed or official does not matter (§2.9).
import type { StoreState } from '../store/store'
import { WRITE_WHILE_RUN_OPEN, type WriteWhileRunOpen } from '../view/tabletPolicy'

export type NotWritableReason = 'not-finished' | 'run-open' | 'team-boat' | 'no-course'
export type Writability = { writable: true } | { writable: false; reason: NotWritableReason }

// A `non-ranked` athlete raced and has a time (§2.6): a finished run like `finished`.
const FINISHED = new Set(['finished', 'non-ranked'])

/** Whether a penalty write is offered for the Attempt, and if not, why. */
export function writable(
  state: StoreState,
  attemptId: string,
  whileRunOpen: WriteWhileRunOpen = WRITE_WHILE_RUN_OPEN
): Writability {
  const attempt = state.attempts[attemptId]
  const entry = attempt.entry.state === 'known' ? state.entries[attempt.entry.value.entryId] : undefined
  if (entry?.isTeam.state === 'known' && entry.isTeam.value) return { writable: false, reason: 'team-boat' }

  const courseId = state.phases[attempt.phaseId]?.courseId
  const course = courseId?.state === 'known' ? state.courses[courseId.value] : undefined
  if (course?.gates.state !== 'known') return { writable: false, reason: 'no-course' }

  if (attempt.status.state !== 'known' || !FINISHED.has(attempt.status.value)) {
    return { writable: false, reason: 'not-finished' }
  }
  if (whileRunOpen === 'disable' && state.onCourse.attemptIds.includes(attemptId)) {
    return { writable: false, reason: 'run-open' }
  }
  return { writable: true }
}
