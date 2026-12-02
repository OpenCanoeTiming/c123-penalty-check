/**
 * The shell renders from a hand-built TabletView alone: each reason there is
 * no grid has its empty state, and a grid view renders the grid.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { TabletShell, type TabletShellProps } from './TabletShell'
import type { NoGridReason, TabletActions, TabletView } from '../view/tabletView'
import type { Settings } from '../hooks/useSettings'

// jsdom doesn't implement scrollBy; the grid calls it when focus moves.
HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()

const settings: Settings = {
  serverUrl: 'ws://localhost:27123/ws',
  serverHistory: [],
  clientId: 'test-client',
  theme: 'auto',
  sortBy: 'startOrder',
}

function view(overrides: Partial<TabletView> = {}): TabletView {
  return {
    connection: 'connected',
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
    resolveFlag: vi.fn().mockResolvedValue(null),
  }
}

function renderShell(tabletView: TabletView) {
  const props: TabletShellProps = {
    view: tabletView,
    actions: actions(),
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
  return render(<TabletShell {...props} />)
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
})

describe('TabletShell grid', () => {
  it('renders the grid rows of the view', () => {
    renderShell(view())
    expect(screen.queryByTestId('empty-state')).toBeNull()
    expect(screen.getByText('Test Competitor')).toBeInTheDocument()
  })
})

describe('TabletShell footer', () => {
  it('shows why verification is unavailable as text', () => {
    renderShell(view({ verification: { state: 'unavailable', reason: 'Load an XML file into the server first.' } }))
    expect(screen.getByText('Verification unavailable')).toBeInTheDocument()
    expect(screen.getByText('Load an XML file into the server first.')).toBeInTheDocument()
  })

  it('shows the number of writes in flight', () => {
    renderShell(view({ writes: [{ id: 'w1' }, { id: 'w2' }] }))
    expect(screen.getByTitle('2 pending writes')).toHaveTextContent('2')
  })
})
