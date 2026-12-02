/**
 * Check progress of one race on the server's checks and flags, by the tablet's own rules
 * (`TabletPolicy.checkProgress`, #194 choice 15): the gates of finished rows without a mark, a gate
 * counted as checked while the server says `verified`; open flags on counted rows keep a race from "done".
 */
import type { Attempt } from '@opencanoetiming/c123-contract'
import type { StoreState } from '../store/store'
import { checkStatusOf, presentedRun } from './gateState'
import type { TabletPolicy } from './tabletPolicy'
import type { CheckProgressView, GridCourse } from './tabletView'

const finished = (a: Attempt) => a.status.state === 'known' && a.status.value === 'finished'

export function progressOf(
  state: StoreState,
  attempts: Attempt[],
  course: GridCourse,
  policy: TabletPolicy
): CheckProgressView {
  const counted = policy.checkProgress.countFinishedWithoutMark ? attempts.filter(finished) : attempts
  let checked = 0
  for (const attempt of counted) {
    for (const { number } of course.gates) if (checkStatusOf(state, attempt, number) === 'verified') checked++
  }
  const runs = new Map(counted.map((a) => [a.attemptId, presentedRun(a)]))
  const openFlags = policy.checkProgress.openFlagBlocksDone
    ? Object.values(state.flags).filter((f) => f.resolution === undefined && runs.get(f.attemptId) === f.run).length
    : 0
  return { checked, total: counted.length * course.gates.length, openFlags }
}

/**
 * The one place "is this progress complete" is decided: every gate counted is checked and no open
 * flag remains. The race-switcher tick (RaceSelector) and the footer bar (CheckProgress) both call it.
 */
export function isProgressDone(progress: { checked: number; total: number; openFlags: number }): boolean {
  return progress.total > 0 && progress.checked === progress.total && progress.openFlags === 0
}
