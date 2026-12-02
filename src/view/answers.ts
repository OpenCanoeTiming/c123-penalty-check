/**
 * The server's direct answers to this tablet's check and flag commands, shown until the store has caught
 * up with them (CONTRACTS §7.4): a check shows on the `200` body of its `PUT` or on its `check.updated`,
 * whichever comes first; a removal on the `204`; a flag on its `201`/`200` body or its `flag.updated`.
 * Nothing is shown before the server has answered (#194 choice 6).
 */
import type { GateCheck, GateFlag } from '@opencanoetiming/c123-contract'
import type { StoreState } from '../store/store'
import { checkKey } from '../store/workflow'

type CheckAnswer = { kind: 'checked'; check: GateCheck } | { kind: 'removed'; removed: GateCheck }

export type Answers = {
  checks: Readonly<Record<string, CheckAnswer>> // by checkKey
  flags: Readonly<Record<string, GateFlag>> // by flagId
}

export const NO_ANSWERS: Answers = { checks: {}, flags: {} }

const keyOf = (c: GateCheck) => checkKey(c.attemptId, c.run, c.gate)
const time = (c: GateCheck) => Date.parse(c.checkedAt)

export const answerCheck = (a: Answers, check: GateCheck): Answers => ({
  ...a,
  checks: { ...a.checks, [keyOf(check)]: { kind: 'checked', check } },
})

export const answerRemoval = (a: Answers, removed: GateCheck): Answers => ({
  ...a,
  checks: { ...a.checks, [keyOf(removed)]: { kind: 'removed', removed } },
})

export const answerFlag = (a: Answers, flag: GateFlag): Answers => ({ ...a, flags: { ...a.flags, [flag.flagId]: flag } })

/** Whether the store already holds what the answer says, or something later. */
function checkCaughtUp(answer: CheckAnswer, held: GateCheck | undefined): boolean {
  if (answer.kind === 'checked') return held !== undefined && time(held) >= time(answer.check)
  return held === undefined || time(held) > time(answer.removed)
}

const flagCaughtUp = (answer: GateFlag, held: GateFlag | undefined) =>
  held !== undefined && (answer.resolution === undefined || held.resolution !== undefined)

/** Drops the answers `state` has caught up with. */
export function settle(a: Answers, state: StoreState | null): Answers {
  if (state === null) return a
  const checks = Object.fromEntries(
    Object.entries(a.checks).filter(([key, answer]) => !checkCaughtUp(answer, state.checks[key]))
  )
  const flags = Object.fromEntries(
    Object.entries(a.flags).filter(([id, answer]) => !flagCaughtUp(answer, state.flags[id]))
  )
  return { checks, flags }
}

/** `state` with the answers it has not caught up with. */
export function withAnswers(state: StoreState, a: Answers): StoreState {
  const open = settle(a, state)
  if (Object.keys(open.checks).length === 0 && Object.keys(open.flags).length === 0) return state
  const checks = { ...state.checks }
  for (const [key, answer] of Object.entries(open.checks)) {
    if (answer.kind === 'checked') checks[key] = answer.check
    else delete checks[key]
  }
  return { ...state, checks, flags: { ...state.flags, ...open.flags } }
}
