import { useState, useCallback, useEffect } from 'react'
import { Badge, Button, Modal, Spinner } from '@opencanoetiming/timing-design-system'
import { Layout, Header, ResultsGrid, GateGroupEditor, CheckProgress, Settings, EmptyState, FlagDialog } from '../components'
import type { FlagDialogSubmitInput } from '../components'
import { useSettingsShortcut } from '../hooks/useSettingsShortcut'
import type { Settings as SettingsValues } from '../hooks/useSettings'
import type { GateGroup } from '../types/ui'
import { APP_VERSION } from '../version'
import type { FlagView, TabletActions, TabletView, WriteEntryAction, WriteView } from '../view/tabletView'

/** The gate groups of this tablet: local to it, not race data. */
export interface ShellGateGroups {
  /** Gate count of the selected race's course, or null while it is not known. */
  totalGates: number | null
  all: GateGroup[]
  custom: GateGroup[]
  active: GateGroup | null
  activeId: string | null
  setActive: (groupId: string | null) => void
  add: (name: string, gates: number[], color?: string) => GateGroup
  update: (groupId: string, updates: Partial<Omit<GateGroup, 'id'>>) => void
  remove: (groupId: string) => void
  /** Adds the course's missing sector groups; null for a course without sectors. */
  addSectors?: (() => void) | null
}

export interface TabletShellProps {
  view: TabletView
  actions: TabletActions
  settings: SettingsValues
  onSettingsChange: (updates: Partial<SettingsValues>) => void
  onTestConnection: (url: string) => void
  gateGroups: ShellGateGroups
  openSettingsOnMount?: boolean
  /** `offerClearPenalty` of the tablet's policy: Delete in the grid and in the keyboard help. */
  offerClearPenalty?: boolean
}

/** What the flag dialog is open for: a new flag on a gate, or an existing one to close out. */
type FlagDialogTarget =
  | { mode: 'create'; raceId: string; rowKey: string; gate: number }
  | { mode: 'resolve'; raceId: string; flag: FlagView }

/**
 * The open flag dialog, or null when there is none.
 *
 * Target, in-flight marker and last failure are one state object rather than
 * three separate ones on purpose. A submit is not cancelled when the operator
 * closes the dialog out from under it - fetchWithRetry can still be mid-retry
 * for seconds - so when the request finally settles it has to prove it is
 * still about the dialog on screen before touching anything, or a failure
 * from a flag already dismissed lands on whichever flag was opened next.
 * `target`'s own object identity answers that (a fresh object per open),
 * checked inside the state updater, which needs no generation counter kept in
 * sync alongside - and, unlike a ref, is readable during render.
 */
interface FlagDialogState {
  target: FlagDialogTarget
  error: string | null
  submitting: boolean
  /** What a create submit sent, and the gate's open flag then; the broadcast of that flag may arrive after a failure. */
  /** The judge's own flag arrived by broadcast: the dialog is done. */
  arrived?: boolean
  sent?: { comment: string; suggestedValue: number | null; flagBefore: string | null }
}

/** The open flag on a gate of a row of the view, if any. */
function openFlagOn(view: TabletView, rowKey: string, gate: number): FlagView | null {
  if (view.content.kind !== 'grid') return null
  return view.content.rows.find((r) => r.key === rowKey)?.gateStates[gate - 1]?.openFlag ?? null
}

const WRITE_ACTION_LABELS: Record<WriteEntryAction, string> = {
  'send-again': 'Send again',
  dismiss: 'Dismiss',
  withdraw: 'Withdraw',
}

/** The corrections list: each entry with its status text and what the judge can do with it. */
function CorrectionsList({
  writes,
  onAction,
  onClose,
}: {
  writes: WriteView[]
  onAction?: (entryId: string, action: WriteEntryAction) => void
  onClose: () => void
}) {
  return (
    <Modal open onClose={onClose} title="Corrections">
      <ul className="corrections-list">
        {writes.map((w) => (
          <li key={w.id} className={`corrections-entry corrections-entry--${w.status}`}>
            <span className="corrections-target">
              Bib {w.bib}
              {w.gate !== null && ` · gate ${w.gate}`}
              {w.clear ? ' · delete' : w.value !== null && ` · ${w.value}`}
            </span>
            <span className="corrections-text">{w.text}</span>
            {onAction &&
              w.actions.map((action) => (
                <Button key={action} size="sm" variant="secondary" onClick={() => onAction(w.id, action)}>
                  {WRITE_ACTION_LABELS[action]}
                </Button>
              ))}
          </li>
        ))}
      </ul>
    </Modal>
  )
}

/**
 * The tablet's layout: header with the race selector, footer, settings,
 * gate-group editor, flag dialog, and the grid or the reason there is none.
 * It renders one TabletView and asks for changes through one TabletActions.
 */
export function TabletShell({
  view,
  actions,
  settings,
  onSettingsChange,
  onTestConnection,
  gateGroups,
  openSettingsOnMount,
  offerClearPenalty,
}: TabletShellProps) {
  const { selectedRaceId } = view
  const verificationAvailable = view.verification.state === 'available'

  // Settings modal state
  const [showSettings, setShowSettings] = useState(openSettingsOnMount ?? false)

  // Gate group editor state
  const [showGateGroupEditor, setShowGateGroupEditor] = useState(false)

  // Corrections list, opened from the footer indicator
  const [showWrites, setShowWrites] = useState(false)

  // Settings keyboard shortcut (Ctrl+,)
  useSettingsShortcut({
    onOpenSettings: () => setShowSettings(true),
    enabled: !showSettings && !showGateGroupEditor,
  })

  // "Only running" filter for race selector
  const [onlyRunning, setOnlyRunning] = useState(false)
  const visibleRaces = onlyRunning ? view.races.filter((race) => race.running) : view.races

  // Flag dialog (create/resolve). Its effect reaches the view the same way a
  // penalty submission does: the server broadcasts the change to every
  // client, including this one - no optimistic update here.
  const [flagDialog, setFlagDialog] = useState<FlagDialogState | null>(null)

  const openFlagDialog = useCallback((target: FlagDialogTarget) => {
    setFlagDialog({ target, error: null, submitting: false })
  }, [])

  const handleAddFlag = useCallback(
    (rowKey: string, gate: number) => {
      if (!selectedRaceId) return
      openFlagDialog({ mode: 'create', raceId: selectedRaceId, rowKey, gate })
    },
    [selectedRaceId, openFlagDialog]
  )

  const handleResolveFlag = useCallback(
    (flag: FlagView) => {
      if (!selectedRaceId) return
      openFlagDialog({ mode: 'resolve', raceId: selectedRaceId, flag })
    },
    [selectedRaceId, openFlagDialog]
  )

  const handleFlagDialogClose = useCallback(() => {
    if (flagDialog?.target.mode === 'create') actions.abandonFlag(flagDialog.target.rowKey, flagDialog.target.gate)
    setFlagDialog(null)
  }, [flagDialog, actions])

  const handleFlagDialogSubmit = useCallback(
    async (input: FlagDialogSubmitInput) => {
      if (!flagDialog || flagDialog.submitting) return
      const { target } = flagDialog

      const sent =
        target.mode === 'create'
          ? {
              comment: input.comment ?? '',
              suggestedValue: input.suggestedValue ?? null,
              flagBefore: openFlagOn(view, target.rowKey, target.gate)?.id ?? null,
            }
          : undefined
      setFlagDialog((current) =>
        current?.target === target ? { ...current, submitting: true, error: null, sent } : current
      )

      const failure =
        target.mode === 'create'
          ? await actions.raiseFlag(target.raceId, target.rowKey, target.gate, input.comment ?? '', input.suggestedValue)
          : await actions.resolveFlag(target.raceId, target.flag.id, input.resolution)

      setFlagDialog((current) => {
        // A different dialog (or none) is on screen: this request lost the
        // race and has nothing left to say. Whatever opened in the meantime
        // owns this state now.
        if (current?.target !== target) return current

        // Stay open and say why. Closing on failure is indistinguishable
        // from success to anyone not holding a devtools window: the flag
        // sits exactly where it was and nothing explains it. That is how a
        // server-side CORS gap (no PATCH in Access-Control-Allow-Methods)
        // read on a tablet as "Resolve just
        // does nothing".
        if (failure) return { ...current, submitting: false, error: failure }

        return null
      })
    },
    [flagDialog, actions, view]
  )

  // A submit that failed on the way back may have arrived: its flag then shows up by broadcast, and a resend
  // would raise a second identical one. That flag is the judge's own, so the dialog closes as a success.
  // Set while rendering (the dialog's own state), not in an effect.
  if (flagDialog && !flagDialog.arrived && flagDialog.target.mode === 'create' && flagDialog.error && flagDialog.sent) {
    const { rowKey, gate } = flagDialog.target
    const { comment, suggestedValue, flagBefore } = flagDialog.sent
    const flag = openFlagOn(view, rowKey, gate)
    if (flag && flag.id !== flagBefore && flag.comment === comment && (flag.suggestedValue ?? null) === suggestedValue) {
      setFlagDialog({ ...flagDialog, arrived: true })
    }
  }
  const arrivedKey = flagDialog?.arrived && flagDialog.target.mode === 'create' ? flagDialog.target : null
  useEffect(() => {
    if (arrivedKey) actions.abandonFlag(arrivedKey.rowKey, arrivedKey.gate)
  }, [arrivedKey, actions])

  const { checked, total, openFlags } = view.progress
  const footerProgress = {
    checked,
    total,
    openFlags,
    percentage: total > 0 ? Math.round((checked / total) * 100) : 0,
  }
  const pendingCount = view.writes.filter((w) => w.status === 'pending').length

  // Apply theme to document element
  // Design system uses .theme-light / .theme-dark classes on :root
  useEffect(() => {
    const theme = settings.theme ?? 'auto'
    const root = document.documentElement

    // Remove any existing theme classes
    root.classList.remove('theme-light', 'theme-dark')

    if (theme !== 'auto') {
      // Set explicit theme class
      root.classList.add(`theme-${theme}`)
    }
    // For 'auto', no class needed - DS uses @media (prefers-color-scheme: dark)
  }, [settings.theme])

  const { content } = view

  return (
    <Layout
      header={
        <Header
          races={visibleRaces}
          selectedRaceId={selectedRaceId}
          onSelectRace={actions.selectRace}
          isConnected={view.connection === 'connected'}
          staleSince={view.staleSince}
          onOpenSettings={() => setShowSettings(true)}
          onlyRunning={onlyRunning}
          onToggleOnlyRunning={() => setOnlyRunning((v) => !v)}
        />
      }
      footer={
        <div className="footer-content">
          {/* Left: Version and pending writes */}
          <span className="footer-version">
            C123 Penalty Check v{APP_VERSION} &bull; Open Canoe Timing
            {view.writes.length > 0 && (
              <button
                type="button"
                className="corrections-indicator"
                aria-label={`Corrections: ${pendingCount} pending of ${view.writes.length}`}
                onClick={() => setShowWrites(true)}
              >
                {pendingCount > 0 && (
                  <span className="pending-writes" title={`${pendingCount} pending write${pendingCount > 1 ? 's' : ''}`}>
                    <Spinner size="sm" aria-hidden="true" />
                    <span className="pending-count">{pendingCount}</span>
                  </span>
                )}
                {view.writes.length > pendingCount && <Badge tone="warning">{view.writes.length - pendingCount}</Badge>}
              </button>
            )}
            {view.connection === 'connected' && view.verification.state === 'unavailable' && (
              <span className="verification-unavailable">
                <Badge tone="warning">Verification unavailable</Badge>
                {/* The reason is rendered as text, not just a title attribute -
                    a title tooltip never appears on a touch device, and this
                    app is built for a tablet. */}
                <span className="verification-unavailable-reason">{view.verification.reason}</span>
              </span>
            )}
          </span>

          {/* Right: Check progress */}
          {verificationAvailable && <CheckProgress progress={footerProgress} label="Verified" compact />}
        </div>
      }
    >
      {/* Gate Group Editor Modal */}
      {showGateGroupEditor && gateGroups.totalGates !== null && (
        <GateGroupEditor
          totalGates={gateGroups.totalGates}
          groups={gateGroups.custom}
          activeGroupId={gateGroups.activeId}
          onAddGroup={gateGroups.add}
          onUpdateGroup={gateGroups.update}
          onRemoveGroup={gateGroups.remove}
          onSetActiveGroup={gateGroups.setActive}
          onAddSectorGroups={gateGroups.addSectors ?? undefined}
          onClose={() => setShowGateGroupEditor(false)}
        />
      )}

      {/* Settings Modal */}
      {showSettings && (
        <Settings
          settings={settings}
          onSettingsChange={onSettingsChange}
          connectionState={view.connection}
          onTestConnection={onTestConnection}
          gateGroups={gateGroups.custom}
          onOpenGateGroupEditor={() => setShowGateGroupEditor(true)}
          offerClearPenalty={offerClearPenalty}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Corrections list */}
      {showWrites && view.writes.length > 0 && (
        <CorrectionsList writes={view.writes} onAction={actions.writeAction} onClose={() => setShowWrites(false)} />
      )}

      {/* Flag Dialog (create/resolve) */}
      {flagDialog && !flagDialog.arrived && (
        <FlagDialog
          mode={flagDialog.target.mode}
          flag={flagDialog.target.mode === 'resolve' ? flagDialog.target.flag : undefined}
          error={flagDialog.error}
          submitting={flagDialog.submitting}
          onSubmit={handleFlagDialogSubmit}
          onClose={handleFlagDialogClose}
        />
      )}

      {/* Main content area with empty states */}
      {(() => {
        if (content.kind === 'grid') {
          return (
            <ResultsGrid
              // One mount per race selection: later data updates the rows in place, so an open
              // menu and the keyboard focus survive. The sticky columns need no remount on a
              // changed gate count - the headers and cells are laid out from the rendered gates.
              key={`grid-${selectedRaceId}`}
              rows={content.rows}
              course={content.course}
              activeGateGroup={gateGroups.active}
              allGateGroups={gateGroups.all}
              onGroupSelect={gateGroups.setActive}
              onPenaltySubmit={actions.submitPenalty}
              offerClearPenalty={offerClearPenalty}
              {...(verificationAvailable
                ? {
                    onToggleCheck: actions.toggleCheck,
                    onVerifySection: actions.verifySection,
                    onAddFlag: handleAddFlag,
                    onResolveFlag: handleResolveFlag,
                  }
                : {})}
            />
          )
        }
        switch (content.reason) {
          case 'connecting':
            return <EmptyState variant="loading" />
          case 'loading-course':
            // While the link is down the course cannot arrive: the connecting text is the true one then
            return view.connection === 'connected' ? (
              <EmptyState
                variant="loading"
                title="Waiting for the course"
                message="Connected. The gates of this race have not arrived from the timing system yet."
              />
            ) : (
              <EmptyState variant="loading" />
            )
          case 'disconnected':
            return (
              <EmptyState
                variant="disconnected"
                action={{
                  label: 'Open Settings',
                  onClick: () => setShowSettings(true),
                }}
              />
            )
          case 'no-races':
            return <EmptyState variant="no-races" />
          case 'select-race':
            return (
              <EmptyState
                variant="no-races"
                title="Select a race"
                message="Choose a race from the selector above to start scoring."
              />
            )
          case 'no-competitors':
            return <EmptyState variant="no-competitors" />
          case 'no-event':
            return (
              <EmptyState
                variant="no-races"
                title="No event configured yet"
                message="The timing server has no event yet. The races appear once one is set up."
              />
            )
          case 'no-course':
            return (
              <EmptyState
                variant="no-races"
                title="No course configured"
                message="This race has no course with gates configured in the timing system."
              />
            )
        }
      })()}
    </Layout>
  )
}
