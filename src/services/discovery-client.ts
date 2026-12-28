/**
 * C123 Server Discovery Client
 *
 * Discovers C123 Server on a local network by probing /api/discover.
 * Adapted from c123-scoreboard's discovery-client.ts.
 *
 * Usage:
 *   const serverUrl = await discoverC123Server();
 *   if (serverUrl) {
 *     const ws = new WebSocket(getWebSocketUrl(serverUrl));
 *   }
 */

import type { Clock } from '../clock/clock'

// =============================================================================
// Configuration
// =============================================================================

/** Default C123 Server port */
export const C123_PORT = 27123

/** Timeout for discovery probe requests (ms) - subnet scan */
export const DISCOVERY_TIMEOUT = 200

/** Timeout for cached/explicit server probe (ms) - longer for reliability */
export const PROBE_TIMEOUT = 3000

/** LocalStorage key for caching discovered server */
export const STORAGE_KEY = 'c123-server-url'

// =============================================================================
// Types
// =============================================================================

/** Response from /api/discover endpoint */
export interface DiscoverResponse {
  service: 'c123-server'
  version: string
  port: number
  eventName?: string
}

/** Options for discovery */
export interface DiscoveryOptions {
  /** Override default port (27123) */
  port?: number
  /** Override probe timeout (200ms) */
  timeout?: number
  /** Disable localStorage caching */
  noCache?: boolean
  /** Skip URL parameter check */
  ignoreUrlParam?: boolean
  /** Custom subnets to scan (e.g., ['192.168.1', '10.0.0']) */
  subnets?: string[]
}

/**
 * A fetch whose response is read by `read`, all within `timeout` ms: the Clock's `setTimeout` aborts the
 * request, headers and body alike. The timer is cleared once `read` settles.
 */
async function fetchWithin<T>(
  url: string,
  timeout: number,
  clock: Clock,
  read: (response: Response) => Promise<T>
): Promise<T> {
  const controller = new AbortController()
  const handle = clock.setTimeout(() => controller.abort(), timeout)
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      // Prevent CORS preflight for faster probing
      mode: 'cors',
      credentials: 'omit',
    })
    return await read(response)
  } finally {
    clock.clearTimeout(handle)
  }
}

async function isC123Response(response: Response): Promise<boolean> {
  if (!response.ok) return false
  const data: DiscoverResponse = await response.json()
  return data.service === 'c123-server'
}

// =============================================================================
// Main Discovery Function
// =============================================================================

/**
 * Discover C123 Server on the local network.
 *
 * Discovery priority:
 * 1. URL parameter `?server=host:port` - explicit configuration
 * 2. Cached server from localStorage - verify if still alive
 * 3. Subnet scan - starting from hosting server IP
 *
 * @param options - Discovery configuration options
 * @returns Server URL (e.g., "http://192.168.1.50:27123") or null if not found
 */
export async function discoverC123Server(
  clock: Clock,
  options: DiscoveryOptions = {}
): Promise<string | null> {
  const port = options.port ?? C123_PORT
  const scanTimeout = options.timeout ?? DISCOVERY_TIMEOUT
  const probeTimeout = PROBE_TIMEOUT // Longer timeout for explicit/cached servers

  // 1. Check URL parameter (with longer timeout)
  if (!options.ignoreUrlParam) {
    const urlParam = new URLSearchParams(location.search).get('server')
    if (urlParam) {
      const url = normalizeServerUrl(urlParam, port)
      if (await isServerAlive(clock, url, probeTimeout)) {
        if (!options.noCache) saveToCache(url)
        return url
      }
    }
  }

  // 2. Check cached server (with longer timeout)
  // If cache fails, fall through to subnet scan (autodiscover)
  if (!options.noCache) {
    const cached = getFromCache()
    if (cached) {
      if (await isServerAlive(clock, cached, probeTimeout)) {
        return cached
      }
      // Cache server not responding - clear cache and continue to autodiscover
      clearCache()
    }
  }

  // 3. Scan subnets (autodiscover with short timeout for speed)
  const subnets = options.subnets ?? getSubnetsToScan()
  for (const subnet of subnets) {
    const discovered = await scanSubnet(clock, subnet, port, scanTimeout)
    if (discovered) {
      if (!options.noCache) saveToCache(discovered)
      return discovered
    }
  }

  return null
}

// =============================================================================
// IP Detection
// =============================================================================

/**
 * Get IP address of the server hosting the app.
 *
 * If the app is served from an IP address (common in local networks),
 * that IP is returned directly. Otherwise, falls back to common LAN patterns.
 */
export function getHostingServerIP(): string {
  const hostname = location.hostname

  // If already an IP address, use it
  if (isIPAddress(hostname)) {
    return hostname
  }

  // Localhost - likely development
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return '127.0.0.1'
  }

  // Fallback: common local network gateway
  return '192.168.1.1'
}

/**
 * Get the subnets to scan: the page's own /24 only.
 *
 * A connect that nobody answers stays open in the browser until the system gives up, and enough
 * of them stop every other HTTP request of the browser, the app's own reads included. Guessed
 * subnets are routed away and dropped silently, so they are not scanned; a page opened by a
 * host name has no subnet to scan. Such a server is given by `?server=` or in Settings.
 */
export function getSubnetsToScan(): string[] {
  const hostname = location.hostname
  if (hostname !== 'localhost' && !isIPAddress(hostname)) return []
  return [getHostingServerIP().split('.').slice(0, 3).join('.')]
}

// =============================================================================
// Subnet Scanning
// =============================================================================

/**
 * Scan a subnet for C123 Server.
 *
 * Scans in an optimized order: starts from IP ending in .1 (common for servers),
 * then .2, .10, .100, etc., followed by remaining addresses.
 */
export async function scanSubnet(
  clock: Clock,
  subnet: string,
  port: number = C123_PORT,
  timeout: number = DISCOVERY_TIMEOUT
): Promise<string | null> {
  // Generate IPs in optimized order
  const priorityHosts = [1, 2, 10, 100, 50, 150, 200, 254]
  const ipsToScan: string[] = []

  // Add priority hosts first
  for (const host of priorityHosts) {
    ipsToScan.push(`${subnet}.${host}`)
  }

  // Add remaining hosts
  for (let host = 3; host <= 254; host++) {
    if (!priorityHosts.includes(host)) {
      ipsToScan.push(`${subnet}.${host}`)
    }
  }

  // Scan in batches for performance
  const BATCH_SIZE = 20
  for (let i = 0; i < ipsToScan.length; i += BATCH_SIZE) {
    const batch = ipsToScan.slice(i, i + BATCH_SIZE)
    const results = await Promise.all(
      batch.map((ip) => probeServer(clock, ip, port, timeout).catch(() => null))
    )

    const found = results.find((r) => r !== null)
    if (found) return found
  }

  return null
}

/**
 * Probe a single IP for C123 Server.
 */
export async function probeServer(
  clock: Clock,
  ip: string,
  port: number = C123_PORT,
  timeout: number = DISCOVERY_TIMEOUT
): Promise<string | null> {
  const url = `http://${ip}:${port}`
  try {
    if (await fetchWithin(`${url}/api/discover`, timeout, clock, isC123Response)) return url
  } catch {
    // Timeout or network error - server not found at this IP
  }

  return null
}

// =============================================================================
// Server Verification
// =============================================================================

/**
 * The /api/discover answer of a C123 Server, or null when the address does not
 * answer as one.
 */
export async function discoverAnswer(
  clock: Clock,
  url: string,
  timeout: number = DISCOVERY_TIMEOUT
): Promise<DiscoverResponse | null> {
  try {
    return await fetchWithin(`${url}/api/discover`, timeout, clock, async (response) => {
      if (!response.ok) return null
      const data: DiscoverResponse = await response.json()
      return data.service === 'c123-server' ? data : null
    })
  } catch {
    return null
  }
}

/**
 * Whether the server answers the on-course read of the 2.x line. The legacy server also reports version 2.0.0 on
 * /api/discover, so the version cannot tell the lines apart; it has no such route and answers 404. The 2.x server
 * answers it with the sequence number of its state, also when no event is configured.
 */
export async function servesSecondLine(
  clock: Clock,
  url: string,
  timeout: number = DISCOVERY_TIMEOUT
): Promise<boolean> {
  try {
    return await fetchWithin(`${url}/api/oncourse`, timeout, clock, async (response) => {
      if (!response.ok) return false
      const data: { asOfSeq?: unknown } = await response.json()
      return typeof data.asOfSeq === 'number'
    })
  } catch {
    return false
  }
}

/**
 * Check if a server URL is responding.
 */
export async function isServerAlive(
  clock: Clock,
  url: string,
  timeout: number = DISCOVERY_TIMEOUT
): Promise<boolean> {
  try {
    return await fetchWithin(`${url}/api/discover`, timeout, clock, isC123Response)
  } catch {
    return false
  }
}

/**
 * Check if a URL is a C123 Server.
 * Alias for isServerAlive for clarity in fallback logic.
 */
export const isC123Server = isServerAlive

// =============================================================================
// URL Utilities
// =============================================================================

/**
 * Normalize server URL (add protocol and port if missing).
 *
 * @param input - User input (e.g., "192.168.1.50", "server.local:8080")
 * @param defaultPort - Port to use if not specified. Ignored when the resolved
 *   scheme is https, where the TLS proxy owns the port (see below).
 * @returns Normalized URL (e.g., "http://192.168.1.50:27123")
 */
export function normalizeServerUrl(
  input: string,
  defaultPort: number = C123_PORT
): string {
  let url = input.trim()

  // Add protocol if missing. Follow the page protocol: a bare host typed into
  // settings on an HTTPS page must not downgrade to http:// and get blocked as
  // mixed content.
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    const protocol =
      typeof window !== 'undefined' && window.location.protocol === 'https:'
        ? 'https://'
        : 'http://'
    url = `${protocol}${url}`
  }

  // Add port if missing. Not for https: the server itself speaks plain HTTP,
  // so https means a TLS reverse proxy in front of it, and that listens on the
  // standard port -- appending 27123 would point past the proxy.
  const protocolEnd = url.indexOf('//') + 2
  const pathStart = url.indexOf('/', protocolEnd)
  const hostPart =
    pathStart === -1 ? url.slice(protocolEnd) : url.slice(protocolEnd, pathStart)

  if (!url.startsWith('https://') && !hostPart.includes(':')) {
    if (pathStart === -1) {
      url = `${url}:${defaultPort}`
    } else {
      url = `${url.slice(0, pathStart)}:${defaultPort}${url.slice(pathStart)}`
    }
  }

  return url
}

/**
 * Extract WebSocket URL from HTTP server URL.
 *
 * @param httpUrl - HTTP server URL (e.g., "http://192.168.1.50:27123")
 * @param clientId - Optional client ID for identification
 * @returns WebSocket URL (e.g., "ws://192.168.1.50:27123/ws")
 */
export function getWebSocketUrl(httpUrl: string, clientId?: string): string {
  const wsUrl = httpUrl.replace(/^http/, 'ws') + '/ws'
  if (clientId) {
    return `${wsUrl}?clientId=${encodeURIComponent(clientId)}`
  }
  return wsUrl
}

// =============================================================================
// Cache Management
// =============================================================================

/**
 * Save server URL to localStorage cache.
 */
export function saveToCache(url: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, url)
  } catch {
    // localStorage might be unavailable (private browsing, etc.)
  }
}

/**
 * Get cached server URL.
 */
export function getFromCache(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

/**
 * Clear cached server URL.
 */
export function clearCache(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore errors
  }
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Check if a string is a valid IPv4 address.
 */
function isIPAddress(str: string): boolean {
  return /^\d+\.\d+\.\d+\.\d+$/.test(str)
}
