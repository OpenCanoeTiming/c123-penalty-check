/**
 * The life of a correction, by lookup from the WriteRequest (CONTRACTS §2.9, §4, §7.3; #194 choice 4):
 * the entries of the corrections list and the write state of a cell. Nothing here resolves by elapsed
 * time; `now` only ages a pending entry, from the tablet's own receipt of it (§2.6, §2.9), never from
 * the server's `submittedAt`.
 */
import type { Attempt, WriteRequest } from '@opencanoetiming/c123-contract'
import type { StoreState } from '../store/store'
import type { PenaltyFailure } from '../commands/penalty'
import type { Correction } from '../write/corrections'
import { presentedRun } from './gateState'
import { holdsText, pendingText, REFUSAL_LABELS, WRITE_TEXTS } from './labels'
import type { GateWriteState, WriteView } from './tabletView'

type Cell = { gate: number; value: unknown }

/** `requestedValue` and `confirmedValue` on the wire: `{ gate, value }`, the target cell (§7.3). */
function cellOf(v: unknown): Cell | null {
  if (typeof v !== 'object' || v === null) return null
  const { gate, value } = v as Record<string, unknown>
  return typeof gate === 'number' ? { gate, value } : null
}

const numberOr = (v: unknown) => (typeof v === 'number' ? v : null)

/** The Attempt a write targets, by its `(phaseId, bib)`; undefined while it is not held. */
function targetOf(state: StoreState, write: WriteRequest): Attempt | undefined {
  const { phaseId, bib } = write.target
  return Object.values(state.attempts).find((a) => a.phaseId === phaseId && a.bib === bib)
}

/** A `mismatched` write: what upstream holds, or why it holds nothing to show. */
function mismatchText(state: StoreState, write: WriteRequest): string {
  const confirmed = cellOf(write.confirmedValue)
  if (confirmed) return holdsText(confirmed.value)
  if (!Object.hasOwn(state.phases, write.target.phaseId)) return WRITE_TEXTS.raceRemoved
  if (!targetOf(state, write)) return WRITE_TEXTS.competitorRemoved
  return WRITE_TEXTS.resultGone
}

/** The entry of one of this tablet's own writes; null for a confirmed one. */
function writeEntry(state: StoreState, write: WriteRequest, now: number, receivedAt: number | undefined): WriteView | null {
  if (write.status === 'confirmed') return null
  const requested = cellOf(write.requestedValue)
  const base = {
    id: `write:${write.writeId}`,
    rowKey: targetOf(state, write)?.attemptId ?? null,
    bib: write.target.bib,
    gate: requested?.gate ?? null,
    value: numberOr(requested?.value),
    ...(requested?.value === null ? { clear: true as const } : {}),
  }
  if (write.status === 'pending') {
    const seconds = Math.max(0, Math.floor((now - (receivedAt ?? now)) / 1000))
    return { ...base, status: 'pending', text: pendingText(seconds), actions: ['send-again', 'dismiss'] }
  }
  if (write.status === 'superseded') return { ...base, status: 'superseded', text: WRITE_TEXTS.superseded, actions: ['dismiss'] }
  return { ...base, status: 'mismatched', text: mismatchText(state, write), actions: ['dismiss'] }
}

/** The entry id of a correction, by its cell. */
export const correctionEntryId = (attemptId: string, gate: number) => `correction:${JSON.stringify([attemptId, gate])}`

/** The entry of a correction that did not become a write; null for one being sent. */
function correctionEntry(state: StoreState, c: Correction): WriteView | null {
  if (c.state === 'sending') return null
  const base = {
    id: correctionEntryId(c.attemptId, c.gate),
    rowKey: Object.hasOwn(state.attempts, c.attemptId) ? c.attemptId : null,
    bib: state.attempts[c.attemptId]?.bib ?? '',
    gate: c.gate,
    value: c.value,
    ...(c.value === null ? { clear: true as const } : {}),
  }
  if (c.state === 'waiting-for-close') {
    return { ...base, status: 'waiting-for-close', text: WRITE_TEXTS.waitingForClose, actions: ['withdraw'] }
  }
  return { ...base, status: 'refused', text: REFUSAL_LABELS[c.reason], actions: ['dismiss'] }
}

/** A gate check or its removal the server did not take; one per cell, the latest. */
export type FailedCheck = { attemptId: string; gate: number; kind: 'check' | 'removal'; reason: PenaltyFailure }

/** The entry id of a failed check, by its cell. */
export const failedCheckEntryId = (attemptId: string, gate: number) => `check:${JSON.stringify([attemptId, gate])}`

function failedCheckEntry(state: StoreState, f: FailedCheck): WriteView {
  return {
    id: failedCheckEntryId(f.attemptId, f.gate),
    status: 'refused',
    rowKey: Object.hasOwn(state.attempts, f.attemptId) ? f.attemptId : null,
    bib: state.attempts[f.attemptId]?.bib ?? '',
    gate: f.gate,
    value: null,
    text: `${f.kind === 'check' ? 'check' : 'check removal'} not saved: ${REFUSAL_LABELS[f.reason]}`,
    actions: ['dismiss'],
  }
}

/**
 * The corrections list: this tablet's own writes named in `own` that the store holds, then the
 * corrections that did not become a write. Only this tablet's own writes are listed. `receivedAt` is the
 * Clock time each write was first received, by writeId.
 */
export function writeEntries(
  state: StoreState,
  own: readonly string[],
  corrections: readonly Correction[],
  now: number,
  receivedAt: Readonly<Record<string, number>> = {},
  failedChecks: readonly FailedCheck[] = []
): WriteView[] {
  const writes = own.flatMap((id) => {
    const write = state.writes[id]
    const entry = write ? writeEntry(state, write, now, receivedAt[id]) : null
    return entry ? [entry] : []
  })
  const held = corrections.flatMap((c) => {
    const entry = correctionEntry(state, c)
    return entry ? [entry] : []
  })
  return [...writes, ...held, ...failedChecks.map((f) => failedCheckEntry(state, f))]
}

/** A cell's write state: a pending write of any tablet on the presented run, or a waiting correction. */
export function cellWriteState(
  state: StoreState,
  attempt: Attempt,
  gate: number,
  corrections: readonly Correction[]
): GateWriteState {
  const run = presentedRun(attempt)
  const pending = Object.values(state.writes).some(
    (w) =>
      w.status === 'pending' &&
      w.target.phaseId === attempt.phaseId &&
      w.target.bib === attempt.bib &&
      w.target.run === run &&
      cellOf(w.requestedValue)?.gate === gate
  )
  if (pending) return 'pending'
  const waiting = corrections.some((c) => c.attemptId === attempt.attemptId && c.gate === gate && c.state === 'waiting-for-close')
  return waiting ? 'waiting-for-close' : null
}
