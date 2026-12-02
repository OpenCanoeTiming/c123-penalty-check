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
} from '../types/gateGroups'

// =============================================================================
// Types
// =============================================================================

export interface UseGateGroupsOptions {
  /** Race ID for localStorage key scoping */
  raceId?: string | null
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

function getStorageKey(prefix: string, raceId: string | null): string {
  return raceId ? `${prefix}-${raceId}` : prefix
}

function loadFromStorage(key: string): GateGroupsConfig {
  try {
    const stored = localStorage.getItem(key)
    if (!stored) return DEFAULT_GATE_GROUPS_CONFIG

    const data: StoredGateGroupsData = JSON.parse(stored)
    if (data.version !== STORAGE_VERSION) {
      // Migration could be done here if needed
      return DEFAULT_GATE_GROUPS_CONFIG
    }

    return data.config
  } catch {
    return DEFAULT_GATE_GROUPS_CONFIG
  }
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
    raceId = null,
    storageKeyPrefix = 'c123-penalty-check-gate-groups',
  } = options
  const clock = useClock()

  // Storage key based on race ID
  const storageKey = useMemo(
    () => getStorageKey(storageKeyPrefix, raceId),
    [storageKeyPrefix, raceId]
  )

  // State
  const [config, setConfig] = useState<GateGroupsConfig>(() =>
    loadFromStorage(storageKey)
  )

  // Load from storage when race changes
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConfig(loadFromStorage(storageKey))
  }, [storageKey])

  // Save to storage when config changes
  useEffect(() => {
    saveToStorage(storageKey, config)
  }, [storageKey, config])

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
  }, [])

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
    [config.groups, clock]
  )

  const updateGroup = useCallback(
    (groupId: string, updates: Partial<Omit<GateGroup, 'id'>>) => {
      setConfig((prev) => ({
        ...prev,
        groups: updateGateGroupUtil(prev.groups, groupId, updates),
      }))
    },
    []
  )

  const removeGroup = useCallback((groupId: string) => {
    setConfig((prev) => ({
      ...prev,
      groups: removeGateGroupUtil(prev.groups, groupId),
      // If removing active group, reset to all gates
      activeGroupId: prev.activeGroupId === groupId ? null : prev.activeGroupId,
    }))
  }, [])

  const clearCustomGroups = useCallback(() => {
    setConfig((prev) => ({
      ...prev,
      groups: [],
      activeGroupId: null,
    }))
  }, [])

  const reset = useCallback(() => {
    setConfig(DEFAULT_GATE_GROUPS_CONFIG)
  }, [])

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
    reset,
  }
}
