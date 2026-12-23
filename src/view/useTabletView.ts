/**
 * Feeds the tablet shell from a store source: holds the latest store state and the judge's choice,
 * and derives the TabletView through `selectTabletView`. The source is the fixture source or the live
 * one. Checks and flags go to the server through `api` (CONTRACTS §7.4) and show on its answer; without
 * an `api` they are inert. A penalty correction goes through the corrections and lives on as its WriteRequest (CONTRACTS §2.9, §7.3); the judge's own correction
 * checks its gate per `policy.checkOnOwnWrite`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Attempt, WriteRequest } from '@opencanoetiming/c123-contract'
import type { Clock } from '../clock/clock'
import { productionClock } from '../clock/productionClock'
import { checkFailure, putCheck, removeCheck } from '../commands/checks'
import { failureText, raiseFlag, resolveFlag } from '../commands/flags'
import type { StoreState } from '../store/store'
import { checkAt, putWrite } from '../store/workflow'
import type { Api } from '../transport/api'
import { createCorrections, type Correction, type Corrections } from '../write/corrections'
import { createWriteTracker, type WriteTracker } from '../write/tracker'
import { writable } from '../write/writable'
import { answerCheck, answerFlag, answerRemoval, NO_ANSWERS, settle, withAnswers, type Answers } from './answers'
import { presentedRun } from './gateState'
import type { ResultsSortOption } from '../types/ui'
import { failedCheckEntryId, type FailedCheck } from './writes'
import { selectTabletView } from './selectTabletView'
import { DEFAULT_TABLET_POLICY, TICK_PERIOD_MS, type TabletPolicy } from './tabletPolicy'
import type { TabletActions, TabletView, WriteEntryAction } from './tabletView'

/**
 * Starts delivering store states to `onState`, and `onLive` each time the transport reports `live`;
 * returns stop.
 */
export type StoreSource = (onState: (state: StoreState) => void, onLive?: () => void) => () => void

export type TabletViewOptions = {
  /** The Clock a pending write ages on. */
  clock?: Clock
  /** Where this tablet's unresolved writes are kept across a reload. */
  storage?: Pick<Storage, 'getItem' | 'setItem'>
}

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
const EARLIER_FLAG = 'The server answered with an earlier flag, not this one. Send it again.'

/** What a flag key was made against: the presented run and every flag of the row's gate with its state. */
function gateSeen(state: StoreState | null, attempt: Attempt, gate: number): string {
  const flags = Object.values(state?.flags ?? {})
    .filter((f) => f.attemptId === attempt.attemptId && f.gate === gate)
    .map((f) => `${f.flagId}:${f.resolution === undefined ? 'open' : 'resolved'}`)
    .sort()
  return JSON.stringify([presentedRun(attempt), flags])
}

/** `state` with the WriteRequests this tablet got as answers; a resolved write is never turned back (§2.9). */
function withWrites(state: StoreState, answered: Readonly<Record<string, WriteRequest>>): StoreState {
  return Object.values(answered).reduce(putWrite, state)
}

/** The target cell of a WriteRequest (§7.3: `{ gate, value }`). */
function requestedCell(write: WriteRequest): { gate: number; value: 0 | 2 | 50 | null } | null {
  const v = write.requestedValue as { gate?: unknown; value?: unknown } | null
  if (typeof v !== 'object' || v === null || typeof v.gate !== 'number') return null
  return v.value === 0 || v.value === 2 || v.value === 50 || v.value === null ? { gate: v.gate, value: v.value } : null
}

const attemptOf = (state: StoreState, phaseId: string, bib: string) =>
  Object.values(state.attempts).find((a) => a.phaseId === phaseId && a.bib === bib)

/** The penalty shown on gate `gate` of an Attempt; null for an empty gate. */
function cellValue(state: StoreState, attemptId: string, gate: number): number | null {
  const gates = state.attempts[attemptId]?.gates
  return gates?.state === 'known' ? (gates.value.find((g) => g.number === gate)?.penalty ?? null) : null
}

export function useTabletView(
  source: StoreSource,
  policy: TabletPolicy = DEFAULT_TABLET_POLICY,
  sortBy: ResultsSortOption = 'startOrder',
  api?: Api,
  options: TabletViewOptions = {}
): { view: TabletView; actions: TabletActions } {
  const clock = options.clock ?? productionClock
  const storage = options.storage ?? localStorage
  const [store, setStore] = useState<StoreState | null>(null)
  const [answers, setAnswers] = useState<Answers>(NO_ANSWERS)
  /** WriteRequests the server answered this tablet with: `202`/`200` bodies and reads after a reload. */
  const [answeredWrites, setAnsweredWrites] = useState<Record<string, WriteRequest>>({})
  const [now, setNow] = useState(() => clock.now())
  const [correctionList, setCorrectionList] = useState<Correction[]>([])
  const [judgeChoice, setJudgeChoice] = useState<string | null>(readRemembered)
  /** Gate checks and removals the server did not take, by cell; the judge dismisses them. */
  const [failedChecks, setFailedChecks] = useState<Record<string, FailedCheck>>({})
  /** The latest store state the source delivered. */
  const latest = useRef<StoreState | null>(null)
  /** The store as shown, the server's answers included. */
  const shownRef = useRef<StoreState | null>(null)
  /**
   * Idempotency-Key of a flag submit not yet answered with success, by row and gate (CONTRACTS §1.5). A failed
   * submit may still have reached the server, so the key belongs to one attempt of the judge to raise one
   * flag: it serves a retry of the same body while nothing about the gate has changed (`seen`), and ends when
   * the dialog is closed, when a flag for the gate arrives or changes, or when the run changes.
   */
  const flagKeys = useRef(new Map<string, { key: string; body: string; seen: string }>())
  const policyRef = useRef(policy)
  useEffect(() => {
    policyRef.current = policy
  }, [policy])
  /** Own writes whose gate is checked once they are confirmed (`checkOnOwnWrite: 'on-confirmed'`). */
  const checkOnConfirmed = useRef(new Set<string>())

  const answer = useCallback((change: (a: Answers) => Answers) => {
    setAnswers((a) => settle(change(a), latest.current))
  }, [])

  /** Tells the judge that a check or its removal was not taken, or forgets an earlier failure of the cell. */
  const noteCheck = useCallback(
    (attemptId: string, gate: number, kind: FailedCheck['kind'], failure: ReturnType<typeof checkFailure> | null) => {
      const id = failedCheckEntryId(attemptId, gate)
      setFailedChecks((held) => {
        if (failure === null) {
          if (!(id in held)) return held
          return Object.fromEntries(Object.entries(held).filter(([k]) => k !== id))
        }
        return { ...held, [id]: { attemptId, gate, kind, reason: failure } }
      })
    },
    []
  )

  /**
   * Checks the target gate of an own write, or removes the gate's check when the write is a clear;
   * shown on the server's answer. An open flag is left alone.
   */
  const checkWritten = useCallback(
    async (write: WriteRequest) => {
      const cell = requestedCell(write)
      if (!api || !cell) return
      if (cell.value === null) {
        const state = shownRef.current
        const attempt = state ? attemptOf(state, write.target.phaseId, write.target.bib) : undefined
        const held = state && attempt ? checkAt(state, attempt.attemptId, write.target.run, cell.gate) : undefined
        if (!held) return
        const removed = await removeCheck(api, write.target.phaseId, write.target.bib, cell.gate)
        noteCheck(held.attemptId, cell.gate, 'removal', removed.ok ? null : checkFailure(removed.error))
        if (removed.ok) answer((a) => answerRemoval(a, held))
        return
      }
      const attempt = shownRef.current ? attemptOf(shownRef.current, write.target.phaseId, write.target.bib) : undefined
      const result = await putCheck(api, write.target.phaseId, write.target.bib, cell.gate)
      if (attempt) noteCheck(attempt.attemptId, cell.gate, 'check', result.ok ? null : checkFailure(result.error))
      if (result.ok) answer((a) => answerCheck(a, result.body))
    },
    [api, answer, noteCheck]
  )

  /** The Clock time each pending write was first received (push, answer or hydration); age counts from it. */
  const [receivedAt, setReceivedAt] = useState<Record<string, number>>({})
  const noteReceived = useCallback(
    (writes: Iterable<WriteRequest>) => {
      const t = clock.now()
      const fresh = [...writes].filter((w) => w.status === 'pending').map((w) => w.writeId)
      setReceivedAt((held) =>
        fresh.every((id) => id in held) ? held : { ...Object.fromEntries(fresh.map((id) => [id, t])), ...held }
      )
    },
    [clock]
  )

  const answerWrite = useCallback(
    (write: WriteRequest) => {
      noteReceived([write])
      setAnsweredWrites((held) => ({ ...held, [write.writeId]: write }))
    },
    [noteReceived]
  )

  const tracker = useMemo<WriteTracker | null>(
    () => (api ? createWriteTracker({ api, storage, onWrite: answerWrite }) : null),
    [api, storage, answerWrite]
  )
  /** This tablet's own writes still listed: those kept from before a reload, then those of this session. */
  const [own, setOwn] = useState<string[]>(() => tracker?.ids() ?? [])

  const corrections = useMemo<Corrections | null>(() => {
    if (!api) return null
    const held: Corrections = createCorrections({
      api,
      clock,
      onAccepted(write) {
        tracker?.remember(write)
        answerWrite(write)
        setOwn((ids) => (ids.includes(write.writeId) ? ids : [...ids, write.writeId]))
        const when = policyRef.current.checkOnOwnWrite
        if (when === 'on-accept') void checkWritten(write)
        else if (when === 'on-confirmed') checkOnConfirmed.current.add(write.writeId)
      },
      onChange: () => setCorrectionList(held.list()),
    })
    return held
  }, [api, clock, tracker, answerWrite, checkWritten])
  const correctionsRef = useRef(corrections)
  const trackerRef = useRef(tracker)
  useEffect(() => {
    correctionsRef.current = corrections
    trackerRef.current = tracker
  }, [corrections, tracker])

  useEffect(
    () =>
      source(
        (state) => {
          latest.current = state
          setStore(state)
          noteReceived(Object.values(state.writes))
          setAnswers((a) => settle(a, state))
          correctionsRef.current?.observe(state)
        },
        () => void trackerRef.current?.refresh()
      ),
    [source, noteReceived]
  )

  // The Clock tick every display-lifetime rule is re-evaluated on (CLIENT-OBLIGATIONS L121).
  useEffect(() => {
    let handle = clock.setTimeout(function tick() {
      setNow(clock.now())
      handle = clock.setTimeout(tick, TICK_PERIOD_MS)
    }, TICK_PERIOD_MS)
    return () => clock.clearTimeout(handle)
  }, [clock])

  const shown = useMemo(
    () => (store === null ? null : withWrites(withAnswers(store, answers), answeredWrites)),
    [store, answers, answeredWrites]
  )
  useEffect(() => {
    shownRef.current = shown
    if (shown === null) return
    for (const id of checkOnConfirmed.current) {
      const write = shown.writes[id]
      if (!write || write.status === 'pending') continue
      checkOnConfirmed.current.delete(id)
      if (write.status === 'confirmed') void checkWritten(write)
    }
  }, [shown, checkWritten])

  const view = useMemo(
    () => selectTabletView(shown, { judgeChoice }, policy, sortBy, {
        own,
        corrections: correctionList,
        now,
        receivedAt,
        failedChecks: Object.values(failedChecks),
      }),
    [shown, judgeChoice, policy, sortBy, own, correctionList, now, receivedAt, failedChecks]
  )

  const check = useCallback(
    async (rowKey: string, gate: number) => {
      const attempt = shownRef.current?.attempts[rowKey]
      if (!api || !attempt) return
      const result = await putCheck(api, attempt.phaseId, attempt.bib, gate)
      noteCheck(rowKey, gate, 'check', result.ok ? null : checkFailure(result.error))
      if (result.ok) answer((a) => answerCheck(a, result.body))
    },
    [api, answer, noteCheck]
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
          noteCheck(rowKey, gate, 'removal', result.ok ? null : checkFailure(result.error))
          if (result.ok) answer((a) => answerRemoval(a, held))
        })
        return
      }
      if (cellValue(state, rowKey, gate) === null && !policy.checkProgress.emptyGateCheckable) return
      void check(rowKey, gate)
    },
    [api, answer, check, policy, noteCheck]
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
      const body = typeof suggestedValue === 'number' ? { gate, comment, suggestedValue } : { gate, comment }
      const bodyText = JSON.stringify(body)
      const seen = gateSeen(shownRef.current, attempt, gate)
      const held = flagKeys.current.get(target)
      const key = held?.body === bodyText && held.seen === seen ? held.key : crypto.randomUUID()
      flagKeys.current.set(target, { key, body: bodyText, seen })
      const result = await raiseFlag(api, attempt.phaseId, attempt.bib, body, key)
      if (!result.ok) return failureText(result.error)
      flagKeys.current.delete(target)
      // only a repeated key (200) answers with the earlier flag, and one resolved or of another run is not this
      // judge's flag; a 201 is always the judge's own new flag
      const run = presentedRun(shownRef.current?.attempts[rowKey] ?? attempt)
      if (result.status === 200 && (result.body.resolution !== undefined || result.body.run !== run)) return EARLIER_FLAG
      answer((a) => answerFlag(a, result.body))
      return null
    },
    [api, answer]
  )

  const abandonFlag = useCallback((rowKey: string, gate: number) => {
    flagKeys.current.delete(JSON.stringify([rowKey, gate]))
  }, [])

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

  const submitPenalty = useCallback(
    (rowKey: string, gate: number, value: 0 | 2 | 50 | null) => {
      const state = shownRef.current
      const attempt = state?.attempts[rowKey]
      // the Attempt may have gone between the render and the call: nothing to write
      if (!corrections || !state || !attempt) return
      if (value === null && !policyRef.current.offerClearPenalty) return
      if (!writable(state, rowKey).writable) return
      void corrections.submit(attempt, gate, value)
    },
    [corrections]
  )

  const writeAction = useCallback(
    (entryId: string, action: WriteEntryAction) => {
      if (entryId.startsWith('correction:')) {
        const [attemptId, gate] = JSON.parse(entryId.slice('correction:'.length)) as [string, number]
        corrections?.withdraw(attemptId, gate)
        return
      }
      if (entryId.startsWith('check:')) {
        const [attemptId, gate] = JSON.parse(entryId.slice('check:'.length)) as [string, number]
        noteCheck(attemptId, gate, 'check', null)
        return
      }
      const writeId = entryId.slice('write:'.length)
      const dismiss = () => {
        tracker?.forget(writeId)
        setOwn((ids) => ids.filter((id) => id !== writeId))
      }
      if (action === 'dismiss') return dismiss()
      if (action !== 'send-again') return
      const state = shownRef.current
      const write = state?.writes[writeId]
      const cell = write ? requestedCell(write) : null
      const attempt = state && write ? attemptOf(state, write.target.phaseId, write.target.bib) : undefined
      if (!corrections || !state || !cell || !attempt || !writable(state, attempt.attemptId).writable) return
      void corrections.submit(attempt, cell.gate, cell.value) // a new correction, with a new key
      dismiss()
    },
    [corrections, tracker, noteCheck]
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
      submitPenalty,
      toggleCheck,
      verifySection,
      raiseFlag: raise,
      abandonFlag,
      resolveFlag: resolve,
      writeAction,
    }),
    [selectRace, submitPenalty, toggleCheck, verifySection, raise, abandonFlag, resolve, writeAction]
  )

  return { view, actions }
}
