import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createFakeClock } from '../clock/fakeClock'
import {
  normalizeServerUrl,
  getWebSocketUrl,
  getSubnetsToScan,
  getHostingServerIP,
  C123_PORT,
  STORAGE_KEY,
  probeServer,
  isServerAlive,
  discoverC123Server,
} from './discovery-client'
import { wsToHttpUrl, getApiBaseUrl, setApiBaseUrl } from './serverConfig'

describe('discovery-client', () => {
  describe('normalizeServerUrl', () => {
    it('adds http:// and default port to bare IP', () => {
      expect(normalizeServerUrl('192.168.1.50')).toBe('http://192.168.1.50:27123')
    })

    it('adds http:// and default port to hostname', () => {
      expect(normalizeServerUrl('server.local')).toBe('http://server.local:27123')
    })

    it('adds http:// but keeps explicit port', () => {
      expect(normalizeServerUrl('192.168.1.50:8080')).toBe('http://192.168.1.50:8080')
    })

    it('keeps existing http:// protocol', () => {
      expect(normalizeServerUrl('http://192.168.1.50:27123')).toBe('http://192.168.1.50:27123')
    })

    it('keeps existing https:// protocol', () => {
      expect(normalizeServerUrl('https://server.example.com:443')).toBe('https://server.example.com:443')
    })

    it('adds default port to http:// URL without port', () => {
      expect(normalizeServerUrl('http://192.168.1.50')).toBe('http://192.168.1.50:27123')
    })

    it('preserves path when adding port', () => {
      expect(normalizeServerUrl('http://192.168.1.50/api')).toBe('http://192.168.1.50:27123/api')
    })

    it('trims whitespace', () => {
      expect(normalizeServerUrl('  192.168.1.50  ')).toBe('http://192.168.1.50:27123')
    })

    it('uses custom default port', () => {
      expect(normalizeServerUrl('192.168.1.50', 9999)).toBe('http://192.168.1.50:9999')
    })

    it('does not append the default port to an https URL', () => {
      expect(normalizeServerUrl('https://server.example.com')).toBe('https://server.example.com')
    })
  })

  describe('getWebSocketUrl', () => {
    it('converts http URL to ws URL with /ws path', () => {
      expect(getWebSocketUrl('http://192.168.1.50:27123')).toBe('ws://192.168.1.50:27123/ws')
    })

    it('converts https URL to wss URL', () => {
      expect(getWebSocketUrl('https://server.example.com:443')).toBe('wss://server.example.com:443/ws')
    })

    it('appends clientId as query parameter', () => {
      expect(getWebSocketUrl('http://192.168.1.50:27123', 'my-client')).toBe(
        'ws://192.168.1.50:27123/ws?clientId=my-client'
      )
    })

    it('encodes special characters in clientId', () => {
      expect(getWebSocketUrl('http://localhost:27123', 'client A&B')).toBe(
        'ws://localhost:27123/ws?clientId=client%20A%26B'
      )
    })
  })

  describe('wsToHttpUrl', () => {
    it('converts ws:// to http://', () => {
      expect(wsToHttpUrl('ws://192.168.1.50:27123/ws')).toBe('http://192.168.1.50:27123')
    })

    it('converts wss:// to https://', () => {
      expect(wsToHttpUrl('wss://server.example.com:443/ws')).toBe('https://server.example.com:443')
    })

    it('keeps TLS for a proxied server on the default port', () => {
      expect(wsToHttpUrl('wss://c123-server.timing/ws')).toBe('https://c123-server.timing')
    })

    it('strips query parameters from a wss:// URL', () => {
      expect(wsToHttpUrl('wss://c123-server.timing/ws?clientId=test')).toBe(
        'https://c123-server.timing'
      )
    })

    it('strips a trailing slash after /ws', () => {
      expect(wsToHttpUrl('wss://c123-server.timing/ws/')).toBe('https://c123-server.timing')
    })

    it('strips a fragment after /ws', () => {
      expect(wsToHttpUrl('wss://c123-server.timing/ws#section')).toBe('https://c123-server.timing')
    })

    it('preserves a subpath before /ws', () => {
      expect(wsToHttpUrl('wss://c123-server.timing/c123/ws')).toBe('https://c123-server.timing/c123')
    })

    it('strips query parameters from /ws path', () => {
      expect(wsToHttpUrl('ws://localhost:27123/ws?clientId=test')).toBe('http://localhost:27123')
    })

    it('handles URL without /ws path', () => {
      expect(wsToHttpUrl('ws://localhost:27123')).toBe('http://localhost:27123')
    })
  })

  describe('getSubnetsToScan', () => {
    it('returns an array starting with the host subnet', () => {
      const subnets = getSubnetsToScan()
      expect(subnets.length).toBeGreaterThanOrEqual(1)
      // First entry should be derived from the hosting server IP
      const hostIP = getHostingServerIP()
      const expectedSubnet = hostIP.split('.').slice(0, 3).join('.')
      expect(subnets[0]).toBe(expectedSubnet)
    })

    // A connect that nobody answers stays open in the browser until the system gives up, and
    // about 256 of them stop every other HTTP request of the browser, so one scan may leave
    // only the page's own subnet behind.
    it('scans only the subnet of the page, never guessed ones', () => {
      expect(getSubnetsToScan()).toEqual(['127.0.0'])
    })

    it('scans the own /24 of a page opened by IP address', () => {
      vi.stubGlobal('location', { hostname: '10.20.30.40' })
      expect(getSubnetsToScan()).toEqual(['10.20.30'])
      vi.unstubAllGlobals()
    })

    it('scans nothing when the page is opened by a host name', () => {
      vi.stubGlobal('location', { hostname: 'timing.example.org' })
      expect(getSubnetsToScan()).toEqual([])
      vi.unstubAllGlobals()
    })

    it('has no duplicate entries', () => {
      const subnets = getSubnetsToScan()
      const unique = new Set(subnets)
      expect(unique.size).toBe(subnets.length)
    })
  })

  describe('C123_PORT', () => {
    it('is 27123', () => {
      expect(C123_PORT).toBe(27123)
    })
  })

  describe('getApiBaseUrl — legacy cache migration', () => {
    beforeEach(() => {
      setApiBaseUrl(null)
      localStorage.clear()
    })

    afterEach(() => {
      localStorage.clear()
    })

    it('converts legacy ws:// cache entry to http://', () => {
      localStorage.setItem(STORAGE_KEY, 'ws://192.168.1.50:27123/ws')
      expect(getApiBaseUrl()).toBe('http://192.168.1.50:27123')
    })

    it('returns http:// cache entry as-is', () => {
      localStorage.setItem(STORAGE_KEY, 'http://192.168.1.50:27123')
      expect(getApiBaseUrl()).toBe('http://192.168.1.50:27123')
    })

    it('converts legacy wss:// cache entry to https://', () => {
      localStorage.setItem(STORAGE_KEY, 'wss://c123-server.timing/ws')
      expect(getApiBaseUrl()).toBe('https://c123-server.timing')
    })
  })

  describe('page protocol handling', () => {
    const originalLocation = window.location

    function stubLocation(href: string): void {
      Object.defineProperty(window, 'location', {
        value: new URL(href),
        writable: true,
        configurable: true,
      })
    }

    beforeEach(() => {
      setApiBaseUrl(null)
      localStorage.clear()
    })

    afterEach(() => {
      Object.defineProperty(window, 'location', {
        value: originalLocation,
        writable: true,
        configurable: true,
      })
      localStorage.clear()
    })

    it('falls back to the page origin when the app is served over HTTPS', () => {
      stubLocation('https://c123-server.timing/penalty-check/')
      expect(getApiBaseUrl()).toBe('https://c123-server.timing')
    })

    it('falls back to hostname:27123 when the app is served over HTTP', () => {
      stubLocation('http://192.168.1.50:8080/')
      expect(getApiBaseUrl()).toBe('http://192.168.1.50:27123')
    })

    it('normalizes a bare host to https:// without forcing port 27123', () => {
      // Behind a TLS proxy the server is on the standard HTTPS port, not the
      // plain-HTTP port it listens on behind the proxy.
      stubLocation('https://c123-server.timing/')
      expect(normalizeServerUrl('other-server.timing')).toBe('https://other-server.timing')
    })

    it('keeps an explicit port on an HTTPS page', () => {
      stubLocation('https://c123-server.timing/')
      expect(normalizeServerUrl('other-server.timing:8443')).toBe('https://other-server.timing:8443')
    })

    it('ignores the defaultPort argument on an HTTPS page', () => {
      // The TLS proxy owns the port; only a port the user typed is honoured.
      stubLocation('https://c123-server.timing/')
      expect(normalizeServerUrl('other-server.timing', 9999)).toBe('https://other-server.timing')
    })

    it('normalizes a bare host to http:// on an HTTP page', () => {
      stubLocation('http://192.168.1.50:8080/')
      expect(normalizeServerUrl('192.168.1.60')).toBe('http://192.168.1.60:27123')
    })
  })
})

describe('probeServer on the Clock', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('aborts the request after its timeout and answers null', async () => {
    const clock = createFakeClock(0)
    let signal: AbortSignal | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        signal = init.signal as AbortSignal
        return new Promise((_, reject) => signal!.addEventListener('abort', () => reject(new Error('aborted'))))
      })
    )

    const result = probeServer(clock, '192.168.1.5', 27123, 200)
    clock.advance(199)
    expect(signal!.aborted).toBe(false)
    clock.advance(1)
    expect(signal!.aborted).toBe(true)
    expect(await result).toBeNull()
  })
})

/** A fetch whose headers answer 200 and whose body never ends, until the request is aborted. */
function stalledBodyResponse(init: RequestInit): Response {
  const signal = init.signal as AbortSignal
  return {
    ok: true,
    json: () =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
  } as unknown as Response
}

const serverBody = { ok: true, json: async () => ({ service: 'c123-server' }) } as unknown as Response

describe('discovery always ends', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('isServerAlive is false after the probe timeout when the body stalls', async () => {
    const clock = createFakeClock(0)
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => stalledBodyResponse(init)))

    const alive = isServerAlive(clock, 'http://192.168.1.5:27123', 3000)
    await Promise.resolve()
    clock.advance(3000)
    expect(await alive).toBe(false)
  })

  it('reaches the scan when the cached server stalls its body', async () => {
    const clock = createFakeClock(0)
    localStorage.setItem(STORAGE_KEY, 'http://192.168.1.5:27123')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.startsWith('http://192.168.1.5:')) return stalledBodyResponse(init)
        if (url.startsWith('http://10.9.9.1:')) return serverBody
        throw new Error('no route')
      })
    )

    const found = discoverC123Server(clock, { ignoreUrlParam: true, subnets: ['10.9.9'] })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
    await Promise.resolve()
    clock.advance(3000)
    expect(await found).toBe('http://10.9.9.1:27123')
  })

  it('falls through to the scan when reading the cache throws', async () => {
    const clock = createFakeClock(0)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.startsWith('http://10.9.9.1:')) return serverBody
        throw new Error('no route')
      })
    )

    expect(await discoverC123Server(clock, { ignoreUrlParam: true, subnets: ['10.9.9'] })).toBe(
      'http://10.9.9.1:27123'
    )
  })
})
