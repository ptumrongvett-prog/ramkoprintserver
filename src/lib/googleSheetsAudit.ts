/**
 * Google Sheets backup for the research audit (admin, Govern → Activity).
 *
 * Sheets = durable off-Mac copy John can sort/filter. The Mac relay remains
 * the live source of truth for serial allocation (single-writer). This module
 * never reads or writes serial counters.
 *
 * OAuth: SPA token client (GIS). Requires VITE_GOOGLE_CLIENT_ID.
 * Scopes: spreadsheets + drive.file (create/open the app-managed Sheet only).
 */

import type { AuditEntry } from './audit'
import { loadAuditLog } from './audit'
import { fetchResearchAudit, isRelayConfigured, loadRelayConfig } from './relay'

const PREFS_KEY = 'ramko-google-sheets-audit-v1'
const GIS_SRC = 'https://accounts.google.com/gsi/client'
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets'
const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
].join(' ')

const SHEET_TITLE = 'Ramko Track Research Audit'
const TAB_NAME = 'Audit'

/** Column headers — match research CSV so admins can filter in Sheets UI. */
export const AUDIT_SHEET_HEADERS = [
  'id',
  'at',
  'user',
  'role',
  'action',
  'detail',
  'station',
  'labelName',
  'method',
  'copies',
  'serials',
  'printer',
  'host',
  'port',
  'sku',
  'part',
  'success',
] as const

export type GoogleSheetsPrefs = {
  spreadsheetId: string
  spreadsheetUrl: string
  email: string
  accessToken: string
  tokenExpiresAt: number
  lastSyncAt: string | null
  lastSyncCount: number
  lastSyncAdded: number
}

type TokenClient = {
  requestAccessToken: (override?: { prompt?: string }) => void
}

type GoogleAccounts = {
  oauth2: {
    initTokenClient: (cfg: {
      client_id: string
      scope: string
      callback: (resp: {
        access_token?: string
        expires_in?: number
        error?: string
        error_description?: string
      }) => void
    }) => TokenClient
    revoke: (token: string, done?: () => void) => void
  }
}

declare global {
  interface Window {
    google?: { accounts: GoogleAccounts }
  }
}

function defaultPrefs(): GoogleSheetsPrefs {
  return {
    spreadsheetId: '',
    spreadsheetUrl: '',
    email: '',
    accessToken: '',
    tokenExpiresAt: 0,
    lastSyncAt: null,
    lastSyncCount: 0,
    lastSyncAdded: 0,
  }
}

/** Public OAuth client ID from env (never a client secret). */
export function getGoogleClientId(): string {
  try {
    return String(import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim()
  } catch {
    return ''
  }
}

export function isGoogleSheetsConfigured(): boolean {
  return Boolean(getGoogleClientId())
}

export function loadGoogleSheetsPrefs(): GoogleSheetsPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return defaultPrefs()
    return { ...defaultPrefs(), ...JSON.parse(raw) }
  } catch {
    return defaultPrefs()
  }
}

export function saveGoogleSheetsPrefs(prefs: GoogleSheetsPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
}

export function clearGoogleSheetsSession() {
  const prefs = loadGoogleSheetsPrefs()
  const token = prefs.accessToken
  saveGoogleSheetsPrefs({
    ...prefs,
    accessToken: '',
    tokenExpiresAt: 0,
    email: '',
  })
  if (token && window.google?.accounts?.oauth2) {
    try {
      window.google.accounts.oauth2.revoke(token)
    } catch {
      /* ignore */
    }
  }
}

export function isGoogleConnected(prefs: GoogleSheetsPrefs = loadGoogleSheetsPrefs()): boolean {
  return Boolean(prefs.accessToken && prefs.tokenExpiresAt > Date.now() + 30_000)
}

export function auditSheetUrl(
  prefs: GoogleSheetsPrefs = loadGoogleSheetsPrefs(),
): string {
  if (prefs.spreadsheetUrl) return prefs.spreadsheetUrl
  if (prefs.spreadsheetId) {
    return `https://docs.google.com/spreadsheets/d/${prefs.spreadsheetId}/edit`
  }
  return ''
}

let gisLoad: Promise<void> | null = null

function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  if (gisLoad) return gisLoad
  gisLoad = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SRC}"]`,
    )
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener(
        'error',
        () => reject(new Error('Failed to load Google Identity Services')),
        { once: true },
      )
      return
    }
    const script = document.createElement('script')
    script.src = GIS_SRC
    script.async = true
    script.onload = () => resolve()
    script.onerror = () =>
      reject(new Error('Failed to load Google Identity Services'))
    document.head.appendChild(script)
  })
  return gisLoad
}

/** Interactive Google sign-in; stores access token in localStorage. */
export async function connectGoogleSheets(): Promise<GoogleSheetsPrefs> {
  const clientId = getGoogleClientId()
  if (!clientId) {
    throw new Error(
      'Google client ID not configured — set VITE_GOOGLE_CLIENT_ID (see STATUS.md)',
    )
  }
  await loadGis()
  if (!window.google?.accounts?.oauth2) {
    throw new Error('Google Identity Services unavailable')
  }

  const tokenResp = await new Promise<{
    access_token: string
    expires_in: number
  }>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new Error(
              resp.error_description ||
                resp.error ||
                'Google sign-in was cancelled or failed',
            ),
          )
          return
        }
        resolve({
          access_token: resp.access_token,
          expires_in: Number(resp.expires_in) || 3600,
        })
      },
    })
    client.requestAccessToken({
      prompt: isGoogleConnected() ? '' : 'consent',
    })
  })

  const email = await fetchGoogleEmail(tokenResp.access_token)
  const prefs: GoogleSheetsPrefs = {
    ...loadGoogleSheetsPrefs(),
    accessToken: tokenResp.access_token,
    tokenExpiresAt: Date.now() + tokenResp.expires_in * 1000,
    email,
  }
  saveGoogleSheetsPrefs(prefs)
  return prefs
}

async function fetchGoogleEmail(accessToken: string): Promise<string> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (!res.ok) return ''
    const data = (await res.json()) as { email?: string }
    return String(data.email || '')
  } catch {
    return ''
  }
}

async function ensureAccessToken(): Promise<GoogleSheetsPrefs> {
  let prefs = loadGoogleSheetsPrefs()
  if (isGoogleConnected(prefs)) return prefs
  prefs = await connectGoogleSheets()
  return prefs
}

function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
}

/** Create the audit Sheet (or reuse stored / pasted ID) and ensure header row. */
export async function ensureAuditSpreadsheet(
  spreadsheetId?: string,
): Promise<GoogleSheetsPrefs> {
  const prefs = await ensureAccessToken()
  const id = (spreadsheetId || prefs.spreadsheetId).trim()

  if (id) {
    await ensureHeaderRow(prefs.accessToken, id)
    const next: GoogleSheetsPrefs = {
      ...prefs,
      spreadsheetId: id,
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${id}/edit`,
    }
    saveGoogleSheetsPrefs(next)
    return next
  }

  const res = await fetch(SHEETS_API, {
    method: 'POST',
    headers: authHeaders(prefs.accessToken),
    body: JSON.stringify({
      properties: { title: SHEET_TITLE },
      sheets: [
        {
          properties: { title: TAB_NAME, gridProperties: { frozenRowCount: 1 } },
        },
      ],
    }),
  })
  if (!res.ok) {
    throw new Error(await googleError(res, 'Could not create spreadsheet'))
  }
  const created = (await res.json()) as {
    spreadsheetId?: string
    spreadsheetUrl?: string
  }
  const newId = String(created.spreadsheetId || '')
  if (!newId) throw new Error('Google did not return a spreadsheet id')

  await ensureHeaderRow(prefs.accessToken, newId)
  const next: GoogleSheetsPrefs = {
    ...prefs,
    spreadsheetId: newId,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${newId}/edit`,
  }
  saveGoogleSheetsPrefs(next)
  return next
}

/** Resolve the tab used for audit rows (prefer "Audit"). */
async function resolveAuditTab(
  token: string,
  spreadsheetId: string,
): Promise<string> {
  return ensureAuditTab(token, spreadsheetId)
}

async function ensureAuditTab(token: string, spreadsheetId: string) {
  const metaRes = await fetch(
    `${SHEETS_API}/${spreadsheetId}?fields=sheets.properties`,
    { headers: authHeaders(token) },
  )
  if (metaRes.status === 404) {
    throw new Error('Spreadsheet not found — check the Sheet ID or reconnect')
  }
  if (!metaRes.ok) {
    throw new Error(await googleError(metaRes, 'Could not open spreadsheet'))
  }
  const meta = (await metaRes.json()) as {
    sheets?: { properties?: { title?: string } }[]
  }
  const titles = (meta.sheets || []).map((s) => s.properties?.title || '')
  if (titles.includes(TAB_NAME)) return TAB_NAME

  const addRes = await fetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      requests: [
        {
          addSheet: {
            properties: {
              title: TAB_NAME,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        },
      ],
    }),
  })
  if (!addRes.ok) {
    // Fall back to first existing tab name
    if (titles[0]) return titles[0]
    throw new Error(await googleError(addRes, 'Could not add Audit tab'))
  }
  return TAB_NAME
}

async function ensureHeaderRow(token: string, spreadsheetId: string) {
  const tab = await ensureAuditTab(token, spreadsheetId)
  const getRes = await fetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(`${tab}!A1:Q1`)}`,
    { headers: authHeaders(token) },
  )
  if (!getRes.ok) {
    throw new Error(await googleError(getRes, 'Could not read spreadsheet'))
  }
  const data = (await getRes.json()) as { values?: string[][] }
  if (!data.values?.[0]?.length || data.values[0][0] !== 'id') {
    await writeHeaders(token, spreadsheetId, tab)
  }
}

async function writeHeaders(
  token: string,
  spreadsheetId: string,
  tab: string,
) {
  const range = `${tab}!A1:Q1`
  const res = await fetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify({ values: [[...AUDIT_SHEET_HEADERS]] }),
    },
  )
  if (!res.ok) {
    throw new Error(await googleError(res, 'Could not write header row'))
  }
}

async function googleError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as {
      error?: { message?: string; status?: string }
    }
    const msg = body.error?.message
    if (msg) return `${fallback}: ${msg}`
  } catch {
    /* ignore */
  }
  return `${fallback} (HTTP ${res.status})`
}

function entryToRow(e: AuditEntry): string[] {
  const m = e.meta || {}
  return [
    e.id,
    e.at,
    e.user,
    e.role,
    e.action,
    e.detail,
    e.station || '',
    m.labelName || '',
    m.method || '',
    m.copies != null ? String(m.copies) : '',
    Array.isArray(m.serials) ? m.serials.join(' ') : '',
    m.printer || '',
    m.host || '',
    m.port != null ? String(m.port) : '',
    m.sku || '',
    m.part || '',
    typeof m.success === 'boolean' ? String(m.success) : '',
  ]
}

async function readExistingIds(
  token: string,
  spreadsheetId: string,
  tab: string,
): Promise<Set<string>> {
  const ids = new Set<string>()
  let start = 2
  const page = 2000
  for (;;) {
    const range = `${tab}!A${start}:A${start + page - 1}`
    const res = await fetch(
      `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}`,
      { headers: authHeaders(token) },
    )
    if (!res.ok) {
      throw new Error(await googleError(res, 'Could not read existing Sheet ids'))
    }
    const data = (await res.json()) as { values?: string[][] }
    const rows = data.values || []
    if (!rows.length) break
    for (const row of rows) {
      const id = String(row[0] || '').trim()
      if (id) ids.add(id)
    }
    if (rows.length < page) break
    start += page
  }
  return ids
}

/** Pull research entries from master (or local recent fallback). */
export async function loadEntriesForSheetSync(): Promise<{
  entries: AuditEntry[]
  source: 'relay' | 'local'
}> {
  const cfg = loadRelayConfig()
  if (!isRelayConfigured(cfg)) {
    return { entries: loadAuditLog(), source: 'local' }
  }
  const all: AuditEntry[] = []
  let offset = 0
  const limit = 500
  for (;;) {
    const page = await fetchResearchAudit({ limit, offset }, cfg)
    all.push(...(page.entries as AuditEntry[]))
    if (!page.entries.length || all.length >= page.total) break
    offset += limit
    if (offset > 100_000) break
  }
  // Oldest first so the Sheet reads chronologically top→bottom.
  all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  return { entries: all, source: 'relay' }
}

export type SheetSyncResult = {
  added: number
  skipped: number
  totalInSheet: number
  source: 'relay' | 'local'
  spreadsheetId: string
  spreadsheetUrl: string
}

/**
 * Sync research audit rows into John's Google Sheet (append-only, id-deduped).
 * Does not touch serial counters.
 */
export async function syncResearchAuditToSheet(
  opts: { spreadsheetId?: string } = {},
): Promise<SheetSyncResult> {
  if (!isGoogleSheetsConfigured()) {
    throw new Error(
      'Google client ID not configured — set VITE_GOOGLE_CLIENT_ID (see STATUS.md)',
    )
  }

  const prefs = await ensureAuditSpreadsheet(opts.spreadsheetId)
  const tab = await resolveAuditTab(prefs.accessToken, prefs.spreadsheetId)
  const { entries, source } = await loadEntriesForSheetSync()
  const existing = await readExistingIds(
    prefs.accessToken,
    prefs.spreadsheetId,
    tab,
  )
  const fresh = entries.filter((e) => e.id && !existing.has(e.id))

  if (fresh.length) {
    const values = fresh.map(entryToRow)
    for (let i = 0; i < values.length; i += 400) {
      const chunk = values.slice(i, i + 400)
      const res = await fetch(
        `${SHEETS_API}/${prefs.spreadsheetId}/values/${encodeURIComponent(`${tab}!A:Q`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          headers: authHeaders(prefs.accessToken),
          body: JSON.stringify({ values: chunk }),
        },
      )
      if (!res.ok) {
        throw new Error(await googleError(res, 'Sheet append failed'))
      }
    }
  }

  const next: GoogleSheetsPrefs = {
    ...prefs,
    lastSyncAt: new Date().toISOString(),
    lastSyncCount: existing.size + fresh.length,
    lastSyncAdded: fresh.length,
  }
  saveGoogleSheetsPrefs(next)

  return {
    added: fresh.length,
    skipped: entries.length - fresh.length,
    totalInSheet: existing.size + fresh.length,
    source,
    spreadsheetId: next.spreadsheetId,
    spreadsheetUrl: next.spreadsheetUrl,
  }
}

export function setManualSpreadsheetId(id: string): GoogleSheetsPrefs {
  const trimmed = id.trim()
  const prefs: GoogleSheetsPrefs = {
    ...loadGoogleSheetsPrefs(),
    spreadsheetId: trimmed,
    spreadsheetUrl: trimmed
      ? `https://docs.google.com/spreadsheets/d/${trimmed}/edit`
      : '',
  }
  saveGoogleSheetsPrefs(prefs)
  return prefs
}
