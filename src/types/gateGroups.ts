/**
 * Gate Groups Types and Utilities
 *
 * Types and utilities for gate grouping functionality.
 * Allows judges to work with subsets of gates (e.g., gates 1-4, 5-8).
 * Supports overlapping groups (e.g., judge 1: 1-4, judge 2: 5-8, helper: 4-6).
 */

import type { Clock } from '../clock/clock'
import type { GateGroup } from './ui'
import { ALL_GATES_GROUP } from './ui'

// Re-export for convenience
export type { GateGroup }
export { ALL_GATES_GROUP }

// =============================================================================
// Gate Groups Configuration
// =============================================================================

/**
 * Configuration for gate groups in a race
 */
export interface GateGroupsConfig {
  /** List of custom gate groups */
  groups: GateGroup[]
  /** ID of the currently active group (null = all gates) */
  activeGroupId: string | null
  /** The course's sector groups were offered once; a removed one does not come back by itself */
  sectorGroupsCreated?: boolean
}

/**
 * Default configuration with no custom groups
 */
export const DEFAULT_GATE_GROUPS_CONFIG: GateGroupsConfig = {
  groups: [],
  activeGroupId: null,
}

// =============================================================================
// Sector Groups
// =============================================================================

/**
 * A sector of the course: the gates after the previous sector end up to its own end
 */
export interface CourseSegment {
  /** Sector number (1-based) */
  number: number
  /** First gate in the sector (1-based, inclusive) */
  startGate: number
  /** Last gate in the sector (1-based, inclusive) */
  endGate: number
}

/**
 * Default colors for sector groups (distinct from GROUP_COLORS for custom groups)
 */
export const SEGMENT_COLORS = [
  '#0ea5e9', // Sky blue
  '#22c55e', // Green
  '#f59e0b', // Amber
  '#ef4444', // Red
  '#a855f7', // Purple
  '#ec4899', // Pink
  '#14b8a6', // Teal
  '#f97316', // Orange
] as const

/**
 * The sectors of a course from its sector ends (`Course.sectorEndsAfterGate`, a sector ends after the
 * gate named): each runs from the gate after the previous end up to and including its own end, and the
 * gates after the last end are the last sector. Nothing without ends.
 *
 * @example
 * createSegmentsFromSplits([6, 12], 18)
 * // [{ number: 1, startGate: 1, endGate: 6 }, { number: 2, startGate: 7, endGate: 12 }, { number: 3, startGate: 13, endGate: 18 }]
 */
export function createSegmentsFromSplits(ends: number[], totalGates: number): CourseSegment[] {
  if (ends.length === 0 || totalGates === 0) {
    return []
  }

  const segments: CourseSegment[] = []
  let startGate = 1

  for (const endGate of [...ends].sort((a, b) => a - b)) {
    // An end beyond the course or not past the previous one starts nothing
    if (endGate > totalGates || endGate < startGate) {
      continue
    }
    segments.push({ number: segments.length + 1, startGate, endGate })
    startGate = endGate + 1
  }

  if (startGate <= totalGates) {
    segments.push({ number: segments.length + 1, startGate, endGate: totalGates })
  }

  return segments
}

/**
 * Create gate groups from course sectors, each named by its number and gate range
 */
export function createGroupsFromSegments(clock: Clock, segments: CourseSegment[]): GateGroup[] {
  return segments.map((segment, index) => ({
    ...createGateGroup(
      clock,
      `Sector ${segment.number} (${segment.startGate}\u2013${segment.endGate})`,
      createGateRange(segment.startGate, segment.endGate)
    ),
    color: SEGMENT_COLORS[index % SEGMENT_COLORS.length],
  }))
}

/**
 * The sector groups of a course that no group of `existing` covers (same gates, whatever its name)
 */
export function missingSectorGroups(
  clock: Clock,
  existing: GateGroup[],
  sectorEnds: number[],
  totalGates: number
): GateGroup[] {
  const sectors = createGroupsFromSegments(clock, createSegmentsFromSplits(sectorEnds, totalGates))
  return sectors.filter((sector) => !existing.some((g) => sameGates(g.gates, sector.gates)))
}

function sameGates(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((gate, i) => gate === b[i])
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Create a range of gate numbers (1-based, inclusive)
 */
export function createGateRange(start: number, end: number): number[] {
  const gates: number[] = []
  for (let i = start; i <= end; i++) {
    gates.push(i)
  }
  return gates
}

/**
 * Check if a gate number is in a group
 * If group is ALL_GATES_GROUP (empty gates array), returns true
 */
export function isGateInGroup(gateNumber: number, group: GateGroup): boolean {
  if (group.gates.length === 0) {
    return true // ALL_GATES_GROUP or empty = show all
  }
  return group.gates.includes(gateNumber)
}

/**
 * Generate a unique ID for a new gate group
 */
export function generateGroupId(clock: Clock): string {
  return `group-${clock.now()}-${Math.random().toString(36).substring(2, 9)}`
}

/**
 * Create a new gate group with default values
 */
export function createGateGroup(
  clock: Clock,
  name: string,
  gates: number[],
  color?: string
): GateGroup {
  return {
    id: generateGroupId(clock),
    name,
    gates: [...gates].sort((a, b) => a - b),
    color,
  }
}

/**
 * Update a gate group in a list
 */
export function updateGateGroup(
  groups: GateGroup[],
  groupId: string,
  updates: Partial<Omit<GateGroup, 'id'>>
): GateGroup[] {
  return groups.map((group) =>
    group.id === groupId
      ? {
          ...group,
          ...updates,
          gates: updates.gates
            ? [...updates.gates].sort((a, b) => a - b)
            : group.gates,
        }
      : group
  )
}

/**
 * Remove a gate group from a list
 */
export function removeGateGroup(groups: GateGroup[], groupId: string): GateGroup[] {
  return groups.filter((group) => group.id !== groupId)
}

/**
 * Validate a gate group against the total number of gates
 */
export function validateGateGroup(
  group: GateGroup,
  totalGates: number
): { valid: boolean; errors: string[] } {
  const errors: string[] = []

  if (!group.name.trim()) {
    errors.push('Group name is required')
  }

  if (group.gates.length === 0 && group.id !== 'all') {
    errors.push('Group must include at least one gate')
  }

  const invalidGates = group.gates.filter((g) => g < 1 || g > totalGates)
  if (invalidGates.length > 0) {
    errors.push(`Invalid gate numbers: ${invalidGates.join(', ')}`)
  }

  const uniqueGates = new Set(group.gates)
  if (uniqueGates.size !== group.gates.length) {
    errors.push('Duplicate gate numbers in group')
  }

  return {
    valid: errors.length === 0,
    errors,
  }
}

// =============================================================================
// Predefined Color Palette
// =============================================================================

/**
 * Predefined colors for gate groups
 */
export const GROUP_COLORS = [
  '#3b82f6', // Blue
  '#10b981', // Green
  '#f59e0b', // Amber
  '#ef4444', // Red
  '#8b5cf6', // Purple
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#f97316', // Orange
] as const

/**
 * Get the next available color for a new group
 */
export function getNextGroupColor(existingGroups: GateGroup[]): string {
  const usedColors = new Set(existingGroups.map((g) => g.color).filter(Boolean))
  return GROUP_COLORS.find((c) => !usedColors.has(c)) ?? GROUP_COLORS[0]
}
