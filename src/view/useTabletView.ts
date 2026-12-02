/**
 * Feeds the tablet shell from a store source: holds the latest store state and the judge's choice,
 * and derives the TabletView through `selectTabletView`. In #181 the source is the fixture source;
 * the live source follows (#189). Checks and flags go to the server through `api` (CONTRACTS §7.4) and
 * show on its answer; without an `api` they are inert. Penalty writes come later.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { putCheck, removeCheck } from '../commands/checks'
import { failureText, raiseFlag, resolveFlag } from '../commands/flags'
import type { StoreState } from '../store/store'
import { checkAt } from '../store/workflow'
import type { Api } from '../transport/api'
import { answerCheck, answerFlag, answerRemoval, NO_ANSWERS, settle, withAnswers, type Answers } from './answers'
import { presentedRun } from './gateState'
import type { ResultsSortOption } from '../types/ui'
import { selectTabletView } from './selectTabletView'
import { DEFAULT_TABLET_POLICY, type TabletPolicy } from './tabletPolicy'
import type { TabletActions, TabletView } from './tabletView'

/** Starts delivering store states to `onState`; returns stop. */
export type StoreSource = (onState: (state: StoreState) => void) => () => void

/** Where the judge's choice is remembered, the same key as today. */
const REMEMBERED_RACE_KEY = 'c123-penalty-check-selected-race'

function readRemembered(): string | null {
  try {
    return localStorage.getItem(REMEMBERED_RACE_KEY)
  } catch {
    return null
  }
}

const NOT_YET = 'Not available yet'
const GONE = 'The competitor is no longer in the race.'

/** The penalty shown on gate `gate` of an Attempt; null for an empty gate. */
function cellValue(state: StoreState, attemptId: string, gate: number): number | null {
  const gates = state.attempts[attemptId]?.gates
  return gates?.state === 'known' ? (gates.value.find((g) => g.number === gate)?.penalty ?? null) : null
}

export function useTabletView(
  source: StoreSource,
  policy: TabletPolicy = DEFAULT_TABLET_POLICY,
  sortBy: ResultsSortOption = 'startOrder',
  api?: Api
): { view: TabletView; actions: TabletActions } {
  const [store, setStore] = useState<StoreState | null>(null)
  const [answers, setAnswers] = useState<Answers>(NO_ANSWERS)
  const [judgeChoice, setJudgeChoice] = useState<string | null>(readRemembered)
  /** The latest store state the source delivered. */
  const latest = useRef<StoreState | null>(null)
  /** The store as shown, the server's answers included. */
  const shownRef = useRef<StoreState | null>(null)
  /** Idempotency-Key of a flag submit not yet answered with success, by row and gate (CONTRACTS §1.5). */
  const flagKeys = useRef(new Map<string, string>())

  useEffect(
    () =>
      source((state) => {
        latest.current = state
        setStore(state)
        setAnswers((a) => settle(a, state))
      }),
    [source]
  )

  const shown = useMemo(() => (store === null ? null : withAnswers(store, answers)), [store, answers])
  useEffect(() => {
    shownRef.current = shown
  }, [shown])

  const view = useMemo(
    () => selectTabletView(shown, { judgeChoice }, policy, sortBy),
    [shown, judgeChoice, policy, sortBy]
  )

  const answer = useCallback((change: (a: Answers) => Answers) => {
    setAnswers((a) => settle(change(a), latest.current))
  }, [])

  const check = useCallback(
    async (rowKey: string, gate: number) => {
      const attempt = shownRef.current?.attempts[rowKey]
      if (!api || !attempt) return
      const result = await putCheck(api, attempt.phaseId, attempt.bib, gate)
      if (result.ok) answer((a) => answerCheck(a, result.body))
    },
    [api, answer]
  )

  const toggleCheck = useCallback(
    (rowKey: string, gate: number) => {
      const state = shownRef.current
      const attempt = state?.attempts[rowKey]
      if (!api || !state || !attempt) return
      const run = presentedRun(attempt)
      const held = run === null ? undefined : checkAt(state, rowKey, run, gate)
      if (held?.status === 'verified') {
        void removeCheck(api, attempt.phaseId, attempt.bib, gate).then((result) => {
          if (result.ok) answer((a) => answerRemoval(a, held))
        })
        return
      }
      if (cellValue(state, rowKey, gate) === null && !policy.checkProgress.emptyGateCheckable) return
      void check(rowKey, gate)
    },
    [api, answer, check, policy]
  )

  const verifySection = useCallback(
    (rowKey: string, gates: number[]) => {
      const state = shownRef.current
      if (!state) return
      for (const gate of gates) {
        if (cellValue(state, rowKey, gate) !== null || policy.checkProgress.emptyGateCheckable) void check(rowKey, gate)
      }
    },
    [check, policy]
  )

  const raise = useCallback(
    async (_raceId: string, rowKey: string, gate: number, comment: string, suggestedValue?: number | null) => {
      if (!api) return NOT_YET
      const attempt = shownRef.current?.attempts[rowKey]
      if (!attempt) return GONE
      const target = JSON.stringify([rowKey, gate])
      const key = flagKeys.current.get(target) ?? crypto.randomUUID()
      flagKeys.current.set(target, key)
      const body = typeof suggestedValue === 'number' ? { gate, comment, suggestedValue } : { gate, comment }
      const result = await raiseFlag(api, attempt.phaseId, attempt.bib, body, key)
      if (!result.ok) return failureText(result.error)
      flagKeys.current.delete(target)
      answer((a) => answerFlag(a, result.body))
      return null
    },
    [api, answer]
  )

  const resolve = useCallback(
    async (_raceId: string, flagId: string, resolution?: string) => {
      if (!api) return NOT_YET
      const result = await resolveFlag(api, flagId, resolution ? { note: resolution } : {})
      if (!result.ok) return failureText(result.error)
      answer((a) => answerFlag(a, result.body))
      return null
    },
    [api, answer]
  )

  const selectRace = useCallback((raceId: string) => {
    setJudgeChoice(raceId)
    try {
      localStorage.setItem(REMEMBERED_RACE_KEY, raceId)
    } catch {
      // the choice still holds for this session
    }
  }, [])

  const actions = useMemo<TabletActions>(
    () => ({
      selectRace,
      submitPenalty: () => {},
      toggleCheck,
      verifySection,
      raiseFlag: raise,
      resolveFlag: resolve,
    }),
    [selectRace, toggleCheck, verifySection, raise, resolve]
  )

  return { view, actions }
}
