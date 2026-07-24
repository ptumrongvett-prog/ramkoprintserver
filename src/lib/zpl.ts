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
import { autoFitFontSize } from './textAutoFit'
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
    const sizeMm = el.autoFit
      ? autoFitFontSize({
          text,
          maxW: el.w,
          maxH: el.h,
          preferred: el.fontSize,
          minSize: el.minFontSize ?? 1.2,
          bold: el.bold,
        })
      : el.fontSize
    const fontH = Math.max(10, dots(sizeMm, dpi))
    const fontW = Math.round(fontH * 0.6)
    return `^FO${x},${y}^A0N,${fontH},${fontW}^FD${fd(text)}^FS`
  }

  if (el.type === 'datetime') {
    const text = resolveDateTime(el, data)
    const sizeMm = el.autoFit
      ? autoFitFontSize({
          text,
          maxW: el.w,
          maxH: el.h,
          preferred: el.fontSize,
          minSize: el.minFontSize ?? 1.2,
          bold: el.bold,
        })
      : el.fontSize
    const fontH = Math.max(10, dots(sizeMm, dpi))
    const fontW = Math.round(fontH * 0.6)
    return `^FO${x},${y}^A0N,${fontH},${fontW}^FD${fd(text)}^FS`
  }

  if (el.type === 'table') {
    const cols = el.columns.split(',').map((s) => s.trim()).filter(Boolean)
    const fields = el.columnFields.split(',').map((s) => s.trim())
    const nCols = Math.max(1, cols.length)
    const colW = Math.max(1, Math.floor(w / nCols))
    const headerOn = el.showHeader !== false
    const dataRows = Math.max(1, el.rows)
    const totalRows = dataRows + (headerOn ? 1 : 0)
    const rowH = Math.max(8, Math.floor(h / totalRows))
    const th = Math.max(1, dots(el.strokeWidth ?? 0.25, dpi))
    const parts: string[] = [
      `^FO${x},${y}^GB${Math.max(1, w)},${Math.max(1, h)},${th}^FS`,
    ]
    for (let c = 1; c < nCols; c++) {
      parts.push(
        `^FO${x + c * colW},${y}^GB${th},${Math.max(1, h)},${th}^FS`,
      )
    }
    for (let r = 1; r < totalRows; r++) {
      parts.push(
        `^FO${x},${y + r * rowH}^GB${Math.max(1, w)},${th},${th}^FS`,
      )
    }
    const fontH = Math.max(8, dots(el.fontSize, dpi))
    const headH = Math.max(8, dots(el.headerFontSize ?? el.fontSize, dpi))
    for (let r = 0; r < totalRows; r++) {
      for (let c = 0; c < nCols; c++) {
        const cell =
          headerOn && r === 0
            ? cols[c] ?? ''
            : resolveTemplate(fields[c] ?? '', data)
        const fh = headerOn && r === 0 ? headH : fontH
        const fw = Math.round(fh * 0.55)
        const cx = x + c * colW + 2
        const cy = y + r * rowH + 2
        parts.push(`^FO${cx},${cy}^A0N,${fh},${fw}^FD${fd(cell)}^FS`)
      }
    }
    return parts.join('\n')
  }

  if (el.type === 'rfid') {
    const payload = fd(resolveTemplate(el.value, data))
    const bank = el.bank ?? 'E'
    const fmt = el.format ?? 'H'
    // ^RF write + comment box so layout shows something on non-RFID printers
    return [
      `^FO${x},${y}^GB${Math.max(1, w)},${Math.max(1, h)},2^FS`,
      `^FO${x + 2},${y + 2}^A0N,18,12^FDRFID^FS`,
      `^RFW,${fmt},${bank}^FD${payload}^FS`,
    ].join('\n')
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
      return `^FO${x},${y}^B0N,${mag},N,0^FD${t}^FS`
    }
    case 'maxicode':
      return `^FO${x},${y}^BD4^FD${t}^FS`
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
      return `^FO${x},${y}^B3N,N,${height},${showText},N^FD${t}^FS`
    case 'code93':
      return `^FO${x},${y}^BAN,${height},${showText},N,N^FD${t}^FS`
    case 'itf14':
    case 'interleaved2of5':
      // ^B2 = Interleaved 2 of 5 (ITF-14 is interleaved; ^BI is Industrial)
      return `^FO${x},${y}^B2N,${height},${showText},N,N^FD${t}^FS`
    case 'codabar':
      return `^FO${x},${y}^BKN,N,${height},${showText},N,A,A^FD${t}^FS`
    case 'msi':
      return `^FO${x},${y}^BMN,B,${height},${showText},N,N^FD${t}^FS`
    case 'postnet':
      return `^FO${x},${y}^BZN,${height},${showText},N,0^FD${t}^FS`
    case 'planet':
      return `^FO${x},${y}^BZN,${height},${showText},N,1^FD${t}^FS`
    case 'onecode':
      return `^FO${x},${y}^BZN,${height},${showText},N,3^FD${t}^FS`
    case 'gs1-128':
    case 'hibccode128':
      return `^FO${x},${y}^BCN,${height},${showText},N,N^FD>;${t}^FS`
    case 'code128':
    case 'royalmail':
    case 'auspost':
    case 'kix':
    case 'japanpost':
    case 'databaromni':
    case 'databarstacked':
    case 'databartruncated':
    case 'databarexpanded':
    case 'databarlimited':
    case 'pharmacode':
    default:
      // No native ZPL equivalent → Code 128 of the resolved text.
      return `^FO${x},${y}^BCN,${height},${showText},N,N^FD${t}^FS`
  }
}

/** One label → one ZPL job (^XA … ^XZ). */
export async function documentToZpl(
  doc: LabelDocument,
  data: DataRow,
): Promise<string> {
  const filtered = documentForRow(doc, data)
  const dpi = filtered.dpi === 600 ? 600 : filtered.dpi === 300 ? 300 : 203
  const pw = dots(filtered.size.w, dpi)
  const ll = dots(filtered.size.h, dpi)

  const parts = await Promise.all(
    filtered.elements.map((el) => zplForElement(el, data, dpi)),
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
