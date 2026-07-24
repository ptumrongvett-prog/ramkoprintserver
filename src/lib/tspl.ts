import type {
  BarcodeElement,
  BarcodeSymbology,
  DataRow,
  LabelDocument,
  LabelElement,
} from '../types/label'
import { resolveDateTime } from './datetime'
import { documentForRow } from './intelligent'
import { resolveTemplate } from './resolve'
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
): string {
  const x = dots(el.x, dpi)
  const y = dots(el.y, dpi)
  const w = dots(el.w, dpi)
  const h = dots(el.h, dpi)

  if (el.type === 'text' || el.type === 'datetime') {
    const text =
      el.type === 'datetime'
        ? resolveDateTime(el, data)
        : resolveTemplate(el.value, data)
    // TEXT x,y,"font",rotation,x-mul,y-mul,"content"
    return `TEXT ${x},${y},"0",0,1,1,"${td(text)}"`
  }

  if (el.type === 'rect') {
    const t = Math.max(1, dots(el.strokeWidth ?? 0.3, dpi))
    return `BOX ${x},${y},${x + Math.max(1, w)},${y + Math.max(1, h)},${t}`
  }

  if (el.type === 'line') {
    const t = Math.max(1, dots(el.strokeWidth ?? 0.4, dpi))
    return `BAR ${x},${y},${Math.max(1, w)},${t}`
  }

  if (el.type === 'barcode') {
    return tsplBarcode(el, data, x, y, w, h)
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
): string {
  const text = resolveTemplate(el.value, data)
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

/** One label → one TSPL job (SIZE / GAP / CLS / … / PRINT). */
export function documentToTspl(
  doc: LabelDocument,
  data: DataRow,
): string {
  const filtered = documentForRow(doc, data)
  const dpi = filtered.dpi === 600 ? 600 : filtered.dpi === 300 ? 300 : 203
  // TSPL SIZE is in inches (or mm with unit) — use mm for precision
  const wMm = Math.round(filtered.size.w * 100) / 100
  const hMm = Math.round(filtered.size.h * 100) / 100

  const body = filtered.elements
    .map((el) => tsplForElement(el, data, dpi))
    .filter(Boolean)
    .join('\n')

  return [
    `SIZE ${wMm} mm,${hMm} mm`,
    `GAP 2 mm,0 mm`,
    `DIRECTION 1`,
    `REFERENCE 0,0`,
    `CLS`,
    body,
    `PRINT 1,1`,
  ].join('\n')
}

/** Many rows → concatenated TSPL jobs. */
export function batchToTspl(doc: LabelDocument, rows: DataRow[]): string {
  return rows.map((row) => documentToTspl(doc, row)).join('\n')
}
