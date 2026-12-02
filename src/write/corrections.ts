// The judge's corrections between submit and the server's WriteRequest (CONTRACTS §1.5, §7.3): the one
// being sent, the one waiting for its run to close, and the one that failed with a reason. An accepted
// correction is handed on as its WriteRequest and kept no longer here.
import type { Attempt, WriteRequest } from '@opencanoetiming/c123-contract'
import type { Clock } from '../clock/clock'
import { sendPenalty, type PenaltyCommand, type PenaltyFailure } from '../commands/penalty'
import type { StoreState } from '../store/store'
import type { Api } from '../transport/api'

export type CorrectionState =
  | { state: 'sending' }
  | { state: 'waiting-for-close' } // refused as run-not-closed; sent again once the Attempt left the set
  | { state: 'failed'; reason: PenaltyFailure; details?: { field: string; issue: string }[] }

export type Correction = { attemptId: string; gate: number; value: PenaltyCommand['value'] } & CorrectionState

export type CorrectionsOptions = {
  api: Api
  clock: Clock
  /** A new Idempotency-Key per correction. */
  newKey?: () => string
  /** A `202`/`200` WriteRequest: into the store and the tracker. */
  onAccepted(write: WriteRequest): void
  onChange?(): void
}

export type Corrections = {
  /** A new correction of a cell, with a new key; it replaces whatever the cell held here. */
  submit(attempt: Pick<Attempt, 'attemptId' | 'phaseId' | 'bib'>, gate: number, value: PenaltyCommand['value']): Promise<void>
  /** The judge withdraws a waiting or failed correction. */
  withdraw(attemptId: string, gate: number): void
  /** Every new store state: a waiting correction whose Attempt is no longer listed is sent again. */
  observe(state: StoreState): void
  at(attemptId: string, gate: number): Correction | undefined
  list(): Correction[]
}

type Held = { correction: Correction; command: PenaltyCommand }

const cellKey = (attemptId: string, gate: number) => JSON.stringify([attemptId, gate])

export function createCorrections(o: CorrectionsOptions): Corrections {
  const newKey = o.newKey ?? (() => crypto.randomUUID())
  const cells = new Map<string, Held>()

  const set = (key: string, held: Held | null) => {
    if (held) cells.set(key, held)
    else cells.delete(key)
    o.onChange?.()
  }

  const send = async (key: string, held: Held): Promise<void> => {
    set(key, { ...held, correction: { ...held.correction, state: 'sending' } })
    const outcome = await sendPenalty(o.api, o.clock, held.command)
    if (outcome.kind === 'accepted') o.onAccepted(outcome.write)
    // a later correction of the cell replaced this one meanwhile: its state stays
    if (cells.get(key)?.command.idempotencyKey !== held.command.idempotencyKey) return
    const { attemptId, gate, value } = held.correction
    if (outcome.kind === 'accepted') set(key, null)
    else if (outcome.kind === 'run-not-closed')
      set(key, { ...held, correction: { attemptId, gate, value, state: 'waiting-for-close' } })
    else set(key, { ...held, correction: { attemptId, gate, value, state: 'failed', reason: outcome.reason, details: outcome.details } })
  }

  return {
    submit(attempt, gate, value) {
      const key = cellKey(attempt.attemptId, gate)
      const command: PenaltyCommand = { phaseId: attempt.phaseId, bib: attempt.bib, gate, value, idempotencyKey: newKey() }
      return send(key, { command, correction: { attemptId: attempt.attemptId, gate, value, state: 'sending' } })
    },
    withdraw(attemptId, gate) {
      const key = cellKey(attemptId, gate)
      if (cells.get(key)?.correction.state !== 'sending') set(key, null)
    },
    observe(state) {
      for (const [key, held] of cells) {
        if (held.correction.state !== 'waiting-for-close') continue
        if (state.onCourse.attemptIds.includes(held.correction.attemptId)) continue
        void send(key, held) // the same key: a 409 bound none (§1.5)
      }
    },
    at: (attemptId, gate) => cells.get(cellKey(attemptId, gate))?.correction,
    list: () => [...cells.values()].map((h) => h.correction),
  }
}
