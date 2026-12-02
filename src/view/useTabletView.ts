/**
 * Feeds the tablet shell from a store source: holds the latest store state and the judge's choice,
 * and derives the TabletView through `selectTabletView`. In #181 the source is the fixture source;
 * the live source follows (#189). Writes, checks and flags come later and are inert here.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { StoreState } from '../store/store'
import type { ResultsSortOption } from '../types/ui'
import { selectTabletView } from './selectTabletView'
import { DEFAULT_TABLET_POLICY, type TabletPolicy } from './tabletPolicy'
import type { TabletActions, TabletView } from './tabletView'

/** Starts delivering store states to `onState`; returns stop. */
export type StoreSource = (onState: (state: StoreState) => void) => () => void

/** Where the judge's choice is remembered, the same key as today. */
const REMEMBERED_RACE_KEY = 'c123-penalty-check-selected-race'

function readRemembered(): string | null {
  try {
    return localStorage.getItem(REMEMBERED_RACE_KEY)
  } catch {
    return null
  }
}

const NOT_YET = 'Not available yet'

export function useTabletView(
  source: StoreSource,
  policy: TabletPolicy = DEFAULT_TABLET_POLICY,
  sortBy: ResultsSortOption = 'startOrder'
): { view: TabletView; actions: TabletActions } {
  const [store, setStore] = useState<StoreState | null>(null)
  const [judgeChoice, setJudgeChoice] = useState<string | null>(readRemembered)

  useEffect(() => source(setStore), [source])

  const view = useMemo(
    () => selectTabletView(store, { judgeChoice }, policy, sortBy),
    [store, judgeChoice, policy, sortBy]
  )

  const selectRace = useCallback((raceId: string) => {
    setJudgeChoice(raceId)
    try {
      localStorage.setItem(REMEMBERED_RACE_KEY, raceId)
    } catch {
      // the choice still holds for this session
    }
  }, [])

  const actions = useMemo<TabletActions>(
    () => ({
      selectRace,
      submitPenalty: () => {},
      toggleCheck: () => {},
      verifySection: () => {},
      raiseFlag: async () => NOT_YET,
      resolveFlag: async () => NOT_YET,
    }),
    [selectRace]
  )

  return { view, actions }
}
