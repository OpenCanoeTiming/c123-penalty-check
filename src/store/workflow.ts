// The server's workflow state in the store: gate checks, flags (CONTRACTS §2.10) and write requests
// (§2.9). The store keeps what the server sends; it derives no status and moves nothing between
// Attempts or run generations.
import type { GateCheck, GateFlag, PhaseChecksResponse, WriteRequest } from '@opencanoetiming/c123-contract'

export type WorkflowState = {
  checks: Readonly<Record<string, GateCheck>> // by checkKey(attemptId, run, gate)
  flags: Readonly<Record<string, GateFlag>> // by flagId
  writes: Readonly<Record<string, WriteRequest>> // by writeId
}

/** The key of a check: `(attemptId, run, gate)`, never without `run` (§2.10, ADR-013). */
export function checkKey(attemptId: string, run: number, gate: number): string {
  return JSON.stringify([attemptId, run, gate])
}

export function checkAt(state: WorkflowState, attemptId: string, run: number, gate: number): GateCheck | undefined {
  return state.checks[checkKey(attemptId, run, gate)]
}

/** Every flag, open or resolved, raised on `(attemptId, run, gate)`. */
export function flagsAt(state: WorkflowState, attemptId: string, run: number, gate: number): GateFlag[] {
  return Object.values(state.flags).filter((f) => f.attemptId === attemptId && f.run === run && f.gate === gate)
}

/** Checks and flags of every run generation from `GET /api/phases/{phaseId}/checks` bodies (§7.1). */
export function hydrateWorkflow(bodies: PhaseChecksResponse[]): WorkflowState {
  const checks: Record<string, GateCheck> = {}
  const flags: Record<string, GateFlag> = {}
  for (const body of bodies) {
    for (const c of body.checks) checks[checkKey(c.attemptId, c.run, c.gate)] = c
    for (const f of body.flags) flags[f.flagId] = f
  }
  return { checks, flags, writes: {} }
}

/** `check.updated`, whole; `check: null` removes it (§7.2). */
export function applyCheck<S extends WorkflowState>(
  state: S,
  attemptId: string,
  run: number,
  gate: number,
  check: GateCheck | null
): S {
  const key = checkKey(attemptId, run, gate)
  const checks = { ...state.checks }
  if (check === null) delete checks[key]
  else checks[key] = check
  return { ...state, checks }
}

/** `flag.updated`: the whole GateFlag replaces the held one (§7.2). */
export function applyFlag<S extends WorkflowState>(state: S, flag: GateFlag): S {
  return { ...state, flags: { ...state.flags, [flag.flagId]: flag } }
}

/**
 * A WriteRequest from `write.updated`, a `202`/`200` body or `GET /api/writes/{writeId}` (§7.2, §7.3).
 * The later version wins by status: `pending` never replaces a resolved write (§2.9).
 */
export function putWrite<S extends WorkflowState>(state: S, write: WriteRequest): S {
  const held = state.writes[write.writeId]
  if (held && held.status !== 'pending' && write.status === 'pending') return state
  return { ...state, writes: { ...state.writes, [write.writeId]: write } }
}
