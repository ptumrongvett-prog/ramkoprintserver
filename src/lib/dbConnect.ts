/**
 * Live data connectors (mid-market):
 * - HTTP JSON / CSV (existing ERP path)
 * - HTTP “SQL” POST for PostgREST / custom APIs (body: { sql } or { query })
 * - In-memory table from CSV file (simple WHERE filter, not full SQL engine)
 *
 * Native ODBC/SQL Server drivers are Windows-only enterprise work — not bundled.
 */

import type { DataRow } from '../types/label'
import { parseCsv } from './csv'

export type DbSourceKind = 'http-json' | 'http-sql' | 'local-table'

export type LocalTable = {
  name: string
  headers: string[]
  rows: DataRow[]
}

const TABLE_KEY = 'ramko-local-db-table-v1'
const PREFS_KEY = 'ramko-db-prefs-v1'

export type DbPrefs = {
  kind: DbSourceKind
  url: string
  /** JSON path for array, or ignored for SQL POST */
  jsonPath: string
  sql: string
  /** Simple filter: field=value */
  filter: string
}

export function loadDbPrefs(): DbPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) return { ...defaultPrefs(), ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  return defaultPrefs()
}

function defaultPrefs(): DbPrefs {
  return {
    kind: 'http-json',
    url: '',
    jsonPath: '',
    sql: 'SELECT * FROM rows LIMIT 100',
    filter: '',
  }
}

export function saveDbPrefs(p: DbPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(p))
}

export function loadLocalTable(): LocalTable | null {
  try {
    const raw = localStorage.getItem(TABLE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as LocalTable
  } catch {
    return null
  }
}

export function saveLocalTable(t: LocalTable) {
  localStorage.setItem(TABLE_KEY, JSON.stringify(t))
}

export function importCsvAsTable(name: string, csvText: string): LocalTable {
  const { headers, rows } = parseCsv(csvText)
  const table: LocalTable = { name: name || 'rows', headers, rows }
  saveLocalTable(table)
  return table
}

function getByPath(root: unknown, path: string): unknown {
  if (!path.trim()) return root
  let cur: unknown = root
  for (const part of path.split('.').filter(Boolean)) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

function asRows(data: unknown): DataRow[] {
  if (!Array.isArray(data)) return []
  return data.map((item) => {
    if (item == null || typeof item !== 'object') {
      return { value: String(item) }
    }
    const row: DataRow = {}
    for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
      row[k] = v == null ? '' : String(v)
    }
    return row
  })
}

/** Apply field=value or field~contains filters (AND, comma-separated). */
export function filterRows(rows: DataRow[], filter: string): DataRow[] {
  const parts = filter
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!parts.length) return rows
  return rows.filter((row) =>
    parts.every((p) => {
      const m = p.match(/^([a-zA-Z0-9_]+)\s*(=|~)\s*(.*)$/)
      if (!m) return true
      const [, field, op, val] = m
      const cell = (row[field!] ?? '').toLowerCase()
      const want = val!.toLowerCase()
      return op === '~' ? cell.includes(want) : cell === want
    }),
  )
}

export async function fetchHttpJson(
  url: string,
  jsonPath: string,
): Promise<DataRow[]> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const ct = res.headers.get('content-type') ?? ''
  if (ct.includes('text/csv') || url.endsWith('.csv')) {
    return parseCsv(await res.text()).rows
  }
  const json = await res.json()
  const node = getByPath(json, jsonPath)
  const rows = asRows(node ?? json)
  if (!rows.length) throw new Error('No rows found — check JSON path')
  return rows
}

/**
 * POST SQL to a middleware that accepts JSON:
 * `{ "sql": "..." }` or `{ "query": "..." }` → expects `{ "rows": [...] }` or an array.
 */
export async function fetchHttpSql(url: string, sql: string): Promise<DataRow[]> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sql, query: sql }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json = await res.json()
  const rows = asRows(
    Array.isArray(json) ? json : json.rows ?? json.data ?? json.results,
  )
  if (!rows.length) throw new Error('SQL endpoint returned no rows')
  return rows
}

export function queryLocalTable(filter: string): DataRow[] {
  const t = loadLocalTable()
  if (!t) throw new Error('Load a CSV into Local table first')
  return filterRows(t.rows, filter)
}

export async function runDbQuery(prefs: DbPrefs): Promise<{
  rows: DataRow[]
  source: string
}> {
  saveDbPrefs(prefs)
  if (prefs.kind === 'local-table') {
    const rows = queryLocalTable(prefs.filter)
    return { rows, source: 'local-table' }
  }
  if (prefs.kind === 'http-sql') {
    const rows = filterRows(
      await fetchHttpSql(prefs.url.trim(), prefs.sql.trim()),
      prefs.filter,
    )
    return { rows, source: 'http-sql' }
  }
  const rows = filterRows(
    await fetchHttpJson(prefs.url.trim(), prefs.jsonPath.trim()),
    prefs.filter,
  )
  return { rows, source: 'http-json' }
}
