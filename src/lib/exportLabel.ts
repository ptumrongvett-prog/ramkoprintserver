import { PDFDocument } from 'pdf-lib'
import type { DataRow, LabelDocument, LabelElement } from '../types/label'
import { renderBarcodeDataUrl } from './barcode'
import { resolveDateTime } from './datetime'
import { documentForRow } from './intelligent'
import { normalizeFontFamily } from './textMetrics'
import { mmToDots } from './units'
import { resolveTemplate } from './resolve'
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
) {
  const x = mmToDots(el.x, dpi)
  const y = mmToDots(el.y, dpi)
  const w = mmToDots(el.w, dpi)
  const h = mmToDots(el.h, dpi)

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
        : resolveTemplate(el.value, data)
    const fontPx = mmToDots(el.fontSize, dpi)
    const weight = el.bold ? '700' : '400'
    const style = el.italic ? 'italic' : 'normal'
    ctx.fillStyle = el.color || '#000'
    ctx.font = `${style} ${weight} ${fontPx}px ${normalizeFontFamily(el.fontFamily)}`
    ctx.textBaseline = 'top'
    ctx.textAlign = el.align || 'left'
    const tx =
      el.align === 'center' ? x + w / 2 : el.align === 'right' ? x + w : x
    ctx.fillText(text, tx, y, w)
    if (el.underline) {
      const metrics = ctx.measureText(text)
      const textW = Math.min(metrics.width, w)
      const left =
        el.align === 'center'
          ? tx - textW / 2
          : el.align === 'right'
            ? tx - textW
            : tx
      ctx.strokeStyle = el.color || '#000'
      ctx.lineWidth = Math.max(1, fontPx / 12)
      ctx.beginPath()
      ctx.moveTo(left, y + fontPx + 1)
      ctx.lineTo(left + textW, y + fontPx + 1)
      ctx.stroke()
    }
  } else if (el.type === 'rect') {
    if (el.fill && el.fill !== 'transparent') {
      ctx.fillStyle = el.fill
      ctx.fillRect(x, y, w, h)
    }
    if (el.stroke) {
      ctx.strokeStyle = el.stroke
      ctx.lineWidth = mmToDots(el.strokeWidth ?? 0.3, dpi)
      ctx.strokeRect(x, y, w, h)
    }
  } else if (el.type === 'line') {
    ctx.strokeStyle = el.stroke || '#000'
    ctx.lineWidth = mmToDots(el.strokeWidth ?? 0.4, dpi)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + w, y)
    ctx.stroke()
  } else if (el.type === 'barcode') {
    const text = resolveTemplate(el.value, data)
    const url = await renderBarcodeDataUrl({
      symbology: el.symbology,
      text,
      widthPx: w,
      heightPx: h,
      humanReadable: el.humanReadable,
    })
    const img = await loadImage(url)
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

  for (const el of filtered.elements) {
    await drawElement(ctx, el, row, dpi)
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
