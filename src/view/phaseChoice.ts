/**
 * Which listed Phase the tablet shows (#194 choice 1; ARCHITECTURE §2): the judge's own choice while
 * it is listed; otherwise the Phase of the first on-course Attempt; otherwise the Phase of the most
 * recently changed Standing; otherwise none ("select a race"). Only a listed Phase is ever chosen.
 */
import type { StoreState } from '../store/store'

export function choosePhase(state: StoreState, judgeChoice: string | null, listed: readonly string[]): string | null {
  const isListed = (phaseId: string | undefined): phaseId is string => phaseId !== undefined && listed.includes(phaseId)
  if (judgeChoice !== null && isListed(judgeChoice)) return judgeChoice

  // The set is in upstream's order, closest to the finish first (CONTRACTS §7.1).
  const onCourse = state.onCourse.attemptIds.map((id) => state.attempts[id]?.phaseId).find(isListed)
  if (onCourse) return onCourse

  // A Standing is read for its asOf only (CLIENT-OBLIGATIONS L147); a phase-scope Standing names one Phase.
  let latest: { phaseId: string; at: number } | null = null
  for (const standing of Object.values(state.standings)) {
    if (standing.scope.kind !== 'phase' || !isListed(standing.scope.phaseId)) continue
    const at = Date.parse(standing.asOf)
    if (latest === null || at > latest.at) latest = { phaseId: standing.scope.phaseId, at }
  }
  return latest?.phaseId ?? null
}
