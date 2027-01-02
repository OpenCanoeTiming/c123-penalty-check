/**
 * Settings Component
 *
 * Modal panel for configuring application settings using design system components.
 */

import { useState, useCallback, useRef, useEffect } from 'react'
import {
  Modal,
  Tabs,
  Input,
  Button,
  Badge,
  Select,
} from '@opencanoetiming/timing-design-system'
import type { GateGroup, ResultsSortOption } from '../../types/ui'
import { RESULTS_SORT_LABELS } from '../../types/ui'
import type { Settings as SettingsType, ThemeMode } from '../../hooks/useSettings'
import { useClock } from '../../clock/clockContext'
import {
  discoverC123Server,
  discoverAnswer,
  servesSecondLine,
  normalizeServerUrl,
  getWebSocketUrl,
  PROBE_TIMEOUT,
} from '../../services/discovery-client'
import './Settings.css'

export interface SettingsProps {
  /** Current settings values */
  settings: SettingsType
  /** Callback when settings change */
  onSettingsChange: (settings: Partial<SettingsType>) => void
  /** Current connection status for testing */
  connectionState: 'disconnected' | 'connecting' | 'connected' | 'error'
  /** Callback to test connection */
  onTestConnection: (url: string) => void
  /** Gate groups for the gate group tab */
  gateGroups?: GateGroup[]
  /** Callback to open gate group editor */
  onOpenGateGroupEditor?: () => void
  /** Whether Delete clears a penalty, so the keyboard help lists it; default true. */
  offerClearPenalty?: boolean
  /** Callback to close settings */
  onClose: () => void
}

type SettingsTab = 'server' | 'display' | 'keyboard'

const SETTINGS_TABS: { value: SettingsTab; label: string }[] = [
  { value: 'display', label: 'Display' },
  { value: 'keyboard', label: 'Keyboard' },
  { value: 'server', label: 'Server' },
]

export function Settings({
  settings,
  onSettingsChange,
  connectionState,
  onTestConnection,
  gateGroups,
  onOpenGateGroupEditor,
  offerClearPenalty = true,
  onClose,
}: SettingsProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('display')
  const [urlError, setUrlError] = useState<string | null>(null)
  const clock = useClock()
  const [isTesting, setIsTesting] = useState(false)
  // Outcome of the last probe, with the address it was made for: it counts only while that address is the one in the field.
  const [testResult, setTestResult] = useState<{ url: string; state: 'connected' | 'error' } | null>(null)
  const [isScanning, setIsScanning] = useState(false)
  const scanAbortRef = useRef(false)

  // Abort scan on unmount
  useEffect(() => {
    // StrictMode mounts, unmounts and mounts again: the flag must be down once mounted
    scanAbortRef.current = false
    return () => {
      scanAbortRef.current = true
    }
  }, [])

  // Local edit state for URL - tracks if user is editing
  const [localServerUrl, setLocalServerUrl] = useState<string | null>(null)

  // Use local edit state if user has edited, otherwise use settings value
  const serverUrl = localServerUrl ?? settings.serverUrl

  /**
   * Normalize user input to a WebSocket URL.
   * Accepts: "ws://host:port/ws", "192.168.1.50", "192.168.1.50:8080"
   */
  const normalizeToWsUrl = useCallback((input: string): string => {
    const trimmed = input.trim()
    // Already a ws:// URL
    if (trimmed.startsWith('ws://') || trimmed.startsWith('wss://')) {
      return trimmed
    }
    // Plain host or host:port — normalize via discovery-client
    const httpUrl = normalizeServerUrl(trimmed)
    return getWebSocketUrl(httpUrl)
  }, [])

  // Validate URL (accepts ws:// URLs and plain host:port)
  const validateUrl = useCallback((url: string): string | null => {
    if (!url.trim()) {
      return 'Server URL is required'
    }
    const trimmed = url.trim()
    // Accept plain host:port (will be normalized on save)
    if (!trimmed.startsWith('ws://') && !trimmed.startsWith('wss://')) {
      // Basic validation: should look like a hostname or IP
      if (/^[\w.-]+(:\d+)?$/.test(trimmed)) {
        return null
      }
      return 'Enter a valid host:port or ws:// URL'
    }
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
        return 'URL must use ws:// or wss:// protocol'
      }
      return null
    } catch {
      return 'Invalid URL format'
    }
  }, [])

  const handleUrlChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newUrl = e.target.value
      setLocalServerUrl(newUrl)
      setUrlError(validateUrl(newUrl))
    },
    [validateUrl]
  )

  const handleSaveUrl = useCallback(() => {
    const error = validateUrl(serverUrl)
    if (error) {
      setUrlError(error)
      return
    }
    const wsUrl = normalizeToWsUrl(serverUrl)
    onSettingsChange({ serverUrl: wsUrl })
    setLocalServerUrl(null)
    setTestResult(null)
  }, [serverUrl, validateUrl, normalizeToWsUrl, onSettingsChange])

  const handleScanNetwork = useCallback(async () => {
    setIsScanning(true)
    scanAbortRef.current = false
    try {
      const result = await discoverC123Server(clock, { noCache: true })
      if (scanAbortRef.current) return
      if (result) {
        const wsUrl = getWebSocketUrl(result)
        setLocalServerUrl(wsUrl)
        setUrlError(null)
      } else {
        setUrlError('No server found on the network')
      }
    } catch {
      if (!scanAbortRef.current) {
        setUrlError('Network scan failed')
      }
    } finally {
      setIsScanning(false)
    }
  }, [clock])

  // Probes the typed address itself: the live connection says nothing about it.
  const handleTestConnection = useCallback(async () => {
    const error = validateUrl(serverUrl)
    if (error) {
      setUrlError(error)
      return
    }
    setIsTesting(true)
    setTestResult(null)
    onTestConnection(serverUrl)
    // ws://host:port/ws and a bare host both end up as the server's HTTP base.
    // A ws:// address is probed as typed: the saved one is not given a port either.
    const typed = serverUrl.trim()
    const httpUrl = /^wss?:\/\//.test(typed)
      ? typed.replace(/^ws(s?):\/\//, 'http$1://').replace(/\/ws\/?$/, '')
      : normalizeServerUrl(typed)
    // Both probes run at once, so the test stays within one probe timeout.
    // This app speaks the 2.x API: a server of the legacy line answers discover but cannot be used.
    const [answer, secondLine] = await Promise.all([
      discoverAnswer(clock, httpUrl, PROBE_TIMEOUT),
      servesSecondLine(clock, httpUrl, PROBE_TIMEOUT),
    ])
    if (scanAbortRef.current) return
    const usable = answer !== null && secondLine
    setTestResult({ url: serverUrl, state: usable ? 'connected' : 'error' })
    setIsTesting(false)
  }, [serverUrl, validateUrl, onTestConnection, clock])

  const holdsAddressInUse =
    localServerUrl === null || (!validateUrl(serverUrl) && normalizeToWsUrl(serverUrl) === settings.serverUrl)

  // Connection status badge
  const getConnectionBadge = () => {
    if (isTesting) {
      return <Badge tone="warning">Testing...</Badge>
    }
    // The live state is the state of the address in use: it shows only while the field holds that address.
    // Any other address shows its own test result, or the neutral state.
    const shown = holdsAddressInUse
      ? connectionState
      : testResult?.url === serverUrl
        ? testResult.state
        : 'disconnected'
    switch (shown) {
      case 'connected':
        return <Badge tone="success">Connected</Badge>
      case 'connecting':
        return <Badge tone="warning">Connecting...</Badge>
      case 'error':
        return <Badge tone="error">Error</Badge>
      default:
        return <Badge tone="neutral">Disconnected</Badge>
    }
  }

  return (
    <Modal
      open={true}
      onClose={onClose}
      title="Settings"
      size="lg"
      data-testid="settings-panel"
    >
      {/* Arrow keys, Home and End move between tabs (DS Tabs); only the
          active panel is rendered. */}
      <Tabs
        value={activeTab}
        onChange={(value) => setActiveTab(value as SettingsTab)}
        tabs={SETTINGS_TABS}
      >
        {/* Display Tab */}
        {activeTab === 'display' && (
          <div className="settings-section">
            <h3 className="settings-section-title">Display Options</h3>

            <div className="form-group">
              <label htmlFor="sort-select" className="form-label">
                Sort Competitors By
              </label>
              <Select
                id="sort-select"
                value={settings.sortBy ?? 'startOrder'}
                onChange={(e) =>
                  onSettingsChange({ sortBy: e.target.value as ResultsSortOption })
                }
                data-testid="settings-sort-select"
              >
                <option value="startOrder">{RESULTS_SORT_LABELS.startOrder}</option>
                <option value="bib">{RESULTS_SORT_LABELS.bib}</option>
                <option value="rank">{RESULTS_SORT_LABELS.rank}</option>
              </Select>
              <p className="form-hint">
                Choose the order in which competitors appear in the grid.
              </p>
            </div>

            <div className="form-group">
              <label htmlFor="theme-select" className="form-label">
                Theme
              </label>
              <Select
                id="theme-select"
                value={settings.theme ?? 'auto'}
                onChange={(e) =>
                  onSettingsChange({ theme: e.target.value as ThemeMode })
                }
                data-testid="settings-theme-select"
              >
                <option value="auto">Auto (System)</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </Select>
              <p className="form-hint">
                Choose the color theme for the application.
              </p>
            </div>

            <div className="form-group">
              <label className="form-label">Gate Groups</label>
              {gateGroups && gateGroups.length > 0 ? (
                <p className="form-hint">
                  {gateGroups.length} custom group(s) configured.
                </p>
              ) : (
                <p className="form-hint">No custom gate groups configured.</p>
              )}
              {onOpenGateGroupEditor && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    onClose()
                    onOpenGateGroupEditor()
                  }}
                >
                  Edit Gate Groups
                </Button>
              )}
            </div>

          </div>
        )}

        {/* Keyboard Tab */}
        {activeTab === 'keyboard' && (
          <div className="settings-section" data-testid="settings-keyboard-content">
            <h3 className="settings-section-title">Keyboard &amp; Touch</h3>

            <div className="shortcuts-list">
              <div className="shortcuts-group">
                <h4 className="shortcuts-group-title">Touch / Click</h4>
                <Shortcut keys={['1× tap']} description="Select cell" />
                <Shortcut keys={['2× tap']} description="Set 0 (clear)" />
                <Shortcut keys={['3× tap']} description="Set 2 (touch)" />
                <Shortcut keys={['4× tap']} description="Set 50 (missed)" />
                <Shortcut keys={['Long press']} description="Open menu" />
                <Shortcut keys={['Right-click']} description="Open menu" />
              </div>

              <div className="shortcuts-group">
                <h4 className="shortcuts-group-title">Penalty Entry</h4>
                <Shortcut keys={['0']} description="Clear / 0 penalty" />
                <Shortcut keys={['2']} description="2s touch penalty" />
                <Shortcut keys={['5']} description="50s missed gate" />
                {offerClearPenalty && <Shortcut keys={['Delete']} description="Remove penalty" />}
                {offerClearPenalty && <Shortcut keys={['Backspace']} description="Remove penalty" />}
              </div>

              <div className="shortcuts-group">
                <h4 className="shortcuts-group-title">Navigation</h4>
                <Shortcut keys={['Arrow Keys']} description="Move between cells" />
                <Shortcut keys={['Tab']} description="Move to next cell" />
                <Shortcut keys={['Shift', 'Tab']} description="Move to previous cell" />
                <Shortcut keys={['Home']} description="First gate in row" />
                <Shortcut keys={['End']} description="Last gate in row" />
                <Shortcut keys={['PageUp']} description="Page up (10 rows)" />
                <Shortcut keys={['PageDown']} description="Page down (10 rows)" />
              </div>

              <div className="shortcuts-group">
                <h4 className="shortcuts-group-title">General</h4>
                <Shortcut keys={['Ctrl', ',']} description="Open settings" />
                <Shortcut keys={['Escape']} description="Close dialog / menu" />
              </div>
            </div>
          </div>
        )}

        {/* Server Tab */}
        {activeTab === 'server' && (
          <div className="settings-section">
            <h3 className="settings-section-title">Server Connection</h3>

            <div className="form-group">
              <label htmlFor="server-url" className="form-label">
                WebSocket URL
              </label>
              <div className="settings-input-group">
                <Input
                  id="server-url"
                  className="settings-url-input"
                  type="text"
                  value={serverUrl}
                  onChange={handleUrlChange}
                  placeholder="ws://localhost:27123/ws"
                  autoComplete="url"
                  invalid={!!urlError}
                  data-testid="settings-server-url"
                />
                {getConnectionBadge()}
              </div>
              {urlError && <p className="form-error">{urlError}</p>}
              <p className="form-hint">
                Enter host:port (e.g. 192.168.1.50) or a full ws:// URL.
                Behind a TLS reverse proxy use <code>wss://</code> — REST calls
                then follow over HTTPS. On a tablet with no saved address{' '}
                <code>?server=host:port</code> in the page address works too; a
                saved address always wins.
              </p>
            </div>

            <div className="settings-actions">
              <Button
                variant="secondary"
                onClick={handleScanNetwork}
                disabled={isScanning}
              >
                {isScanning ? 'Scanning...' : 'Scan Network'}
              </Button>
              <Button
                variant="secondary"
                onClick={handleTestConnection}
                disabled={!!urlError || isTesting}
              >
                Test Connection
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveUrl}
                disabled={!!urlError || serverUrl === settings.serverUrl}
              >
                Save & Reconnect
              </Button>
            </div>

            {/* Connection History */}
            {settings.serverHistory && settings.serverHistory.length > 0 && (
              <div className="form-group">
                <label className="form-label">Recent Servers</label>
                <div className="settings-history">
                  {settings.serverHistory.slice(0, 5).map((url) => (
                    <button
                      key={url}
                      type="button"
                      className="settings-history-item"
                      onClick={() => {
                        setLocalServerUrl(url)
                        setUrlError(null)
                      }}
                    >
                      {url}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Tabs>
    </Modal>
  )
}

interface ShortcutProps {
  keys: string[]
  description: string
}

function Shortcut({ keys, description }: ShortcutProps) {
  return (
    <div className="shortcut">
      <div className="shortcut-keys">
        {keys.map((key, i) => (
          <span key={i}>
            <kbd className="shortcut-key">{key}</kbd>
            {i < keys.length - 1 && <span className="shortcut-plus">+</span>}
          </span>
        ))}
      </div>
      <span className="shortcut-description">{description}</span>
    </div>
  )
}
