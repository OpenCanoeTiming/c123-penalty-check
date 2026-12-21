/**
 * The tablet on the server (#189): transport → store → view-model → shell, with the commands on the same
 * server (CONTRACTS §1.6, §7.1-§7.4). `?source=fixture&fixture=<id>` plays that synthetic fixture in place
 * of the transport, with commands that send nothing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Clock } from '../clock/clock'
import { productionClock } from '../clock/productionClock'
import { loadFixtureById, playFixture } from '../fixture/FixtureSource'
import type { Fixture } from '../fixture/harness'
import type { useSettings } from '../hooks/useSettings'
import { wsToHttpUrl } from '../services/serverConfig'
import { createApi, type FetchLike } from '../transport/api'
import { browserSocket, startTransport, type OpenSocket, type Transport, type TransportStatus } from '../transport/transport'
import { TabletProvider } from '../view/TabletProvider'
import type { StoreSource } from '../view/useTabletView'

export interface LiveTabletProps {
  settings: ReturnType<typeof useSettings>['settings']
  updateSettings: ReturnType<typeof useSettings>['updateSettings']
  openSettingsOnMount?: boolean
  /** The browser's by default. */
  fetch?: FetchLike
  openSocket?: OpenSocket
  clock?: Clock
  /** The page's query string; `location.search` by default. */
  search?: string
}

const browserFetch: FetchLike = (url, init) => window.fetch(url, init)

/** The fixture id of `?source=fixture&fixture=<id>`, or null. */
function fixtureIdOf(search: string): string | null {
  const params = new URLSearchParams(search)
  return params.get('source') === 'fixture' ? params.get('fixture') : null
}

export function LiveTablet({
  settings,
  updateSettings,
  openSettingsOnMount,
  fetch = browserFetch,
  openSocket = browserSocket,
  clock = productionClock,
  search = window.location.search,
}: LiveTabletProps) {
  const fixtureId = fixtureIdOf(search)
  const shell = { settings, onSettingsChange: updateSettings, openSettingsOnMount }
  return fixtureId === null ? (
    <ServerTablet {...shell} fetch={fetch} openSocket={openSocket} clock={clock} />
  ) : (
    <FixtureTablet {...shell} fixtureId={fixtureId} clock={clock} />
  )
}

type ShellProps = {
  settings: LiveTabletProps['settings']
  onSettingsChange: LiveTabletProps['updateSettings']
  openSettingsOnMount?: boolean
}

function ServerTablet({
  fetch,
  openSocket,
  clock,
  ...shell
}: ShellProps & { fetch: FetchLike; openSocket: OpenSocket; clock: Clock }) {
  // The HTTP base is derived from the address as before; the WebSocket URL from the HTTP base (§7.2).
  const serverUrl = wsToHttpUrl(shell.settings.serverUrl)
  const [status, setStatus] = useState<TransportStatus>('connecting')
  const [lastFrameAt, setLastFrameAt] = useState<number | null>(null)
  const [noEvent, setNoEvent] = useState(false)
  const transport = useRef<Transport | null>(null)

  const source = useMemo<StoreSource>(
    () => (onState, onLive) => {
      const started = startTransport({
        serverUrl,
        fetch,
        openSocket,
        clock,
        onState(state) {
          setNoEvent(state === null)
          if (state !== null) onState(state)
        },
        onStatus(next, at) {
          setLastFrameAt(at)
          setStatus(next)
          if (next === 'live') onLive?.()
        },
      })
      transport.current = started
      return () => {
        started.stop()
        if (transport.current === started) transport.current = null
      }
    },
    [serverUrl, fetch, openSocket, clock]
  )
  const api = useMemo(() => createApi(serverUrl, fetch, clock), [serverUrl, fetch, clock])

  const testConnection = useCallback(
    (url: string) => {
      if (wsToHttpUrl(url) === serverUrl) transport.current?.rehydrate()
    },
    [serverUrl]
  )

  return (
    <TabletProvider
      source={source}
      link={{ status, noEvent, lastFrameAt }}
      api={api}
      clock={clock}
      onTestConnection={testConnection}
      {...shell}
    />
  )
}

function FixtureTablet({ fixtureId, clock, ...shell }: ShellProps & { fixtureId: string; clock: Clock }) {
  const [fixture, setFixture] = useState<Fixture | null>(null)
  useEffect(() => {
    let cancelled = false
    loadFixtureById(fixtureId).then(
      (loaded) => {
        if (!cancelled) setFixture(loaded)
      },
      (error: unknown) => console.error(error)
    )
    return () => {
      cancelled = true
    }
  }, [fixtureId])

  const source = useMemo<StoreSource | null>(
    () => (fixture ? (onState) => playFixture(fixture, clock, onState) : null),
    [fixture, clock]
  )
  if (source === null) return null
  return <TabletProvider source={source} clock={clock} onTestConnection={() => {}} {...shell} />
}
