/**
 * Ramko Track relay client — shared LAN print + central serial/template store.
 *
 * Master source of truth: one relay host + `server/data/ramko-state.json`
 * (or another URL John shares). When a Master server URL is configured on a
 * station, shared serials are mandatory — localStorage counters must never
 * issue print numbers for that station.
 *
 * Degradation rules, on purpose asymmetric:
 *  • Printing — if the relay is down we fall back to the desktop app's direct
 *    TCP socket, then USB / Browser Print / download. Worst case is a warning.
 *  • Serials — if master is bound and the relay is down we throw and block
 *    the print. Two stations guessing locally is how duplicate barcodes ship.
 */

import type { AuditEntry } from './audit'
import type { LabelDocument } from '../types/label'

const CONFIG_KEY = 'ramko-relay-config-v1'
const DEFAULT_TIMEOUT_MS = 6000

/** Same-machine default from `npm run relay` (see server/README.md). */
export const LOCAL_RELAY_URL = 'http://localhost:17777'

/**
 * Optional build-time default (`VITE_MASTER_URL`) for hosted frontends
 * (e.g. Cloudflare tunnel) where `localhost:17777` is the viewer's machine,
 * not John's relay. Empty when unset.
 */
export function builtInMasterUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_MASTER_URL ?? '').trim()
      : ''
  return normalizeUrl(raw)
}

/** Probe order when localStorage has no master URL yet. */
export function masterProbeCandidates(): string[] {
  const urls = [LOCAL_RELAY_URL]
  const builtIn = builtInMasterUrl()
  if (builtIn && builtIn !== LOCAL_RELAY_URL) urls.push(builtIn)
  return urls
}

export type RelayConfig = {
  /** Base URL of the relay, e.g. http://192.168.1.20:17777 */
  url: string
  /** Shared token, only if the relay was started with one. */
  token: string
  /** Send network prints through the relay (lets plain browsers print). */
  printViaRelay: boolean
  /**
   * Take serial numbers from the central file instead of this browser.
   * Forced ON whenever a master URL is set — operators cannot turn it off.
   */
  centralSerials: boolean
  /**
   * Admin lock: non-admins cannot change the master URL / token.
   * Set this after John shares the master host with the team.
   */
  masterLocked: boolean
  /** Named printer from the relay's config; blank uses the IP in Print. */
  printerId: string
  /** Recorded on the server so you can see which station took numbers. */
  station: string
}

export type RelayHealth = {
  service: string
  version: string
  uptimeSec: number
  authRequired: boolean
  printers: number
  state: {
    file: string
    counters: number
    templates: number
    audit: number
    updatedAt: string
  }
}

export type RelayPrinter = {
  id: string
  name: string
  host: string
  port: number
  language?: string
  default?: boolean
}

export type CentralAllocation = {
  counterId: string
  values: number[]
  next: number
  step: number
  server: string
}

export type MasterStatusKind = 'unlinked' | 'linked' | 'offline' | 'checking'

function defaultConfig(): RelayConfig {
  return {
    url: '',
    token: '',
    printViaRelay: true,
    centralSerials: false,
    masterLocked: false,
    printerId: '',
    station: '',
  }
}

/** In-memory fallback for Node smoke tests / private mode. */
let memoryConfig: RelayConfig | null = null

export function loadRelayConfig(): RelayConfig {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CONFIG_KEY)
      if (raw) {
        const parsed = { ...defaultConfig(), ...JSON.parse(raw) } as RelayConfig
        return normalizeConfig(parsed)
      }
    }
  } catch {
    /* ignore */
  }
  return memoryConfig ? normalizeConfig(memoryConfig) : defaultConfig()
}

/** Master URL set ⇒ shared serials forced ON. Persist the normalized shape. */
export function saveRelayConfig(cfg: RelayConfig): RelayConfig {
  const clean = normalizeConfig(cfg)
  memoryConfig = clean
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(clean))
    }
  } catch {
    /* private mode — memory still holds for this session */
  }
  return clean
}

function normalizeUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
}

function normalizeConfig(cfg: RelayConfig): RelayConfig {
  const url = normalizeUrl(cfg.url)
  const bound = Boolean(url)
  return {
    ...cfg,
    url,
    token: (cfg.token ?? '').trim(),
    // Business rule: master configured ⇒ central serials mandatory.
    centralSerials: bound ? true : Boolean(cfg.centralSerials),
    masterLocked: bound ? Boolean(cfg.masterLocked) : false,
    printViaRelay: cfg.printViaRelay !== false,
    printerId: cfg.printerId ?? '',
    station: cfg.station ?? '',
  }
}

export function isRelayConfigured(cfg: RelayConfig = loadRelayConfig()): boolean {
  return Boolean(cfg.url)
}

/** Station is bound to John's master relay (URL configured). */
export function isMasterBound(cfg: RelayConfig = loadRelayConfig()): boolean {
  return Boolean(cfg.url)
}

/**
 * Serials must come from the master — never localStorage — when a master URL
 * is configured. Alias kept for existing call sites.
 */
export function isCentralSerialMode(cfg: RelayConfig = loadRelayConfig()): boolean {
  return isMasterBound(cfg)
}

/** True when an admin has locked the master URL on this station. */
export function isMasterLocked(cfg: RelayConfig = loadRelayConfig()): boolean {
  return isMasterBound(cfg) && Boolean(cfg.masterLocked)
}

/** Relay can serve prints for this browser (configured + not opted out). */
export function isRelayPrintEnabled(cfg: RelayConfig = loadRelayConfig()): boolean {
  return Boolean(cfg.url) && cfg.printViaRelay
}

/**
 * Probe master candidates when no URL is saved yet: localhost first (local
 * dev), then `VITE_MASTER_URL` (hosted share links). Returns a saved config
 * when /health answers, otherwise null. Does not overwrite an existing URL.
 * Auto-link enables mandatory shared serials (master bound).
 */
export async function detectLocalRelay(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<RelayConfig | null> {
  if (cfg.url) return null
  for (const url of masterProbeCandidates()) {
    try {
      const probe = { ...cfg, url }
      const health = await checkRelayHealth(probe)
      if (health.service !== 'ramko-relay') continue
      return saveRelayConfig({
        ...probe,
        printViaRelay: true,
        centralSerials: true,
      })
    } catch {
      /* try next candidate */
    }
  }
  return null
}

async function relayFetch<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
  cfg: RelayConfig = loadRelayConfig(),
): Promise<T> {
  if (!cfg.url) {
    throw new Error(
      'No master server URL — set Master server URL in Data & Print (or Govern). Serial prints require the master.',
    )
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (init.body) headers['Content-Type'] = 'application/json'
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`

  let res: Response
  try {
    res = await fetch(`${cfg.url}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      signal: controller.signal,
    })
  } catch (err) {
    const why = err instanceof Error && err.name === 'AbortError' ? 'timed out' : 'is unreachable'
    throw new Error(`Master server ${why} at ${cfg.url} — is the relay running?`)
  } finally {
    clearTimeout(timer)
  }

  const json = (await res.json().catch(() => null)) as ({ error?: string } & T) | null
  if (!res.ok) {
    const detail = json?.error ?? `HTTP ${res.status}`
    throw new Error(res.status === 401 ? `Master server rejected the token (${detail})` : detail)
  }
  if (!json) throw new Error('Master server sent an unreadable response')
  return json
}

export async function checkRelayHealth(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<RelayHealth> {
  return relayFetch<RelayHealth>('/health', { timeoutMs: 4000 }, cfg)
}

export async function listRelayPrinters(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<RelayPrinter[]> {
  const res = await relayFetch<{ printers: RelayPrinter[] }>('/printers', {}, cfg)
  return res.printers ?? []
}

/** Send ZPL/TSPL to the printer's raw port through the relay. */
export async function relayPrint(
  opts: { payload: string; host?: string; port?: number; printerId?: string },
  cfg: RelayConfig = loadRelayConfig(),
): Promise<string> {
  const printer = (opts.printerId ?? cfg.printerId).trim()
  const res = await relayFetch<{ target: string; bytes: number; printer: string | null }>(
    '/print',
    {
      method: 'POST',
      timeoutMs: 20000,
      body: JSON.stringify(
        printer
          ? { payload: opts.payload, printer }
          : { payload: opts.payload, host: opts.host, port: opts.port },
      ),
    },
    cfg,
  )
  return res.printer ? `${res.printer} (${res.target})` : res.target
}

/**
 * Reserve a contiguous block on the central counter. The server persists the
 * new cursor before answering, so these numbers are gone for everyone else.
 */
export async function allocateRelaySerials(
  opts: { counterId: string; count: number; step: number; start: number },
  cfg: RelayConfig = loadRelayConfig(),
): Promise<CentralAllocation> {
  if (!isMasterBound(cfg)) {
    throw new Error('Master server URL required before allocating serial numbers')
  }
  const res = await relayFetch<CentralAllocation>(
    '/serial/allocate',
    {
      method: 'POST',
      timeoutMs: 10000,
      body: JSON.stringify({ ...opts, by: cfg.station || stationName() }),
    },
    cfg,
  )
  if (!Array.isArray(res.values) || res.values.length !== opts.count) {
    throw new Error(
      `Master allocate returned ${Array.isArray(res.values) ? res.values.length : 0} value(s), expected ${opts.count}`,
    )
  }
  cacheCentralNext(res.counterId, res.next)
  return res
}

export async function setRelaySerial(
  counterId: string,
  next: number,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<number> {
  const res = await relayFetch<{ next: number }>(
    '/serial/set',
    {
      method: 'POST',
      body: JSON.stringify({ counterId, next, by: cfg.station || stationName() }),
    },
    cfg,
  )
  cacheCentralNext(counterId, res.next)
  return res.next
}

export async function fetchRelayCounters(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<Record<string, number>> {
  const res = await relayFetch<{ counters: Record<string, { next: number }> }>('/serial', {}, cfg)
  const flat: Record<string, number> = {}
  for (const [id, entry] of Object.entries(res.counters ?? {})) {
    if (Number.isFinite(entry?.next)) flat[id] = entry.next
  }
  centralNextCache = flat
  return flat
}

/**
 * Last known central value per counter. Preview only — the number actually
 * printed is whatever the server hands out at allocation time.
 */
let centralNextCache: Record<string, number> = {}

function cacheCentralNext(counterId: string, next: number) {
  centralNextCache = { ...centralNextCache, [counterId]: next }
}

export function peekCentralNext(counterId: string): number | null {
  const value = centralNextCache[counterId]
  return Number.isFinite(value) ? value! : null
}

export async function saveRelayTemplate(
  id: string,
  name: string,
  doc: LabelDocument,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<void> {
  await relayFetch(
    '/templates',
    {
      method: 'POST',
      timeoutMs: 15000,
      body: JSON.stringify({ id, name, doc, by: cfg.station || stationName() }),
    },
    cfg,
  )
}

export async function listRelayTemplates(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<{ id: string; name: string; revision: number; savedAt: string; doc: LabelDocument }[]> {
  const res = await relayFetch<{
    templates: { id: string; name: string; revision: number; savedAt: string; doc: LabelDocument }[]
  }>('/templates', { timeoutMs: 15000 }, cfg)
  return res.templates ?? []
}

/** Fire-and-forget audit mirror — never blocks or breaks the caller. */
export function pushRelayAudit(entries: AuditEntry[], cfg: RelayConfig = loadRelayConfig()): void {
  if (!cfg.url || !entries.length) return
  void relayFetch('/audit', { method: 'POST', body: JSON.stringify({ entries }) }, cfg).catch(
    () => {
      /* audit is best-effort; serials are the thing we block on */
    },
  )
}

/** Stable-ish label for this browser, used as the "who took it" hint. */
export function stationName(): string {
  try {
    const key = 'ramko-relay-station'
    const existing = localStorage.getItem(key)
    if (existing) return existing
    const name = `station-${Math.random().toString(36).slice(2, 6)}`
    localStorage.setItem(key, name)
    return name
  } catch {
    return 'station'
  }
}

/** Human status line for Data & Print / Govern. */
export function masterStatusLabel(
  kind: MasterStatusKind,
  cfg: RelayConfig = loadRelayConfig(),
): string {
  if (kind === 'checking') {
    const target = cfg.url || masterProbeCandidates().join(' → ')
    return `Checking master at ${target}…`
  }
  if (!cfg.url) {
    const paste = builtInMasterUrl() || LOCAL_RELAY_URL
    return `Master not linked — paste Master URL: ${paste} (localhost only works on the machine running the relay)`
  }
  if (kind === 'offline') {
    return `Master offline — ${cfg.url}${cfg.masterLocked ? ' (locked)' : ''}`
  }
  return `Master linked — ${cfg.url}${cfg.masterLocked ? ' (locked)' : ''}`
}
