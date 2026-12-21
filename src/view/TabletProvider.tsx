/**
 * Mounts the tablet shell on a store source: the view-model path.
 */
import type { Clock } from '../clock/clock'
import { ClockProvider } from '../clock/clockContext'
import { useGateGroups } from '../hooks/useGateGroups'
import type { Settings } from '../hooks/useSettings'
import type { Api } from '../transport/api'
import type { TransportStatus } from '../transport/transport'
import { TabletShell, type ShellGateGroups } from '../shell/TabletShell'
import { DEFAULT_TABLET_POLICY, type TabletPolicy } from './tabletPolicy'
import type { TabletView } from './tabletView'
import { useTabletView, type StoreSource } from './useTabletView'

/** What the transport reports; absent for a source that is not the server, such as a fixture. */
export type TabletLink = { status: TransportStatus; noEvent: boolean; lastFrameAt?: number | null }

export interface TabletProviderProps {
  source: StoreSource
  link?: TabletLink
  /** Where check and flag commands go; without it they send nothing. */
  api?: Api
  policy?: TabletPolicy
  /** The Clock a pending write ages on and every timing site below runs on; the real one by default. */
  clock?: Clock
  /** Where this tablet's unresolved writes are kept; local storage by default. */
  storage?: Pick<Storage, 'getItem' | 'setItem'>
  settings: Settings
  onSettingsChange: (updates: Partial<Settings>) => void
  onTestConnection: (url: string) => void
  openSettingsOnMount?: boolean
}

/**
 * The view as the connection allows: what is held stays shown while the link is not live, only the
 * indicator changes (#194 choice 13); with no event configured yet, that is the main area.
 */
function linked(view: TabletView, link: TabletLink | undefined): TabletView {
  if (!link) return view
  const connection = link.status === 'live' ? 'connected' : link.status === 'connecting' ? 'connecting' : 'disconnected'
  const staleSince = link.status === 'stale' ? (link.lastFrameAt ?? null) : null
  if (link.noEvent) {
    return {
      ...view,
      connection,
      staleSince,
      races: [],
      selectedRaceId: null,
      gateGroupScope: { eventId: null, courseId: null, sectorEnds: null },
      content: { kind: 'none', reason: 'no-event' },
      progress: { checked: 0, total: 0, openFlags: 0 },
    }
  }
  // A server never reached holds nothing to keep shown: the legacy "not connected" screen.
  if (link.status === 'unreachable') return { ...view, connection, staleSince, content: { kind: 'none', reason: 'disconnected' } }
  return link.status === 'live' ? view : { ...view, connection, staleSince }
}

export function TabletProvider({ source, link, api, policy, clock, storage, ...shell }: TabletProviderProps) {
  const derived = useTabletView(source, policy, shell.settings.sortBy, api, { clock, storage })
  const { actions } = derived
  const view = linked(derived.view, link)
  const totalGates = view.content.kind === 'grid' ? view.content.course.gates.length : null
  const groups = useGateGroups({ ...view.gateGroupScope, raceId: view.selectedRaceId, totalGates })
  const gateGroups: ShellGateGroups = {
    totalGates,
    all: groups.allGroups,
    custom: groups.customGroups,
    active: groups.activeGroup,
    activeId: groups.activeGroupId,
    setActive: groups.setActiveGroup,
    add: groups.addGroup,
    update: groups.updateGroup,
    remove: groups.removeGroup,
    addSectors: groups.hasSectors ? groups.addSectorGroups : null,
  }
  const tablet = <TabletShell view={view} actions={actions} gateGroups={gateGroups} offerClearPenalty={(policy ?? DEFAULT_TABLET_POLICY).offerClearPenalty} {...shell} />
  return clock ? <ClockProvider clock={clock}>{tablet}</ClockProvider> : tablet
}
