/**
 * Gate-group helpers
 */

import type { GateGroup } from '../types/ui'

/**
 * Gates covered by the section (gate group) containing `gate`.
 *
 * With overlapping groups the group the judge has selected wins when it holds
 * the gate: that is the section on screen, and verifying a wider one would
 * mark gates as compared that nobody compared.
 *
 * A gate is the base unit for verification; a group is just an accelerator
 * over it. When no group covers `gate` (including when no groups are
 * defined at all), the gate is its own one-gate section.
 */
export function sectionGatesFor(
  gate: number,
  allGateGroups: GateGroup[],
  activeGroup: GateGroup | null = null
): number[] {
  if (activeGroup?.gates.includes(gate)) return activeGroup.gates
  const group = allGateGroups.find((g) => g.gates.includes(gate))
  return group ? group.gates : [gate]
}

/**
 * Gates covered by the section a section handle stands on: the first listed
 * group that ENDS at `gate`, or the gate alone when none does. The handle sits
 * at the end of one section, so it never verifies more than that.
 */
export function sectionEndingAt(gate: number, allGateGroups: GateGroup[]): number[] {
  const group = allGateGroups.find(
    (g) => g.gates.length > 0 && Math.max(...g.gates) === gate
  )
  return group ? group.gates : [gate]
}
