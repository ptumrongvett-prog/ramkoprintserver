/**
 * Operator parts catalog for click-to-fill labels.
 * Primary source: MasterDataBaseGH Sheet1 (Part# / DESC#) via Google OAuth.
 * Fallback: relay Parts Master, then local cache / pasted table.
 */

import {
  connectGoogleSheets,
  DEFAULT_AUDIT_SPREADSHEET_ID,
  isGoogleConnected,
  isGoogleSheetsConfigured,
  loadGoogleSheetsPrefs,
} from './googleSheetsAudit'
import {
  fetchMasterParts,
  importMasterParts,
  lookupPartByNumber,
  type MasterPart,
} from './partsMaster'
import { isMasterBound, loadRelayConfig } from './relay'

const CACHE_KEY = 'ramko-parts-catalog-v1'
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets'

/** Tabs that are audit/roster — never treat as the parts list. */
const SKIP_TABS = new Set([
  'printtrace',
  'users',
  'printaudit',
  'audit',
  'readme_trace',
  'readme',
])

export type PartsCatalogSource = 'google-sheet' | 'parts-master' | 'cache' | 'paste'

export type PartsCatalogResult = {
  parts: MasterPart[]
  source: PartsCatalogSource
  tab?: string
  updatedAt: string
}

type CacheBlob = {
  parts: MasterPart[]
  source: PartsCatalogSource
  tab?: string
  updatedAt: string
}

function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
}

function normHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[\s_]+/g, '')
}

function colIndex(headers: string[], aliases: string[]): number {
  const want = aliases.map(normHeader)
  return headers.findIndex((h) => want.includes(normHeader(h)))
}

/** Parse a sheet/CSV-like table into MasterPart rows (Part# + DESC#). */
export function parsePartsTable(rows: string[][]): MasterPart[] {
  if (!rows.length) return []
  const headers = rows[0].map((c) => String(c ?? ''))
  const looksLikeHeader =
    colIndex(headers, ['part#', 'part', 'partnumber', 'part no', 'partno', 'sku']) >=
      0 ||
    colIndex(headers, ['desc#', 'desc', 'description', 'product_name', 'name']) >=
      0

  const body = looksLikeHeader ? rows.slice(1) : rows
  const head = looksLikeHeader ? headers : ['Part#', 'DESC#', 'CUSTOMER']
  const partCol = Math.max(
    0,
    colIndex(head, ['part#', 'part', 'partnumber', 'part no', 'partno', 'sku']),
  )
  const descCol = (() => {
    const i = colIndex(head, [
      'desc#',
      'desc',
      'description',
      'product_name',
      'product',
      'name',
    ])
    return i >= 0 ? i : partCol === 0 ? 1 : 0
  })()
  const custCol = colIndex(head, ['customer', 'customer#', 'cust'])

  const out: MasterPart[] = []
  const seen = new Set<string>()
  for (let i = 0; i < body.length; i++) {
    const row = body[i] ?? []
    const part = String(row[partCol] ?? '').trim()
    if (!part) continue
    const key = part.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      id: `sheet-${key}-${i}`,
      part,
      description: String(row[descCol] ?? '').trim(),
      customer: custCol >= 0 ? String(row[custCol] ?? '').trim() : '',
    })
  }
  return out
}

export function loadCachedPartsCatalog(): PartsCatalogResult | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CacheBlob
    if (!Array.isArray(parsed.parts)) return null
    return {
      parts: parsed.parts,
      source: parsed.source || 'cache',
      tab: parsed.tab,
      updatedAt: parsed.updatedAt || '',
    }
  } catch {
    return null
  }
}

/** Sync DESC when Part# changes — uses the last loaded sheet/master cache. */
export function lookupCachedPart(partNumber: string): MasterPart | null {
  const cached = loadCachedPartsCatalog()
  if (!cached?.parts.length) return null
  return lookupPartByNumber(cached.parts, partNumber)
}

export function savePartsCatalogCache(result: PartsCatalogResult) {
  const blob: CacheBlob = {
    parts: result.parts,
    source: result.source,
    tab: result.tab,
    updatedAt: result.updatedAt || new Date().toISOString(),
  }
  localStorage.setItem(CACHE_KEY, JSON.stringify(blob))
}

/** Push a catalog onto the shared master relay so every LAN station sees it. */
async function mirrorPartsToRelay(parts: MasterPart[]): Promise<void> {
  if (!parts.length || !isMasterBound()) return
  try {
    await importMasterParts({
      rows: parts.map((p) => ({
        part: p.part,
        description: p.description,
        customer: p.customer,
      })),
      replace: true,
    })
  } catch {
    /* offline / token — station still has its local cache */
  }
}

export function cachePastedParts(text: string): PartsCatalogResult {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim())
  const delim = lines.some((l) => l.includes('\t'))
    ? '\t'
    : lines.some((l) => l.includes(';'))
      ? ';'
      : ','
  const rows = lines.map((l) => l.split(delim).map((c) => c.trim()))
  const parts = parsePartsTable(rows)
  const result: PartsCatalogResult = {
    parts,
    source: 'paste',
    updatedAt: new Date().toISOString(),
  }
  savePartsCatalogCache(result)
  void mirrorPartsToRelay(parts)
  return result
}

async function listSheetTabs(
  token: string,
  spreadsheetId: string,
): Promise<{ title: string; sheetId: number }[]> {
  const res = await fetch(
    `${SHEETS_API}/${spreadsheetId}?fields=sheets.properties`,
    { headers: authHeaders(token) },
  )
  if (!res.ok) {
    throw new Error(`Could not open spreadsheet (HTTP ${res.status})`)
  }
  const meta = (await res.json()) as {
    sheets?: { properties?: { title?: string; sheetId?: number } }[]
  }
  return (meta.sheets || []).map((s) => ({
    title: s.properties?.title || '',
    sheetId: s.properties?.sheetId ?? 0,
  }))
}

async function readSheetValues(
  token: string,
  spreadsheetId: string,
  tab: string,
): Promise<string[][]> {
  const range = `${tab}!A1:Z`
  const res = await fetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}`,
    { headers: authHeaders(token) },
  )
  if (!res.ok) {
    throw new Error(`Could not read “${tab}” (HTTP ${res.status})`)
  }
  const data = (await res.json()) as { values?: string[][] }
  return data.values ?? []
}

function pickPartsTab(
  tabs: { title: string; sheetId: number }[],
): string | null {
  const usable = tabs.filter((t) => !SKIP_TABS.has(t.title.trim().toLowerCase()))
  if (!usable.length) return null
  const preferred = usable.find((t) => {
    const n = t.title.trim().toLowerCase()
    return (
      n === 'sheet1' ||
      n === 'fastport' ||
      n.includes('part') ||
      n.includes('master')
    )
  })
  return (preferred ?? usable[0]).title
}

/**
 * Load Part# / DESC# from the shared Google spreadsheet (Sheet1 / Fastport).
 * Prompts Connect Google when needed.
 */
export async function fetchPartsFromGoogleSheet(opts?: {
  interactive?: boolean
}): Promise<PartsCatalogResult> {
  if (!isGoogleSheetsConfigured()) {
    throw new Error(
      'Google Client ID missing — set VITE_GOOGLE_CLIENT_ID to load the parts sheet.',
    )
  }
  let prefs = loadGoogleSheetsPrefs()
  if (!isGoogleConnected(prefs)) {
    if (opts?.interactive === false) {
      throw new Error('Google not connected')
    }
    prefs = await connectGoogleSheets()
  }

  const spreadsheetId =
    prefs.spreadsheetId?.trim() || DEFAULT_AUDIT_SPREADSHEET_ID
  const tabs = await listSheetTabs(prefs.accessToken, spreadsheetId)
  const tab = pickPartsTab(tabs)
  if (!tab) {
    throw new Error('No parts tab found in the spreadsheet')
  }

  let values = await readSheetValues(prefs.accessToken, spreadsheetId, tab)
  let parts = parsePartsTable(values)

  // If the preferred tab has no parts, try other non-audit tabs.
  if (!parts.length) {
    for (const t of tabs) {
      if (SKIP_TABS.has(t.title.trim().toLowerCase())) continue
      if (t.title === tab) continue
      values = await readSheetValues(prefs.accessToken, spreadsheetId, t.title)
      parts = parsePartsTable(values)
      if (parts.length) {
        const result: PartsCatalogResult = {
          parts,
          source: 'google-sheet',
          tab: t.title,
          updatedAt: new Date().toISOString(),
        }
        savePartsCatalogCache(result)
        void mirrorPartsToRelay(parts)
        return result
      }
    }
  }

  const result: PartsCatalogResult = {
    parts,
    source: 'google-sheet',
    tab,
    updatedAt: new Date().toISOString(),
  }
  savePartsCatalogCache(result)
  // Share with every station — Google tokens live per-browser.
  void mirrorPartsToRelay(parts)
  return result
}

export async function fetchPartsFromMasterRelay(): Promise<PartsCatalogResult> {
  const cfg = loadRelayConfig()
  if (!isMasterBound(cfg)) {
    throw new Error('Master relay not linked')
  }
  const res = await fetchMasterParts(cfg)
  if (!res.parts.length) {
    throw new Error('Parts Master on relay is empty')
  }
  const result: PartsCatalogResult = {
    parts: res.parts,
    source: 'parts-master',
    updatedAt: res.updatedAt || new Date().toISOString(),
  }
  savePartsCatalogCache(result)
  return result
}

/**
 * Best available catalog for the shop floor:
 * shared Parts Master (relay) → Google Sheet → this browser’s cache.
 *
 * Google OAuth / localStorage are per machine — without the relay mirror,
 * one PC can show parts while another (e.g. the server) stays empty.
 */
export async function loadPartsCatalog(opts?: {
  interactive?: boolean
}): Promise<PartsCatalogResult> {
  const cached = loadCachedPartsCatalog()

  try {
    return await fetchPartsFromMasterRelay()
  } catch {
    /* fall through */
  }

  if (isGoogleSheetsConfigured()) {
    try {
      return await fetchPartsFromGoogleSheet({
        interactive: opts?.interactive !== false,
      })
    } catch (err) {
      if (opts?.interactive !== false && !isGoogleConnected()) {
        throw err
      }
      /* fall through */
    }
  }

  if (cached?.parts.length) {
    return { ...cached, source: 'cache' }
  }

  throw new Error(
    'No parts list yet — on any station: Connect Google / Load sheet (it syncs to the master for every PC), or paste a table.',
  )
}
