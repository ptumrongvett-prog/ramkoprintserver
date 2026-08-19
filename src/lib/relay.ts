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

/**
 * Same-machine default from `npm run relay` (see server/README.md).
 * Prefer 127.0.0.1 over "localhost" — on Windows the relay often binds IPv4
 * only, while Chromium may resolve localhost to ::1 and fail the health check.
 */
export const LOCAL_RELAY_DIRECT_URL = 'http://127.0.0.1:17777'

/** Vite same-origin proxy (see vite.config.ts) — avoids Chrome local-network blocks. */
export const LOCAL_RELAY_PROXY_PATH = '/__ramko/relay'

/**
 * Best local relay URL for this page: Vite proxy on :1420 (works for LAN share
 * links like http://10.x.x.x:1420 too), else direct :17777 on this machine.
 */
export function localRelayUrl(): string {
  if (typeof window !== 'undefined') {
    const { protocol, port, origin } = window.location
    // Dev server proxies /__ramko/relay → the host's relay (LAN-safe).
    if (port === '1420' && (protocol === 'http:' || protocol === 'https:')) {
      return `${origin}${LOCAL_RELAY_PROXY_PATH}`
    }
  }
  return LOCAL_RELAY_DIRECT_URL
}

/** True when URL points at this machine's relay port (blocked cross-origin from :1420). */
export function isLoopbackRelayUrl(url: string): boolean {
  try {
    const u = new URL(normalizeUrl(url))
    if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return false
    return !u.port || u.port === '17777'
  } catch {
    return false
  }
}

/**
 * Prefer the same-origin Vite proxy when the page is on :1420 and the saved
 * master URL is this host's :17777 (Chrome Private Network Access blocks
 * cross-port fetches from the UI origin — parts / printers / templates).
 */
export function resolveRelayUrlForPage(url: string): string {
  const trimmed = String(url ?? '').trim()
  const pageLocal = localRelayUrl()
  if (!trimmed) return pageLocal
  if (pageLocal === LOCAL_RELAY_DIRECT_URL) {
    return normalizeUrl(trimmed)
  }
  // Already the proxy path
  if (trimmed.includes(LOCAL_RELAY_PROXY_PATH)) {
    return trimmed.replace(/\/+$/, '')
  }
  if (isLoopbackRelayUrl(trimmed) || trimmed === LOCAL_RELAY_DIRECT_URL) {
    return pageLocal
  }
  // Same machine LAN IP: http://10.6.1.8:1420 → http://10.6.1.8:17777
  try {
    if (typeof window !== 'undefined') {
      const page = window.location
      const u = new URL(normalizeUrl(trimmed))
      const relayPort = u.port || (u.protocol === 'https:' ? '443' : '80')
      if (
        page.port === '1420' &&
        relayPort === '17777' &&
        u.hostname === page.hostname
      ) {
        return pageLocal
      }
    }
  } catch {
    /* keep trimmed */
  }
  return normalizeUrl(trimmed)
}

/** @deprecated Prefer localRelayUrl() — kept for existing imports/messages. */
export const LOCAL_RELAY_URL = LOCAL_RELAY_DIRECT_URL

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
  const local = localRelayUrl()
  const urls = [local]
  if (local !== LOCAL_RELAY_DIRECT_URL) urls.push(LOCAL_RELAY_DIRECT_URL)
  const builtIn = builtInMasterUrl()
  if (builtIn && !urls.includes(builtIn)) urls.push(builtIn)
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
  parts?: {
    file: string
    count: number
    updatedAt: string
  }
  research?: {
    bytes: number
    limitBytes: number
    entryCount: number
    files: number
    encrypted: boolean
    warn: boolean
    warnLarge?: boolean
    message: string
  }
}

export type RelayPrinter = {
  id: string
  name: string
  host: string
  port: number
  language?: string
  /** Printhead DPI from relay config (auto-applied when this printer is picked). */
  dpi?: 203 | 300 | 600
  default?: boolean
}

/** Normalize relay/catalog DPI onto values the label document accepts. */
export function normalizeRelayPrinterDpi(
  dpi: unknown,
): 203 | 300 | 600 | null {
  const n = Number(dpi)
  if (n === 300 || n === 600 || n === 203) return n
  return null
}

export type CentralAllocation = {
  counterId: string
  values: number[]
  next: number
  step: number
  server: string
}

/** Binding metadata for a Controlled (master-managed) label source. */
export type MasterSourceMetadata = {
  enabled: true
  counterId?: string
  serialField?: string
  createdAt: string
  createdBy: string
}

/** Explicit Shared / open upload — clears Controlled mode on the server. */
export type SharedSourceMetadata = { enabled: false }

/** Mode chosen at create/upload — must be stated explicitly. */
export type TemplateUploadMode = 'shared' | 'controlled'

export type RelayTemplate = {
  id: string
  name: string
  folderId?: string
  folderName?: string
  revision: number
  savedAt: string
  savedBy?: string
  doc: LabelDocument
  /** Controlled (master-managed) when masterSource.enabled — exclusive edit + server serials. */
  masterSource?: MasterSourceMetadata
  /** Convenience mirror of masterSource.enabled from the relay. */
  controlled?: boolean
  checkedOutBy?: string
  checkedOutAt?: string
  checkoutSessionId?: string
  checkoutHeartbeatAt?: string
}

/** Thrown when exclusive checkout is held by another station. */
export class CheckoutConflictError extends Error {
  readonly status = 409
  readonly conflict = true
  readonly checkedOutBy: string | null
  readonly checkedOutAt: string | null
  readonly checkoutSessionId: string | null

  constructor(
    message: string,
    info: {
      checkedOutBy?: string | null
      checkedOutAt?: string | null
      checkoutSessionId?: string | null
    } = {},
  ) {
    super(message)
    this.name = 'CheckoutConflictError'
    this.checkedOutBy = info.checkedOutBy ?? null
    this.checkedOutAt = info.checkedOutAt ?? null
    this.checkoutSessionId = info.checkoutSessionId ?? null
  }
}

/** True when this template was uploaded as Controlled / sequential. */
export function isControlledTemplate(
  t: Pick<RelayTemplate, 'controlled' | 'masterSource'> | null | undefined,
): boolean {
  return Boolean(t?.controlled || t?.masterSource?.enabled)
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
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  // Rewrite loopback hostname → IPv4 so browser health checks match the relay bind.
  try {
    const u = new URL(withScheme)
    if (u.hostname === 'localhost') {
      u.hostname = '127.0.0.1'
      return u.toString().replace(/\/$/, '')
    }
  } catch {
    /* keep withScheme */
  }
  return withScheme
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
 * @deprecated Prefer `usesControlledSerials(controlled)`.
 * Historically meant "master URL set". Kept as master-bound alias for UI
 * that only cares about linkage — not serial policy.
 */
export function isCentralSerialMode(cfg: RelayConfig = loadRelayConfig()): boolean {
  return isMasterBound(cfg)
}

/**
 * Never-repeat serials apply to Controlled templates.
 * Numbers come from the **cloud** (Firestore), not a Mac relay.
 * Shared / open templates keep local (or no) serials.
 */
export function usesControlledSerials(
  controlled: boolean,
  _cfg: RelayConfig = loadRelayConfig(),
): boolean {
  return Boolean(controlled)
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
      'No master server URL — set Master server URL in Data & Print (or Govern). Controlled serial prints require the master.',
    )
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Cache-Control': 'no-store',
  }
  if (init.body) headers['Content-Type'] = 'application/json'
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`

  let res: Response
  try {
    const base = resolveRelayUrlForPage(cfg.url)
    res = await fetch(`${base}${path}`, {
      ...init,
      cache: 'no-store',
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      signal: controller.signal,
    })
  } catch (err) {
    const why = err instanceof Error && err.name === 'AbortError' ? 'timed out' : 'is unreachable'
    throw new Error(`Master server ${why} at ${cfg.url} — is the relay running?`)
  } finally {
    clearTimeout(timer)
  }

  const json = (await res.json().catch(() => null)) as
    | ({
        error?: string
        conflict?: boolean
        checkedOutBy?: string | null
        checkedOutAt?: string | null
        checkoutSessionId?: string | null
      } & T)
    | null
  if (!res.ok) {
    const detail = json?.error ?? `HTTP ${res.status}`
    if (res.status === 409 || json?.conflict) {
      throw new CheckoutConflictError(detail, {
        checkedOutBy: json?.checkedOutBy,
        checkedOutAt: json?.checkedOutAt,
        checkoutSessionId: json?.checkoutSessionId,
      })
    }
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
  folder?: { id?: string; name?: string },
  masterSource?: MasterSourceMetadata | SharedSourceMetadata,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<void> {
  await relayFetch(
    '/templates',
    {
      method: 'POST',
      timeoutMs: 15000,
      body: JSON.stringify({
        id,
        name,
        doc,
        folderId: folder?.id,
        folderName: folder?.name,
        // Always send mode so Shared vs Controlled is stated at upload.
        masterSource: masterSource ?? { enabled: false },
        by: cfg.station || stationName(),
      }),
    },
    cfg,
  )
}

export async function listRelayTemplates(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<RelayTemplate[]> {
  const res = await relayFetch<{ templates: RelayTemplate[] }>(
    '/templates',
    { timeoutMs: 15000 },
    cfg,
  )
  return res.templates ?? []
}

/** Always-fresh single template — never rely on a local library copy for Controlled open/print. */
export async function fetchRelayTemplate(
  id: string,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<RelayTemplate> {
  const res = await relayFetch<{ template: RelayTemplate }>(
    `/templates/${encodeURIComponent(id)}`,
    { timeoutMs: 15000 },
    cfg,
  )
  if (!res.template) throw new Error(`Master template "${id}" not found`)
  return res.template
}

export function newCheckoutSessionId(): string {
  return `co_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

/** Acquire exclusive edit lock — Controlled templates only. */
export async function checkoutRelayTemplate(
  id: string,
  sessionId: string,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<RelayTemplate> {
  const res = await relayFetch<{ template: RelayTemplate }>(
    `/templates/${encodeURIComponent(id)}/checkout`,
    {
      method: 'POST',
      timeoutMs: 10000,
      body: JSON.stringify({
        sessionId,
        by: cfg.station || stationName(),
      }),
    },
    cfg,
  )
  if (!res.template) throw new Error('Checkout succeeded but template missing')
  return res.template
}

/** Release lock; optionally save a new revision. */
export async function checkinRelayTemplate(
  id: string,
  sessionId: string,
  opts: { doc?: LabelDocument; name?: string; force?: boolean } = {},
  cfg: RelayConfig = loadRelayConfig(),
): Promise<RelayTemplate> {
  const res = await relayFetch<{ template: RelayTemplate }>(
    `/templates/${encodeURIComponent(id)}/checkin`,
    {
      method: 'POST',
      timeoutMs: 15000,
      body: JSON.stringify({
        sessionId,
        by: cfg.station || stationName(),
        doc: opts.doc,
        name: opts.name,
        force: opts.force === true,
      }),
    },
    cfg,
  )
  if (!res.template) throw new Error('Check-in succeeded but template missing')
  return res.template
}

/** Keep exclusive lease alive while the Controlled template stays open. */
export async function heartbeatRelayTemplate(
  id: string,
  sessionId: string,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<void> {
  await relayFetch(
    `/templates/${encodeURIComponent(id)}/heartbeat`,
    {
      method: 'POST',
      timeoutMs: 8000,
      body: JSON.stringify({
        sessionId,
        by: cfg.station || stationName(),
      }),
    },
    cfg,
  )
}

const AUDIT_QUEUE_KEY = 'ramko-relay-audit-queue-v1'
const AUDIT_QUEUE_MAX = 500

function loadAuditQueue(): AuditEntry[] {
  try {
    const raw = localStorage.getItem(AUDIT_QUEUE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as AuditEntry[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveAuditQueue(entries: AuditEntry[]) {
  try {
    localStorage.setItem(
      AUDIT_QUEUE_KEY,
      JSON.stringify(entries.slice(-AUDIT_QUEUE_MAX)),
    )
  } catch {
    /* quota — drop oldest half */
    try {
      localStorage.setItem(
        AUDIT_QUEUE_KEY,
        JSON.stringify(entries.slice(-Math.floor(AUDIT_QUEUE_MAX / 2))),
      )
    } catch {
      /* give up */
    }
  }
}

/** Keep a pending entry until the master acknowledges POST /audit. */
export function queueRelayAudit(entry: AuditEntry): void {
  const q = loadAuditQueue()
  if (q.some((e) => e.id === entry.id)) return
  q.push(entry)
  saveAuditQueue(q)
}

/** Fire-and-forget audit mirror — never blocks or breaks the caller. */
export function pushRelayAudit(
  entries: AuditEntry[],
  cfg: RelayConfig = loadRelayConfig(),
): void {
  if (!cfg.url || !entries.length) return
  for (const e of entries) queueRelayAudit(e)
  void flushRelayAuditQueue(cfg)
}

/** Retry queued research events when the master is reachable. */
export async function flushRelayAuditQueue(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<{ sent: number }> {
  if (!cfg.url) return { sent: 0 }
  const q = loadAuditQueue()
  if (!q.length) return { sent: 0 }
  try {
    await relayFetch(
      '/audit',
      { method: 'POST', body: JSON.stringify({ entries: q }), timeoutMs: 8000 },
      cfg,
    )
    saveAuditQueue([])
    return { sent: q.length }
  } catch {
    return { sent: 0 }
  }
}

export type ResearchAuditQuery = {
  action?: string
  user?: string
  since?: string
  until?: string
  q?: string
  offset?: number
  limit?: number
}

export type ResearchAuditPage = {
  ok: boolean
  entries: AuditEntry[]
  total: number
  offset: number
  limit: number
  dir?: string
  files?: string[] | number
  bytes?: number
  limitBytes?: number
  entryCount?: number
  encrypted?: boolean
  warn?: boolean
  warnLarge?: boolean
  warnBytes?: number
  message?: string
}

/** Paginated indefinite research log from the master (JSONL on disk). */
export async function fetchResearchAudit(
  query: ResearchAuditQuery = {},
  cfg: RelayConfig = loadRelayConfig(),
): Promise<ResearchAuditPage> {
  const params = new URLSearchParams()
  if (query.action) params.set('action', query.action)
  if (query.user) params.set('user', query.user)
  if (query.since) params.set('since', query.since)
  if (query.until) params.set('until', query.until)
  if (query.q) params.set('q', query.q)
  if (query.offset != null) params.set('offset', String(query.offset))
  if (query.limit != null) params.set('limit', String(query.limit))
  const qs = params.toString()
  return relayFetch<ResearchAuditPage>(
    `/audit/research${qs ? `?${qs}` : ''}`,
    { timeoutMs: 15000 },
    cfg,
  )
}

/** Download full research export (CSV / JSON / JSONL) from the master. */
export async function exportResearchAudit(
  opts: ResearchAuditQuery & { format?: 'csv' | 'json' | 'jsonl' } = {},
  cfg: RelayConfig = loadRelayConfig(),
): Promise<{ blob: Blob; filename: string; warnLarge: boolean }> {
  if (!cfg.url) throw new Error('Master server URL required to export research log')
  const params = new URLSearchParams()
  params.set('format', opts.format || 'csv')
  if (opts.action) params.set('action', opts.action)
  if (opts.user) params.set('user', opts.user)
  if (opts.since) params.set('since', opts.since)
  if (opts.until) params.set('until', opts.until)
  if (opts.q) params.set('q', opts.q)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  const headers: Record<string, string> = { Accept: '*/*', 'Cache-Control': 'no-store' }
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`
  try {
    const res = await fetch(`${cfg.url}/audit/research/export?${params}`, {
      headers,
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!res.ok) {
      const err = await res.json().catch(() => null)
      throw new Error(
        (err as { error?: string } | null)?.error ?? `Export failed HTTP ${res.status}`,
      )
    }
    const disposition = res.headers.get('Content-Disposition') || ''
    const match = /filename="([^"]+)"/.exec(disposition)
    const filename = match?.[1] || `ramko-research-audit.${opts.format || 'csv'}`
    const warnLarge = res.headers.get('X-Ramko-Research-Warn-Large') === '1'
    const blob = await res.blob()
    return { blob, filename, warnLarge }
  } finally {
    clearTimeout(timer)
  }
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
