/**
 * A gate cell's state, by the server's lookup (CONTRACTS §2.10): `flagged` if an open flag exists, else
 * the check's `status` as the server sent it, else `plain`, over the checks and flags of the Attempt's
 * presented run generation. The tablet derives no `stale` and keeps no snapshot of its own.
 */
import type { Attempt, GateFlag } from '@opencanoetiming/c123-contract'
import { checkAt, flagsAt, type WorkflowState } from '../store/workflow'
import type { FlagView, GateCheckState, GridCourse, GridGateState } from './tabletView'

/** The Attempt's presented run generation; null while it is not known. */
export const presentedRun = (attempt: Attempt): number | null => (attempt.run.state === 'known' ? attempt.run.value : null)

const isOpen = (f: GateFlag) => f.resolution === undefined

/** The open flag on a gate of the presented run, if any. */
export function openFlagOf(state: WorkflowState, attempt: Attempt, gate: number): GateFlag | undefined {
  const run = presentedRun(attempt)
  return run === null ? undefined : flagsAt(state, attempt.attemptId, run, gate).find(isOpen)
}

/** The server's check status on a gate of the presented run; null without a check. */
export function checkStatusOf(state: WorkflowState, attempt: Attempt, gate: number): 'verified' | 'stale' | null {
  const run = presentedRun(attempt)
  return run === null ? null : (checkAt(state, attempt.attemptId, run, gate)?.status ?? null)
}

function toFlagView(flag: GateFlag): FlagView {
  const view: FlagView = { id: flag.flagId, comment: flag.comment, resolved: false }
  if (flag.suggestedValue !== undefined) view.suggestedValue = flag.suggestedValue
  return view
}

/** The state of every gate of `course` on the row of `attempt`. */
export function gateStatesOf(state: WorkflowState, attempt: Attempt, course: GridCourse): GridGateState[] {
  return course.gates.map(({ number }) => {
    const flag = openFlagOf(state, attempt, number)
    const check: GateCheckState = flag ? 'flagged' : (checkStatusOf(state, attempt, number) ?? 'plain')
    return { check, openFlag: flag ? toFlagView(flag) : null, write: null }
  })
}
