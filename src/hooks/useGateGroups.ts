import { useCallback, useEffect, useMemo, useState } from 'react'
import { useClock } from '../clock/clockContext'
import type { GateGroup } from '../types/ui'
import { ALL_GATES_GROUP } from '../types/ui'
import {
  type GateGroupsConfig,
  DEFAULT_GATE_GROUPS_CONFIG,
  createGateGroup,
  updateGateGroup as updateGateGroupUtil,
  removeGateGroup as removeGateGroupUtil,
  getNextGroupColor,
  missingSectorGroups,
} from '../types/gateGroups'

// =============================================================================
// Types
// =============================================================================

export interface UseGateGroupsOptions {
  /** Event the groups are kept under */
  eventId?: string | null
  /** Course of the shown Phase; null when it is not known (the groups then stay with the race) */
  courseId?: string | null
  /** Shown race; keys the groups only while the course is not known */
  raceId?: string | null
  /** `sectorEndsAfterGate` of the course; null when it is not known */
  sectorEnds?: number[] | null
  /** Gate count of the course; null when it is not known */
  totalGates?: number | null
  /** localStorage key prefix */
  storageKeyPrefix?: string
}

export interface UseGateGroupsReturn {
  /** All available groups (all gates + custom) */
  allGroups: GateGroup[]
  /** User-defined custom groups */
  customGroups: GateGroup[]
  /** Currently active group (null = all gates) */
  activeGroup: GateGroup | null
  /** Active group ID */
  activeGroupId: string | null

  // Actions
  /** Set the active group by ID */
  setActiveGroup: (groupId: string | null) => void
  /** Add a new custom group */
  addGroup: (name: string, gates: number[], color?: string) => GateGroup
  /** Update an existing custom group */
  updateGroup: (groupId: string, updates: Partial<Omit<GateGroup, 'id'>>) => void
  /** Remove a custom group */
  removeGroup: (groupId: string) => void
  /** Clear all custom groups */
  clearCustomGroups: () => void
  /** The course has sectors, so groups can be made from them */
  hasSectors: boolean
  /** Add the course's sector groups that are missing; the other groups stay */
  addSectorGroups: () => void
  /** Reset to default state (all gates) */
  reset: () => void
}

// =============================================================================
// localStorage Helpers
// =============================================================================

const STORAGE_VERSION = 1

interface StoredGateGroupsData {
  version: number
  config: GateGroupsConfig
}

/**
 * Groups belong to the course under the event; with no course known they stay with the race under the
 * event. Without an event (no scope at all) the key is the old per-race one.
 */
function getStorageKey(
  prefix: string,
  eventId: string | null,
  courseId: string | null,
  raceId: string | null
): string {
  if (!eventId) return raceId ? `${prefix}-${raceId}` : prefix
  if (courseId) return `${prefix}-${eventId}-${courseId}`
  return raceId ? `${prefix}-${eventId}-race-${raceId}` : `${prefix}-${eventId}`
}

function readStored(key: string): GateGroupsConfig | null {
  try {
    const stored = localStorage.getItem(key)
    if (!stored) return null
    const data: StoredGateGroupsData = JSON.parse(stored)
    return data.version === STORAGE_VERSION ? data.config : DEFAULT_GATE_GROUPS_CONFIG
  } catch {
    return DEFAULT_GATE_GROUPS_CONFIG
  }
}

/** The stored groups of `key`; a course with none yet takes over the shown race's old entry, which stays. */
function loadFromStorage(key: string, oldKey: string | null): GateGroupsConfig {
  return readStored(key) ?? (oldKey ? readStored(oldKey) : null) ?? DEFAULT_GATE_GROUPS_CONFIG
}

function saveToStorage(key: string, config: GateGroupsConfig): void {
  try {
    const data: StoredGateGroupsData = {
      version: STORAGE_VERSION,
      config,
    }
    localStorage.setItem(key, JSON.stringify(data))
  } catch {
    // localStorage might be full or disabled
    console.warn('Failed to save gate groups to localStorage')
  }
}

// =============================================================================
// Hook Implementation
// =============================================================================

export function useGateGroups(options: UseGateGroupsOptions = {}): UseGateGroupsReturn {
  const {
    eventId = null,
    courseId = null,
    raceId = null,
    sectorEnds = null,
    totalGates = null,
    storageKeyPrefix = 'c123-penalty-check-gate-groups',
  } = options
  const clock = useClock()

  const storageKey = getStorageKey(storageKeyPrefix, eventId, courseId, raceId)
  const oldKey = eventId && courseId && raceId ? `${storageKeyPrefix}-${raceId}` : null

  // The groups of the shown key; a changed key loads its own before anything is shown or saved
  const [held, setHeld] = useState(() => ({ key: storageKey, config: loadFromStorage(storageKey, oldKey) }))
  let current = held
  if (held.key !== storageKey) {
    current = { key: storageKey, config: loadFromStorage(storageKey, oldKey) }
    setHeld(current)
  }
  // A course with sectors and nothing offered for it yet: its sector groups are created, once. The
  // judge's own groups stay as they are; the mark is stored with the groups.
  const sectorsKnown = sectorEnds !== null && sectorEnds.length > 0 && totalGates !== null && totalGates > 0
  if (sectorsKnown && !current.config.sectorGroupsCreated) {
    const groups =
      current.config.groups.length === 0 ? missingSectorGroups(clock, [], sectorEnds, totalGates) : current.config.groups
    current = { key: current.key, config: { ...current.config, groups, sectorGroupsCreated: true } }
    setHeld(current)
  }
  const config = current.config
  const setConfig = useCallback(
    (update: (prev: GateGroupsConfig) => GateGroupsConfig) =>
      setHeld((prev) => ({ ...prev, config: update(prev.config) })),
    []
  )

  // Save to storage when config changes; a default never written stays unwritten
  useEffect(() => {
    if (held.key !== storageKey) return
    if (held.config === DEFAULT_GATE_GROUPS_CONFIG && localStorage.getItem(storageKey) === null) return
    saveToStorage(storageKey, held.config)
  }, [storageKey, held])

  // All groups: ALL_GATES + custom
  const allGroups = useMemo(() => [ALL_GATES_GROUP, ...config.groups], [config.groups])

  // Find active group
  const activeGroup = useMemo(() => {
    if (!config.activeGroupId) return null
    return allGroups.find((g) => g.id === config.activeGroupId) ?? null
  }, [allGroups, config.activeGroupId])

  // =============================================================================
  // Actions
  // =============================================================================

  const setActiveGroup = useCallback((groupId: string | null) => {
    setConfig((prev) => ({
      ...prev,
      activeGroupId: groupId,
    }))
  }, [setConfig])

  const addGroup = useCallback(
    (name: string, gates: number[], color?: string): GateGroup => {
      const newGroup = createGateGroup(
        clock,
        name,
        gates,
        color ?? getNextGroupColor(config.groups)
      )

      setConfig((prev) => ({
        ...prev,
        groups: [...prev.groups, newGroup],
      }))

      return newGroup
    },
    [config.groups, clock, setConfig]
  )

  const updateGroup = useCallback(
    (groupId: string, updates: Partial<Omit<GateGroup, 'id'>>) => {
      setConfig((prev) => ({
        ...prev,
        groups: updateGateGroupUtil(prev.groups, groupId, updates),
      }))
    },
    [setConfig]
  )

  const removeGroup = useCallback((groupId: string) => {
    setConfig((prev) => ({
      ...prev,
      groups: removeGateGroupUtil(prev.groups, groupId),
      // If removing active group, reset to all gates
      activeGroupId: prev.activeGroupId === groupId ? null : prev.activeGroupId,
    }))
  }, [setConfig])

  const clearCustomGroups = useCallback(() => {
    setConfig((prev) => ({
      ...prev,
      groups: [],
      activeGroupId: null,
    }))
  }, [setConfig])

  const addSectorGroups = useCallback(() => {
    if (!sectorsKnown) return
    setConfig((prev) => ({
      ...prev,
      groups: [...prev.groups, ...missingSectorGroups(clock, prev.groups, sectorEnds, totalGates)],
      sectorGroupsCreated: true,
    }))
  }, [sectorsKnown, sectorEnds, totalGates, clock, setConfig])

  const reset = useCallback(() => {
    setConfig(() => DEFAULT_GATE_GROUPS_CONFIG)
  }, [setConfig])

  return {
    allGroups,
    customGroups: config.groups,
    activeGroup,
    activeGroupId: config.activeGroupId,

    setActiveGroup,
    addGroup,
    updateGroup,
    removeGroup,
    clearCustomGroups,
    hasSectors: sectorsKnown,
    addSectorGroups,
    reset,
  }
}
