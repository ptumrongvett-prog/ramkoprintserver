import type {
  BarcodeElement,
  BarcodeSymbology,
  DataRow,
  LabelDocument,
  LabelElement,
} from '../types/label'
import { resolveDateTime } from './datetime'
import { layoutLabelText } from './elementGeometry'
import { documentForRow } from './intelligent'
import { isFullBleedBorder } from './reflowLabel'
import { resolveBarcodePayload, resolveElementPlainContent, resolveTemplate } from './resolve'
import { mmToDots } from './units'
import { isSquareBarcodeSymbology, renderBarcodeDataUrl } from './barcode'
import { collapseIdenticalRowRuns } from './printQty'
import { renderLabelCanvas } from './exportLabel'
import {
  dataUrlToZplGfa,
  imageElementToZpl,
  textBoxToZplGfa,
  canvasToZplGfa,
} from './zplImage'
import type { PrintRotateDeg } from './printerProfile'

/**
 * Fallback only — when Canvas is unavailable we use Zebra ^A0 (different look).
 * Prefer rasterized TrueType via textBoxToZplGfa so print matches the screen.
 */
const ZPL_FONT_SCALE = 1.55

/** Escape ZPL field data (^FD … ^FS). */
function fd(text: string): string {
  return text.replace(/[\^~]/g, '')
}

function dots(mm: number, dpi: number): number {
  return Math.round(mmToDots(mm, dpi))
}

/** Rough QR module count (incl. quiet) so ^BQ magnification fills the box. */
function qrSideModules(text: string): number {
  const len = text.length
  let modules = 21
  if (len > 14) modules = 25
  if (len > 24) modules = 29
  if (len > 36) modules = 33
  if (len > 48) modules = 37
  if (len > 60) modules = 41
  if (len > 80) modules = 45
  if (len > 100) modules = 49
  if (len > 120) modules = 53
  return modules + 8
}

/**
 * Estimate Code-128-family modules (incl. quiet) so ^BY can fill the designer
 * width. Too-narrow modules (default ^BY2 on a wide box, or ^BY1) smear/fail scan.
 */
function estimateCode128Modules(text: string): number {
  const chars = Math.max(1, text.length)
  // quiet(10×2) + start + data + check + stop — each symbol ≈ 11 modules
  return 20 + (chars + 3) * 11
}

/** Module width in dots (2–10) sized to the element box. */
function byModuleWidth(widthDots: number, text: string): number {
  const n = estimateCode128Modules(text)
  const fitted = Math.floor(Math.max(1, widthDots) / n)
  return Math.max(2, Math.min(10, fitted || 2))
}

/** Bar height leaves room for Zebra human-readable text when enabled. */
function barHeightDots(boxH: number, withText: boolean): number {
  const h = Math.max(20, boxH)
  if (!withText) return h
  // Keep ≥60% for bars so short boxes (e.g. QTY) still scan.
  const textReserve = Math.max(14, Math.round(h * 0.28))
  return Math.max(18, h - textReserve)
}

async function zplForElement(
  el: LabelElement,
  data: DataRow,
  dpi: number,
  doc: LabelDocument,
  xOffsetDots = 0,
  scale = 1,
): Promise<string> {
  const x = dots(el.x * scale, dpi) + xOffsetDots
  const y = dots(el.y * scale, dpi)
  const w = dots(el.w * scale, dpi)
  const h = dots(el.h * scale, dpi)

  if (el.type === 'text' || el.type === 'datetime') {
    const text =
      el.type === 'datetime'
        ? resolveDateTime(el, data)
        : resolveElementPlainContent(el, data)
    const layout = layoutLabelText(el, text, { labelWidthMm: doc.size.w })
    const sizeMm = layout.fontSize
    const fontDots = Math.max(8, dots(sizeMm * scale, dpi))
    // Pad wrap width — screen mm→dots + bold hinting often exceed the box by
    // a few dots and the printer then clips the last letters (e.g. "FRM L"→"R").
    const wrapW = Math.max(
      fontDots,
      dots(layout.wrapW * scale, dpi) +
        (layout.tight
          ? Math.ceil(fontDots * 0.2)
          : Math.max(8, Math.ceil(fontDots * 0.15))),
    )
    const graphic = textBoxToZplGfa({
      x: x + dots(layout.glyphX * scale, dpi),
      y: y + dots(layout.glyphY * scale, dpi),
      w: wrapW,
      h: Math.max(
        Math.round(fontDots * 1.25 * Math.max(1, layout.lines.length)),
        h - dots(layout.glyphY * scale, dpi),
      ),
      text: layout.lines.join('\n'),
      fontSizeDots: fontDots,
      fontFamily: el.fontFamily,
      bold: el.bold,
      italic: el.italic,
      underline: el.underline,
      align: layout.align,
      color: el.color,
      // layoutLabelText already wrapped — re-wrapping at dots width collapses
      // lines (canvas shows 2 lines, printer prints 1 and clips PART DESC).
      rewrap: false,
    })
    if (graphic) return graphic
    // No Canvas (rare) — Zebra built-in font, will not match screen fonts.
    const fontH = Math.max(10, Math.round(fontDots * ZPL_FONT_SCALE))
    const fontW = Math.round(fontH * (el.bold ? 0.65 : 0.58))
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
    const fontH = Math.max(
      8,
      Math.round(dots(el.fontSize * scale, dpi) * ZPL_FONT_SCALE),
    )
    const headH = Math.max(
      8,
      Math.round(
        dots((el.headerFontSize ?? el.fontSize) * scale, dpi) * ZPL_FONT_SCALE,
      ),
    )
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
    // Design chrome — full-label outline is for the canvas, not the stock.
    if (isFullBleedBorder(el, doc.size)) return ''
    const thickness = Math.max(1, dots(el.strokeWidth ?? 0.3, dpi))
    return `^FO${x},${y}^GB${Math.max(1, w)},${Math.max(1, h)},${thickness}^FS`
  }

  if (el.type === 'line') {
    const thickness = Math.max(1, dots(el.strokeWidth ?? 0.4, dpi))
    return `^FO${x},${y}^GB${Math.max(1, w)},${thickness},${thickness}^FS`
  }

  if (el.type === 'barcode') {
    return zplBarcode(el, data, x, y, w, h, doc)
  }

  if (el.type === 'image') {
    return imageElementToZpl(el, dpi, xOffsetDots, scale)
  }

  return ''
}

/**
 * Map designer symbology → ZPL.
 * Prefer rasterizing to ^GFA at the exact designer box (same bwip render as the
 * canvas) so print matches the screen. Native ^BC/^BQ is fallback only.
 */
async function zplBarcode(
  el: BarcodeElement,
  data: DataRow,
  x: number,
  y: number,
  w: number,
  h: number,
  doc: LabelDocument,
): Promise<string> {
  const text = resolveBarcodePayload(el.value, data, doc, el.symbology)
  const withHr = Boolean(el.humanReadable)
  const showText = withHr ? 'Y' : 'N'
  const height = Math.max(20, h)
  const barH = barHeightDots(height, withHr)
  const t = fd(text)
  const by = `^BY${byModuleWidth(w, text)},3,${barH}`
  const square = isSquareBarcodeSymbology(el.symbology)
  const boxW = square ? Math.max(24, Math.min(w, h)) : Math.max(8, w)
  const boxH = square ? boxW : Math.max(8, h)

  // Same bitmap path as the designer / print preview → WYSIWYG.
  if (typeof document !== 'undefined' && text) {
    try {
      const dpi = doc.dpi || 203
      const url = await renderBarcodeDataUrl({
        symbology: el.symbology,
        text,
        widthPx: boxW,
        heightPx: boxH,
        pxPerMm: dpi / 25.4,
        humanReadable: square ? false : withHr,
        fontFamily: el.fontFamily,
      })
      return await dataUrlToZplGfa(x, y, boxW, boxH, url)
    } catch {
      /* fall through to native commands */
    }
  }

  switch (el.symbology as BarcodeSymbology) {
    case 'qrcode':
    case 'gs1qrcode': {
      const modules = qrSideModules(t)
      const mag = Math.max(
        1,
        Math.min(10, Math.round(boxW / modules) || 1),
      )
      return `^FO${x},${y}^BQN,2,${mag}^FDQA,${t}^FS`
    }
    case 'azteccode': {
      const mag = Math.max(1, Math.min(10, Math.round(boxW / 50)))
      return `^FO${x},${y}^B0N,${mag},N,0^FD${t}^FS`
    }
    case 'datamatrix':
    case 'gs1datamatrix':
    case 'hibcdatamatrix': {
      const module = Math.max(2, Math.min(20, Math.round(boxW / 24)))
      return `^FO${x},${y}^BXN,${module},200^FD${t}^FS`
    }
    case 'pdf417': {
      return `^FO${x},${y}^B7N,${Math.max(2, Math.round(h / 20))},5,5,21,N^FD${t}^FS`
    }
    case 'maxicode':
      return `^FO${x},${y}^BD4^FD${t}^FS`
    case 'ean13':
      return `${by}^FO${x},${y}^BEN,${barH},${showText},N^FD${t}^FS`
    case 'ean8':
      return `${by}^FO${x},${y}^B8N,${barH},${showText},N^FD${t}^FS`
    case 'upca':
      return `${by}^FO${x},${y}^BUN,${barH},${showText},N^FD${t}^FS`
    case 'upce':
      return `${by}^FO${x},${y}^B9N,${barH},${showText},N^FD${t}^FS`
    case 'code39':
    case 'code32':
      return `${by}^FO${x},${y}^B3N,N,${barH},${showText},N^FD${t}^FS`
    case 'code93':
      return `${by}^FO${x},${y}^BAN,${barH},${showText},N,N^FD${t}^FS`
    case 'itf14':
    case 'interleaved2of5':
      return `${by}^FO${x},${y}^B2N,${barH},${showText},N,N^FD${t}^FS`
    case 'codabar':
      return `${by}^FO${x},${y}^BKN,N,${barH},${showText},N,A,A^FD${t}^FS`
    case 'msi':
      return `${by}^FO${x},${y}^BMN,B,${barH},${showText},N,N^FD${t}^FS`
    case 'postnet':
      return `${by}^FO${x},${y}^BZN,${barH},${showText},N,0^FD${t}^FS`
    case 'planet':
      return `${by}^FO${x},${y}^BZN,${barH},${showText},N,1^FD${t}^FS`
    case 'onecode':
      return `${by}^FO${x},${y}^BZN,${barH},${showText},N,3^FD${t}^FS`
    case 'gs1-128':
    case 'hibccode128':
      return `${by}^FO${x},${y}^BCN,${barH},${showText},N,N^FD>;${t}^FS`
    case 'code128':
    default:
      return `${by}^FO${x},${y}^BCN,${barH},${showText},N,N^FD${t}^FS`
  }
}

export type ZplLayoutOptions = {
  /** Shift every field to the right (mm) — used for multi-across columns. */
  xOffsetMm?: number
  /** Override ^PW width (mm). Defaults to the single-label width. */
  printWidthMm?: number
  /** Enlarge content vs design (1 = 100%). Does not change ^PW / column pitch. */
  printScale?: number
  /** Identical copies — Zebra reprints the format (avoids huge payloads). */
  printQuantity?: number
  /**
   * Rotate the finished label for the printer only (canvas design unchanged).
   * 90° CW = landscape design on portrait stock.
   */
  printRotate?: PrintRotateDeg
}

function withPrintQuantity(zpl: string, qty: number): string {
  const n = Math.max(1, Math.floor(qty))
  if (n <= 1) return zpl
  return zpl.replace(/\^XZ\s*$/m, `^PQ${n},0,1,Y\n^XZ`)
}

/** Rotate a label bitmap clockwise in 90° steps. */
export function rotateCanvasCw(
  src: HTMLCanvasElement,
  deg: PrintRotateDeg,
): HTMLCanvasElement {
  const turns = ((Math.floor(deg / 90) % 4) + 4) % 4
  if (turns === 0) return src
  let cur = src
  for (let i = 0; i < turns; i++) {
    const next = document.createElement('canvas')
    next.width = cur.height
    next.height = cur.width
    const ctx = next.getContext('2d')
    if (!ctx) return cur
    ctx.translate(next.width, 0)
    ctx.rotate(Math.PI / 2)
    ctx.drawImage(cur, 0, 0)
    cur = next
  }
  return cur
}

/** Body fields for one label cell (no ^XA/^XZ). */
async function documentToZplBody(
  doc: LabelDocument,
  data: DataRow,
  opts: ZplLayoutOptions = {},
): Promise<{ body: string; dpi: number; ll: number; labelW: number }> {
  const filtered = documentForRow(doc, data)
  const dpi = filtered.dpi === 600 ? 600 : filtered.dpi === 300 ? 300 : 203
  const xOff = dots(opts.xOffsetMm ?? 0, dpi)
  const scale = Math.max(0.8, Math.min(2, opts.printScale ?? 1))
  const parts = await Promise.all(
    filtered.elements.map((el) =>
      // Full `doc` for [JT]/[RUNNO] lookup — hideOnPrint only skips drawing.
      zplForElement(el, data, dpi, doc, xOff, scale),
    ),
  )
  return {
    body: parts.filter(Boolean).join('\n'),
    dpi,
    ll: dots(filtered.size.h, dpi),
    labelW: filtered.size.w,
  }
}

/** One label → one ZPL job (^XA … ^XZ). */
export async function documentToZpl(
  doc: LabelDocument,
  data: DataRow,
  opts: ZplLayoutOptions = {},
): Promise<string> {
  const rotate = opts.printRotate ?? 0
  const scale = Math.max(0.8, Math.min(2, opts.printScale ?? 1))
  const dpi = doc.dpi === 600 ? 600 : doc.dpi === 300 ? 300 : 203

  // Whole-label rotate: rasterize WYSIWYG then spin — keeps QR/text upright relative to design.
  if (rotate === 90 || rotate === 180 || rotate === 270) {
    const painted = await renderLabelCanvas(doc, data, dpi, scale)
    const rotated = rotateCanvasCw(painted, rotate)
    const gfa = canvasToZplGfa(0, 0, rotated)
    const zpl = [
      `^XA`,
      `^PW${rotated.width}`,
      `^LL${rotated.height}`,
      `^LH0,0`,
      gfa,
      `^XZ`,
    ].join('\n')
    return withPrintQuantity(zpl, opts.printQuantity ?? 1)
  }

  const { body, ll, labelW } = await documentToZplBody(doc, data, opts)
  const pw = dots(opts.printWidthMm ?? labelW, dpi)
  const zpl = [`^XA`, `^PW${pw}`, `^LL${ll}`, `^LH0,0`, body, `^XZ`].join(
    '\n',
  )
  return withPrintQuantity(zpl, opts.printQuantity ?? 1)
}

export type BatchZplOptions = {
  /** Labels side-by-side across the web (1–4). */
  labelsAcross?: number
  /** Gap between columns (mm). */
  columnGapMm?: number
  /**
   * When the last row has empty right columns, copy the last row into them
   * so both left and right print (same data). Default true.
   */
  fillAcross?: boolean
  /** Content scale vs design (1 = 100%). */
  printScale?: number
  /** Rotate each finished label for the printer. */
  printRotate?: PrintRotateDeg
}

/** Many rows → ZPL jobs; packs `labelsAcross` cells into each ^XA. */
export async function batchToZpl(
  doc: LabelDocument,
  rows: DataRow[],
  opts: BatchZplOptions = {},
): Promise<string> {
  const across = Math.max(1, Math.min(4, Math.round(opts.labelsAcross ?? 1)))
  const gap = Math.max(0, opts.columnGapMm ?? 2)
  const fill = opts.fillAcross !== false
  const printScale = Math.max(0.8, Math.min(2, opts.printScale ?? 1))
  const printRotate = opts.printRotate ?? 0

  if (rows.length === 0) return ''

  // Same data × N copies → one ^XA + ^PQ (printer repeats; browser stays responsive).
  if (across === 1) {
    const runs = collapseIdenticalRowRuns(rows)
    const jobs = await Promise.all(
      runs.map(({ row, qty }) =>
        documentToZpl(doc, row, {
          printScale,
          printQuantity: qty,
          printRotate,
        }),
      ),
    )
    return jobs.join('\n')
  }

  // Multi-across + rotate: paint the frame then rotate once.
  if (printRotate === 90 || printRotate === 180 || printRotate === 270) {
    const { renderPrintPreviewCanvas } = await import('./exportLabel')
    const dpi = doc.dpi === 600 ? 600 : doc.dpi === 300 ? 300 : 203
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
      const frame = await renderPrintPreviewCanvas(doc, chunk, {
        labelsAcross: across,
        columnGapMm: gap,
        printScale,
        dpi,
      })
      const rotated = rotateCanvasCw(frame, printRotate)
      const gfa = canvasToZplGfa(0, 0, rotated)
      jobs.push(
        [
          `^XA`,
          `^PW${rotated.width}`,
          `^LL${rotated.height}`,
          `^LH0,0`,
          gfa,
          `^XZ`,
        ].join('\n'),
      )
    }
    return jobs.join('\n')
  }

  const jobs: string[] = []
  for (let i = 0; i < rows.length; i += across) {
    let chunk = rows.slice(i, i + across)
    if (fill && chunk.length < across) {
      const pad = chunk[chunk.length - 1] ?? rows[rows.length - 1]
      chunk = [...chunk, ...Array.from({ length: across - chunk.length }, () => pad)]
    }
    const printWidthMm = across * doc.size.w + (across - 1) * gap
    const cells = await Promise.all(
      chunk.map((row, col) =>
        documentToZplBody(doc, row, {
          xOffsetMm: col * (doc.size.w + gap),
          printWidthMm,
          printScale,
        }),
      ),
    )
    const cellDpi = cells[0]?.dpi ?? 203
    const ll = cells[0]?.ll ?? dots(doc.size.h, cellDpi)
    const pw = dots(printWidthMm, cellDpi)
    const body = cells
      .map((c) => c.body)
      .filter(Boolean)
      .join('\n')
    jobs.push(
      [`^XA`, `^PW${pw}`, `^LL${ll}`, `^LH0,0`, body, `^XZ`].join('\n'),
    )
  }
  return jobs.join('\n')
}
