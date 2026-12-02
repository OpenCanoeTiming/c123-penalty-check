/**
 * Gate-group helpers
 */

import type { GateGroup } from '../types/ui'

/**
 * Gates covered by the section (gate group) containing `gate`.
 *
 * A gate is the base unit for verification; a group is just an accelerator
 * over it. When no group covers `gate` (including when no groups are
 * defined at all), the gate is its own one-gate section.
 */
export function sectionGatesFor(gate: number, allGateGroups: GateGroup[]): number[] {
  const group = allGateGroups.find((g) => g.gates.includes(gate))
  return group ? group.gates : [gate]
}
