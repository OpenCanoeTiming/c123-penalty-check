import { Fragment, StrictMode } from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Settings, type SettingsProps } from './Settings'
import { ClockProvider } from '../../clock/clockContext'
import { createFakeClock } from '../../clock/fakeClock'
import { act } from '@testing-library/react'

function renderSettings(overrides: Partial<SettingsProps> = {}) {
  const props: SettingsProps = {
    settings: {
      serverUrl: 'ws://127.0.0.1:27123/ws',
      serverHistory: [],
      theme: 'auto',
      sortBy: 'startOrder',
    },
    onSettingsChange: vi.fn(),
    connectionState: 'connected',
    onTestConnection: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  }
  render(<Settings {...props} />)
  return props
}

describe('Settings', () => {
  it('is a modal dialog named Settings', () => {
    renderSettings()
    expect(screen.getByRole('dialog', { name: 'Settings' })).toHaveAttribute('aria-modal', 'true')
  })

  it('opens on the Display tab', () => {
    renderSettings()
    expect(screen.getByRole('tab', { name: 'Display' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByLabelText('Theme')).toBeInTheDocument()
  })

  it('switches tabs on click and renders only the active panel', () => {
    renderSettings()
    fireEvent.click(screen.getByRole('tab', { name: 'Keyboard' }))

    expect(screen.getByRole('tab', { name: 'Keyboard' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('settings-keyboard-content')).toBeInTheDocument()
    expect(screen.queryByLabelText('Theme')).not.toBeInTheDocument()
  })

  it('lists Delete and Backspace as removing the penalty', () => {
    renderSettings()
    fireEvent.click(screen.getByRole('tab', { name: 'Keyboard' }))

    const list = screen.getByTestId('settings-keyboard-content')
    expect(list).toHaveTextContent(/Delete.*Remove penalty/)
    expect(list).toHaveTextContent(/Backspace/)
  })

  it('with offerClearPenalty false lists no Delete, as before', () => {
    renderSettings({ offerClearPenalty: false })
    fireEvent.click(screen.getByRole('tab', { name: 'Keyboard' }))
    expect(screen.getByTestId('settings-keyboard-content')).not.toHaveTextContent(/delete|backspace|remove penalty/i)
  })

  it('moves between tabs with the arrow keys', () => {
    renderSettings()
    const display = screen.getByRole('tab', { name: 'Display' })

    fireEvent.keyDown(display, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Keyboard' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Keyboard' })).toHaveFocus()

    fireEvent.keyDown(screen.getByRole('tab', { name: 'Keyboard' }), { key: 'ArrowLeft' })
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Display' }), { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Server' })).toHaveAttribute('aria-selected', 'true')
  })

  it('shows keys as <kbd>', () => {
    renderSettings()
    fireEvent.click(screen.getByRole('tab', { name: 'Keyboard' }))
    const keys = screen.getAllByText('Escape')
    expect(keys.some((el) => el.tagName === 'KBD')).toBe(true)
  })

  it('closes on Escape and from the close button', () => {
    const props = renderSettings()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Display' }), { key: 'Escape' })
    expect(props.onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(props.onClose).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['connected', 'Connected', 'badge-success'],
    ['connecting', 'Connecting...', 'badge-warning'],
    ['error', 'Error', 'badge-error'],
    ['disconnected', 'Disconnected', 'badge-neutral'],
  ] as const)('shows the %s connection state as a %s badge', (state, text, cls) => {
    renderSettings({ connectionState: state })
    fireEvent.click(screen.getByRole('tab', { name: 'Server' }))
    expect(screen.getByText(text)).toHaveClass('badge', cls)
  })

  it('marks an invalid server URL', () => {
    renderSettings()
    fireEvent.click(screen.getByRole('tab', { name: 'Server' }))
    const input = screen.getByLabelText('WebSocket URL')
    fireEvent.change(input, { target: { value: 'not a url!' } })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('Enter a valid host:port or ws:// URL')).toBeInTheDocument()
  })

  it('says the address in the page only works while no address is saved', () => {
    renderSettings()
    fireEvent.click(screen.getByRole('tab', { name: 'Server' }))
    expect(screen.getByText(/On a tablet with no saved address/)).toBeInTheDocument()
    expect(screen.queryByText(/quick override/)).toBeNull()
  })

  it('has no Client ID field: the new API has no client channel for the tablet', () => {
    renderSettings()
    fireEvent.click(screen.getByRole('tab', { name: 'Server' }))
    expect(screen.queryByLabelText('Client ID')).not.toBeInTheDocument()
  })
})

describe('Settings test connection probes the typed address', () => {
  const settings = { serverUrl: 'ws://127.0.0.1:27123/ws', serverHistory: [], theme: 'auto' as const, sortBy: 'startOrder' as const }

  function renderWithClock(
    connectionState: SettingsProps['connectionState'],
    typed = '10.0.0.7',
    withSettings: SettingsProps['settings'] = settings,
    strict = false
  ) {
    const clock = createFakeClock(0)
    const Wrap = strict ? StrictMode : Fragment
    render(
      <Wrap>
      <ClockProvider clock={clock}>
        <Settings
          settings={withSettings}
          onSettingsChange={vi.fn()}
          connectionState={connectionState}
          onTestConnection={vi.fn()}
          onClose={vi.fn()}
        />
      </ClockProvider>
      </Wrap>
    )
    fireEvent.click(screen.getByRole('tab', { name: 'Server' }))
    fireEvent.change(screen.getByLabelText('WebSocket URL'), { target: { value: typed } })
    fireEvent.click(screen.getByRole('button', { name: 'Test Connection' }))
    return clock
  }

  afterEach(() => vi.unstubAllGlobals())

  const discoverBody = { service: 'c123-server', version: '2.0.0', port: 27123 }
  // A 2.x server answers its reads (also with no event configured); the legacy server has no such route and
  // answers 404 to it, yet reports version 2.0.0 on /api/discover, so the version cannot tell the lines apart.
  const servesRead = (url: string) => url.endsWith('/api/oncourse')
  const secondLine = () =>
    vi.fn(async (url: string) =>
      servesRead(url)
        ? { ok: true, json: async () => ({ asOfSeq: 0, attempts: [], featuredByUpstream: null, asOf: null }) }
        : { ok: true, json: async () => discoverBody }
    )
  const legacyLine = () =>
    vi.fn(async (url: string) =>
      servesRead(url)
        ? { ok: false, json: async () => { throw new SyntaxError('Unexpected token < in JSON') } }
        : { ok: true, json: async () => discoverBody }
    )

  it('asks /api/discover of the typed server and reports its answer, not the old connection', async () => {
    const fetchMock = secondLine()
    vi.stubGlobal('fetch', fetchMock)
    renderWithClock('error')

    expect(screen.getByText('Testing...')).toBeInTheDocument()
    expect(await screen.findByText('Connected')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('http://10.0.0.7:27123/api/discover')
  })

  it('reports an error for a typed address that does not answer, although the old connection is fine', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    renderWithClock('connected')

    expect(await screen.findByText('Error')).toBeInTheDocument()
    expect(screen.queryByText('Connected')).not.toBeInTheDocument()
  })

  it('gives up on a silent address after the probe timeout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          })
      )
    )
    const clock = renderWithClock('connected')

    expect(screen.getByText('Testing...')).toBeInTheDocument()
    await act(async () => clock.advance(3000))
    expect(await screen.findByText('Error')).toBeInTheDocument()
  })

  const answering = secondLine

  it('does not show a result for an address nobody tested after a recent server is picked', async () => {
    vi.stubGlobal('fetch', answering())
    renderWithClock('connected', '10.0.0.7', { ...settings, serverHistory: ['ws://10.0.0.9:27123/ws'] })
    expect(await screen.findByText('Connected')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'ws://10.0.0.9:27123/ws' }))
    expect(screen.queryByText('Connected')).not.toBeInTheDocument()
  })

  it('does not show the answer of the first address for an address typed during the probe', async () => {
    let answer: (v: unknown) => void = () => {}
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { answer = resolve })))
    renderWithClock('connected')

    fireEvent.change(screen.getByLabelText('WebSocket URL'), { target: { value: '10.0.0.8' } })
    await act(async () => {
      answer({ ok: true, json: async () => discoverBody })
    })
    expect(screen.queryByText('Connected')).not.toBeInTheDocument()
  })

  it('probes the port the saved address will connect to when a ws:// address has none', async () => {
    const fetchMock = answering()
    vi.stubGlobal('fetch', fetchMock)
    renderWithClock('error', 'ws://10.0.0.7/ws')

    expect(await screen.findByText('Connected')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('http://10.0.0.7/api/discover')
  })

  it('leaves the Testing state when the page runs under StrictMode, as the dev server does', async () => {
    vi.stubGlobal('fetch', answering())
    renderWithClock('error', '10.0.0.7', settings, true)

    expect(await screen.findByText('Connected')).toBeInTheDocument()
    expect(screen.queryByText('Testing...')).not.toBeInTheDocument()
  })

  const failing = () => vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))

  it('shows the neutral state, not the old connection, for a corrected address that was not tested', async () => {
    vi.stubGlobal('fetch', failing())
    renderWithClock('connected')
    expect(await screen.findByText('Error')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('WebSocket URL'), { target: { value: '10.0.0.8' } })
    expect(screen.queryByText('Connected')).not.toBeInTheDocument()
    expect(screen.getByText('Disconnected')).toBeInTheDocument()
  })

  it('shows neutral after an edit during the probe, once the answer for the other address arrives', async () => {
    // The test makes two requests; the probe ends when both are answered
    const answers: ((v: unknown) => void)[] = []
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { answers.push(resolve) })))
    renderWithClock('connected')
    fireEvent.change(screen.getByLabelText('WebSocket URL'), { target: { value: '10.0.0.8' } })
    await act(async () => {
      answers.forEach((answer) => answer({ ok: false }))
    })
    expect(screen.queryByText('Connected')).not.toBeInTheDocument()
    expect(screen.queryByText('Testing...')).not.toBeInTheDocument()
  })

  it('shows neutral after Error when another recent server is picked', async () => {
    vi.stubGlobal('fetch', failing())
    renderWithClock('connected', '10.0.0.7', { ...settings, serverHistory: ['ws://10.0.0.9:27123/ws'] })
    expect(await screen.findByText('Error')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'ws://10.0.0.9:27123/ws' }))
    expect(screen.queryByText('Connected')).not.toBeInTheDocument()
  })

  it('shows the live state again after Save & Reconnect', async () => {
    vi.stubGlobal('fetch', failing())
    const clock = createFakeClock(0)
    const props = { onSettingsChange: vi.fn(), onTestConnection: vi.fn(), onClose: vi.fn() }
    const view = render(
      <ClockProvider clock={clock}>
        <Settings {...props} settings={settings} connectionState="connected" />
      </ClockProvider>
    )
    fireEvent.click(screen.getByRole('tab', { name: 'Server' }))
    fireEvent.change(screen.getByLabelText('WebSocket URL'), { target: { value: 'ws://10.0.0.7:27123/ws' } })
    fireEvent.click(screen.getByRole('button', { name: 'Test Connection' }))
    expect(await screen.findByText('Error')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save & Reconnect' }))
    // The saved address is the one the test was made for: its live state is the answer now
    view.rerender(
      <ClockProvider clock={clock}>
        <Settings {...props} settings={{ ...settings, serverUrl: 'ws://10.0.0.7:27123/ws' }} connectionState="connected" />
      </ClockProvider>
    )
    expect(screen.getByText('Connected')).toBeInTheDocument()
  })

  it('does not call a legacy server "Connected": it reports version 2.0.0 but has no read route of the 2.x line', async () => {
    vi.stubGlobal('fetch', legacyLine())
    renderWithClock('connected')

    expect(await screen.findByText('Error')).toBeInTheDocument()
    expect(screen.queryByText('Connected')).not.toBeInTheDocument()
  })

  it('keeps both probes of the test inside the one probe timeout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (url: string, init: RequestInit) =>
          servesRead(url)
            ? new Promise((_resolve, reject) => {
                init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
              })
            : Promise.resolve({ ok: true, json: async () => discoverBody })
      )
    )
    const clock = renderWithClock('connected')

    await act(async () => clock.advance(3000))
    expect(await screen.findByText('Error')).toBeInTheDocument()
  })
})
