import bwipjs from 'bwip-js'
import type { BarcodeSymbology } from '../types/label'

/** Designer symbology ids that differ from the bwip-js encoder (bcid) name. */
const BWIP_ID_OVERRIDES: Partial<Record<BarcodeSymbology, string>> = {
  codabar: 'rationalizedCodabar',
}

export function toBwipId(symbology: BarcodeSymbology): string {
  return BWIP_ID_OVERRIDES[symbology] ?? symbology
}

export async function renderBarcodeDataUrl(opts: {
  symbology: BarcodeSymbology
  text: string
  widthPx: number
  heightPx: number
  humanReadable?: boolean
}): Promise<string> {
  const text = opts.text.trim()
  if (!text) {
    return emptyBarcodeDataUrl(opts.widthPx, opts.heightPx)
  }

  const canvas = document.createElement('canvas')
  try {
    bwipjs.toCanvas(canvas, {
      bcid: toBwipId(opts.symbology),
      text,
      scale: 3,
      height: Math.max(4, opts.heightPx / 8),
      includetext: Boolean(opts.humanReadable),
      textxalign: 'center',
      paddingwidth: 2,
      paddingheight: 2,
      backgroundcolor: 'FFFFFF',
    })
    return canvas.toDataURL('image/png')
  } catch {
    return emptyBarcodeDataUrl(opts.widthPx, opts.heightPx, 'Invalid barcode')
  }
}

function emptyBarcodeDataUrl(w: number, h: number, msg = 'Barcode'): string {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w))
  canvas.height = Math.max(1, Math.round(h))
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#f4f4f4'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.strokeStyle = '#bbb'
    ctx.strokeRect(0.5, 0.5, canvas.width - 1, canvas.height - 1)
    ctx.fillStyle = '#888'
    ctx.font = '12px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(msg, canvas.width / 2, canvas.height / 2)
  }
  return canvas.toDataURL('image/png')
}
