/**
 * Mounts the tablet shell on a store source: the view-model path that replaces the legacy container.
 */
import { useGateGroups } from '../hooks/useGateGroups'
import type { Settings } from '../hooks/useSettings'
import type { Api } from '../transport/api'
import { TabletShell, type ShellGateGroups } from '../shell/TabletShell'
import type { TabletPolicy } from './tabletPolicy'
import { useTabletView, type StoreSource } from './useTabletView'

export interface TabletProviderProps {
  source: StoreSource
  /** Where check and flag commands go; without it they send nothing. */
  api?: Api
  policy?: TabletPolicy
  settings: Settings
  onSettingsChange: (updates: Partial<Settings>) => void
  onTestConnection: (url: string) => void
  openSettingsOnMount?: boolean
}

export function TabletProvider({ source, api, policy, ...shell }: TabletProviderProps) {
  const { view, actions } = useTabletView(source, policy, shell.settings.sortBy, api)
  const groups = useGateGroups({ raceId: view.selectedRaceId })
  const gateGroups: ShellGateGroups = {
    totalGates: view.content.kind === 'grid' ? view.content.course.gates.length : null,
    all: groups.allGroups,
    custom: groups.customGroups,
    active: groups.activeGroup,
    activeId: groups.activeGroupId,
    setActive: groups.setActiveGroup,
    add: groups.addGroup,
    update: groups.updateGroup,
    remove: groups.removeGroup,
  }
  return <TabletShell view={view} actions={actions} gateGroups={gateGroups} {...shell} />
}
