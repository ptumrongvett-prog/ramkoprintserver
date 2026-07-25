/**
 * Optional shared audit: POST local events to master relay / custom sync URL.
 * Research source of truth is relay `server/data/audit/*.jsonl` (indefinite).
 */

import type { AuditEntry } from './audit'
import { loadAuditLog } from './audit'
import {
  flushRelayAuditQueue,
  pushRelayAudit,
  queueRelayAudit,
} from './relay'

const URL_KEY = 'ramko-audit-sync-url'
const TOKEN_KEY = 'ramko-audit-sync-token'
const LAST_KEY = 'ramko-audit-sync-last'

export function getAuditSyncUrl(): string {
  return localStorage.getItem(URL_KEY) ?? ''
}

export function setAuditSyncUrl(url: string) {
  localStorage.setItem(URL_KEY, url.trim())
}

export function getAuditSyncToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? ''
}

export function setAuditSyncToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token)
}

export function getLastAuditSyncAt(): string | null {
  return localStorage.getItem(LAST_KEY)
}

/** Push audit entries newer than last sync (or all if never synced). */
export async function syncAuditToServer(): Promise<{
  sent: number
  status: number
}> {
  const url = getAuditSyncUrl().trim()
  if (!url) throw new Error('Set a sync URL first')
  const last = getLastAuditSyncAt()
  const all = loadAuditLog()
  const batch = last ? all.filter((e) => e.at > last) : all
  if (!batch.length) return { sent: 0, status: 204 }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  const token = getAuditSyncToken().trim()
  if (token) headers.Authorization = `Bearer ${token}`

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source: 'ramko-track',
      entries: batch,
    }),
  })
  if (!res.ok) throw new Error(`Sync failed HTTP ${res.status}`)
  const newest = batch.reduce((a, e) => (e.at > a ? e.at : a), batch[0]!.at)
  localStorage.setItem(LAST_KEY, newest)
  return { sent: batch.length, status: res.status }
}

export type SsoConfig = {
  /** Authorization endpoint (OIDC authorize URL) — opens in browser */
  authorizeUrl: string
  clientId: string
  /** Optional — shown in UI only; real SSO needs a backend */
  enabled: boolean
}

const SSO_KEY = 'ramko-sso-config-v1'

export function loadSsoConfig(): SsoConfig {
  try {
    const raw = localStorage.getItem(SSO_KEY)
    if (raw) return { ...defaultSso(), ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  return defaultSso()
}

function defaultSso(): SsoConfig {
  return { authorizeUrl: '', clientId: '', enabled: false }
}

export function saveSsoConfig(c: SsoConfig) {
  localStorage.setItem(SSO_KEY, JSON.stringify(c))
}

/** Opens IdP login page — callback must be handled by your host / reverse proxy. */
export function beginSsoLogin(cfg: SsoConfig = loadSsoConfig()) {
  if (!cfg.enabled || !cfg.authorizeUrl.trim()) {
    throw new Error('SSO not configured — set authorize URL in Govern → Advanced')
  }
  const url = new URL(cfg.authorizeUrl.trim())
  if (cfg.clientId) url.searchParams.set('client_id', cfg.clientId)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('redirect_uri', window.location.origin + '/')
  window.open(url.toString(), '_blank', 'noopener,noreferrer')
}

/**
 * Fire-and-forget mirror to the master research log (+ optional custom URL).
 * Failures are queued for retry — never blocks login/print UX.
 * When Google Sheets is connected, also schedules a PrintTrace / Users flush.
 */
export function pushAuditEntryOptional(entry: AuditEntry) {
  queueRelayAudit(entry)
  pushRelayAudit([entry])
  void flushRelayAuditQueue()
  const url = getAuditSyncUrl().trim()
  if (url) {
    void syncAuditToServer().catch(() => {
      /* offline ok */
    })
  }
  // Durable Sheet sync (prints, logins, user_created) — no-op until Connect.
  void import('./googleSheetsAudit')
    .then(({ scheduleSheetAutoSync }) => {
      scheduleSheetAutoSync(
        entry.action === 'print' ||
          entry.action === 'reprint' ||
          entry.action === 'user_created'
          ? 800
          : 2500,
      )
    })
    .catch(() => {
      /* ignore */
    })
}
