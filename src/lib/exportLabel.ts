import { PDFDocument } from 'pdf-lib'
import type { DataRow, LabelDocument, LabelElement } from '../types/label'
import { renderBarcodeDataUrl } from './barcode'
import { resolveDateTime } from './datetime'
import { layoutLabelText } from './elementGeometry'
import { documentForRow } from './intelligent'
import { isFullBleedBorder } from './reflowLabel'
import { measureTextBox, normalizeFontFamily } from './textMetrics'
import { mmToDots } from './units'
import { resolveBarcodePayload, resolveElementPlainContent, resolveTemplate } from './resolve'
import { buildRowData } from './serial'

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

async function drawElement(
  ctx: CanvasRenderingContext2D,
  el: LabelElement,
  data: DataRow,
  dpi: number,
  doc: LabelDocument,
  scale = 1,
) {
  if (el.type === 'rect' && isFullBleedBorder(el, doc.size)) return

  const x = mmToDots(el.x * scale, dpi)
  const y = mmToDots(el.y * scale, dpi)
  const w = mmToDots(el.w * scale, dpi)
  const h = mmToDots(el.h * scale, dpi)

  ctx.save()
  if (el.rotation) {
    ctx.translate(x + w / 2, y + h / 2)
    ctx.rotate((el.rotation * Math.PI) / 180)
    ctx.translate(-(x + w / 2), -(y + h / 2))
  }

  if (el.type === 'text' || el.type === 'datetime') {
    const text =
      el.type === 'datetime'
        ? resolveDateTime(el, data)
        : resolveElementPlainContent(el, data)
    const layout = layoutLabelText(el, text, { labelWidthMm: doc.size.w })
    const fontPx = mmToDots(layout.fontSize * scale, dpi)
    const weight = el.bold ? '700' : '400'
    const style = el.italic ? 'italic' : 'normal'
    const family = normalizeFontFamily(el.fontFamily)
    const metricsStyle = {
      fontFamily: el.fontFamily,
      bold: el.bold,
      italic: el.italic,
    }
    ctx.fillStyle = el.color || '#000'
    ctx.font = `${style} ${weight} ${fontPx}px ${family}`
    ctx.textBaseline = 'top'
    ctx.textAlign = layout.align
    const wrapW = Math.max(1, mmToDots(layout.wrapW * scale, dpi))
    const originX = layout.tight
      ? mmToDots((el.x + layout.glyphX) * scale, dpi)
      : layout.align === 'center'
        ? x + wrapW / 2
        : layout.align === 'right'
          ? x + wrapW
          : x
    const originY = layout.tight
      ? mmToDots((el.y + layout.glyphY) * scale, dpi)
      : mmToDots((el.y + layout.glyphY) * scale, dpi)
    const lineH = fontPx
    for (let i = 0; i < layout.lines.length; i++) {
      const ly = originY + i * lineH
      const line = layout.lines[i]!
      ctx.fillText(line, originX, ly)
      if (el.underline) {
        const textW = Math.min(
          mmToDots(
            measureTextBox(line, layout.fontSize, metricsStyle).w * scale,
            dpi,
          ),
          wrapW,
        )
        const left =
          layout.align === 'center'
            ? originX - textW / 2
            : layout.align === 'right'
              ? originX - textW
              : originX
        ctx.strokeStyle = el.color || '#000'
        ctx.lineWidth = Math.max(1, fontPx / 12)
        ctx.beginPath()
        ctx.moveTo(left, ly + fontPx + 1)
        ctx.lineTo(left + textW, ly + fontPx + 1)
        ctx.stroke()
      }
    }
  } else if (el.type === 'rect') {
    if (el.fill && el.fill !== 'transparent') {
      ctx.fillStyle = el.fill
      ctx.fillRect(x, y, w, h)
    }
    if (el.stroke) {
      ctx.strokeStyle = el.stroke
      ctx.lineWidth = mmToDots((el.strokeWidth ?? 0.3) * scale, dpi)
      ctx.strokeRect(x, y, w, h)
    }
  } else if (el.type === 'line') {
    ctx.strokeStyle = el.stroke || '#000'
    ctx.lineWidth = mmToDots((el.strokeWidth ?? 0.4) * scale, dpi)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + w, y)
    ctx.stroke()
  } else if (el.type === 'barcode') {
    const text = resolveBarcodePayload(el.value, data, doc, el.symbology)
    const url = await renderBarcodeDataUrl({
      symbology: el.symbology,
      text,
      widthPx: w,
      heightPx: h,
      pxPerMm: dpi / 25.4,
      humanReadable: el.humanReadable,
      fontFamily: el.fontFamily,
    })
    const img = await loadImage(url)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(img, x, y, w, h)
  } else if (el.type === 'image' && el.src) {
    try {
      const img = await loadImage(el.src)
      ctx.drawImage(img, x, y, w, h)
    } catch {
      ctx.strokeStyle = '#999'
      ctx.strokeRect(x, y, w, h)
    }
  }

  ctx.restore()
}

export async function renderLabelCanvas(
  doc: LabelDocument,
  data?: DataRow,
  dpi = doc.dpi,
  scale = 1,
): Promise<HTMLCanvasElement> {
  const row = data ?? buildRowData(doc, undefined, 0)
  const filtered = documentForRow(doc, row)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(mmToDots(filtered.size.w, dpi))
  canvas.height = Math.round(mmToDots(filtered.size.h, dpi))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not get canvas context')

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  const s = Math.max(0.8, Math.min(2, scale))
  for (const el of filtered.elements) {
    // Resolve [NAME] tokens against the full doc so hide-on-print fields
    // (e.g. JT / RUNNO) still feed barcode formulas.
    await drawElement(ctx, el, row, dpi, doc, s)
  }
  return canvas
}

export type PrintPreviewLayout = {
  labelsAcross?: number
  columnGapMm?: number
  printScale?: number
  dpi?: number
}

/**
 * One printer frame: 1–N labels across, matching print settings
 * (scale, column gap, no full-bleed design border).
 */
export async function renderPrintPreviewCanvas(
  doc: LabelDocument,
  rows: DataRow[],
  layout: PrintPreviewLayout = {},
): Promise<HTMLCanvasElement> {
  const across = Math.max(1, Math.min(4, Math.round(layout.labelsAcross ?? 1)))
  const gap = Math.max(0, layout.columnGapMm ?? 2)
  const scale = Math.max(0.8, Math.min(2, layout.printScale ?? 1))
  const dpi =
    layout.dpi === 600 || layout.dpi === 300 || layout.dpi === 203
      ? layout.dpi
      : doc.dpi === 600
        ? 600
        : doc.dpi === 300
          ? 300
          : 203

  let chunk = rows.slice(0, across)
  if (chunk.length === 0) {
    chunk = [buildRowData(doc, undefined, 0)]
  }
  while (chunk.length < across) {
    chunk.push(chunk[chunk.length - 1]!)
  }

  const frameWmm = across * doc.size.w + (across - 1) * gap
  const frameHmm = doc.size.h
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(mmToDots(frameWmm, dpi))
  canvas.height = Math.round(mmToDots(frameHmm, dpi))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not get canvas context')

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  // Light guides so dual-column cells are obvious
  if (across > 1) {
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'
    ctx.lineWidth = 1
    for (let col = 1; col < across; col++) {
      const gx = Math.round(mmToDots(col * doc.size.w + (col - 1) * gap + gap / 2, dpi))
      ctx.beginPath()
      ctx.moveTo(gx, 0)
      ctx.lineTo(gx, canvas.height)
      ctx.stroke()
    }
  }

  for (let col = 0; col < across; col++) {
    const row = chunk[col]!
    const filtered = documentForRow(doc, row)
    const x0 = mmToDots(col * (doc.size.w + gap), dpi)
    ctx.save()
    ctx.translate(x0, 0)
    for (const el of filtered.elements) {
      await drawElement(ctx, el, row, dpi, doc, scale)
    }
    ctx.restore()
  }

  return canvas
}

export async function exportPng(
  doc: LabelDocument,
  data?: DataRow,
): Promise<Blob> {
  const canvas = await renderLabelCanvas(doc, data)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))),
      'image/png',
    )
  })
}

function blobToUint8(blob: Blob): Promise<Uint8Array> {
  return blob.arrayBuffer().then((buf) => new Uint8Array(buf))
}

function pdfBytesToBlob(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return new Blob([copy], { type: 'application/pdf' })
}

export async function exportPdf(
  doc: LabelDocument,
  data?: DataRow,
): Promise<Blob> {
  const canvas = await renderLabelCanvas(doc, data)
  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('PDF raster failed'))),
      'image/png',
    )
  })
  const png = await blobToUint8(pngBlob)

  const pdf = await PDFDocument.create()
  const pageW = (doc.size.w / 25.4) * 72
  const pageH = (doc.size.h / 25.4) * 72
  const page = pdf.addPage([pageW, pageH])
  const image = await pdf.embedPng(png)
  page.drawImage(image, { x: 0, y: 0, width: pageW, height: pageH })
  return pdfBytesToBlob(await pdf.save())
}

/** One PDF page per data row. */
export async function exportBatchPdf(
  doc: LabelDocument,
  rows: DataRow[],
): Promise<Blob> {
  if (rows.length === 0) throw new Error('No rows to export')
  const pdf = await PDFDocument.create()
  const pageW = (doc.size.w / 25.4) * 72
  const pageH = (doc.size.h / 25.4) * 72

  for (const row of rows) {
    const canvas = await renderLabelCanvas(doc, row)
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error('Batch raster failed')),
        'image/png',
      )
    })
    const png = await blobToUint8(pngBlob)
    const image = await pdf.embedPng(png)
    const page = pdf.addPage([pageW, pageH])
    page.drawImage(image, { x: 0, y: 0, width: pageW, height: pageH })
  }

  return pdfBytesToBlob(await pdf.save())
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function downloadText(text: string, filename: string) {
  downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), filename)
}

export type SaveFileOptions = {
  /** e.g. label size folder `4x2` under templates\ */
  subfolder?: string
  category?: import('./fileArchive').FileCategory
}

/**
 * Prefer writing to \\FS01\production\RamkoPrintServer via the local bridge.
 * Falls back to the browser Downloads folder if the share/bridge is unavailable.
 */
export async function saveBlob(
  blob: Blob,
  filename: string,
  opts?: SaveFileOptions,
): Promise<{ path: string; via: 'share' | 'download' }> {
  try {
    const { persistBlobToShare } = await import('./fileArchive')
    const path = await persistBlobToShare(blob, filename, {
      category: opts?.category,
      subfolder: opts?.subfolder,
    })
    return { path, via: 'share' }
  } catch {
    downloadBlob(blob, filename)
    return { path: filename, via: 'download' }
  }
}

export async function saveText(
  text: string,
  filename: string,
  opts?: SaveFileOptions,
): Promise<{ path: string; via: 'share' | 'download' }> {
  return saveBlob(
    new Blob([text], { type: 'text/plain;charset=utf-8' }),
    filename,
    opts,
  )
}
