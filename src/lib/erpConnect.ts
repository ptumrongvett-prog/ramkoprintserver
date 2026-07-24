import type { DataRow } from '../types/label'
import { parseCsv } from './csv'

export type ErpFetchResult = {
  rows: DataRow[]
  source: string
  fetchedAt: string
}

/**
 * Generic ERP/WMS bridge: GET a URL that returns JSON array or CSV.
 * Map object keys → DataRow string fields. Deep SAP/Oracle ODBC is later.
 */
export async function fetchErpRows(
  url: string,
  opts?: { jsonPath?: string; timeoutMs?: number },
): Promise<ErpFetchResult> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), opts?.timeoutMs ?? 15000)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json, text/csv, text/plain' },
    })
    if (!res.ok) throw new Error(`ERP HTTP ${res.status}`)
    const ct = res.headers.get('content-type') ?? ''
    const text = await res.text()
    let rows: DataRow[] = []

    if (ct.includes('csv') || url.toLowerCase().includes('.csv') || text.includes(',')) {
      const parsed = parseCsv(text)
      rows = parsed.rows
    } else {
      const json = JSON.parse(text) as unknown
      let arr: unknown = json
      if (opts?.jsonPath) {
        arr = dig(json, opts.jsonPath)
      } else if (!Array.isArray(json) && json && typeof json === 'object') {
        const obj = json as Record<string, unknown>
        arr =
          obj.rows ??
          obj.data ??
          obj.items ??
          obj.records ??
          obj
      }
      if (!Array.isArray(arr)) {
        throw new Error('ERP JSON is not an array — set JSON path (e.g. data.items)')
      }
      rows = arr.map((item) => flattenRow(item))
    }

    return {
      rows,
      source: url,
      fetchedAt: new Date().toISOString(),
    }
  } finally {
    clearTimeout(t)
  }
}

function dig(root: unknown, path: string): unknown {
  let cur: unknown = root
  for (const part of path.split('.').filter(Boolean)) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

function flattenRow(item: unknown): DataRow {
  const row: DataRow = {}
  if (item == null || typeof item !== 'object') {
    row.value = String(item ?? '')
    return row
  }
  for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
    if (v == null) row[k] = ''
    else if (typeof v === 'object') row[k] = JSON.stringify(v)
    else row[k] = String(v)
  }
  return row
}

const ERP_URL_KEY = 'ramko-track-erp-url'
const ERP_PATH_KEY = 'ramko-track-erp-json-path'

export function loadErpPrefs(): { url: string; jsonPath: string } {
  return {
    url: localStorage.getItem(ERP_URL_KEY) ?? '',
    jsonPath: localStorage.getItem(ERP_PATH_KEY) ?? '',
  }
}

export function saveErpPrefs(url: string, jsonPath: string) {
  localStorage.setItem(ERP_URL_KEY, url)
  localStorage.setItem(ERP_PATH_KEY, jsonPath)
}
