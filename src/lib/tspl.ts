import type {
  BarcodeElement,
  BarcodeSymbology,
  DataRow,
  LabelDocument,
  LabelElement,
} from '../types/label'
import { resolveDateTime } from './datetime'
import { documentForRow } from './intelligent'
import { isFullBleedBorder } from './reflowLabel'
import { resolveBarcodePayload, resolveElementPlainContent, resolveTemplate } from './resolve'
import { collapseIdenticalRowRuns } from './printQty'
import { mmToDots } from './units'

/** Escape TSPL text / barcode data. */
function td(text: string): string {
  return text.replace(/["\\]/g, '')
}

function dots(mm: number, dpi: number): number {
  return Math.round(mmToDots(mm, dpi))
}

/**
 * Map designer symbology → TSPL BARCODE type name.
 * Godex/TSC TSPL: BARCODE x,y,"type",height,readable,rotation,narrow,wide,"data"
 */
function tsplBarcodeType(sym: BarcodeSymbology): string | null {
  switch (sym) {
    case 'code128':
    case 'gs1-128':
    case 'hibccode128':
      return '128'
    case 'code39':
    case 'code32':
      return '39'
    case 'code93':
      return '93'
    case 'ean13':
      return 'EAN13'
    case 'ean8':
      return 'EAN8'
    case 'upca':
      return 'UPCA'
    case 'upce':
      return 'UPCE'
    case 'interleaved2of5':
    case 'itf14':
      return 'I2OF5'
    case 'codabar':
      return 'CODA'
    case 'msi':
      return 'MSI'
    case 'qrcode':
    case 'gs1qrcode':
      return 'QR'
    case 'pdf417':
      return 'PDF417'
    case 'azteccode':
      return 'AZTEC'
    case 'datamatrix':
    case 'gs1datamatrix':
    case 'hibcdatamatrix':
      return 'DMATRIX'
    default:
      return null
  }
}

function tsplForElement(
  el: LabelElement,
  data: DataRow,
  dpi: number,
  doc: LabelDocument,
  xOffsetDots = 0,
): string {
  const x = dots(el.x, dpi) + xOffsetDots
  const y = dots(el.y, dpi)
  const w = dots(el.w, dpi)
  const h = dots(el.h, dpi)

  if (el.type === 'text' || el.type === 'datetime') {
    const text =
      el.type === 'datetime'
        ? resolveDateTime(el, data)
        : resolveElementPlainContent(el, data)
    // TEXT x,y,"font",rotation,x-mul,y-mul,"content"
    return `TEXT ${x},${y},"0",0,1,1,"${td(text)}"`
  }

  if (el.type === 'rect') {
    if (isFullBleedBorder(el, doc.size)) return ''
    const t = Math.max(1, dots(el.strokeWidth ?? 0.3, dpi))
    return `BOX ${x},${y},${x + Math.max(1, w)},${y + Math.max(1, h)},${t}`
  }

  if (el.type === 'line') {
    const t = Math.max(1, dots(el.strokeWidth ?? 0.4, dpi))
    return `BAR ${x},${y},${Math.max(1, w)},${t}`
  }

  if (el.type === 'barcode') {
    return tsplBarcode(el, data, x, y, w, h, doc)
  }

  // Images: skip in TSPL v1 (use ZPL ^GFA path for graphics)
  return ''
}

function tsplBarcode(
  el: BarcodeElement,
  data: DataRow,
  x: number,
  y: number,
  w: number,
  h: number,
  doc: LabelDocument,
): string {
  const text = resolveBarcodePayload(el.value, data, doc, el.symbology)
  const t = td(text)
  const show = el.humanReadable ? 1 : 0
  const height = Math.max(20, h)
  const kind = tsplBarcodeType(el.symbology)

  if (kind === 'QR') {
    const cell = Math.max(2, Math.min(10, Math.round(w / 40)))
    return `QRCODE ${x},${y},L,${cell},A,0,M2,S7,"${t}"`
  }

  if (kind === 'DMATRIX') {
    const cell = Math.max(2, Math.min(20, Math.round(Math.min(w, h) / 24)))
    return `DMATRIX ${x},${y},${w},${h},c${cell},r${cell},x0,y0,a0,"${t}"`
  }

  if (kind === 'PDF417') {
    return `PDF417 ${x},${y},P0,${Math.max(2, Math.round(h / 20))},2,2,0,0,"${t}"`
  }

  if (kind === 'AZTEC') {
    const mag = Math.max(1, Math.min(10, Math.round(w / 50)))
    return `AZTEC ${x},${y},${mag},M,0,"${t}"`
  }

  // Linear: BARCODE x,y,"type",height,readable,rotation,narrow,wide,"data"
  const typeName = kind ?? '128'
  const narrow = 2
  const wide = 4
  return `BARCODE ${x},${y},"${typeName}",${height},${show},0,${narrow},${wide},"${t}"`
}

export type TsplLayoutOptions = {
  xOffsetMm?: number
  printWidthMm?: number
  /** Identical copies — TSPL PRINT set count. */
  printQuantity?: number
}

export type BatchTsplOptions = {
  labelsAcross?: number
  columnGapMm?: number
  fillAcross?: boolean
}

/** One label → one TSPL job (SIZE / GAP / CLS / … / PRINT). */
export function documentToTspl(
  doc: LabelDocument,
  data: DataRow,
  opts: TsplLayoutOptions = {},
): string {
  const filtered = documentForRow(doc, data)
  const dpi = filtered.dpi === 600 ? 600 : filtered.dpi === 300 ? 300 : 203
  const wMm =
    Math.round((opts.printWidthMm ?? filtered.size.w) * 100) / 100
  const hMm = Math.round(filtered.size.h * 100) / 100
  const xOff = dots(opts.xOffsetMm ?? 0, dpi)
  const qty = Math.max(1, Math.floor(opts.printQuantity ?? 1))

  const body = filtered.elements
    .map((el) => tsplForElement(el, data, dpi, filtered, xOff))
    .filter(Boolean)
    .join('\n')

  return [
    `SIZE ${wMm} mm,${hMm} mm`,
    `GAP 2 mm,0 mm`,
    `DIRECTION 1`,
    `REFERENCE 0,0`,
    `CLS`,
    body,
    `PRINT ${qty},1`,
  ].join('\n')
}

/** Many rows → TSPL jobs; packs `labelsAcross` cells into each PRINT. */
export function batchToTspl(
  doc: LabelDocument,
  rows: DataRow[],
  opts: BatchTsplOptions = {},
): string {
  const across = Math.max(1, Math.min(4, Math.round(opts.labelsAcross ?? 1)))
  const gap = Math.max(0, opts.columnGapMm ?? 2)
  const fill = opts.fillAcross !== false

  if (rows.length === 0) return ''

  if (across === 1) {
    return collapseIdenticalRowRuns(rows)
      .map(({ row, qty }) =>
        documentToTspl(doc, row, { printQuantity: qty }),
      )
      .join('\n')
  }

  const jobs: string[] = []
  for (let i = 0; i < rows.length; i += across) {
    let chunk = rows.slice(i, i + across)
    if (fill && chunk.length < across) {
      const pad = chunk[chunk.length - 1] ?? rows[rows.length - 1]
      chunk = [
        ...chunk,
        ...Array.from({ length: across - chunk.length }, () => pad),
      ]
    }
    const printWidthMm = across * doc.size.w + (across - 1) * gap
    const dpi = doc.dpi === 600 ? 600 : doc.dpi === 300 ? 300 : 203
    const hMm = Math.round(doc.size.h * 100) / 100
    const wMm = Math.round(printWidthMm * 100) / 100
    const bodies = chunk.map((row, col) => {
      const filtered = documentForRow(doc, row)
      const xOff = dots(col * (doc.size.w + gap), dpi)
      return filtered.elements
        .map((el) => tsplForElement(el, row, dpi, filtered, xOff))
        .filter(Boolean)
        .join('\n')
    })
    jobs.push(
      [
        `SIZE ${wMm} mm,${hMm} mm`,
        `GAP 2 mm,0 mm`,
        `DIRECTION 1`,
        `REFERENCE 0,0`,
        `CLS`,
        bodies.filter(Boolean).join('\n'),
        `PRINT 1,1`,
      ].join('\n'),
    )
  }
  return jobs.join('\n')
}
