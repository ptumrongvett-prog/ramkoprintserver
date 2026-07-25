/**
 * Google Sheets durable print/user trace (admin, Govern → Activity).
 *
 * Default target: MasterDataBaseGH → PrintTrace + Users (+ README_TRACE).
 * Sheets = searchable off-Mac log. Serial allocation stays on the Mac relay.
 *
 * Admin Connect Google once → new users / prints queue locally and flush
 * automatically when a token is available (no per-user Sheet setup).
 *
 * OAuth: SPA GIS token client. Requires VITE_GOOGLE_CLIENT_ID.
 */

import type { AuditEntry } from './audit'
import { loadAuditLog } from './audit'
import { fetchResearchAudit, isRelayConfigured, loadRelayConfig } from './relay'

const PREFS_KEY = 'ramko-google-sheets-audit-v1'
const QUEUE_USERS_KEY = 'ramko-google-sheets-user-queue-v1'
const GIS_SRC = 'https://accounts.google.com/gsi/client'
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets'
const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
].join(' ')

/** MasterDataBaseGH — owned/shared with Ramko; Sheet1/Fastport left alone. */
export const DEFAULT_AUDIT_SPREADSHEET_ID =
  '1b1E0VExZasuc3SjXXxIo959sBi9zct2yvxQVqzkNC7M'
export const DEFAULT_AUDIT_SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${DEFAULT_AUDIT_SPREADSHEET_ID}/edit`

const SHEET_TITLE = 'Ramko Track — Print Audit'
/** Preferred searchable print/login/user_created log. */
export const TRACE_TAB = 'PrintTrace'
/** Roster of app accounts (no passwords). */
export const USERS_TAB = 'Users'
const LEGACY_TABS = ['PrintAudit', 'Audit'] as const

/** PrintTrace headers — one row per event; people + AI can filter. */
export const AUDIT_SHEET_HEADERS = [
  'event_id',
  'printed_at',
  'user',
  'role',
  'station',
  'action',
  'label_name',
  'sku',
  'part',
  'serials',
  'copies',
  'printer',
  'method',
  'host',
  'port',
  'success',
  'detail',
  'job_id',
  'batch_id',
  'source',
] as const

export const USERS_SHEET_HEADERS = [
  'username',
  'role',
  'created_at',
  'created_by',
  'active',
  'source',
] as const

export type SheetUserRow = {
  username: string
  role: string
  created_at: string
  created_by: string
  active: boolean
  source?: string
}

export type GoogleSheetsPrefs = {
  spreadsheetId: string
  spreadsheetUrl: string
  email: string
  accessToken: string
  tokenExpiresAt: number
  lastSyncAt: string | null
  lastSyncCount: number
  lastSyncAdded: number
  lastUsersSynced: number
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
    spreadsheetId: DEFAULT_AUDIT_SPREADSHEET_ID,
    spreadsheetUrl: DEFAULT_AUDIT_SPREADSHEET_URL,
    email: '',
    accessToken: '',
    tokenExpiresAt: 0,
    lastSyncAt: null,
    lastSyncCount: 0,
    lastSyncAdded: 0,
    lastUsersSynced: 0,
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

export function isGoogleConnected(
  prefs: GoogleSheetsPrefs = loadGoogleSheetsPrefs(),
): boolean {
  return Boolean(prefs.accessToken && prefs.tokenExpiresAt > Date.now() + 30_000)
}

export function auditSheetUrl(
  prefs: GoogleSheetsPrefs = loadGoogleSheetsPrefs(),
): string {
  if (prefs.spreadsheetUrl) return prefs.spreadsheetUrl
  const id = prefs.spreadsheetId || DEFAULT_AUDIT_SPREADSHEET_ID
  return `https://docs.google.com/spreadsheets/d/${id}/edit`
}

/* ── Pending Users queue (works offline until Connect) ─────────────── */

function loadUserQueue(): SheetUserRow[] {
  try {
    const raw = localStorage.getItem(QUEUE_USERS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SheetUserRow[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveUserQueue(rows: SheetUserRow[]) {
  localStorage.setItem(QUEUE_USERS_KEY, JSON.stringify(rows))
}

/** Queue a roster upsert (no passwords). Flushes when Google is connected. */
export function queueSheetUser(row: SheetUserRow) {
  const username = row.username.trim()
  if (!username) return
  const q = loadUserQueue().filter(
    (r) => r.username.trim().toLowerCase() !== username.toLowerCase(),
  )
  q.push({
    ...row,
    username,
    created_at: row.created_at || new Date().toISOString(),
    created_by: row.created_by || 'system',
    active: row.active !== false,
    source: row.source || 'app',
  })
  saveUserQueue(q)
  scheduleSheetAutoSync()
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

/** Interactive Google sign-in; stores access token; ensures MasterDataBaseGH tabs. */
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
    spreadsheetId:
      loadGoogleSheetsPrefs().spreadsheetId || DEFAULT_AUDIT_SPREADSHEET_ID,
    spreadsheetUrl:
      loadGoogleSheetsPrefs().spreadsheetUrl || DEFAULT_AUDIT_SPREADSHEET_URL,
    accessToken: tokenResp.access_token,
    tokenExpiresAt: Date.now() + tokenResp.expires_in * 1000,
    email,
  }
  saveGoogleSheetsPrefs(prefs)

  // First Connect: ensure tabs, queue current roster (no passwords), flush.
  try {
    await ensureAuditSpreadsheet(prefs.spreadsheetId)
    try {
      const { loadUsers } = await import('./accessControl')
      const now = new Date().toISOString()
      for (const u of loadUsers()) {
        queueSheetUser({
          username: u.name,
          role: u.role,
          created_at: now,
          created_by: 'connect_sync',
          active: true,
          source: 'roster_sync',
        })
      }
    } catch {
      /* ignore */
    }
    await syncResearchAuditToSheet({ spreadsheetId: prefs.spreadsheetId })
  } catch {
    /* sync may retry via scheduleSheetAutoSync */
  }
  return loadGoogleSheetsPrefs()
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
  // Auto-sync must not pop a consent dialog — only interactive Connect does.
  throw new Error('Google not connected — admin: Govern → Activity → Connect Google')
}

function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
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

async function listTabTitles(
  token: string,
  spreadsheetId: string,
): Promise<string[]> {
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
  return (meta.sheets || []).map((s) => s.properties?.title || '')
}

async function ensureTab(
  token: string,
  spreadsheetId: string,
  title: string,
): Promise<string> {
  const titles = await listTabTitles(token, spreadsheetId)
  if (titles.includes(title)) return title
  const addRes = await fetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      requests: [
        {
          addSheet: {
            properties: {
              title,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        },
      ],
    }),
  })
  if (!addRes.ok) {
    throw new Error(await googleError(addRes, `Could not add ${title} tab`))
  }
  return title
}

async function ensureHeaderRow(
  token: string,
  spreadsheetId: string,
  tab: string,
  headers: readonly string[],
) {
  const endCol = String.fromCharCode(64 + Math.min(headers.length, 26))
  const getRes = await fetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(`${tab}!A1:${endCol}1`)}`,
    { headers: authHeaders(token) },
  )
  if (!getRes.ok) {
    throw new Error(await googleError(getRes, 'Could not read spreadsheet'))
  }
  const data = (await getRes.json()) as { values?: string[][] }
  if (!data.values?.[0]?.length || data.values[0][0] !== headers[0]) {
    const range = `${tab}!A1:${endCol}1`
    const res = await fetch(
      `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({ values: [[...headers]] }),
      },
    )
    if (!res.ok) {
      throw new Error(await googleError(res, 'Could not write header row'))
    }
  }
}

/** Resolve PrintTrace (or legacy Audit/PrintAudit). */
async function resolveTraceTab(
  token: string,
  spreadsheetId: string,
): Promise<string> {
  const titles = await listTabTitles(token, spreadsheetId)
  if (titles.includes(TRACE_TAB)) return TRACE_TAB
  for (const legacy of LEGACY_TABS) {
    if (titles.includes(legacy)) return legacy
  }
  return ensureTab(token, spreadsheetId, TRACE_TAB)
}

/** Create/open spreadsheet and ensure PrintTrace + Users headers. */
export async function ensureAuditSpreadsheet(
  spreadsheetId?: string,
): Promise<GoogleSheetsPrefs> {
  const prefs = await ensureAccessToken()
  const id = (
    spreadsheetId ||
    prefs.spreadsheetId ||
    DEFAULT_AUDIT_SPREADSHEET_ID
  ).trim()

  if (id) {
    const trace = await resolveTraceTab(prefs.accessToken, id)
    await ensureHeaderRow(
      prefs.accessToken,
      id,
      trace,
      AUDIT_SHEET_HEADERS,
    )
    await ensureTab(prefs.accessToken, id, USERS_TAB)
    await ensureHeaderRow(
      prefs.accessToken,
      id,
      USERS_TAB,
      USERS_SHEET_HEADERS,
    )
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
          properties: {
            title: TRACE_TAB,
            gridProperties: { frozenRowCount: 1 },
          },
        },
        {
          properties: {
            title: USERS_TAB,
            gridProperties: { frozenRowCount: 1 },
          },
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

  await ensureHeaderRow(
    prefs.accessToken,
    newId,
    TRACE_TAB,
    AUDIT_SHEET_HEADERS,
  )
  await ensureHeaderRow(
    prefs.accessToken,
    newId,
    USERS_TAB,
    USERS_SHEET_HEADERS,
  )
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

function entryToRow(e: AuditEntry, source: string): string[] {
  const m = e.meta || {}
  return [
    e.id,
    e.at,
    e.user,
    e.role,
    e.station || '',
    e.action,
    m.labelName || '',
    m.sku || '',
    m.part || '',
    Array.isArray(m.serials) ? m.serials.join(' ') : '',
    m.copies != null ? String(m.copies) : '',
    m.printer || '',
    m.method || '',
    m.host || m.hostname || '',
    m.port != null ? String(m.port) : '',
    typeof m.success === 'boolean' ? String(m.success) : '',
    e.detail,
    m.jobId || '',
    m.batchId || '',
    source,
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

async function readUsersIndex(
  token: string,
  spreadsheetId: string,
): Promise<Map<string, number>> {
  /** username(lower) → 1-based sheet row */
  const map = new Map<string, number>()
  let start = 2
  const page = 1000
  for (;;) {
    const range = `${USERS_TAB}!A${start}:A${start + page - 1}`
    const res = await fetch(
      `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}`,
      { headers: authHeaders(token) },
    )
    if (!res.ok) {
      throw new Error(await googleError(res, 'Could not read Users tab'))
    }
    const data = (await res.json()) as { values?: string[][] }
    const rows = data.values || []
    if (!rows.length) break
    rows.forEach((row, i) => {
      const name = String(row[0] || '')
        .trim()
        .toLowerCase()
      if (name) map.set(name, start + i)
    })
    if (rows.length < page) break
    start += page
  }
  return map
}

/** Upsert Users tab rows by username (never writes passwords). */
export async function syncUsersToSheet(
  rows: SheetUserRow[],
  opts: { spreadsheetId?: string } = {},
): Promise<number> {
  if (!rows.length) return 0
  const prefs = await ensureAuditSpreadsheet(opts.spreadsheetId)
  await ensureTab(prefs.accessToken, prefs.spreadsheetId, USERS_TAB)
  await ensureHeaderRow(
    prefs.accessToken,
    prefs.spreadsheetId,
    USERS_TAB,
    USERS_SHEET_HEADERS,
  )
  const index = await readUsersIndex(prefs.accessToken, prefs.spreadsheetId)
  let touched = 0
  const toAppend: string[][] = []

  for (const row of rows) {
    const key = row.username.trim().toLowerCase()
    if (!key) continue
    const values = [
      row.username.trim(),
      row.role,
      row.created_at,
      row.created_by,
      row.active === false ? 'FALSE' : 'TRUE',
      row.source || 'app',
    ]
    const existingRow = index.get(key)
    if (existingRow) {
      const range = `${USERS_TAB}!A${existingRow}:F${existingRow}`
      const res = await fetch(
        `${SHEETS_API}/${prefs.spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: authHeaders(prefs.accessToken),
          body: JSON.stringify({ values: [values] }),
        },
      )
      if (!res.ok) {
        throw new Error(await googleError(res, 'Users tab update failed'))
      }
      touched++
    } else {
      toAppend.push(values)
      index.set(key, -1)
    }
  }

  if (toAppend.length) {
    const res = await fetch(
      `${SHEETS_API}/${prefs.spreadsheetId}/values/${encodeURIComponent(`${USERS_TAB}!A:F`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: authHeaders(prefs.accessToken),
        body: JSON.stringify({ values: toAppend }),
      },
    )
    if (!res.ok) {
      throw new Error(await googleError(res, 'Users tab append failed'))
    }
    touched += toAppend.length
  }
  return touched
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
  all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  return { entries: all, source: 'relay' }
}

export type SheetSyncResult = {
  added: number
  skipped: number
  totalInSheet: number
  usersSynced: number
  source: 'relay' | 'local'
  spreadsheetId: string
  spreadsheetUrl: string
}

/**
 * Sync research audit → PrintTrace (append-only, event_id deduped)
 * and flush queued Users roster upserts. Does not touch serial counters.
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
  const tab = await resolveTraceTab(prefs.accessToken, prefs.spreadsheetId)
  await ensureHeaderRow(
    prefs.accessToken,
    prefs.spreadsheetId,
    tab,
    AUDIT_SHEET_HEADERS,
  )

  const { entries, source } = await loadEntriesForSheetSync()
  const existing = await readExistingIds(
    prefs.accessToken,
    prefs.spreadsheetId,
    tab,
  )
  const fresh = entries.filter((e) => e.id && !existing.has(e.id))

  if (fresh.length) {
    const values = fresh.map((e) => entryToRow(e, source))
    const col = String.fromCharCode(64 + AUDIT_SHEET_HEADERS.length)
    for (let i = 0; i < values.length; i += 400) {
      const chunk = values.slice(i, i + 400)
      const res = await fetch(
        `${SHEETS_API}/${prefs.spreadsheetId}/values/${encodeURIComponent(`${tab}!A:${col}`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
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

  // Users from queue + any user_created events in this sync batch.
  const fromEvents: SheetUserRow[] = []
  for (const e of fresh) {
    if (e.action !== 'user_created') continue
    const username = String(e.meta?.createdUsername || e.detail || '').trim()
    if (!username) continue
    fromEvents.push({
      username,
      role: String(e.meta?.createdRole || e.role || 'operator'),
      created_at: e.at,
      created_by: String(e.meta?.createdBy || e.user || 'system'),
      active: true,
      source: 'user_created',
    })
  }
  const queued = loadUserQueue()
  let usersSynced = 0
  try {
    usersSynced = await syncUsersToSheet([...queued, ...fromEvents], {
      spreadsheetId: prefs.spreadsheetId,
    })
    if (queued.length) saveUserQueue([])
  } catch {
    /* keep queue for retry */
  }

  const next: GoogleSheetsPrefs = {
    ...prefs,
    lastSyncAt: new Date().toISOString(),
    lastSyncCount: existing.size + fresh.length,
    lastSyncAdded: fresh.length,
    lastUsersSynced: usersSynced,
  }
  saveGoogleSheetsPrefs(next)

  return {
    added: fresh.length,
    skipped: entries.length - fresh.length,
    totalInSheet: existing.size + fresh.length,
    usersSynced,
    source,
    spreadsheetId: next.spreadsheetId,
    spreadsheetUrl: next.spreadsheetUrl,
  }
}

export function setManualSpreadsheetId(id: string): GoogleSheetsPrefs {
  const trimmed = id.trim() || DEFAULT_AUDIT_SPREADSHEET_ID
  const prefs: GoogleSheetsPrefs = {
    ...loadGoogleSheetsPrefs(),
    spreadsheetId: trimmed,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${trimmed}/edit`,
  }
  saveGoogleSheetsPrefs(prefs)
  return prefs
}

/* ── Auto-sync (debounced; no interactive prompt) ──────────────────── */

let autoSyncTimer: ReturnType<typeof setTimeout> | null = null
let autoSyncInFlight = false

/** Best-effort flush after print / user_create. Never blocks UX. */
export function scheduleSheetAutoSync(delayMs = 1200) {
  if (typeof window === 'undefined') return
  if (!isGoogleSheetsConfigured()) return
  if (!isGoogleConnected()) return
  if (autoSyncTimer) clearTimeout(autoSyncTimer)
  autoSyncTimer = setTimeout(() => {
    void flushSheetAutoSync()
  }, delayMs)
}

export async function flushSheetAutoSync(): Promise<void> {
  if (autoSyncInFlight) return
  if (!isGoogleSheetsConfigured() || !isGoogleConnected()) return
  autoSyncInFlight = true
  try {
    await syncResearchAuditToSheet()
  } catch {
    /* offline / token expired — queue kept; admin can Sync now / Reconnect */
  } finally {
    autoSyncInFlight = false
  }
}
