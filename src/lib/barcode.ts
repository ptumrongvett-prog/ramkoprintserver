import bwipjs from 'bwip-js'
import type { BarcodeSymbology } from '../types/label'

/** Designer symbology ids that differ from the bwip-js encoder (bcid) name. */
const BWIP_ID_OVERRIDES: Partial<Record<BarcodeSymbology, string>> = {
  codabar: 'rationalizedCodabar',
}

/** Must stay square on canvas / print (QR, Data Matrix, Aztec, MaxiCode). */
const SQUARE_SYMB: Set<string> = new Set([
  'qrcode',
  'gs1qrcode',
  'datamatrix',
  'gs1datamatrix',
  'hibcdatamatrix',
  'azteccode',
  'maxicode',
])

export function isSquareBarcodeSymbology(symbology: BarcodeSymbology): boolean {
  return SQUARE_SYMB.has(symbology)
}

/**
 * Force equal W/H for square symbologies.
 * Linear default boxes (e.g. 40×16) become a readable square from the short side,
 * not a stretched rectangle.
 */
export function squareBarcodeSize(
  symbology: BarcodeSymbology,
  w: number,
  h: number,
): { w: number; h: number } {
  if (!isSquareBarcodeSymbology(symbology)) return { w, h }
  const short = Math.min(w, h)
  const long = Math.max(w, h)
  const ratio = long / Math.max(0.1, short)
  // Was a wide linear strip → grow a bit from the short side; else average.
  const side =
    ratio > 1.35
      ? Math.max(14, Math.min(32, short * 1.25))
      : Math.max(8, (w + h) / 2)
  return { w: side, h: side }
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
  const square = isSquareBarcodeSymbology(opts.symbology)
  const sidePx = Math.max(32, Math.round(Math.min(opts.widthPx, opts.heightPx)))
  if (!text) {
    return emptyBarcodeDataUrl(
      square ? sidePx : opts.widthPx,
      square ? sidePx : opts.heightPx,
    )
  }

  const canvas = document.createElement('canvas')
  try {
    const bwipOpts: Parameters<typeof bwipjs.toCanvas>[1] = {
      bcid: toBwipId(opts.symbology),
      text,
      scale: square
        ? Math.max(2, Math.min(8, Math.round(sidePx / 40)))
        : 3,
      includetext: square ? false : Boolean(opts.humanReadable),
      textxalign: 'center',
      paddingwidth: 2,
      paddingheight: 2,
      backgroundcolor: 'FFFFFF',
    }
    // Linear barcodes use bwip height (mm-ish); square 2D codes use scale only.
    if (!square) {
      bwipOpts.height = Math.max(4, opts.heightPx / 8)
    }
    bwipjs.toCanvas(canvas, bwipOpts)
    return canvas.toDataURL('image/png')
  } catch {
    // Picky symbologies (DataBar, EAN…) reject free text — retry Code 128.
    if (opts.symbology !== 'code128') {
      try {
        const fallback = document.createElement('canvas')
        bwipjs.toCanvas(fallback, {
          bcid: 'code128',
          text,
          scale: 3,
          height: Math.max(4, opts.heightPx / 8),
          includetext: Boolean(opts.humanReadable),
          textxalign: 'center',
          paddingwidth: 2,
          paddingheight: 2,
          backgroundcolor: 'FFFFFF',
        })
        return fallback.toDataURL('image/png')
      } catch {
        /* fall through */
      }
    }
    return emptyBarcodeDataUrl(
      square ? sidePx : opts.widthPx,
      square ? sidePx : opts.heightPx,
      'Invalid barcode',
    )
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
