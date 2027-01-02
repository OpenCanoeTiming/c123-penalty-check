/**
 * The shell renders from a hand-built TabletView alone: each reason there is
 * no grid has its empty state, and a grid view renders the grid.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { TabletShell, type TabletShellProps } from './TabletShell'
import type { NoGridReason, TabletActions, TabletView, WriteView } from '../view/tabletView'
import type { Settings } from '../hooks/useSettings'
import { APP_VERSION } from '../version'

// jsdom doesn't implement scrollBy; the grid calls it when focus moves.
HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()

const settings: Settings = {
  serverUrl: 'ws://localhost:27123/ws',
  serverHistory: [],
  theme: 'auto',
  sortBy: 'startOrder',
}

function view(overrides: Partial<TabletView> = {}): TabletView {
  return {
    connection: 'connected',
    staleSince: null,
    races: [{ id: 'R1', label: 'K1m', running: true, progress: null }],
    selectedRaceId: 'R1',
    content: {
      kind: 'grid',
      course: { gates: [{ number: 1, upstream: false }, { number: 2, upstream: true }] },
      rows: [
        {
          key: '42',
          bib: '42',
          name: 'Test Competitor',
          startOrder: 1,
          rank: 1,
          resultText: '90.00s',
          penaltyText: '+2',
          gates: [0, 2],
          disabled: false,
          gateStates: [
            { check: 'plain', openFlag: null, write: null },
            { check: 'plain', openFlag: null, write: null },
          ],
        },
      ],
    },
    progress: { checked: 0, total: 0, openFlags: 0 },
    writes: [],
    verification: { state: 'available' },
    ...overrides,
  }
}

function actions(): TabletActions {
  return {
    selectRace: vi.fn(),
    submitPenalty: vi.fn(),
    toggleCheck: vi.fn(),
    verifySection: vi.fn(),
    raiseFlag: vi.fn().mockResolvedValue(null),
    abandonFlag: vi.fn(),
    resolveFlag: vi.fn().mockResolvedValue(null),
    writeAction: vi.fn(),
  }
}

function renderShell(tabletView: TabletView, tabletActions: TabletActions = actions()) {
  const props: TabletShellProps = {
    view: tabletView,
    actions: tabletActions,
    settings,
    onSettingsChange: vi.fn(),
    onTestConnection: vi.fn(),
    gateGroups: {
      totalGates: 2,
      all: [],
      custom: [],
      active: null,
      activeId: null,
      setActive: vi.fn(),
      add: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
    },
  }
  const result = render(<TabletShell {...props} />)
  /** Shows a later view of the same shell, as the store's next state would. */
  const showView = (next: TabletView) => result.rerender(<TabletShell {...props} view={next} />)
  return Object.assign(result, { showView })
}

function none(reason: NoGridReason, overrides: Partial<TabletView> = {}): TabletView {
  return view({ content: { kind: 'none', reason }, ...overrides })
}

describe('TabletShell empty states', () => {
  it('shows loading while connecting', () => {
    renderShell(none('connecting', { connection: 'connecting' }))
    expect(screen.getByTestId('empty-state')).toHaveAttribute('data-variant', 'loading')
  })

  it('shows not connected with a way into the settings', () => {
    renderShell(none('disconnected', { connection: 'disconnected' }))
    expect(screen.getByTestId('empty-state')).toHaveAttribute('data-variant', 'disconnected')
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('shows no active races', () => {
    renderShell(none('no-races', { races: [], selectedRaceId: null }))
    expect(screen.getByTestId('empty-state')).toHaveAttribute('data-variant', 'no-races')
    expect(screen.getByText('No active races')).toBeInTheDocument()
  })

  it('asks for a race when none is selected', () => {
    renderShell(none('select-race', { selectedRaceId: null }))
    expect(screen.getByTestId('empty-state')).toHaveAttribute('data-variant', 'no-races')
    expect(screen.getByText('Select a race')).toBeInTheDocument()
  })

  it('shows no competitors', () => {
    renderShell(none('no-competitors'))
    expect(screen.getByTestId('empty-state')).toHaveAttribute('data-variant', 'no-competitors')
  })

  it('shows loading while the course is not known yet', () => {
    renderShell(none('loading-course'))
    expect(screen.getByTestId('empty-state')).toHaveAttribute('data-variant', 'loading')
  })

  it('says the course is awaited when the link is up and only the course is missing', () => {
    renderShell(none('loading-course'))
    expect(screen.getByText('Waiting for the course')).toBeInTheDocument()
  })

  it('goes back to the connecting text when the link drops while the course is missing', () => {
    renderShell(none('loading-course', { connection: 'connecting' }))
    expect(screen.queryByText('Waiting for the course')).toBeNull()
    expect(screen.getByTestId('empty-state')).toHaveAttribute('data-variant', 'loading')
  })
})

describe('TabletShell grid', () => {
  it('renders the grid rows of the view', () => {
    renderShell(view())
    expect(screen.queryByTestId('empty-state')).toBeNull()
    expect(screen.getByText('Test Competitor')).toBeInTheDocument()
  })
})

describe('TabletShell footer', () => {
  it('shows the application version the build knows', () => {
    const { container } = renderShell(view())
    expect(container.querySelector('.footer-version')).toHaveTextContent(`C123 Penalty Check v${APP_VERSION} `)
  })

  it('shows why verification is unavailable as text', () => {
    renderShell(view({ verification: { state: 'unavailable', reason: 'Load an XML file into the server first.' } }))
    expect(screen.getByText('Verification unavailable')).toBeInTheDocument()
    expect(screen.getByText('Load an XML file into the server first.')).toBeInTheDocument()
  })

  const pending = (id: string): WriteView => ({
    id,
    status: 'pending',
    rowKey: '42',
    bib: '42',
    gate: 1,
    value: 2,
    text: 'pending 3 s',
    actions: ['send-again', 'dismiss'],
  })

  it('counts the pending writes, not the other entries', () => {
    renderShell(
      view({ writes: [pending('w1'), pending('w2'), { ...pending('w3'), status: 'superseded', text: 'gone', actions: ['dismiss'] }] })
    )
    expect(screen.getByTitle('2 pending writes')).toHaveTextContent('2')
  })

  it('opens the list from the footer indicator and passes each entry action on', () => {
    const tabletActions = actions()
    renderShell(view({ writes: [pending('w1')] }), tabletActions)
    expect(screen.queryByRole('dialog', { name: 'Corrections' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /corrections/i }))
    const list = screen.getByRole('dialog', { name: 'Corrections' })
    expect(within(list).getByText('pending 3 s')).toBeInTheDocument()
    fireEvent.click(within(list).getByRole('button', { name: 'Send again' }))
    fireEvent.click(within(list).getByRole('button', { name: 'Dismiss' }))
    expect(tabletActions.writeAction).toHaveBeenNthCalledWith(1, 'w1', 'send-again')
    expect(tabletActions.writeAction).toHaveBeenNthCalledWith(2, 'w1', 'dismiss')
  })

  it('shows no indicator when there is nothing to list', () => {
    renderShell(view())
    expect(screen.queryByRole('button', { name: /corrections/i })).toBeNull()
  })
})

describe('TabletShell flag dialog', () => {
  const OFFLINE = 'Could not reach the server - it may be offline or blocking the request.'

  function openAddFlag() {
    fireEvent.contextMenu(screen.getAllByRole('gridcell')[0])
    fireEvent.click(screen.getByText('Add flag…'))
  }

  /** The view with a flag open on gate 1 of the row, as the broadcast would show it. */
  function withFlag(comment: string, suggestedValue?: number | null): TabletView {
    const base = view()
    if (base.content.kind !== 'grid') throw new Error('no grid')
    const [row] = base.content.rows
    const gateStates = [{ ...row.gateStates[0], openFlag: { id: 'f-1', comment, suggestedValue, resolved: false } }, row.gateStates[1]]
    return view({ content: { ...base.content, rows: [{ ...row, gateStates }] } })
  }

  it('ends the flag key when the dialog is closed with Cancel', () => {
    const tabletActions = actions()
    renderShell(view(), tabletActions)
    openAddFlag()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(tabletActions.abandonFlag).toHaveBeenCalledWith('42', 1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ends the flag key when the dialog is closed with Escape', () => {
    const tabletActions = actions()
    renderShell(view(), tabletActions)
    openAddFlag()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(tabletActions.abandonFlag).toHaveBeenCalledWith('42', 1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes the dialog as a success when the judge’s own flag arrives by broadcast after a failed submit, with no second request', async () => {
    const tabletActions = actions()
    vi.mocked(tabletActions.raiseFlag).mockResolvedValue(OFFLINE)
    const shell = renderShell(view(), tabletActions)
    openAddFlag()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'touch on 1?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add flag' }))
    expect(await screen.findByText(OFFLINE)).toBeInTheDocument()

    shell.showView(withFlag('touch on 1?', undefined))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(tabletActions.raiseFlag).toHaveBeenCalledTimes(1)
    expect(tabletActions.abandonFlag).toHaveBeenCalledWith('42', 1)
  })

  it('keeps the dialog and its failure when the flag that arrives says something else', async () => {
    const tabletActions = actions()
    vi.mocked(tabletActions.raiseFlag).mockResolvedValue(OFFLINE)
    const shell = renderShell(view(), tabletActions)
    openAddFlag()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'touch on 1?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add flag' }))
    expect(await screen.findByText(OFFLINE)).toBeInTheDocument()

    shell.showView(withFlag('pole moved on 1', undefined))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText(OFFLINE)).toBeInTheDocument()
  })
})
