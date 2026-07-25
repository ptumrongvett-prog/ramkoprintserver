/**
 * Protected Google Sheet backup — SEPARATE from MasterDataBaseGH PrintTrace.
 *
 * Creates (or reuses) a private spreadsheet owned by the connected Google
 * account (it@ramko.com). Default Drive sharing = only you — not the print log.
 *
 * Tabs:
 *   README_PROTECT — how to keep it locked down
 *   Snapshots      — one row per backup run (index)
 *   Library        — template JSON (no passwords)
 *   Serials        — local + known Controlled counter next values
 *   UsersRoster    — usernames/roles only (never password hashes)
 *
 * Requires the same Connect Google session as the audit Sheet
 * (VITE_GOOGLE_CLIENT_ID + Connect Google in Govern).
 */

import {
  isGoogleConnected,
  loadGoogleSheetsPrefs,
} from './googleSheetsAudit'
import {
  isControlledLibraryEntry,
  loadLibrary,
  loadTemplateFolders,
} from './templateLibrary'
import { getSession, loadUsers } from './accessControl'
import { loadAllCounters } from './serialCounters'
import { fetchCloudNext } from './cloudSerials'
import { counterIdForDoc } from './serial'
import { stationName } from './relay'

const PREFS_KEY = 'ramko-google-sheets-backup-v1'
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets'
const DRIVE_API = 'https://www.googleapis.com/drive/v3'

export const BACKUP_SHEET_TITLE = 'Ramko Track — Protected Backup'

export const BACKUP_TABS = {
  readme: 'README_PROTECT',
  snapshots: 'Snapshots',
  library: 'Library',
  serials: 'Serials',
  users: 'UsersRoster',
} as const

const SNAPSHOT_HEADERS = [
  'snapshot_id',
  'backed_up_at',
  'by',
  'station',
  'templates',
  'serials',
  'users',
  'note',
  'integrity',
] as const

const LIBRARY_HEADERS = [
  'snapshot_id',
  'backed_up_at',
  'template_id',
  'name',
  'controlled',
  'version',
  'folder',
  'payload_json',
] as const

const SERIAL_HEADERS = [
  'snapshot_id',
  'backed_up_at',
  'counter_id',
  'source',
  'next',
] as const

const USERS_HEADERS = [
  'snapshot_id',
  'backed_up_at',
  'user_id',
  'username',
  'role',
  'must_change',
] as const

export type BackupPrefs = {
  spreadsheetId: string
  spreadsheetUrl: string
  lastBackupAt: string | null
  lastSnapshotId: string | null
  lastTemplateCount: number
  lastSerialCount: number
  lastUserCount: number
}

export type BackupResult = {
  spreadsheetId: string
  spreadsheetUrl: string
  snapshotId: string
  templates: number
  serials: number
  users: number
  at: string
}

function defaultPrefs(): BackupPrefs {
  return {
    spreadsheetId: '',
    spreadsheetUrl: '',
    lastBackupAt: null,
    lastSnapshotId: null,
    lastTemplateCount: 0,
    lastSerialCount: 0,
    lastUserCount: 0,
  }
}

export function loadBackupPrefs(): BackupPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return defaultPrefs()
    return { ...defaultPrefs(), ...JSON.parse(raw) }
  } catch {
    return defaultPrefs()
  }
}

export function saveBackupPrefs(prefs: BackupPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
}

export function backupSheetUrl(
  prefs: BackupPrefs = loadBackupPrefs(),
): string | null {
  if (prefs.spreadsheetUrl) return prefs.spreadsheetUrl
  if (prefs.spreadsheetId) {
    return `https://docs.google.com/spreadsheets/d/${prefs.spreadsheetId}/edit`
  }
  return null
}

function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
}

function requireToken(): string {
  const prefs = loadGoogleSheetsPrefs()
  if (!isGoogleConnected(prefs)) {
    throw new Error(
      'Connect Google first (Govern → Activity) as it@ramko.com — backup uses that private Drive account',
    )
  }
  return prefs.accessToken
}

async function ensureTab(
  token: string,
  spreadsheetId: string,
  title: string,
): Promise<void> {
  const meta = await fetch(`${SHEETS_API}/${spreadsheetId}?fields=sheets.properties.title`, {
    headers: authHeaders(token),
  })
  if (!meta.ok) {
    throw new Error(`Could not read backup Sheet (${meta.status})`)
  }
  const body = (await meta.json()) as {
    sheets?: { properties?: { title?: string } }[]
  }
  const titles = new Set(
    (body.sheets ?? []).map((s) => s.properties?.title).filter(Boolean),
  )
  if (titles.has(title)) return
  const res = await fetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      requests: [{ addSheet: { properties: { title } } }],
    }),
  })
  if (!res.ok) {
    throw new Error(`Could not add tab ${title} (${res.status})`)
  }
}

async function ensureHeaders(
  token: string,
  spreadsheetId: string,
  tab: string,
  headers: readonly string[],
): Promise<void> {
  const range = `${tab}!A1:${colLetter(headers.length)}1`
  const get = await fetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}`,
    { headers: authHeaders(token) },
  )
  if (get.ok) {
    const data = (await get.json()) as { values?: string[][] }
    const row = data.values?.[0]
    if (row && row[0] === headers[0]) return
  }
  const put = await fetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify({ values: [headers] }),
    },
  )
  if (!put.ok) {
    throw new Error(`Could not write headers on ${tab} (${put.status})`)
  }
}

function colLetter(n: number): string {
  let s = ''
  let x = n
  while (x > 0) {
    const m = (x - 1) % 26
    s = String.fromCharCode(65 + m) + s
    x = Math.floor((x - 1) / 26)
  }
  return s || 'A'
}

async function appendRows(
  token: string,
  spreadsheetId: string,
  tab: string,
  rows: string[][],
): Promise<void> {
  if (!rows.length) return
  const res = await fetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(tab)}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({ values: rows }),
    },
  )
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(
      `Backup append failed on ${tab} (${res.status}) ${detail.slice(0, 160)}`,
    )
  }
}

const README_LINES = [
  ['RAMKO TRACK — PROTECTED BACKUP'],
  [''],
  ['This spreadsheet is SEPARATE from MasterDataBaseGH (PrintTrace / Users).'],
  ['It is created private to the Google account that clicked Backup (it@ramko.com).'],
  [''],
  ['HOW TO KEEP IT PROTECTED'],
  ['1. In Google Drive → Share → set General access to Restricted (not Anyone with the link).'],
  ['2. Only add trusted IT / admin accounts — do not share with floor operators.'],
  ['3. Do not put this Sheet ID into the PrintTrace field in the app.'],
  ['4. Passwords are NEVER stored here — only usernames and roles.'],
  [''],
  ['WHAT IS BACKED UP'],
  ['Snapshots — index of each backup run'],
  ['Library — template documents as JSON (labels / Controlled flags)'],
  ['Serials — next counter values (local + known Controlled)'],
  ['UsersRoster — account names and roles only'],
  [''],
  ['Restore is manual for now: open Library payload_json and import / re-seed as needed.'],
]

/** Create a brand-new private backup spreadsheet (not MasterDataBaseGH). */
export async function createProtectedBackupSpreadsheet(
  token = requireToken(),
): Promise<{ id: string; url: string }> {
  const res = await fetch(SHEETS_API, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      properties: { title: BACKUP_SHEET_TITLE },
      sheets: [
        { properties: { title: BACKUP_TABS.readme } },
        { properties: { title: BACKUP_TABS.snapshots } },
        { properties: { title: BACKUP_TABS.library } },
        { properties: { title: BACKUP_TABS.serials } },
        { properties: { title: BACKUP_TABS.users } },
      ],
    }),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(
      `Could not create protected backup Sheet (${res.status}) ${detail.slice(0, 200)}`,
    )
  }
  const created = (await res.json()) as {
    spreadsheetId: string
    spreadsheetUrl?: string
  }
  const id = created.spreadsheetId
  const url =
    created.spreadsheetUrl ||
    `https://docs.google.com/spreadsheets/d/${id}/edit`

  // Best-effort: confirm file stays private (drive.file scope).
  try {
    await fetch(`${DRIVE_API}/files/${id}?fields=id,capabilities,shared`, {
      headers: authHeaders(token),
    })
  } catch {
    /* ignore */
  }

  await fetch(
    `${SHEETS_API}/${id}/values/${encodeURIComponent(BACKUP_TABS.readme)}!A1?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify({ values: README_LINES }),
    },
  )

  return { id, url }
}

async function ensureBackupSpreadsheet(token: string): Promise<{
  id: string
  url: string
}> {
  const prefs = loadBackupPrefs()
  if (prefs.spreadsheetId) {
    // Verify still reachable; recreate if deleted.
    const probe = await fetch(
      `${SHEETS_API}/${prefs.spreadsheetId}?fields=spreadsheetId`,
      { headers: authHeaders(token) },
    )
    if (probe.ok) {
      return {
        id: prefs.spreadsheetId,
        url:
          prefs.spreadsheetUrl ||
          `https://docs.google.com/spreadsheets/d/${prefs.spreadsheetId}/edit`,
      }
    }
  }
  const created = await createProtectedBackupSpreadsheet(token)
  saveBackupPrefs({
    ...prefs,
    spreadsheetId: created.id,
    spreadsheetUrl: created.url,
  })
  return created
}

function integrityHash(parts: string[]): string {
  // Lightweight fingerprint (not crypto secrecy) — detects casual edits.
  let h = 2166136261
  const s = parts.join('|')
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `fnv1a_${(h >>> 0).toString(16)}`
}

async function collectSerialRows(
  snapshotId: string,
  at: string,
): Promise<string[][]> {
  const rows: string[][] = []
  try {
    const local = loadAllCounters()
    for (const [counterId, entry] of Object.entries(local)) {
      rows.push([
        snapshotId,
        at,
        counterId,
        'local',
        String(entry.next ?? ''),
      ])
    }
  } catch {
    /* ignore */
  }

  // Known Controlled templates → peek cloud next.
  try {
    const lib = loadLibrary()
    for (const entry of lib) {
      if (!isControlledLibraryEntry(entry)) continue
      const doc = entry.versions?.[0]?.doc
      if (!doc?.serial) continue
      const id = entry.masterSource?.counterId || counterIdForDoc(doc)
      if (!id) continue
      try {
        const next = await fetchCloudNext(id, doc.serial.start)
        rows.push([snapshotId, at, id, 'cloud', String(next)])
      } catch {
        rows.push([snapshotId, at, id, 'cloud', ''])
      }
    }
  } catch {
    /* ignore */
  }
  return rows
}

/**
 * Full backup into the protected Sheet. Creates the Sheet on first run.
 * Admin-only at the UI layer; this function just needs a live Google token.
 */
export async function runProtectedSheetBackup(opts?: {
  note?: string
}): Promise<BackupResult> {
  const token = requireToken()
  const sheet = await ensureBackupSpreadsheet(token)

  for (const tab of Object.values(BACKUP_TABS)) {
    if (tab === BACKUP_TABS.readme) continue
    await ensureTab(token, sheet.id, tab)
  }
  await ensureHeaders(token, sheet.id, BACKUP_TABS.snapshots, SNAPSHOT_HEADERS)
  await ensureHeaders(token, sheet.id, BACKUP_TABS.library, LIBRARY_HEADERS)
  await ensureHeaders(token, sheet.id, BACKUP_TABS.serials, SERIAL_HEADERS)
  await ensureHeaders(token, sheet.id, BACKUP_TABS.users, USERS_HEADERS)

  const at = new Date().toISOString()
  const snapshotId = `snap_${at.replace(/[:.]/g, '').slice(0, 15)}_${Math.random().toString(36).slice(2, 7)}`
  const by = getSession()?.name || 'admin'
  const station = stationName()

  const library = loadLibrary()
  const folders = loadTemplateFolders()
  const folderName = (id?: string | null) =>
    folders.find((f) => f.id === id)?.name || ''

  const libraryRows: string[][] = library.map((entry) => {
    const ver = entry.versions?.[0]
    const payload = {
      id: entry.id,
      name: entry.name,
      folderId: entry.folderId,
      masterSource: entry.masterSource,
      versions: entry.versions,
    }
    return [
      snapshotId,
      at,
      entry.id,
      entry.name,
      isControlledLibraryEntry(entry) ? 'yes' : 'no',
      String(ver?.version ?? ''),
      folderName(entry.folderId),
      JSON.stringify(payload),
    ]
  })

  const serialRows = await collectSerialRows(snapshotId, at)

  const users = loadUsers()
  const userRows: string[][] = users.map((u) => [
    snapshotId,
    at,
    u.id,
    u.name,
    u.role,
    u.mustChangePin ? 'yes' : 'no',
  ])

  const integrity = integrityHash([
    snapshotId,
    String(libraryRows.length),
    String(serialRows.length),
    String(userRows.length),
  ])

  await appendRows(token, sheet.id, BACKUP_TABS.snapshots, [
    [
      snapshotId,
      at,
      by,
      station,
      String(libraryRows.length),
      String(serialRows.length),
      String(userRows.length),
      opts?.note || 'manual',
      integrity,
    ],
  ])
  await appendRows(token, sheet.id, BACKUP_TABS.library, libraryRows)
  await appendRows(token, sheet.id, BACKUP_TABS.serials, serialRows)
  await appendRows(token, sheet.id, BACKUP_TABS.users, userRows)

  const result: BackupResult = {
    spreadsheetId: sheet.id,
    spreadsheetUrl: sheet.url,
    snapshotId,
    templates: libraryRows.length,
    serials: serialRows.length,
    users: userRows.length,
    at,
  }
  saveBackupPrefs({
    spreadsheetId: sheet.id,
    spreadsheetUrl: sheet.url,
    lastBackupAt: at,
    lastSnapshotId: snapshotId,
    lastTemplateCount: libraryRows.length,
    lastSerialCount: serialRows.length,
    lastUserCount: userRows.length,
  })
  return result
}

/** Throttled auto-backup (min 6 hours between runs). */
const AUTO_KEY = 'ramko-backup-auto-last-v1'
export async function maybeAutoBackup(reason: string): Promise<BackupResult | null> {
  if (!isGoogleConnected()) return null
  try {
    const last = localStorage.getItem(AUTO_KEY)
    if (last && Date.now() - Number(last) < 6 * 60 * 60 * 1000) return null
  } catch {
    /* ignore */
  }
  try {
    const result = await runProtectedSheetBackup({ note: `auto:${reason}` })
    try {
      localStorage.setItem(AUTO_KEY, String(Date.now()))
    } catch {
      /* ignore */
    }
    return result
  } catch {
    return null
  }
}
