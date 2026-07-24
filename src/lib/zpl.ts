import type {
  BarcodeElement,
  BarcodeSymbology,
  DataRow,
  LabelDocument,
  LabelElement,
} from '../types/label'
import { resolveTemplate } from './resolve'
import { mmToDots } from './units'
import { imageElementToZpl } from './zplImage'

/** Escape ZPL field data (^FD … ^FS). */
function fd(text: string): string {
  return text.replace(/[\^~]/g, '')
}

function dots(mm: number, dpi: number): number {
  return Math.round(mmToDots(mm, dpi))
}

async function zplForElement(
  el: LabelElement,
  data: DataRow,
  dpi: number,
): Promise<string> {
  const x = dots(el.x, dpi)
  const y = dots(el.y, dpi)
  const w = dots(el.w, dpi)
  const h = dots(el.h, dpi)

  if (el.type === 'text') {
    const text = resolveTemplate(el.value, data)
    const fontH = Math.max(10, dots(el.fontSize, dpi))
    const fontW = Math.round(fontH * 0.6)
    return `^FO${x},${y}^A0N,${fontH},${fontW}^FD${fd(text)}^FS`
  }

  if (el.type === 'rect') {
    const thickness = Math.max(1, dots(el.strokeWidth ?? 0.3, dpi))
    return `^FO${x},${y}^GB${Math.max(1, w)},${Math.max(1, h)},${thickness}^FS`
  }

  if (el.type === 'line') {
    const thickness = Math.max(1, dots(el.strokeWidth ?? 0.4, dpi))
    return `^FO${x},${y}^GB${Math.max(1, w)},${thickness},${thickness}^FS`
  }

  if (el.type === 'barcode') {
    return zplBarcode(el, data, x, y, w, h)
  }

  if (el.type === 'image') {
    return imageElementToZpl(el, dpi)
  }

  return ''
}

/** Map designer symbology → native ZPL barcode command (fallback ^BC). */
function zplBarcode(
  el: BarcodeElement,
  data: DataRow,
  x: number,
  y: number,
  w: number,
  h: number,
): string {
  const text = resolveTemplate(el.value, data)
  const showText = el.humanReadable ? 'Y' : 'N'
  const height = Math.max(20, h)
  const t = fd(text)

  switch (el.symbology as BarcodeSymbology) {
    case 'qrcode':
    case 'gs1qrcode': {
      const mag = Math.max(2, Math.min(10, Math.round(w / 40)))
      return `^FO${x},${y}^BQN,2,${mag}^FDQA,${t}^FS`
    }
    case 'datamatrix':
    case 'gs1datamatrix':
    case 'hibcdatamatrix': {
      const module = Math.max(2, Math.min(20, Math.round(Math.min(w, h) / 24)))
      return `^FO${x},${y}^BXN,${module},200^FD${t}^FS`
    }
    case 'pdf417': {
      return `^FO${x},${y}^B7N,${Math.max(2, Math.round(h / 20))},5,5,21,N^FD${t}^FS`
    }
    case 'azteccode': {
      const mag = Math.max(1, Math.min(10, Math.round(w / 50)))
      return `^FO${x},${y}^B0N,${mag},L,0^FD${t}^FS`
    }
    case 'maxicode':
      return `^FO${x},${y}^BDN^FD${t}^FS`
    case 'ean13':
      return `^FO${x},${y}^BEN,${height},${showText},N^FD${t}^FS`
    case 'ean8':
      return `^FO${x},${y}^B8N,${height},${showText},N^FD${t}^FS`
    case 'upca':
      return `^FO${x},${y}^BUN,${height},${showText},N^FD${t}^FS`
    case 'upce':
      return `^FO${x},${y}^B9N,${height},${showText},N^FD${t}^FS`
    case 'code39':
    case 'code32':
      return `^FO${x},${y}^B3N,N,${height},${showText},N,N^FD${t}^FS`
    case 'itf14':
    case 'interleaved2of5':
      return `^FO${x},${y}^BIN,${height},${showText},N^FD${t}^FS`
    case 'codabar':
      return `^FO${x},${y}^BKN,N,${height},${showText},N,A,A^FD${t}^FS`
    case 'msi':
      return `^FO${x},${y}^BJN,${height},${showText},N,N^FD${t}^FS`
    case 'postnet':
    case 'planet':
    case 'royalmail':
    case 'auspost':
    case 'kix':
    case 'japanpost':
    case 'onecode':
      return `^FO${x},${y}^BZN,${height},N^FD${t}^FS`
    case 'gs1-128':
    case 'hibccode128':
      return `^FO${x},${y}^BCN,${height},${showText},N,N^FD>;${t}^FS`
    case 'code128':
    case 'code93':
    case 'databaromni':
    case 'databarstacked':
    case 'databartruncated':
    case 'databartimited':
    case 'pharmacode':
    default:
      return `^FO${x},${y}^BCN,${height},${showText},N,N^FD${t}^FS`
  }
}

/** One label → one ZPL job (^XA … ^XZ). */
export async function documentToZpl(
  doc: LabelDocument,
  data: DataRow,
): Promise<string> {
  const dpi = doc.dpi === 600 ? 600 : doc.dpi === 300 ? 300 : 203
  const pw = dots(doc.size.w, dpi)
  const ll = dots(doc.size.h, dpi)

  const parts = await Promise.all(
    doc.elements.map((el) => zplForElement(el, data, dpi)),
  )
  const body = parts.filter(Boolean).join('\n')

  return [`^XA`, `^PW${pw}`, `^LL${ll}`, `^LH0,0`, body, `^XZ`].join('\n')
}

/** Many rows → concatenated ZPL jobs. */
export async function batchToZpl(
  doc: LabelDocument,
  rows: DataRow[],
): Promise<string> {
  const jobs = await Promise.all(rows.map((row) => documentToZpl(doc, row)))
  return jobs.join('\n')
}
