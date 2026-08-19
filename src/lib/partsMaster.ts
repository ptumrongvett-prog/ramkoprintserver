/**
 * Master parts database client — always reads/writes the relay live file.
 * Never embeds the catalog in the static frontend bundle.
 */

import type { LabelDocument, LabelElement, TextElement } from '../types/label'
import { newId } from './id'
import {
  isMasterBound,
  loadRelayConfig,
  LOCAL_RELAY_DIRECT_URL,
  localRelayUrl,
  resolveRelayUrlForPage,
  saveRelayConfig,
  type RelayConfig,
} from './relay'

export type MasterPart = {
  id: string
  part: string
  description: string
  customer: string
  updatedAt?: string
}

export type PartsListResult = {
  parts: MasterPart[]
  count: number
  updatedAt: string
}

/** Bases to try for parts - page proxy first so a stale master URL cannot block the picker. */
function partsRelayBases(cfg: RelayConfig): string[] {
  const local = localRelayUrl()
  const resolved = resolveRelayUrlForPage(cfg.url || local)
  const bases = [local, resolved]
  if (local !== LOCAL_RELAY_DIRECT_URL) bases.push(LOCAL_RELAY_DIRECT_URL)
  const out: string[] = []
  for (const b of bases) {
    const n = b.replace(/\/+$/, '')
    if (n && !out.includes(n)) out.push(n)
  }
  return out
}

async function partsFetchOnce<T>(
  base: string,
  path: string,
  init: RequestInit & { timeoutMs?: number },
  token: string,
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(),
    init.timeoutMs ?? 12000,
  )
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Cache-Control': 'no-store',
  }
  if (init.body) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  let res: Response
  try {
    res = await fetch(`${base}${path}`, {
      ...init,
      cache: 'no-store',
      headers: {
        ...headers,
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: controller.signal,
    })
  } catch (err) {
    const why =
      err instanceof Error && err.name === 'AbortError'
        ? 'timed out'
        : 'is unreachable'
    throw new Error(
      `Master server ${why} (${base}) — parts database unavailable. Is the relay running?`,
    )
  } finally {
    clearTimeout(timer)
  }

  if (path === '/parts/export' && res.ok) {
    const csv = await res.text()
    return { csv, count: csv.split(/\r?\n/).filter((l) => l.trim()).length - 1 } as T
  }

  const json = (await res.json().catch(() => null)) as
    | ({ error?: string } & T)
    | null
  if (!res.ok) {
    const detail = json?.error ?? `HTTP ${res.status}`
    throw new Error(
      res.status === 401
        ? `Master server rejected the token (${detail})`
        : detail,
    )
  }
  if (!json) throw new Error('Master server sent an unreadable response')
  return json
}

async function partsFetch<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
  cfg: RelayConfig = loadRelayConfig(),
): Promise<T> {
  // Ensure a master URL exists so other features stay linked; parts still
  // prefers the Vite same-origin proxy even if a stale tunnel URL is saved.
  let effective = cfg
  if (!isMasterBound(effective)) {
    const local = localRelayUrl()
    effective = {
      ...effective,
      url: local,
      printViaRelay: true,
      centralSerials: true,
    }
    try {
      saveRelayConfig(effective)
    } catch {
      /* memory only */
    }
  }

  const bases = partsRelayBases(effective)
  let lastErr: Error | null = null
  for (const base of bases) {
    try {
      const json = await partsFetchOnce<T>(base, path, init, effective.token)
      // Persist the working base when it differs from a dead saved master URL.
      if (base !== resolveRelayUrlForPage(effective.url)) {
        try {
          saveRelayConfig({
            ...effective,
            url: base,
            printViaRelay: true,
          })
        } catch {
          /* ignore */
        }
      }
      return json
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err))
    }
  }
  throw lastErr ?? new Error('Parts database unavailable')
}

export async function fetchMasterParts(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<PartsListResult> {
  const res = await partsFetch<PartsListResult>('/parts', { timeoutMs: 15000 }, cfg)
  return {
    parts: Array.isArray(res.parts) ? res.parts : [],
    count: res.count ?? res.parts?.length ?? 0,
    updatedAt: res.updatedAt ?? '',
  }
}

export async function createMasterPart(
  row: Pick<MasterPart, 'part' | 'description' | 'customer'>,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<MasterPart> {
  const res = await partsFetch<{ part: MasterPart }>(
    '/parts',
    { method: 'POST', body: JSON.stringify(row) },
    cfg,
  )
  return res.part
}

export async function updateMasterPart(
  id: string,
  patch: Partial<Pick<MasterPart, 'part' | 'description' | 'customer'>>,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<MasterPart> {
  const res = await partsFetch<{ part: MasterPart }>(
    `/parts/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
    cfg,
  )
  return res.part
}

export async function deleteMasterPart(
  id: string,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<boolean> {
  const res = await partsFetch<{ deleted: boolean }>(
    `/parts/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    cfg,
  )
  return Boolean(res.deleted)
}

export async function replaceMasterParts(
  parts: Array<Pick<MasterPart, 'part' | 'description' | 'customer'> & { id?: string }>,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<number> {
  const res = await partsFetch<{ count: number }>(
    '/parts',
    { method: 'PUT', body: JSON.stringify({ parts }), timeoutMs: 30000 },
    cfg,
  )
  return res.count ?? 0
}

export async function importMasterParts(
  opts: {
    csv?: string
    text?: string
    rows?: Array<Partial<MasterPart>>
    replace?: boolean
  },
  cfg: RelayConfig = loadRelayConfig(),
): Promise<{ added: number; skipped: number; count: number }> {
  const res = await partsFetch<{ added: number; skipped: number; count: number }>(
    '/parts/import',
    {
      method: 'POST',
      body: JSON.stringify(opts),
      timeoutMs: 30000,
    },
    cfg,
  )
  return {
    added: res.added ?? 0,
    skipped: res.skipped ?? 0,
    count: res.count ?? 0,
  }
}

export async function exportMasterPartsCsv(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<string> {
  const res = await partsFetch<{ csv: string }>('/parts/export', {
    timeoutMs: 20000,
  }, cfg)
  return res.csv
}

/** Case-insensitive part # lookup for print/sample field merge. */
export function lookupPartByNumber(
  parts: MasterPart[],
  partNumber: string,
): MasterPart | null {
  const needle = partNumber.trim().toLowerCase()
  if (!needle) return null
  const exact =
    parts.find((p) => p.part.trim().toLowerCase() === needle) ?? null
  if (exact) return exact
  const bare = normalizePartForBarcode(partNumber).toLowerCase()
  if (!bare) return null
  // Always compare on barcode form so "83470…" matches a master row that
  // still has a " SV" (or other) status tail after a space.
  return (
    parts.find((p) => normalizePartForBarcode(p.part).toLowerCase() === bare) ??
    null
  )
}

/** Pull the Part # currently on the label (sampleData → named fields → barcode). */
export function extractPartNumberFromDoc(doc: LabelDocument): string {
  const fromSample = [
    doc.sampleData.sku,
    doc.sampleData.part,
    doc.sampleData.pt_number,
    doc.sampleData.part_number,
    doc.sampleData['Part#'],
  ]
  for (const raw of fromSample) {
    const n = normalizePartForBarcode(String(raw || ''))
    if (n && looksLikePartNumber(n)) return n
  }
  for (const el of doc.elements) {
    if (el.type === 'text') {
      const ref = normRef(el.refName)
      if (!isPartRef(ref) && !looksLikePartNumber(el.value)) continue
      const n = normalizePartForBarcode(el.value)
      if (n && looksLikePartNumber(n)) return n
    }
  }
  for (const el of doc.elements) {
    if (el.type !== 'barcode' || isQtyLikeValue(el.value)) continue
    if (/\{\{/.test(el.value) || /\[/.test(el.value)) continue
    const n = normalizePartForBarcode(el.value)
    if (n && looksLikePartNumber(n)) return n
  }
  return ''
}

/** Columns the operator can push from the parts list onto the canvas. */
export type PartApplyColumn = 'part' | 'description' | 'customer'

export type PartApplyOptions = {
  columns?: PartApplyColumn[]
}

export const DEFAULT_PART_APPLY_COLUMNS: PartApplyColumn[] = [
  'part',
  'description',
  'customer',
]

function normRef(name: string | undefined): string {
  return (name || '').trim().toUpperCase().replace(/\s+/g, '_')
}

function withPPrefix(part: string): string {
  const t = part.trim()
  if (!t) return t
  return /^\(P\)/i.test(t) ? t : `(P)${t}`
}

function stripPPrefix(part: string): string {
  return part.trim().replace(/^\(P\)\s*/i, '').trim()
}

/**
 * Barcode / scan Part# — drop status tails after a space.
 * Master list often has "1035290-00-G SV"; Code 128 with a space scans wrong
 * or truncates. Label + barcode must match what the scanner returns.
 */
export function normalizePartForBarcode(part: string): string {
  return stripPPrefix(part).replace(/\s+.*$/, '').trim()
}

function samePartNumber(a: string, b: string): boolean {
  const left = normalizePartForBarcode(a).toLowerCase()
  const right = normalizePartForBarcode(b).toLowerCase()
  return Boolean(left && right && left === right)
}

function isQtyLikeValue(value: string): boolean {
  return /^QTY\b/i.test(value.trim())
}

/** Shop Part# shapes like 1035201-00-G — not sentences / DESC lines. */
export function looksLikePartNumber(value: string): boolean {
  // Allow "1035290-00-G SV" (status suffix) — compare on the barcode form.
  const t = normalizePartForBarcode(value)
  if (!t || t.length < 5 || t.length > 40) return false
  if (/\s/.test(t)) return false
  if (isQtyLikeValue(t)) return false
  if (/^DESC\s*:?\s*$/i.test(t)) return false
  // Words like Description / Customer are letters-only — real Part #s have digits.
  if (!/\d/.test(t)) return false
  if (/^(description|customer|product|product_name)$/i.test(t)) return false
  return (
    /^[A-Z0-9]+(?:-[A-Z0-9]+)+$/i.test(t) || /^[A-Z0-9]{6,}$/i.test(t)
  )
}

function isPartRef(ref: string): boolean {
  return (
    ref === 'PT_NUMBER' ||
    ref === 'PART' ||
    ref === 'PART_NUMBER' ||
    ref === 'SKU'
  )
}

function isDescRef(ref: string): boolean {
  return (
    ref === 'PRODUCT_NAME' ||
    ref === 'DESCRIPTION' ||
    ref === 'PNAME' ||
    ref === 'DESC_NUMBER' ||
    ref === 'DESC'
  )
}

function isCustomerRef(ref: string): boolean {
  return ref === 'CUSTOMER' || ref === 'CUST' || ref === 'CUSTOMER_NAME'
}

/** Prefer bare Part# on the label; keep (P) only when the field already used it. */
function partDisplayValue(nextPart: string, previousValue: string): string {
  const bare = normalizePartForBarcode(nextPart)
  if (!bare) return previousValue
  return /^\(P\)/i.test(previousValue.trim()) ? withPPrefix(bare) : bare
}

function previousPartNumbers(doc: LabelDocument): string[] {
  const out: string[] = []
  const push = (raw: string | undefined) => {
    const n = normalizePartForBarcode(raw || '')
    if (n && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n)
  }
  push(doc.sampleData.sku)
  push(doc.sampleData.part)
  push(doc.sampleData.pt_number)
  push(doc.sampleData['Part#'])
  for (const el of doc.elements) {
    if (el.type === 'barcode' && !isQtyLikeValue(el.value)) {
      if (!/\{\{/.test(el.value) && !/\[/.test(el.value)) push(el.value)
    }
    if (el.type === 'text') {
      const ref = normRef(el.refName)
      if (isPartRef(ref) || looksLikePartNumber(el.value)) push(el.value)
    }
  }
  return out
}

/** Map a master part into common sample/print field names. */
export function partToSampleFields(
  part: MasterPart,
  columns: PartApplyColumn[] = DEFAULT_PART_APPLY_COLUMNS,
): Record<string, string> {
  const want = new Set(columns)
  const out: Record<string, string> = {}
  if (want.has('part')) {
    // Scan-safe Part# (no " SV" / spaces) so barcode {{sku}} matches the gun.
    const scanPart = normalizePartForBarcode(part.part) || part.part.trim()
    out.sku = scanPart
    out.part = scanPart
    out.pt_number = scanPart
    out.part_number = scanPart
    out['Part#'] = scanPart
  }
  if (want.has('description')) {
    out.product_name = part.description
    out.description = part.description
    out.desc = part.description
    out['DESC#'] = part.description
  }
  if (want.has('customer')) {
    out.customer = part.customer
    out.CUSTOMER = part.customer
  }
  return out
}

type TextStyleSeed = Pick<
  TextElement,
  'fontSize' | 'fontFamily' | 'bold' | 'italic' | 'underline' | 'color' | 'align'
>

/** Change only the string — never touch font / size / box geometry. */
function withTextValue(el: TextElement, value: string): TextElement {
  return {
    ...el,
    value,
    fontSize: el.fontSize,
    fontFamily: el.fontFamily,
    bold: el.bold,
    italic: el.italic,
    underline: el.underline,
    color: el.color,
    align: el.align,
    wrap: el.wrap,
    autoFit: el.autoFit,
    minFontSize: el.minFontSize,
    w: el.w,
    h: el.h,
    x: el.x,
    y: el.y,
    rotation: el.rotation,
  }
}

function normDescText(s: string): string {
  return s.replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Keep a line break before "- …" when the field already wrapped that way. */
function formatDescPreservingBreak(previous: string, next: string): string {
  // Keep shop captions like "PNAME : …" / "DESC : …" on the same text object.
  const label = previous.match(
    /^(PNAME\s*:\s*|DESC(?:RIPTION)?\s*:\s*|DESC#\s*:\s*)/i,
  )
  const body = label ? next : next
  const withLabel = label ? `${label[1]}${body}` : body
  if (!previous.includes('\n')) return withLabel
  const m = withLabel.match(/^(.*?)\s+(- .+)$/)
  if (m) return `${m[1]}\n${m[2]}`
  return withLabel
}

function makeText(
  _doc: LabelDocument | null,
  opts: {
    value: string
    refName: string
    x: number
    y: number
    w: number
    h?: number
    fontSize?: number
    styleFrom?: TextStyleSeed | null
    wrap?: boolean
  },
): TextElement {
  const style = opts.styleFrom
  return {
    id: newId('text'),
    type: 'text',
    x: opts.x,
    y: opts.y,
    w: opts.w,
    h: opts.h ?? style?.fontSize ?? 3.2,
    value: opts.value,
    fontSize: style?.fontSize ?? opts.fontSize ?? 2.55,
    fontFamily:
      style?.fontFamily || 'Arial, Helvetica, sans-serif',
    color: style?.color ?? '#0B1F1A',
    bold: style?.bold ?? true,
    italic: style?.italic,
    underline: style?.underline,
    align: style?.align,
    refName: opts.refName,
    wrap: opts.wrap ?? true,
  }
}

/**
 * Place the Part # / DESC / Customer field trio at a click point.
 * Right-click → Add part set. User may delete Customer (or any row) later.
 */
export function createPartFieldSet(
  size: { w: number; h: number },
  at: { x: number; y: number },
  part?: MasterPart | null,
): TextElement[] {
  // Keep boxes modest so fields can be dragged freely; DESC is wider for wrap.
  const partW = Math.min(28, Math.max(14, size.w - at.x - 1))
  const descW = Math.min(36, Math.max(18, size.w - at.x - 1))
  const x = Math.max(0.5, Math.min(at.x, size.w - Math.min(partW, 8) - 0.5))
  const line = 3.1
  const gap = 0.55
  const stack = line * 3 + gap * 2
  const y = Math.max(0.5, Math.min(at.y, Math.max(0.5, size.h - stack - 0.5)))
  const bare = part?.part?.trim()
    ? normalizePartForBarcode(part.part)
    : ''
  const partVal = bare || 'Part #'
  const descVal = part?.description?.trim() || 'Description'
  const custVal = part?.customer?.trim() || 'Customer'
  const style: TextStyleSeed = {
    fontSize: 2.4,
    fontFamily: 'Arial, Helvetica, sans-serif',
    bold: true,
    color: '#0B1F1A',
  }
  return [
    makeText(null, {
      value: partVal,
      refName: 'pt_number',
      x,
      y,
      w: partW,
      h: line,
      styleFrom: style,
    }),
    makeText(null, {
      value: descVal,
      refName: 'product_name',
      x,
      y: y + line + gap,
      w: descW,
      h: line,
      styleFrom: style,
    }),
    makeText(null, {
      value: custVal,
      refName: 'customer',
      x,
      y: y + (line + gap) * 2,
      w: partW,
      h: line,
      styleFrom: style,
    }),
  ]
}

function isPartSetPlaceholder(value: string, kind: 'part' | 'desc' | 'customer') {
  const t = value.trim()
  if (kind === 'part') return /^Part\s*#?$/i.test(t)
  if (kind === 'desc') return /^(Description|DESC\s*#?)$/i.test(t)
  return /^Customer$/i.test(t)
}

/**
 * Apply a picked Part # onto the open label so the canvas visibly updates.
 * Writes literal text on named objects (works even if previewData is stale)
 * and refreshes sampleData for any {{sku}} / {{product_name}} tokens.
 *
 * Shop rule: whenever Part # changes, DESC and Customer follow on fields
 * already on the label (Add part set / existing refs). Does not spawn new
 * text — use right-click → Add part set for the Part / DESC / Customer trio.
 */
export function applyPartToDocument(
  doc: LabelDocument,
  part: MasterPart,
  opts: PartApplyOptions = {},
): LabelDocument {
  const columns = opts.columns?.length
    ? opts.columns
    : DEFAULT_PART_APPLY_COLUMNS
  const want = new Set(columns)
  const barePart = normalizePartForBarcode(part.part)
  const descLine = part.description.trim()
  const custLine = part.customer.trim()
  // Part # change ⇒ DESC + Customer always follow when master has them.
  if (descLine) want.add('description')
  if (custLine) want.add('customer')

  const applyColumns = [...want] as PartApplyColumn[]
  const fields = partToSampleFields(part, applyColumns)
  const prevParts = previousPartNumbers(doc)

  const prevDesc = (
    doc.sampleData.product_name ||
    doc.sampleData.description ||
    doc.sampleData.desc ||
    doc.sampleData['DESC#'] ||
    ''
  ).trim()
  const prevDescNorm = normDescText(prevDesc)
  const prevCust = (
    doc.sampleData.customer ||
    doc.sampleData.CUSTOMER ||
    ''
  ).trim()
  const prevCustNorm = prevCust.toLowerCase()

  const partFieldToken =
    /\{\{\s*(sku|part|Part#|pt_number|part_number)\s*\}\}/i
  const partRefToken = /\[(PT_NUMBER|PART|SKU|PART_NUMBER)\]/i

  let elements = doc.elements.map((el) => {
    if (el.type === 'barcode') {
      if (!want.has('part') || !barePart) return el
      const val = el.value.trim()
      if (isQtyLikeValue(val)) return el
      // Leave merge tokens — print resolves from sampleData / operator fields.
      if (partFieldToken.test(val) || partRefToken.test(val)) return el
      // Literal part barcodes: always rewrite so scan matches the picked Part #.
      if (!/\{\{/.test(val) && !/\[/.test(val)) {
        const matchesPrev = prevParts.some((p) => samePartNumber(val, p))
        if (
          matchesPrev ||
          !val ||
          looksLikePartNumber(val) ||
          prevParts.length === 0
        ) {
          return { ...el, value: barePart }
        }
      }
      return el
    }

    if (el.type !== 'text') return el
    const ref = normRef(el.refName)
    const val = el.value
    // Never overwrite the static "DESC :" caption.
    if (/^DESC\s*:?\s*$/i.test(val.trim())) return el

    // Named part-set fields win by ref — never overwrite DESC/Customer with Part #.
    if (want.has('description') && descLine) {
      if (isDescRef(ref) || isPartSetPlaceholder(val, 'desc')) {
        return withTextValue(el, formatDescPreservingBreak(val, descLine))
      }
      if (
        !isPartRef(ref) &&
        !isCustomerRef(ref) &&
        !looksLikePartNumber(val) &&
        prevDescNorm &&
        normDescText(val) === prevDescNorm
      ) {
        return withTextValue(el, formatDescPreservingBreak(val, descLine))
      }
    }

    if (want.has('customer') && custLine) {
      if (isCustomerRef(ref) || isPartSetPlaceholder(val, 'customer')) {
        return withTextValue(el, custLine)
      }
      if (
        !isPartRef(ref) &&
        !isDescRef(ref) &&
        prevCustNorm &&
        val.trim().toLowerCase() === prevCustNorm
      ) {
        return withTextValue(el, custLine)
      }
    }

    if (want.has('part') && barePart) {
      if (isDescRef(ref) || isCustomerRef(ref)) return el
      if (
        isPartRef(ref) ||
        isPartSetPlaceholder(val, 'part') ||
        prevParts.some((p) => samePartNumber(val, p)) ||
        looksLikePartNumber(val) ||
        (/^\(P\)/i.test(val.trim()) && val.trim().length < 48)
      ) {
        return withTextValue(el, partDisplayValue(barePart, val))
      }
    }

    return el
  })

  // If no barcode matched the new Part#, update the top-most non-QTY one.
  if (want.has('part') && barePart) {
    const already = elements.some(
      (el) =>
        el.type === 'barcode' &&
        !isQtyLikeValue(el.value) &&
        samePartNumber(el.value, barePart),
    )
    if (!already) {
      const candidate = elements
        .filter(
          (el): el is Extract<LabelElement, { type: 'barcode' }> =>
            el.type === 'barcode' &&
            !isQtyLikeValue(el.value) &&
            !partFieldToken.test(el.value) &&
            !partRefToken.test(el.value) &&
            !/\{\{/.test(el.value) &&
            !/\[/.test(el.value),
        )
        .sort((a, b) => a.y - b.y || a.x - b.x)[0]
      if (candidate) {
        elements = elements.map((el) =>
          el.id === candidate.id ? { ...el, value: barePart } : el,
        )
      }
    }
  }

  return {
    ...doc,
    sampleData: { ...doc.sampleData, ...fields },
    elements,
  }
}
