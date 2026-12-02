/**
 * Today's wiring of the tablet, moved out of App.tsx unchanged in behaviour:
 * the WebSocket, checks, scoring and schedule hooks and the REST fetches,
 * turned into one TabletView through the legacy adapter and handed to the
 * shell with one TabletActions. Frozen until it is deleted whole.
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { TabletShell, type ShellGateGroups } from '../shell/TabletShell'
import { useC123WebSocket } from '../hooks/useC123WebSocket'
import { useSchedule } from '../hooks/useSchedule'
import { useGateGroups } from '../hooks/useGateGroups'
import { useChecks } from '../hooks/useChecks'
import type { useSettings } from '../hooks/useSettings'
import { useScoring } from '../hooks/useScoring'
import { fetchScheduleEnrichment } from '../services/scheduleApi'
import { fetchCourses, type CourseConfig } from '../services/coursesApi'
import { fetchRaceResults } from '../services/resultsApi'
import { createFlag, resolveFlag } from '../services/checksApi'
import { describeApiError } from '../services/http'
import { parseResultsGatesString, pickVerificationProps, submitPenaltyAndVerify } from '../utils'
import type { C123ResultsData } from '../types/c123server'
import type { CheckChangedEvent, FlagChangedEvent, FlagEntry, GateCheckStatus } from '../types/checks'
import type { PenaltyValue } from '../types/scoring'
import type { TabletActions, TabletContent, TabletView } from '../view/tabletView'
import {
  bibOfRowKey,
  toGridCourse,
  toGridRows,
  toNoGridReason,
  toRaceOptions,
  toVerificationView,
  toWriteViews,
} from '../view/legacyAdapter'

const STORAGE_KEY_SELECTED_RACE = 'c123-penalty-check-selected-race'

export interface LegacyTabletProps {
  settings: ReturnType<typeof useSettings>['settings']
  updateSettings: ReturnType<typeof useSettings>['updateSettings']
  openSettingsOnMount?: boolean
}

export function LegacyTablet({ settings, updateSettings, openSettingsOnMount }: LegacyTabletProps) {
  // Scoring API integration
  const {
    setGatePenalty,
    pendingOperations,
  } = useScoring()

  // useChecks needs the connectionState useC123WebSocket produces, but
  // useC123WebSocket needs checks.applyCheckEvent/applyFlagEvent as
  // callbacks - a real cycle within one render. Refs break it: these two
  // wrapper callbacks have stable identity forever, so useC123WebSocket only
  // ever wires them up once, while the refs themselves are kept pointing at
  // checks' latest (also stable) handlers once `checks` exists below.
  const applyCheckEventRef = useRef<(event: CheckChangedEvent) => void>(() => {})
  const applyFlagEventRef = useRef<(event: FlagChangedEvent) => void>(() => {})
  const handleChecksChanged = useCallback(
    (event: CheckChangedEvent) => applyCheckEventRef.current(event),
    []
  )
  const handleFlagChanged = useCallback(
    (event: FlagChangedEvent) => applyFlagEventRef.current(event),
    []
  )

  const {
    connectionState,
    schedule,
    results,
    raceConfig,
    connect,
  } = useC123WebSocket({
    url: settings.serverUrl,
    clientId: settings.clientId,
    onChecksChanged: handleChecksChanged,
    onFlagChanged: handleFlagChanged,
  })

  // Penalty verification state - event-wide, loaded once the server
  // connection is up.
  const checks = useChecks({ enabled: connectionState === 'connected' })

  useEffect(() => {
    applyCheckEventRef.current = checks.applyCheckEvent
    applyFlagEventRef.current = checks.applyFlagEvent
  }, [checks.applyCheckEvent, checks.applyFlagEvent])

  // REST API state
  const [dateMap, setDateMap] = useState<Map<string, string>>(new Map())
  const [courseNrMap, setCourseNrMap] = useState<Map<string, number>>(new Map())
  const [coursesMap, setCoursesMap] = useState<Map<number, CourseConfig>>(new Map())
  const [restResults, setRestResults] = useState<Map<string, C123ResultsData>>(new Map())

  // Fetch schedule enrichment + courses from REST API when connected
  useEffect(() => {
    if (connectionState !== 'connected') return
    let cancelled = false
    Promise.all([fetchScheduleEnrichment(), fetchCourses()]).then(([enrichment, courses]) => {
      if (cancelled) return
      // Clear stale REST results from previous connection
      setRestResults(new Map())
      if (enrichment.dateMap.size > 0) setDateMap(enrichment.dateMap)
      if (enrichment.courseNrMap.size > 0) setCourseNrMap(enrichment.courseNrMap)
      if (courses.size > 0) setCoursesMap(courses)
    })
    return () => { cancelled = true }
  }, [connectionState])

  const { races, runningRace, getRaceById } = useSchedule(schedule, dateMap, courseNrMap)

  // Selected race with localStorage persistence
  const [selectedRaceId, setSelectedRaceId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_SELECTED_RACE)
    } catch {
      return null
    }
  })

  // Auto-select running race, but respect explicit user selection
  const [hasUserSelected, setHasUserSelected] = useState(false)
  const effectiveSelectedRaceId = useMemo(() => {
    if (hasUserSelected && selectedRaceId) return selectedRaceId
    if (selectedRaceId && getRaceById(selectedRaceId)) return selectedRaceId
    return runningRace?.raceId ?? null
  }, [hasUserSelected, selectedRaceId, getRaceById, runningRace])

  // Persist selected race to localStorage
  const handleSelectRace = useCallback((raceId: string) => {
    setHasUserSelected(true)
    setSelectedRaceId(raceId)
    try {
      localStorage.setItem(STORAGE_KEY_SELECTED_RACE, raceId)
    } catch {
      // Ignore localStorage errors
    }
  }, [])

  const selectedRace = effectiveSelectedRaceId ? getRaceById(effectiveSelectedRaceId) : null

  // Resolve per-race gate config: REST courses as base, WebSocket raceConfig for running race
  const effectiveRaceConfig = useMemo(() => {
    // For running race, prefer WebSocket raceConfig (real-time)
    if (selectedRace?.isRunning && raceConfig) return raceConfig
    // For other races, look up from courses map
    if (selectedRace?.courseNr !== null && selectedRace?.courseNr !== undefined) {
      const course = coursesMap.get(selectedRace.courseNr)
      if (course) {
        return {
          nrSplits: 0,
          nrGates: course.nrGates,
          gateConfig: course.gateConfig,
          gateCaptions: Array.from({ length: course.nrGates }, (_, i) => String(i + 1)).join(','),
        }
      }
    }
    // Fallback to WebSocket raceConfig
    return raceConfig
  }, [selectedRace, raceConfig, coursesMap])

  // Lazy-fetch results from REST when selecting a race without WebSocket data
  useEffect(() => {
    if (!effectiveSelectedRaceId) return
    // Skip if WebSocket already has data
    if (results.has(effectiveSelectedRaceId)) return
    // Skip if REST already fetched
    if (restResults.has(effectiveSelectedRaceId)) return

    let cancelled = false
    fetchRaceResults(effectiveSelectedRaceId).then((data) => {
      if (cancelled || !data) return
      setRestResults((prev) => {
        const next = new Map(prev)
        next.set(effectiveSelectedRaceId, data)
        return next
      })
    })
    return () => { cancelled = true }
  }, [effectiveSelectedRaceId, results, restResults])

  // Get results: WebSocket takes priority, REST as fallback
  const selectedRaceResults = effectiveSelectedRaceId
    ? (results.get(effectiveSelectedRaceId) ?? restResults.get(effectiveSelectedRaceId))
    : undefined

  // Gate groups hook
  const {
    allGroups,
    customGroups,
    activeGroup,
    activeGroupId,
    setActiveGroup,
    addGroup,
    updateGroup,
    removeGroup,
  } = useGateGroups({
    raceConfig: effectiveRaceConfig,
    raceId: effectiveSelectedRaceId,
  })

  // Handler for testing connection from settings
  const handleTestConnection = useCallback(
    (url: string) => {
      // If URL is different from current, we'd need to temporarily connect
      // For now, just trigger a reconnect if same URL
      if (url === settings.serverUrl) {
        connect()
      }
    },
    [settings.serverUrl, connect]
  )

  // Handler for settings change that triggers reconnect
  const handleSettingsChange = useCallback(
    (updates: Parameters<typeof updateSettings>[0]) => {
      updateSettings(updates)
      // If server URL changed, the WebSocket hook will auto-reconnect due to URL change
    },
    [updateSettings]
  )

  // Penalty verification wiring
  // ---------------------------------------------------------------------

  // The live value of a gate, read from the currently selected race's
  // results row - useChecks needs it explicitly for both the empty-gate
  // rule (rule 3) and the check snapshot, since it never trusts a stale
  // value carried in its own state.
  const getLiveGateValue = useCallback(
    (bib: string, gate: number): number | null => {
      const row = selectedRaceResults?.rows.find((r) => r.bib === bib)
      if (!row) return null
      return parseResultsGatesString(row.gates)[gate - 1] ?? null
    },
    [selectedRaceResults]
  )

  // The live value comes with the call: the adapter already holds the row's
  // parsed gates, the same values getLiveGateValue would read.
  const getGateStatus = useCallback(
    (bib: string, gate: number, liveValue: number | null): GateCheckStatus => {
      if (!effectiveSelectedRaceId) return 'plain'
      return checks.getStatus(effectiveSelectedRaceId, bib, gate, liveValue)
    },
    [effectiveSelectedRaceId, checks]
  )

  const handleToggleCheck = useCallback(
    (bib: string, gate: number) => {
      if (!effectiveSelectedRaceId) return
      void checks.toggleGate(effectiveSelectedRaceId, bib, gate, getLiveGateValue(bib, gate))
    },
    [effectiveSelectedRaceId, checks, getLiveGateValue]
  )

  const handleVerifySection = useCallback(
    (bib: string, gates: number[]) => {
      if (!effectiveSelectedRaceId) return
      const liveValues = new Map(gates.map((gate) => [gate, getLiveGateValue(bib, gate)]))
      void checks.verifySection(effectiveSelectedRaceId, bib, gates, liveValues)
    },
    [effectiveSelectedRaceId, checks, getLiveGateValue]
  )

  const getOpenFlag = useCallback(
    (bib: string, gate: number): FlagEntry | null => {
      if (!effectiveSelectedRaceId) return null
      return checks.getFlags(effectiveSelectedRaceId, bib, gate).find((flag) => !flag.resolved) ?? null
    },
    [effectiveSelectedRaceId, checks]
  )

  // Flag create/resolve - a REST call away, not wrapped by useChecks. Its
  // effect reaches the UI the same way a penalty submission does: the server
  // broadcasts FlagChanged to every client (including the one that made the
  // request), and applyFlagEvent folds it in from there. A failure resolves
  // to the text the shell shows in the dialog.
  const handleRaiseFlag = useCallback(
    async (raceId: string, rowKey: string, gate: number, comment: string, suggestedValue?: number | null) => {
      try {
        await createFlag(raceId, bibOfRowKey(rowKey), gate, comment, suggestedValue)
        return null
      } catch (error) {
        // Kept for the devtools trail; what the operator sees is returned.
        console.error('Failed to submit flag:', error)
        return describeApiError(error)
      }
    },
    []
  )

  const handleResolveFlag = useCallback(async (raceId: string, flagId: string, resolution?: string) => {
    try {
      await resolveFlag(raceId, flagId, resolution)
      return null
    } catch (error) {
      // Kept for the devtools trail; what the operator sees is returned.
      console.error('Failed to submit flag:', error)
      return describeApiError(error)
    }
  }, [])

  // Per-race verification progress for the race switcher - only for races
  // whose rows are already in memory (WebSocket or lazily-fetched REST);
  // an unloaded race reports null so the switcher can tell "not loaded"
  // apart from "nothing verified yet" (#131).
  const getRaceCheckState = useCallback(
    (raceId: string) => {
      const raceResults = results.get(raceId) ?? restResults.get(raceId)
      if (!raceResults) return null
      const { checked, total, openFlags } = checks.getRaceProgress(raceId, raceResults.rows)
      return { checked, total, openFlags }
    },
    [results, restResults, checks]
  )

  // Footer verification progress for the selected race
  const raceProgress = useMemo(() => {
    if (!effectiveSelectedRaceId || !selectedRaceResults) {
      return { checked: 0, total: 0, openFlags: 0 }
    }
    const { checked, total, openFlags } = checks.getRaceProgress(effectiveSelectedRaceId, selectedRaceResults.rows)
    return { checked, total, openFlags }
  }, [checks, effectiveSelectedRaceId, selectedRaceResults])

  // View data for the shell, through the legacy adapter
  const raceOptions = useMemo(
    () => toRaceOptions(races, checks.available ? getRaceCheckState : undefined),
    [races, checks.available, getRaceCheckState]
  )

  const gridCourse = useMemo(() => toGridCourse(effectiveRaceConfig), [effectiveRaceConfig])

  const gridRows = useMemo(
    () =>
      toGridRows(
        selectedRaceResults?.rows ?? [],
        settings.sortBy,
        gridCourse.gates.length,
        pickVerificationProps(checks.available, { checkState: getGateStatus, openFlag: getOpenFlag })
      ),
    [selectedRaceResults, settings.sortBy, gridCourse, checks.available, getGateStatus, getOpenFlag]
  )

  const content = useMemo((): TabletContent => {
    const reason = toNoGridReason({
      connection: connectionState,
      raceCount: races.length,
      raceSelected: !!selectedRace,
      rowCount: selectedRaceResults?.rows.length ?? 0,
      courseKnown: !!effectiveRaceConfig,
    })
    return reason ? { kind: 'none', reason } : { kind: 'grid', course: gridCourse, rows: gridRows }
  }, [connectionState, races.length, selectedRace, selectedRaceResults, effectiveRaceConfig, gridCourse, gridRows])

  const view = useMemo(
    (): TabletView => ({
      connection: connectionState,
      races: raceOptions,
      selectedRaceId: effectiveSelectedRaceId,
      content,
      progress: raceProgress,
      writes: toWriteViews(pendingOperations),
      verification: toVerificationView(checks.available, checks.loading, checks.unavailableReason),
    }),
    [
      connectionState,
      raceOptions,
      effectiveSelectedRaceId,
      content,
      raceProgress,
      pendingOperations,
      checks.available,
      checks.loading,
      checks.unavailableReason,
    ]
  )

  // Handler for penalty submission - the write/verify ordering (rule 4) and
  // the empty-gate guard (rule 3) live in submitPenaltyAndVerify, tested on
  // their own in src/utils/verification.test.ts.
  const handlePenaltySubmit = useCallback(
    (bib: string, gate: number, value: PenaltyValue, raceId?: string) =>
      submitPenaltyAndVerify(bib, gate, value, raceId, {
        setGatePenalty,
        verifyGate: checks.verifyGate,
        checksAvailable: checks.available,
      }),
    [setGatePenalty, checks]
  )

  // The shell hands back row keys; on the legacy path a key resolves to a bib
  const actions = useMemo(
    (): TabletActions => ({
      selectRace: handleSelectRace,
      submitPenalty: (rowKey, gate, value) =>
        void handlePenaltySubmit(bibOfRowKey(rowKey), gate, value, effectiveSelectedRaceId ?? undefined),
      toggleCheck: (rowKey, gate) => handleToggleCheck(bibOfRowKey(rowKey), gate),
      verifySection: (rowKey, gates) => handleVerifySection(bibOfRowKey(rowKey), gates),
      raiseFlag: handleRaiseFlag,
      resolveFlag: handleResolveFlag,
    }),
    [
      handleSelectRace,
      handlePenaltySubmit,
      effectiveSelectedRaceId,
      handleToggleCheck,
      handleVerifySection,
      handleRaiseFlag,
      handleResolveFlag,
    ]
  )

  const gateGroups = useMemo(
    (): ShellGateGroups => ({
      totalGates: effectiveRaceConfig ? effectiveRaceConfig.nrGates : null,
      all: allGroups,
      custom: customGroups,
      active: activeGroup,
      activeId: activeGroupId,
      setActive: setActiveGroup,
      add: addGroup,
      update: updateGroup,
      remove: removeGroup,
    }),
    [
      effectiveRaceConfig,
      allGroups,
      customGroups,
      activeGroup,
      activeGroupId,
      setActiveGroup,
      addGroup,
      updateGroup,
      removeGroup,
    ]
  )

  return (
    <TabletShell
      view={view}
      actions={actions}
      settings={settings}
      onSettingsChange={handleSettingsChange}
      onTestConnection={handleTestConnection}
      gateGroups={gateGroups}
      openSettingsOnMount={openSettingsOnMount}
    />
  )
}
