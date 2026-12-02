/**
 * The race selector's list (#181): every race Phase of a slalom Class, in `programmeOrder`, those
 * without one last. A Phase whose Class is not held is not listed yet (CLIENT-OBLIGATIONS L104).
 */
import type { Phase } from '@opencanoetiming/c123-contract'
import type { StoreState } from '../store/store'
import { formatDay, formatLabel, RUN_LABELS } from './labels'
import type { TabletPolicy } from './tabletPolicy'
import type { RaceOption } from './tabletView'

const order = (p: Phase) => (p.programmeOrder.state === 'known' ? p.programmeOrder.value : null)

/** The listed Phases, in the order the selector shows them. */
export function listRacePhases(state: StoreState, policy: TabletPolicy): Phase[] {
  return Object.values(state.phases)
    .filter((p) => {
      const cls = state.classes[p.classId]
      return p.kind === 'race' && cls !== undefined && (cls.discipline === 'slalom' || policy.listCrossRaces)
    })
    .sort((a, b) => {
      const oa = order(a)
      const ob = order(b)
      if (oa !== null && ob !== null && oa !== ob) return oa - ob
      if (oa === null && ob !== null) return 1
      if (oa !== null && ob === null) return -1
      return a.phaseId < b.phaseId ? -1 : a.phaseId > b.phaseId ? 1 : 0
    })
}

function raceLabel(state: StoreState, phase: Phase, withDay: boolean): string {
  let label: string
  if (phase.title.state === 'known') {
    label = phase.title.value
  } else {
    const cls = state.classes[phase.classId]
    const className = cls.name.state === 'known' ? cls.name.value : cls.code
    const known = formatLabel(phase.format)
    const part = known === phase.format && phase.pair ? RUN_LABELS[phase.pair.role] : known
    label = `${className} - ${part}`
  }
  return withDay ? `${label} (${formatDay(phase.date)})` : label
}

/** The selector's options; the day is in the label when the listed Phases span more than one date. */
export function listRaces(state: StoreState, policy: TabletPolicy): RaceOption[] {
  const phases = listRacePhases(state, policy)
  const withDay = new Set(phases.map((p) => p.date)).size > 1
  return phases.map((phase) => ({
    id: phase.phaseId,
    label: raceLabel(state, phase, withDay),
    running: phase.status.state === 'known' && phase.status.value === 'running',
    progress: null,
  }))
}
