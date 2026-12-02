import { useState, useEffect } from 'react'
import { EmptyState } from './components'
import { useSettings } from './hooks/useSettings'
import { useServerDiscovery } from './hooks/useServerDiscovery'
import { setApiBaseUrl, wsToHttpUrl } from './services/serverConfig'
import { saveToCache } from './services/discovery-client'
import { LegacyTablet } from './legacy/LegacyTablet'

function App() {
  const { settings, updateSettings } = useSettings()
  const discovery = useServerDiscovery({ serverUrl: settings.serverUrl })
  const discoveryDone = discovery.status !== 'discovering'
  const [showSettingsFromDiscovery, setShowSettingsFromDiscovery] = useState(false)

  // Handle discovery result
  useEffect(() => {
    if (discovery.status === 'discovering') return

    if (discovery.status === 'found' && discovery.httpBaseUrl && discovery.wsUrl) {
      setApiBaseUrl(discovery.httpBaseUrl)
      saveToCache(discovery.httpBaseUrl)
      if (settings.serverUrl !== discovery.wsUrl) {
        updateSettings({ serverUrl: discovery.wsUrl })
      }
    } else {
      // not-found: use existing settings
      const httpUrl = wsToHttpUrl(settings.serverUrl)
      setApiBaseUrl(httpUrl)
    }
  }, [discovery.status, discovery.httpBaseUrl, discovery.wsUrl, settings.serverUrl, updateSettings])

  if (!discoveryDone) {
    return (
      <EmptyState
        variant="discovering"
        action={
          showSettingsFromDiscovery
            ? undefined
            : {
                label: 'Open Settings',
                onClick: () => setShowSettingsFromDiscovery(true),
              }
        }
      />
    )
  }

  return (
    <LegacyTablet
      settings={settings}
      updateSettings={updateSettings}
      openSettingsOnMount={showSettingsFromDiscovery}
    />
  )
}

export default App
