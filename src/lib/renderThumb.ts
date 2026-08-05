/**
 * SVG preview of a label for gallery cards.
 *
 * Sync path (Node / instant paint): stylized barcodes, no bwip.
 * Async path (browser gallery): real bwip barcodes so layout matches the canvas
 * (UPC digits + empty band under bars — text like BG5P no longer overlaps).
 */

import type {
  BarcodeElement,
  DataRow,
  DateTimeElement,
  ImageElement,
  LabelDocument,
  LabelElement,
  LineElement,
  RectElement,
  RfidElement,
  TableElement,
  TextElement,
} from '../types/label'
import {
  BARCODE_RENDER_PX_PER_MM,
  isRetailBarcodeSymbology,
  renderBarcodeDataUrl,
} from './barcode'
import { resolveDateTime } from './datetime'
import { documentForRow } from './intelligent'
import { resolveBarcodePayload, resolveTemplate } from './resolve'
import { buildRowData } from './serial'
import { autoFitFontSize, measureTextWidthApprox } from './textAutoFit'

/** exportLabel's default ink. */
const INK = '#000'
const PLACEHOLDER_FILL = '#f2f2f2'
const PLACEHOLDER_STROKE = '#999'
/** Matches autoFitFontSize's default line height. */
const LINE_HEIGHT = 1.15
/** Alphabetic baseline offset that lands the glyphs where canvas 'top' does. */
const ASCENT = 0.8
const MAX_TEXT_LINES = 6
const MAX_BARCODE_SLOTS = 48
const MAX_TABLE_LINES = 24

/**
 * A datetime element without a source field prints the wall clock. A thumbnail
 * must be byte-identical on every call, so it stamps this fixed date instead.
 */
const THUMB_NOW = new Date(2024, 0, 1, 0, 0, 0)

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
}

function esc(value: string): string {
  return String(value ?? '')
    // Control characters are not representable in XML at all.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[&<>"']/g, (c) => XML_ESCAPES[c] ?? c)
}

/** Short, stable number text — keeps the markup small and diff-free. */
function num(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const rounded = Math.round(n * 1000) / 1000
  return String(rounded === 0 ? 0 : rounded)
}

function finite(n: number, fallback: number): number {
  return Number.isFinite(n) ? n : fallback
}

function positive(n: number, fallback: number): number {
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
}

/** FNV-1a — the barcode look must be a pure function of its value. */
function hash32(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

function seededBits(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Average glyph advance from the shared approximation (no canvas needed). */
function glyphAdvanceMm(fontSize: number, bold?: boolean): number {
  return measureTextWidthApprox('0'.repeat(64), fontSize, bold) / 64
}

function fitLine(
  line: string,
  fontSize: number,
  maxW: number,
  bold?: boolean,
): string {
  const advance = glyphAdvanceMm(fontSize, bold)
  if (advance <= 0) return line
  const chars = Math.floor(maxW / advance)
  if (line.length <= chars) return line
  return chars <= 1 ? '…' : `${line.slice(0, chars - 1)}…`
}

function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  attrs: string,
): string {
  return `<rect x="${num(x)}" y="${num(y)}" width="${num(Math.max(0, w))}" height="${num(Math.max(0, h))}" ${attrs}/>`
}

function drawRect(el: RectElement): string {
  const filled = el.fill && el.fill !== 'transparent'
  if (!filled && !el.stroke) return ''
  const stroke = el.stroke
    ? ` stroke="${esc(el.stroke)}" stroke-width="${num(positive(el.strokeWidth ?? 0.3, 0.3))}"`
    : ''
  return rect(
    el.x,
    el.y,
    el.w,
    el.h,
    `fill="${filled ? esc(el.fill!) : 'none'}"${stroke}`,
  )
}

function drawLine(el: LineElement): string {
  const width = positive(el.strokeWidth ?? 0.4, 0.4)
  return `<line x1="${num(el.x)}" y1="${num(el.y)}" x2="${num(el.x + el.w)}" y2="${num(el.y)}" stroke="${esc(el.stroke || INK)}" stroke-width="${num(width)}"/>`
}

function drawText(el: TextElement | DateTimeElement, data: DataRow): string {
  const raw =
    el.type === 'datetime'
      ? resolveDateTime(el, data, THUMB_NOW)
      : resolveTemplate(el.value ?? '', data)
  const text = raw.replace(/\r/g, '')
  if (!text.trim()) return ''

  const preferred = positive(el.fontSize, 2)
  const boxW = positive(el.w, 1)
  const boxH = positive(el.h, preferred)
  const size = el.autoFit
    ? autoFitFontSize({
        text,
        maxW: boxW,
        maxH: boxH,
        preferred,
        minSize: el.minFontSize ?? 1.2,
        bold: el.bold,
      })
    : preferred

  const maxLines = clamp(
    Math.floor(boxH / (size * LINE_HEIGHT)) || 1,
    1,
    MAX_TEXT_LINES,
  )
  const lines = text
    .split('\n')
    .slice(0, maxLines)
    .map((line) => fitLine(line, size, boxW, el.bold))

  const anchor =
    el.align === 'center' ? 'middle' : el.align === 'right' ? 'end' : 'start'
  const x =
    el.align === 'center'
      ? el.x + boxW / 2
      : el.align === 'right'
        ? el.x + boxW
        : el.x
  const spans = lines
    .map(
      (line, i) =>
        `<tspan x="${num(x)}"${i ? ` dy="${num(size * LINE_HEIGHT)}"` : ''}>${esc(line)}</tspan>`,
    )
    .join('')

  const weight = el.bold ? ' font-weight="700"' : ''
  const style = el.italic ? ' font-style="italic"' : ''
  const underline = el.underline ? ' text-decoration="underline"' : ''
  return `<text x="${num(x)}" y="${num(el.y + size * ASCENT)}" font-family="${esc(el.fontFamily || 'Arial')}" font-size="${num(size)}"${weight}${style}${underline} fill="${esc(el.color || INK)}" text-anchor="${anchor}" dominant-baseline="alphabetic">${spans}</text>`
}

/** Module grids for the 2D symbologies, sized for a thumbnail not a scanner. */
const MODULE_GRIDS: Record<string, { cols: number; rows: number }> = {
  qrcode: { cols: 13, rows: 13 },
  gs1qrcode: { cols: 13, rows: 13 },
  datamatrix: { cols: 12, rows: 12 },
  gs1datamatrix: { cols: 12, rows: 12 },
  hibcdatamatrix: { cols: 12, rows: 12 },
  azteccode: { cols: 11, rows: 11 },
  maxicode: { cols: 11, rows: 11 },
  pdf417: { cols: 20, rows: 7 },
}

/** Corner finder blocks (plus their separator) so a QR still reads as a QR. */
function finderState(
  c: number,
  r: number,
  cols: number,
  rows: number,
): boolean | null {
  const near = (i: number, n: number) => (i < 4 ? i : i >= n - 4 ? n - 1 - i : -1)
  const cc = near(c, cols)
  const rr = near(r, rows)
  const corners =
    (c < 4 || c >= cols - 4) && (r < 4 || r >= rows - 4) && !(c >= cols - 4 && r >= rows - 4)
  if (!corners || cc < 0 || rr < 0) return null
  if (cc === 3 || rr === 3) return false
  return true
}

/** Horizontal runs of filled cells, merged into as few rects as possible. */
function runsToRects(
  filled: boolean[],
  cols: number,
  rows: number,
  x: number,
  y: number,
  cellW: number,
  cellH: number,
): string {
  const out: string[] = []
  for (let r = 0; r < rows; r++) {
    let start = -1
    for (let c = 0; c <= cols; c++) {
      const on = c < cols && filled[r * cols + c] === true
      if (on && start < 0) start = c
      if (!on && start >= 0) {
        out.push(
          rect(
            x + start * cellW,
            y + r * cellH,
            (c - start) * cellW,
            cellH,
            `fill="${INK}"`,
          ),
        )
        start = -1
      }
    }
  }
  return out.join('')
}

function drawBarcode(
  el: BarcodeElement,
  data: DataRow,
  doc?: LabelDocument,
  /** Real bwip PNG/data-URL from the async thumb path. */
  barcodeHref?: string,
): string {
  const value = resolveBarcodePayload(
    el.value ?? '',
    data,
    doc,
    el.symbology,
  )
  const w = positive(el.w, 1)
  const h = positive(el.h, 1)
  const quiet = Math.min(w, h) * 0.06
  const parts = [rect(el.x, el.y, w, h, 'fill="#fff"')]

  if (barcodeHref) {
    parts.push(
      `<image href="${esc(barcodeHref)}" x="${num(el.x)}" y="${num(el.y)}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="xMidYMin meet"/>`,
    )
    return parts.join('')
  }

  const bits = seededBits(hash32(`${value}|${el.symbology}`))
  const grid = MODULE_GRIDS[el.symbology]
  if (grid) {
    const cellW = (w - quiet * 2) / grid.cols
    const cellH = (h - quiet * 2) / grid.rows
    const filled: boolean[] = []
    const square = el.symbology !== 'pdf417'
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const forced = square ? finderState(c, r, grid.cols, grid.rows) : null
        filled.push(forced ?? bits() < 0.5)
      }
    }
    parts.push(
      runsToRects(
        filled,
        grid.cols,
        grid.rows,
        el.x + quiet,
        el.y + quiet,
        cellW,
        cellH,
      ),
    )
    return parts.join('')
  }

  // Top-align a short bar strip (like canvas UPC). Do NOT paint HRI here —
  // fake bottom digits + full-height bars made sibling text (e.g. BG5P) overlap.
  const retail = isRetailBarcodeSymbology(el.symbology)
  const contentH = retail
    ? Math.min(h, Math.max(h * 0.45, w / 2.35))
    : Math.min(h, h * 0.72)
  const barsH = Math.max(0.2, contentH - quiet)
  const slots = clamp(Math.round(w * 1.6), 12, MAX_BARCODE_SLOTS)
  const slotW = (w - quiet * 2) / slots
  const filled: boolean[] = []
  for (let i = 0; i < slots; i++) {
    const edge = i === 0 || i === slots - 1
    filled.push(edge || bits() < 0.5)
  }
  parts.push(
    runsToRects(filled, slots, 1, el.x + quiet, el.y + quiet, slotW, barsH),
  )
  return parts.join('')
}

function drawImage(el: ImageElement): string {
  if (el.src && el.src.startsWith('data:')) {
    return `<image href="${esc(el.src)}" x="${num(el.x)}" y="${num(el.y)}" width="${num(Math.max(0, el.w))}" height="${num(Math.max(0, el.h))}" preserveAspectRatio="xMidYMid meet"/>`
  }
  const stroke = `fill="${PLACEHOLDER_FILL}" stroke="${PLACEHOLDER_STROKE}" stroke-width="0.2"`
  return [
    rect(el.x, el.y, el.w, el.h, stroke),
    `<line x1="${num(el.x)}" y1="${num(el.y)}" x2="${num(el.x + el.w)}" y2="${num(el.y + el.h)}" stroke="${PLACEHOLDER_STROKE}" stroke-width="0.2"/>`,
    `<line x1="${num(el.x + el.w)}" y1="${num(el.y)}" x2="${num(el.x)}" y2="${num(el.y + el.h)}" stroke="${PLACEHOLDER_STROKE}" stroke-width="0.2"/>`,
  ].join('')
}

function drawTable(el: TableElement): string {
  const cols = Math.max(
    1,
    (el.columns ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean).length,
  )
  const headerOn = el.showHeader !== false
  const dataRows = clamp(Math.floor(finite(el.rows, 1)) || 1, 1, MAX_TABLE_LINES)
  const rows = dataRows + (headerOn ? 1 : 0)
  const colW = el.w / cols
  const rowH = el.h / rows
  const stroke = esc(el.stroke || INK)
  const width = num(positive(el.strokeWidth ?? 0.25, 0.25))

  const parts = [
    rect(el.x, el.y, el.w, el.h, `fill="#fff" stroke="${stroke}" stroke-width="${width}"`),
  ]
  // Cell text is illegible at thumbnail scale — the grid carries the shape.
  if (headerOn) {
    parts.push(rect(el.x, el.y, el.w, rowH, `fill="${PLACEHOLDER_FILL}"`))
  }
  for (let c = 1; c < Math.min(cols, MAX_TABLE_LINES); c++) {
    const x = el.x + c * colW
    parts.push(
      `<line x1="${num(x)}" y1="${num(el.y)}" x2="${num(x)}" y2="${num(el.y + el.h)}" stroke="${stroke}" stroke-width="${width}"/>`,
    )
  }
  for (let r = 1; r < rows; r++) {
    const y = el.y + r * rowH
    parts.push(
      `<line x1="${num(el.x)}" y1="${num(y)}" x2="${num(el.x + el.w)}" y2="${num(y)}" stroke="${stroke}" stroke-width="${width}"/>`,
    )
  }
  return parts.join('')
}

/** RFID has no printed appearance — show the same dashed block the designer does. */
function drawRfid(el: RfidElement): string {
  const r = num(Math.min(1, Math.min(el.w, el.h) / 4))
  return `<rect x="${num(el.x)}" y="${num(el.y)}" width="${num(Math.max(0, el.w))}" height="${num(Math.max(0, el.h))}" rx="${r}" ry="${r}" fill="#f5f5f5" stroke="${INK}" stroke-width="0.25" stroke-dasharray="1,0.8"/>`
}

function drawBody(
  el: LabelElement,
  data: DataRow,
  doc?: LabelDocument,
  barcodeHrefs?: Map<string, string>,
): string {
  switch (el.type) {
    case 'text':
    case 'datetime':
      return drawText(el, data)
    case 'rect':
      return drawRect(el)
    case 'line':
      return drawLine(el)
    case 'barcode':
      return drawBarcode(el, data, doc, barcodeHrefs?.get(el.id))
    case 'image':
      return drawImage(el)
    case 'table':
      return drawTable(el)
    case 'rfid':
      return drawRfid(el)
    default:
      return ''
  }
}

function drawElement(
  el: LabelElement,
  data: DataRow,
  doc?: LabelDocument,
  barcodeHrefs?: Map<string, string>,
): string {
  try {
    if (!el || typeof el !== 'object') return ''
    if (!Number.isFinite(el.x) || !Number.isFinite(el.y)) return ''
    const body = drawBody(el, data, doc, barcodeHrefs)
    if (!body) return ''
    if (!el.rotation || !Number.isFinite(el.rotation)) return body
    const cx = el.x + finite(el.w, 0) / 2
    const cy = el.y + finite(el.h, 0) / 2
    return `<g transform="rotate(${num(el.rotation)} ${num(cx)} ${num(cy)})">${body}</g>`
  } catch {
    // One malformed element must never cost the whole thumbnail.
    return ''
  }
}

function thumbElements(doc: LabelDocument): {
  elements: LabelElement[]
  data: DataRow
} {
  try {
    // Same row as the canvas preview: sampleData + live next serial (cloud peek).
    // Gallery used to paint frozen sampleData only, so (S) looked “stuck” after prints.
    const data = buildRowData(doc, undefined, 0)
    const elements = Array.isArray(doc.elements)
      ? documentForRow(doc, data).elements
      : []
    return { elements, data }
  } catch {
    return { elements: [], data: {} }
  }
}

/**
 * Complete `<svg>` markup for a label, sized by CSS (no width/height attrs).
 * Field values match canvas preview (`buildRowData`); `visibleWhen` is applied
 * the same way exportLabel applies it.
 */
export function renderThumbSvg(
  doc: LabelDocument,
  opts: { background?: string; barcodeHrefs?: Map<string, string> } = {},
): string {
  const w = positive(doc?.size?.w, 100)
  const h = positive(doc?.size?.h, 50)
  const background = opts.background ?? '#ffffff'
  const { elements, data } = thumbElements(doc)

  const bg =
    background && background !== 'transparent'
      ? rect(0, 0, w, h, `fill="${esc(background)}"`)
      : ''
  const body = elements
    .map((el) => drawElement(el, data, doc, opts.barcodeHrefs))
    .join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(w)} ${num(h)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(doc?.name ?? 'Label')}">${bg}${body}</svg>`
}

/** `encodeURIComponent`, not base64 — keeps unicode text working in Node too. */
export function thumbDataUri(
  doc: LabelDocument,
  opts: { background?: string; barcodeHrefs?: Map<string, string> } = {},
): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderThumbSvg(doc, opts))}`
}

/**
 * Browser gallery thumbs: embed real bwip barcodes (same path as the canvas).
 * Falls back to the sync stylized SVG when canvas/bwip is unavailable.
 */
export async function thumbDataUriAsync(
  doc: LabelDocument,
  opts: { background?: string } = {},
): Promise<string> {
  if (typeof document === 'undefined') {
    return thumbDataUri(doc, opts)
  }
  const { elements, data } = thumbElements(doc)
  const barcodeHrefs = new Map<string, string>()
  await Promise.all(
    elements.map(async (el) => {
      if (el.type !== 'barcode') return
      try {
        const text = resolveBarcodePayload(
          el.value ?? '',
          data,
          doc,
          el.symbology,
        )
        const url = await renderBarcodeDataUrl({
          symbology: el.symbology,
          text,
          widthPx: Math.max(8, Math.round(el.w * BARCODE_RENDER_PX_PER_MM)),
          heightPx: Math.max(8, Math.round(el.h * BARCODE_RENDER_PX_PER_MM)),
          pxPerMm: BARCODE_RENDER_PX_PER_MM,
          humanReadable: el.humanReadable,
          fontFamily: el.fontFamily,
        })
        barcodeHrefs.set(el.id, url)
      } catch {
        /* keep stylized fallback for this element */
      }
    }),
  )
  return thumbDataUri(doc, { ...opts, barcodeHrefs })
}
