/**
 * Best-effort Google Sheets sync from the Mac relay (it@ramko.com via gcloud).
 *
 * Appends research events to MasterDataBaseGH → PrintTrace (event_id dedupe)
 * and upserts Users rows for action=user_created.
 *
 * Serial allocation is never touched. No passwords are written.
 *
 * Enable in relay.config.json:
 *   "sheetsSync": {
 *     "enabled": true,
 *     "spreadsheetId": "1b1E0VExZasuc3SjXXxIo959sBi9zct2yvxQVqzkNC7M",
 *     "traceTab": "PrintTrace",
 *     "usersTab": "Users"
 *   }
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets'

const TRACE_HEADERS = [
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
]

const DEFAULT_ID = '1b1E0VExZasuc3SjXXxIo959sBi9zct2yvxQVqzkNC7M'

export function createSheetsSync(config = {}) {
  const cfg = {
    enabled: Boolean(config.enabled),
    spreadsheetId: String(config.spreadsheetId || DEFAULT_ID).trim(),
    traceTab: String(config.traceTab || 'PrintTrace').trim() || 'PrintTrace',
    usersTab: String(config.usersTab || 'Users').trim() || 'Users',
  }

  let busy = false
  const pending = []

  async function accessToken() {
    const { stdout } = await execFileAsync(
      'gcloud',
      ['auth', 'print-access-token'],
      { timeout: 20_000 },
    )
    const token = String(stdout || '').trim()
    if (!token) throw new Error('gcloud returned empty access token')
    return token
  }

  async function sheetsFetch(token, path, init = {}) {
    const res = await fetch(`${SHEETS_API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    })
    if (!res.ok) {
      let msg = `Sheets HTTP ${res.status}`
      try {
        const body = await res.json()
        if (body?.error?.message) msg = body.error.message
      } catch {
        /* ignore */
      }
      throw new Error(msg)
    }
    if (res.status === 204) return null
    return res.json()
  }

  function entryToRow(e) {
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
      e.detail || '',
      m.jobId || '',
      m.batchId || '',
      'relay',
    ]
  }

  async function readIds(token, tab) {
    const ids = new Set()
    let start = 2
    for (;;) {
      const range = encodeURIComponent(`${tab}!A${start}:A${start + 1999}`)
      const data = await sheetsFetch(
        token,
        `/${cfg.spreadsheetId}/values/${range}`,
      )
      const rows = data?.values || []
      if (!rows.length) break
      for (const row of rows) {
        const id = String(row[0] || '').trim()
        if (id) ids.add(id)
      }
      if (rows.length < 2000) break
      start += 2000
    }
    return ids
  }

  async function upsertUsers(token, entries) {
    const users = []
    for (const e of entries) {
      if (e.action !== 'user_created') continue
      const username = String(e.meta?.createdUsername || '').trim()
      if (!username) continue
      users.push({
        username,
        role: String(e.meta?.createdRole || 'operator'),
        created_at: e.at,
        created_by: String(e.meta?.createdBy || e.user || 'system'),
        active: 'TRUE',
        source: 'relay',
      })
    }
    if (!users.length) return 0

    const data = await sheetsFetch(
      token,
      `/${cfg.spreadsheetId}/values/${encodeURIComponent(`${cfg.usersTab}!A2:A1000`)}`,
    )
    const existing = new Map()
    ;(data?.values || []).forEach((row, i) => {
      const name = String(row[0] || '')
        .trim()
        .toLowerCase()
      if (name) existing.set(name, i + 2)
    })

    let n = 0
    for (const u of users) {
      const key = u.username.toLowerCase()
      const values = [
        u.username,
        u.role,
        u.created_at,
        u.created_by,
        u.active,
        u.source,
      ]
      const rowNum = existing.get(key)
      if (rowNum) {
        await sheetsFetch(
          token,
          `/${cfg.spreadsheetId}/values/${encodeURIComponent(`${cfg.usersTab}!A${rowNum}:F${rowNum}`)}?valueInputOption=RAW`,
          { method: 'PUT', body: JSON.stringify({ values: [values] }) },
        )
      } else {
        await sheetsFetch(
          token,
          `/${cfg.spreadsheetId}/values/${encodeURIComponent(`${cfg.usersTab}!A:F`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
          { method: 'POST', body: JSON.stringify({ values: [values] }) },
        )
        existing.set(key, -1)
      }
      n++
    }
    return n
  }

  async function flush() {
    if (!cfg.enabled || busy) return
    if (!pending.length) return
    busy = true
    const batch = pending.splice(0, pending.length)
    try {
      const token = await accessToken()
      const ids = await readIds(token, cfg.traceTab)
      const fresh = batch.filter((e) => e?.id && !ids.has(e.id))
      if (fresh.length) {
        const col = String.fromCharCode(64 + TRACE_HEADERS.length)
        await sheetsFetch(
          token,
          `/${cfg.spreadsheetId}/values/${encodeURIComponent(`${cfg.traceTab}!A:${col}`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
          {
            method: 'POST',
            body: JSON.stringify({ values: fresh.map(entryToRow) }),
          },
        )
      }
      await upsertUsers(token, batch)
    } catch (err) {
      // Re-queue for a later audit event / process restart
      pending.unshift(...batch)
      console.warn(`  ! sheets sync: ${err.message || err}`)
    } finally {
      busy = false
    }
  }

  return {
    enabled: cfg.enabled,
    spreadsheetId: cfg.spreadsheetId,
    /** Queue entries from POST /audit (fire-and-forget). */
    enqueue(entries) {
      if (!cfg.enabled) return
      const list = Array.isArray(entries) ? entries : [entries]
      for (const e of list) {
        if (e?.id) pending.push(e)
      }
      void flush()
    },
  }
}
