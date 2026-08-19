import type { DataRow, LabelDocument, LabelElement } from '../types/label'
import { resolveDateTime } from './datetime'
import { promptKeySlug } from './printForms'

/** Replace {{field}} tokens with values from a data row. */
export function resolveTemplate(
  template: string,
  data: Record<string, string>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    return data[key] ?? data[key.toLowerCase()] ?? ''
  })
}

function dataLookup(data: DataRow, key: string): string | undefined {
  if (!key) return undefined
  if (data[key] != null && String(data[key]).trim() !== '') return String(data[key])
  const lower = key.toLowerCase()
  for (const [k, v] of Object.entries(data)) {
    if (k.toLowerCase() === lower && String(v).trim() !== '') return String(v)
  }
  return undefined
}

function isQuantityRefKey(key: string): boolean {
  const k = key.toLowerCase()
  return (
    k === 'qty' ||
    k === 'quantity' ||
    k === 'qty_on_label' ||
    k === 'label_qty'
  )
}

/**
 * Ramko 5-part QR payload (legacy quick-fill):
 * 1 part  2 prefix  3 julian  4 serial  5 lot
 * Prefer named objects `[TEXT1]:[TEXT2]…` for flexible layouts.
 */
export const RAMKO_QR_FIVE_FIELD =
  '(P){{sku}}:(1T)RMK{{julian}}{{serial}}{{lot}}' as const

/** Object names for compose formulas — match case-insensitively. */
export function normalizeRefName(name: string): string {
  return name.trim().replace(/\s+/g, '_').toUpperCase()
}

export function findElementByRefName(
  doc: LabelDocument,
  name: string,
): LabelElement | null {
  const key = normalizeRefName(name)
  if (!key) return null
  return (
    doc.elements.find(
      (el) => el.refName && normalizeRefName(el.refName) === key,
    ) ?? null
  )
}

/** Next free TEXT1, TEXT2, … name on this label. */
export function nextTextRefName(doc: LabelDocument): string {
  const used = new Set(
    doc.elements
      .map((el) => (el.refName ? normalizeRefName(el.refName) : ''))
      .filter(Boolean),
  )
  let n = 1
  while (used.has(`TEXT${n}`)) n++
  return `TEXT${n}`
}

/**
 * Resolved printable content of one object (no nested [refs] — avoids QR loops).
 * Only text / datetime feed QR formulas — never another barcode (that dumps
 * the formula itself when the QR is named and included as `[QR]`).
 */
export function resolveElementPlainContent(
  el: LabelElement,
  data: DataRow,
): string {
  switch (el.type) {
    case 'text': {
      // Named Req / quantity objects: prefer live print-form values even if
      // the canvas still shows a static sample like "1".
      if (el.refName) {
        const slug = promptKeySlug(el.refName)
        if (el.promptReq || isQuantityRefKey(slug)) {
          const live =
            dataLookup(data, slug) ||
            dataLookup(data, el.refName) ||
            (isQuantityRefKey(slug)
              ? dataLookup(data, 'quantity') || dataLookup(data, 'QUANTITY')
              : undefined)
          if (live != null) return live
        }
      }
      return resolveTemplate(el.value, data)
    }
    case 'datetime':
      return resolveDateTime(el, data)
    default:
      return ''
  }
}

/**
 * Named-object tokens like `[PT_NUMBER]` / `[JT]`.
 * Must start with a letter so ISO/ANSI QR prefixes such as `[)>` stay literal
 * (otherwise `[)>*06*P[PT_NUMBER]` ate everything through the first `]`).
 */
const REF_TOKEN = /\[([A-Za-z][A-Za-z0-9_]*)\]/g

/**
 * Expand `[TEXT1]:[TEXT2]…` using named objects, then `{{fields}}`.
 * Example: `[PT_NUMBER]:[CODE1][JULIANDATE][RUNNINGNO]-[LOTNUMBER]`
 * Literal brackets that are not object names (e.g. `[)>`) are left unchanged.
 * Pass `stripWhitespace` for QR / 2D codes only — linear barcodes may need spaces.
 */
export function resolvePayload(
  template: string,
  data: DataRow,
  doc?: LabelDocument | null,
  opts?: { stripWhitespace?: boolean },
): string {
  let s = template
  if (doc && s.includes('[')) {
    s = s.replace(REF_TOKEN, (match, name: string) => {
      const el = findElementByRefName(doc, name)
      // Unknown name → leave the token as typed (avoids eating ISO headers).
      return el ? resolveElementPlainContent(el, data) : match
    })
  }
  const out = resolveTemplate(s, data)
  return opts?.stripWhitespace ? out.replace(/\s+/g, '') : out
}

const STRIP_WS_SYMBOLOGIES = new Set([
  'qrcode',
  'gs1qrcode',
  'datamatrix',
  'gs1datamatrix',
  'hibcdatamatrix',
  'azteccode',
])

/** Resolve barcode/QR data — strip spaces for QR/2D; also drop Part# status tails on 1D. */
export function resolveBarcodePayload(
  template: string,
  data: DataRow,
  doc: LabelDocument | null | undefined,
  symbology: string,
): string {
  const raw = resolvePayload(template, data, doc, {
    stripWhitespace: STRIP_WS_SYMBOLOGIES.has(symbology),
  })
  // Linear barcodes: "1035290-00-G SV" → "1035290-00-G" so the gun matches the label.
  if (!STRIP_WS_SYMBOLOGIES.has(symbology) && /\s/.test(raw)) {
    const head = raw.replace(/\s+.*$/, '').trim()
    // Only strip when it still looks like a Part# (avoid chopping real text payloads).
    if (
      head &&
      /^[A-Z0-9]+(?:-[A-Z0-9]+)+$/i.test(head.replace(/^\(P\)\s*/i, ''))
    ) {
      return head
    }
  }
  return raw
}

/**
 * Build `[TEXT1][TEXT2]…` from named text/datetime objects (not barcodes).
 * No separators — type spaces/`:`/`-` between tokens in the QR formula.
 */
export function suggestComposeFormula(
  doc: LabelDocument,
  excludeId?: string,
): string {
  const named = doc.elements
    .filter(
      (el) =>
        el.id !== excludeId &&
        el.refName &&
        (el.type === 'text' || el.type === 'datetime'),
    )
    .sort((a, b) => a.y - b.y || a.x - b.x)
  if (!named.length) return ''
  return named.map((el) => `[${normalizeRefName(el.refName!)}]`).join('')
}

/**
 * Shop QR: `(P)part:(1T)RMK{julian}{serial}-{lot}` — no spaces.
 * Uses named objects when present:
 * `[PT_NUMBER]:[CODE1][JULIANDATE][RUNNINGNO]-[LOTNUMBER]`
 */
export function suggestRamkoComposeFormula(
  doc: LabelDocument,
  excludeId?: string,
): string | null {
  const names = new Set(
    doc.elements
      .filter(
        (el) =>
          el.id !== excludeId &&
          el.refName &&
          (el.type === 'text' || el.type === 'datetime'),
      )
      .map((el) => normalizeRefName(el.refName!)),
  )
  const need = [
    'PT_NUMBER',
    'CODE1',
    'JULIANDATE',
    'RUNNINGNO',
    'LOTNUMBER',
  ] as const
  if (!need.every((n) => names.has(n))) return null
  return '[PT_NUMBER]:[CODE1][JULIANDATE][RUNNINGNO]-[LOTNUMBER]'
}
