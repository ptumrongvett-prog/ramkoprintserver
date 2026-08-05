import bwipjs from 'bwip-js'
import type { BarcodeSymbology } from '../types/label'
import { DEFAULT_LABEL_FONT_FAMILY } from './barcodeCatalog'
import { normalizeFontFamily } from './textMetrics'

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
 * Linear default boxes become a readable square from the short side,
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

/** Retail / GTIN family — need taller boxes + valid numeric payloads. */
const RETAIL_SYMB: Set<string> = new Set([
  'upca',
  'upce',
  'ean13',
  'ean8',
  'itf14',
])

/**
 * UPC/EAN with BWIPP’s classic HRI: leading digit left of the bars,
 * check digit right, middle digits nestled under shortened data bars.
 * (ITF-14 is retail numeric but not this layout.)
 */
const NATIVE_HRI_SYMB: Set<string> = new Set([
  'upca',
  'upce',
  'ean13',
  'ean8',
])

export function isRetailBarcodeSymbology(symbology: BarcodeSymbology): boolean {
  return RETAIL_SYMB.has(symbology)
}

export function usesNativeRetailHri(symbology: BarcodeSymbology): boolean {
  return NATIVE_HRI_SYMB.has(symbology)
}

/**
 * Realistic default box (mm) per symbology so Add barcode looks like the real
 * mark — not a flat 40×16 strip with clipped digits.
 */
export function defaultBarcodeSizeMm(
  symbology: BarcodeSymbology,
  labelSize?: { w: number; h: number },
): { w: number; h: number } {
  if (isSquareBarcodeSymbology(symbology)) {
    const side = Math.min(22, (labelSize?.w ?? 50) * 0.35, (labelSize?.h ?? 50) * 0.55)
    return { w: Math.max(16, side), h: Math.max(16, side) }
  }
  let w = 48
  let h = 22
  switch (symbology) {
    case 'upca':
    case 'ean13':
      // Natural UPC/EAN + HRI is ~2.2:1 — tall boxes letterbox and look stubby.
      w = 42
      h = 19
      break
    case 'upce':
    case 'ean8':
      w = 28
      h = 16
      break
    case 'itf14':
      w = 52
      h = 24
      break
    case 'pdf417':
    case 'databarstacked':
    case 'databarexpanded':
      w = 50
      h = 20
      break
    case 'postnet':
    case 'planet':
    case 'onecode':
    case 'royalmail':
    case 'auspost':
    case 'kix':
    case 'japanpost':
      w = 50
      h = 12
      break
    default:
      w = 48
      h = 22
  }
  if (labelSize) {
    w = Math.min(w, Math.max(16, labelSize.w - 4))
    h = Math.min(h, Math.max(10, labelSize.h - 4))
  }
  return { w, h }
}

/** True when the payload cannot encode as this retail / picky symbology. */
export function barcodeValueNeedsSample(
  symbology: BarcodeSymbology,
  value: string,
): boolean {
  const t = value.trim()
  if (!t || /\{\{/.test(t)) {
    return isRetailBarcodeSymbology(symbology) || symbology.startsWith('gs1')
  }
  if (isRetailBarcodeSymbology(symbology)) {
    return !/^\d{6,14}$/.test(t.replace(/\s+/g, ''))
  }
  return false
}

/**
 * GTIN check digit (UPC-A / EAN / ITF-14): from the right, odd×3 + even×1.
 * `body` is digits without the check digit.
 */
export function gtinCheckDigit(body: string): string {
  let sum = 0
  for (let i = 0; i < body.length; i++) {
    const n = Number(body[body.length - 1 - i])
    if (!Number.isFinite(n)) return '0'
    sum += i % 2 === 0 ? n * 3 : n
  }
  return String((10 - (sum % 10)) % 10)
}

/**
 * Fix / append the retail check digit so bwip won’t reject the payload.
 * Wrong last digit used to fall back to Code 128 and look totally different.
 * Preserves optional EAN-2/EAN-5 add-on after a space.
 */
export function normalizeRetailBarcodeText(
  symbology: BarcodeSymbology,
  text: string,
): string {
  const trimmed = text.trim()
  if (!trimmed || /\{\{/.test(trimmed)) return trimmed

  const addonMatch = trimmed.match(/^(\d+)\s+(\d{2}|\d{5})$/)
  const primary = addonMatch ? addonMatch[1]! : trimmed.replace(/\s+/g, '')
  const addon = addonMatch ? addonMatch[2]! : ''
  if (!/^\d+$/.test(primary)) return trimmed

  // UPC-E check digit is from the expanded UPC-A — pass 7 digits and let BWIPP compute.
  if (symbology === 'upce') {
    if (primary.length !== 7 && primary.length !== 8) return trimmed
    const fixed = primary.slice(0, 7)
    return addon ? `${fixed} ${addon}` : fixed
  }

  let digits = primary

  // GTIN-13 with leading 0 is the EAN form of a UPC-A — UPC-A only accepts 11/12.
  if (symbology === 'upca' && digits.length === 13 && digits.startsWith('0')) {
    digits = digits.slice(1)
  }

  let bodyLen = 0
  switch (symbology) {
    case 'upca':
      bodyLen = 11
      break
    case 'ean13':
      bodyLen = 12
      break
    case 'ean8':
      bodyLen = 7
      break
    case 'itf14':
      bodyLen = 13
      break
    default:
      return trimmed
  }

  const fullLen = bodyLen + 1
  if (digits.length !== bodyLen && digits.length !== fullLen) {
    return trimmed
  }
  const body = digits.slice(0, bodyLen)
  const fixed = body + gtinCheckDigit(body)
  return addon ? `${fixed} ${addon}` : fixed
}

export function toBwipId(symbology: BarcodeSymbology): string {
  return BWIP_ID_OVERRIDES[symbology] ?? symbology
}

/**
 * Canvas / print raster density. Exact multiple of SCREEN_PX_PER_MM (4) so
 * Konva nearest-neighbor downscale stays on the pixel grid — razor-sharp bars.
 * 16 px/mm ≈ 406 DPI.
 */
export const BARCODE_RENDER_PX_PER_MM = 16

/**
 * Crush anti-aliased greys to pure black/white.
 * Bias toward black so UPC/EAN digit strokes stay solid after downscale.
 */
function hardenMono(
  canvas: HTMLCanvasElement,
  /** Pixels darker than this become black (higher = bolder digits). */
  threshold = 230,
): HTMLCanvasElement {
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i]! + d[i + 1]! + d[i + 2]!) / 3
    const on = v < threshold ? 0 : 255
    d[i] = on
    d[i + 1] = on
    d[i + 2] = on
    d[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

/**
 * Fit source into the box preserving aspect (letterbox). Never squash bars —
 * that made UPC/Code128 look like a flat strip with clipped digits.
 */
function fitContain(
  src: HTMLCanvasElement,
  widthPx: number,
  heightPx: number,
  alignY: 'center' | 'top' = 'center',
  /** Smooth downscale then re-threshold — keeps small HRI digits readable. */
  softDownscale = false,
): HTMLCanvasElement {
  const w = Math.max(1, Math.round(widthPx))
  const h = Math.max(1, Math.round(heightPx))
  if (src.width === w && src.height === h) {
    return softDownscale ? hardenMono(src) : src
  }
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d')
  if (!ctx) return src
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingEnabled = softDownscale
  if (softDownscale) ctx.imageSmoothingQuality = 'high'
  const scale = Math.min(w / src.width, h / src.height)
  const dw = Math.max(1, Math.round(src.width * scale))
  const dh = Math.max(1, Math.round(src.height * scale))
  const dx = Math.round((w - dw) / 2)
  const dy =
    alignY === 'top' ? 0 : Math.round((h - dh) / 2)
  ctx.drawImage(src, dx, dy, dw, dh)
  return softDownscale ? hardenMono(out) : out
}

/**
 * Halve → harden → final fit. Multi-step downscale keeps 1-bit edges
 * razor-sharp (single soft shrink turns fine digits into mush).
 */
function crispenFit(
  src: HTMLCanvasElement,
  widthPx: number,
  heightPx: number,
  alignY: 'center' | 'top' = 'top',
): HTMLCanvasElement {
  let cur = hardenMono(src)
  const tw = Math.max(1, Math.round(widthPx))
  const th = Math.max(1, Math.round(heightPx))
  while (cur.width > tw * 2.25 || cur.height > th * 2.25) {
    const nw = Math.max(tw, Math.round(cur.width / 2))
    const nh = Math.max(th, Math.round(cur.height / 2))
    if (nw === cur.width && nh === cur.height) break
    cur = fitContain(cur, nw, nh, alignY, true)
  }
  return fitContain(cur, tw, th, alignY, true)
}

/** Draw HR text with letter-spacing so digits don’t look stuck together. */
function drawHrText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  fontPx: number,
  maxWidth: number,
  fontFamily: string,
) {
  const family = normalizeFontFamily(fontFamily || DEFAULT_LABEL_FONT_FAMILY)
  let size = fontPx
  ctx.fillStyle = '#000000'
  ctx.textBaseline = 'middle'
  const gap = () => Math.max(1.5, size * 0.12)

  const measureSpaced = (s: number) => {
    ctx.font = `600 ${s}px ${family}`
    let w = 0
    for (let i = 0; i < text.length; i++) {
      w += ctx.measureText(text[i]!).width
      if (i < text.length - 1) w += gap()
    }
    return w
  }

  while (size > 8 && measureSpaced(size) > maxWidth) size -= 1

  ctx.font = `600 ${size}px ${family}`
  const total = measureSpaced(size)
  let x = cx - total / 2
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    const cw = ctx.measureText(ch).width
    ctx.fillText(ch, x, cy)
    x += cw + (i < text.length - 1 ? gap() : 0)
  }
}

/**
 * Bars from bwip (no text) + our own font underneath.
 * Matches canvas / preview / ZPL ^GFA at exact box size.
 */
function composeLinearWithHr(
  bars: HTMLCanvasElement,
  text: string,
  targetW: number,
  targetH: number,
  fontFamily?: string,
): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = targetW
  out.height = targetH
  const ctx = out.getContext('2d')
  if (!ctx) return fitContain(bars, targetW, targetH)

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, targetW, targetH)

  // Keep a readable digit band without starving the bars.
  const textBand = Math.max(18, Math.min(32, Math.round(targetH * 0.22)))
  const gap = Math.max(3, Math.round(targetH * 0.04))
  const barAreaH = Math.max(12, targetH - textBand - gap)

  ctx.imageSmoothingEnabled = false
  const scale = Math.min(targetW / bars.width, barAreaH / bars.height)
  const dw = Math.max(1, Math.round(bars.width * scale))
  const dh = Math.max(1, Math.round(bars.height * scale))
  const dx = Math.round((targetW - dw) / 2)
  const dy = Math.round((barAreaH - dh) / 2)
  ctx.drawImage(bars, dx, dy, dw, dh)

  const fontPx = Math.max(11, Math.min(Math.round(textBand * 0.85), 26))
  drawHrText(
    ctx,
    text,
    targetW / 2,
    barAreaH + gap + textBand / 2,
    fontPx,
    targetW * 0.94,
    fontFamily || DEFAULT_LABEL_FONT_FAMILY,
  )
  return out
}

/** Clear UI sans — OCR-B from bwip was unreadable at small sizes (esp. “8”). */
const RETAIL_DIGIT_FONT =
  '"Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif'

type InkBounds = {
  minX: number
  maxX: number
  minY: number
  maxY: number
  shortBottom: number
}

function findInkBounds(canvas: HTMLCanvasElement): InkBounds | null {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const { data, width, height } = ctx.getImageData(
    0,
    0,
    canvas.width,
    canvas.height,
  )
  let minX = width
  let maxX = 0
  let minY = height
  let maxY = 0
  const colMaxY = new Int32Array(width).fill(-1)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (data[i]! >= 140) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (y > colMaxY[x]!) colMaxY[x] = y
    }
  }
  if (maxX < minX || maxY < minY) return null
  const shorts: number[] = []
  for (let x = minX; x <= maxX; x++) {
    const cy = colMaxY[x]!
    if (cy >= 0 && cy < maxY - 1) shorts.push(cy)
  }
  shorts.sort((a, b) => a - b)
  const shortBottom = shorts.length
    ? shorts[Math.floor(shorts.length * 0.5)]!
    : maxY - Math.max(6, Math.round((maxY - minY) * 0.14))
  return { minX, maxX, minY, maxY, shortBottom }
}

/**
 * Draw UPC/EAN digits with a clean sans font into the guard-bar notches.
 * Call after bars are fitted — digits are never downscaled through OCR-B.
 */
function drawRetailDigits(
  canvas: HTMLCanvasElement,
  digits: string,
  symbology: BarcodeSymbology,
  fontFamily?: string,
) {
  const bounds = findInkBounds(canvas)
  if (!bounds) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const d = digits.replace(/\D/g, '')
  const barW = bounds.maxX - bounds.minX + 1
  const notchH = Math.max(8, bounds.maxY - bounds.shortBottom)
  const fontPx = Math.max(
    11,
    Math.min(Math.round(notchH * 0.78), Math.round(barW * 0.06)),
  )
  const family = normalizeFontFamily(
    fontFamily || RETAIL_DIGIT_FONT || DEFAULT_LABEL_FONT_FAMILY,
  )
  // Sit low in the notch (near guard-bar bottoms) so digits clear the short bars.
  const cy = Math.min(
    bounds.maxY - Math.max(1, fontPx * 0.12),
    bounds.shortBottom + notchH * 0.82,
  )
  const mod = barW / 95

  ctx.fillStyle = '#000000'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.imageSmoothingEnabled = true

  const paint = (ch: string, x: number, size = fontPx) => {
    ctx.font = `700 ${size}px ${family}`
    ctx.fillText(ch, x, cy)
  }

  if (symbology === 'upca' && d.length >= 12) {
    // 1 + 5 + 5 + 1 — outer digits same size so “8” stays readable.
    paint(d[0]!, bounds.minX - mod * 3.4)
    for (let i = 0; i < 5; i++) {
      paint(d[1 + i]!, bounds.minX + (3 + 7 + i * 7 + 3.5) * mod)
    }
    for (let i = 0; i < 5; i++) {
      paint(d[6 + i]!, bounds.minX + (50 + i * 7 + 3.5) * mod)
    }
    paint(d[11]!, bounds.maxX + mod * 3.4)
    return
  }

  if (symbology === 'ean13' && d.length >= 13) {
    // EAN-13 modules are 95 wide like UPC; first digit outside, 6+6 under.
    const eanMod = barW / 95
    paint(d[0]!, bounds.minX - eanMod * 3.4)
    for (let i = 0; i < 6; i++) {
      paint(d[1 + i]!, bounds.minX + (3 + i * 7 + 3.5) * eanMod)
    }
    for (let i = 0; i < 6; i++) {
      paint(d[7 + i]!, bounds.minX + (50 + i * 7 + 3.5) * eanMod)
    }
    return
  }

  if (symbology === 'ean8' && d.length >= 8) {
    const m = barW / 67
    for (let i = 0; i < 4; i++) {
      paint(d[i]!, bounds.minX + (3 + i * 7 + 3.5) * m)
    }
    for (let i = 0; i < 4; i++) {
      paint(d[4 + i]!, bounds.minX + (36 + i * 7 + 3.5) * m)
    }
    return
  }

  if (symbology === 'upce' && d.length >= 8) {
    const m = barW / 51
    paint(d[0]!, bounds.minX - m * 3.2)
    for (let i = 0; i < 6; i++) {
      paint(d[1 + i]!, bounds.minX + (3 + i * 7 + 3.5) * m)
    }
    paint(d[7]!, bounds.maxX + m * 3.2)
  }
}

function renderBwipBars(
  symbology: BarcodeSymbology,
  text: string,
  targetW: number,
  targetH: number,
  square: boolean,
  sidePx: number,
  opts?: { includetext?: boolean; heightMm?: number },
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  const includeText = Boolean(opts?.includetext)
  const nativeHri = includeText && usesNativeRetailHri(symbology)
  // Oversample modules; crispenFit / hardenMono collapses to 1-bit afterward.
  const scale = square
    ? Math.max(4, Math.min(20, Math.round(sidePx / 16)))
    : Math.max(nativeHri ? 8 : 4, Math.min(20, Math.round(targetW / 36)))
  const bwipOpts: Parameters<typeof bwipjs.toCanvas>[1] = {
    bcid: toBwipId(symbology),
    text,
    scale,
    includetext: includeText,
    // Side pad for UPC/EAN outer digits (8 … 3) in the quiet zone.
    paddingwidth: nativeHri ? 14 : 1,
    // Extra bottom pad so lowered HRI digits are not clipped.
    paddingheight: nativeHri ? 4 : includeText ? 2 : 1,
    backgroundcolor: 'FFFFFF',
  }
  if (!square) {
    // bwip `height` is short-bar height in millimeters (not pixels).
    const mm = opts?.heightMm ?? 12
    bwipOpts.height = Math.max(6, Math.min(28, mm))
  }
  if (includeText) {
    if (nativeHri) {
      // Deeper notches + invisible placeholder text; we paint digits lower ourselves.
      bwipOpts.textsize = 9
      bwipOpts.textcolor = 'FFFFFF'
      bwipOpts.guarddescent = 8
    } else {
      bwipOpts.textxalign = 'center'
    }
  }
  bwipjs.toCanvas(canvas, bwipOpts)
  return hardenMono(canvas)
}

export async function renderBarcodeDataUrl(opts: {
  symbology: BarcodeSymbology
  text: string
  widthPx: number
  heightPx: number
  humanReadable?: boolean
  fontFamily?: string
  /** Pixels per mm used for widthPx/heightPx — drives bwip bar height in mm. */
  pxPerMm?: number
}): Promise<string> {
  const raw = opts.text.trim()
  // UPC/EAN reject a wrong check digit — fix it so we never fall back to Code 128.
  const text = isRetailBarcodeSymbology(opts.symbology)
    ? normalizeRetailBarcodeText(opts.symbology, raw)
    : raw
  const square = isSquareBarcodeSymbology(opts.symbology)
  const targetW = Math.max(1, Math.round(opts.widthPx))
  const targetH = Math.max(
    1,
    Math.round(square ? Math.min(opts.widthPx, opts.heightPx) : opts.heightPx),
  )
  const sidePx = Math.max(32, Math.min(targetW, targetH))
  const pxPerMm = Math.max(1, opts.pxPerMm ?? BARCODE_RENDER_PX_PER_MM)
  const heightMm = targetH / pxPerMm
  const showText = !square && Boolean(opts.humanReadable)
  // UPC/EAN: bwip draws the classic outer digits + notched guard bars.
  const nativeRetailText = showText && usesNativeRetailHri(opts.symbology)
  const retail = isRetailBarcodeSymbology(opts.symbology)

  if (!text) {
    return emptyBarcodeDataUrl(
      square ? sidePx : targetW,
      square ? sidePx : targetH,
    )
  }

  try {
    const bars = renderBwipBars(
      opts.symbology,
      text,
      targetW,
      targetH,
      square,
      sidePx,
      {
        includetext: nativeRetailText,
        // Short-bar height; guarddescent + HRI add the notch/digit band.
        heightMm: nativeRetailText ? heightMm * 0.78 : heightMm * 0.72,
      },
    )
    if (nativeRetailText) {
      const fitted = crispenFit(bars, targetW, targetH, 'top')
      drawRetailDigits(fitted, text, opts.symbology, opts.fontFamily)
      // Mild threshold keeps digit counters (holes in 8/0/6/9) open.
      return hardenMono(fitted, 160).toDataURL('image/png')
    }
    if (showText) {
      return hardenMono(
        composeLinearWithHr(
          bars,
          text,
          targetW,
          targetH,
          opts.fontFamily,
        ),
      ).toDataURL('image/png')
    }
    return crispenFit(
      bars,
      square ? sidePx : targetW,
      square ? sidePx : targetH,
      'center',
    ).toDataURL('image/png')
  } catch {
    // Never morph UPC/EAN into Code 128 — that looked like a “broken” barcode.
    if (!retail && opts.symbology !== 'code128') {
      try {
        const fallback = document.createElement('canvas')
        bwipjs.toCanvas(fallback, {
          bcid: 'code128',
          text,
          scale: Math.max(3, Math.min(16, Math.round(targetW / 48))),
          height: Math.max(6, Math.min(28, heightMm * 0.72)),
          includetext: false,
          paddingwidth: 1,
          paddingheight: 1,
          backgroundcolor: 'FFFFFF',
        })
        if (showText) {
          return hardenMono(
            composeLinearWithHr(
              fallback,
              text,
              targetW,
              targetH,
              opts.fontFamily,
            ),
          ).toDataURL('image/png')
        }
        return crispenFit(fallback, targetW, targetH, 'center').toDataURL(
          'image/png',
        )
      } catch {
        /* fall through */
      }
    }
    return emptyBarcodeDataUrl(
      square ? sidePx : targetW,
      square ? sidePx : targetH,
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
