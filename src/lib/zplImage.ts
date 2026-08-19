import type { ImageElement } from '../types/label'
import { normalizeFontFamily } from './textMetrics'
import { mmToDots } from './units'
import { wrapCanvasText } from './wrapText'

/** Convert a filled canvas into a ZPL ^GFA field. */
export function canvasToZplGfa(
  x: number,
  y: number,
  canvas: HTMLCanvasElement,
): string {
  const width = canvas.width
  const height = canvas.height
  const ctx = canvas.getContext('2d')
  if (!ctx || width < 1 || height < 1) return placeholder(x, y)

  const { data } = ctx.getImageData(0, 0, width, height)
  const bytesPerRow = Math.ceil(width / 8)
  const total = bytesPerRow * height
  const bytes = new Uint8Array(total)

  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = (row * width + col) * 4
      const r = data[i]!
      const g = data[i + 1]!
      const b = data[i + 2]!
      const a = data[i + 3]!
      // ZPL: bit 1 = black. Slightly softer threshold helps JPEG logos.
      const lum = (r * 299 + g * 587 + b * 114) / 1000
      const black = a > 128 && lum < 180
      if (black) {
        const byteIndex = row * bytesPerRow + (col >> 3)
        bytes[byteIndex]! |= 0x80 >> (col & 7)
      }
    }
  }

  let hex = ''
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).toUpperCase().padStart(2, '0')
  }

  return `^FO${x},${y}^GFA,${total},${total},${bytesPerRow},${hex}^FS`
}

/**
 * Rasterize a data-URL into a ZPL ^GFA field at an exact dot size.
 * Stretches to fill `w`×`h` so print matches the designer box.
 * Downscales with smoothing (logos stay sharp); upscales without blur.
 */
export async function dataUrlToZplGfa(
  x: number,
  y: number,
  w: number,
  h: number,
  src: string,
): Promise<string> {
  const width = Math.max(1, Math.round(w))
  const height = Math.max(1, Math.round(h))
  try {
    const img = await loadImage(src)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return placeholder(x, y)

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)

    const srcW = Math.max(1, img.naturalWidth || img.width)
    const srcH = Math.max(1, img.naturalHeight || img.height)
    const downscaling = srcW > width * 1.25 || srcH > height * 1.25

    if (downscaling) {
      // High-quality shrink then 1-bit threshold — avoids jagged logos.
      ctx.imageSmoothingEnabled = true
      try {
        ;(ctx as CanvasRenderingContext2D & { imageSmoothingQuality?: string }).imageSmoothingQuality =
          'high'
      } catch {
        /* older browsers */
      }
      // Draw via an intermediate 2× buffer for cleaner edges on thermal.
      const mid = document.createElement('canvas')
      mid.width = width * 2
      mid.height = height * 2
      const mctx = mid.getContext('2d')
      if (mctx) {
        mctx.fillStyle = '#ffffff'
        mctx.fillRect(0, 0, mid.width, mid.height)
        mctx.imageSmoothingEnabled = true
        try {
          ;(mctx as CanvasRenderingContext2D & { imageSmoothingQuality?: string }).imageSmoothingQuality =
            'high'
        } catch {
          /* ignore */
        }
        mctx.drawImage(img, 0, 0, mid.width, mid.height)
        ctx.imageSmoothingEnabled = true
        ctx.drawImage(mid, 0, 0, width, height)
      } else {
        ctx.drawImage(img, 0, 0, width, height)
      }
    } else {
      // Upscale / near 1:1 — nearest neighbor keeps hard logo edges.
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(img, 0, 0, width, height)
    }
    return canvasToZplGfa(x, y, canvas)
  } catch {
    return placeholder(x, y)
  }
}

export type TextToZplOpts = {
  x: number
  y: number
  w: number
  h: number
  text: string
  /** Font size in printer dots (already scaled). */
  fontSizeDots: number
  fontFamily?: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  align?: 'left' | 'center' | 'right'
  color?: string
  /**
   * When false, paint `text` line breaks as-is (tight / pre-wrapped layout).
   * Default true re-wraps to `w` — can mid-split words if `w` is slightly short.
   */
  rewrap?: boolean
}

/**
 * Paint text with the same browser font stack as the canvas, then emit ^GFA.
 * Falls back to empty string when Canvas is unavailable (caller uses ^A0).
 */
export function textBoxToZplGfa(opts: TextToZplOpts): string {
  if (typeof document === 'undefined') return ''
  const text = opts.text
  if (!text) return ''

  const width = Math.max(1, Math.round(opts.w))
  const fontPx = Math.max(8, Math.round(opts.fontSizeDots))

  // Measure wrap first so the GFA canvas is tall enough for every line
  // (designer does not clip wrapped text to the stored box height).
  const measureCanvas = document.createElement('canvas')
  const measureCtx = measureCanvas.getContext('2d')
  if (!measureCtx) return ''
  const weight = opts.bold ? 'bold' : 'normal'
  const style = opts.italic ? 'italic' : 'normal'
  const family = normalizeFontFamily(opts.fontFamily || 'Arial')
  measureCtx.font = `${style} ${weight} ${fontPx}px ${family}`
  const lines =
    opts.rewrap === false
      ? String(text).split(/\r?\n/)
      : wrapCanvasText(
          (line) => measureCtx.measureText(line).width,
          text,
          width,
        )
  // Grow the bitmap if any line is wider than `width` — canvas clips
  // fillText past the edge, which often eats the last letters (e.g. "FRM L"
  // showing as a lone "R" on the printer while the screen still looks fine).
  let paintW = width
  for (const line of lines) {
    const lw = Math.ceil(measureCtx.measureText(line).width)
    if (lw + 2 > paintW) paintW = lw + 2
  }
  // Extra pad for bold / hinting differences between measure and paint.
  paintW = Math.max(paintW, width) + Math.max(4, Math.ceil(fontPx * 0.12))

  const lineH = fontPx
  const height = Math.max(
    fontPx + 4,
    Math.round(opts.h),
    Math.ceil(lines.length * lineH + 2),
  )

  const canvas = document.createElement('canvas')
  canvas.width = paintW
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''

  // Transparent / white so only glyphs become black bits.
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, paintW, height)
  ctx.font = `${style} ${weight} ${fontPx}px ${family}`
  ctx.fillStyle = opts.color || '#000000'
  ctx.textBaseline = 'top'
  ctx.textAlign = opts.align || 'left'

  const tx =
    opts.align === 'center'
      ? paintW / 2
      : opts.align === 'right'
        ? paintW
        : 0
  for (let i = 0; i < lines.length; i++) {
    const ly = i * lineH
    const line = lines[i]!
    ctx.fillText(line, tx, ly)
    if (opts.underline) {
      const textW = Math.min(ctx.measureText(line).width, paintW)
      const left =
        opts.align === 'center'
          ? tx - textW / 2
          : opts.align === 'right'
            ? tx - textW
            : tx
      ctx.strokeStyle = opts.color || '#000000'
      ctx.lineWidth = Math.max(1, fontPx / 12)
      ctx.beginPath()
      ctx.moveTo(left, ly + fontPx + 1)
      ctx.lineTo(left + textW, ly + fontPx + 1)
      ctx.stroke()
    }
  }

  return canvasToZplGfa(opts.x, opts.y, canvas)
}

/**
 * Encode a data-URL / URL image as ZPL ^GFA graphic field (1-bit, hex).
 * Returns empty string if the image can't be loaded.
 * `xOffsetDots` shifts the graphic for multi-across columns (same as text/QR).
 */
export async function imageElementToZpl(
  el: ImageElement,
  dpi: number,
  xOffsetDots = 0,
  scale = 1,
): Promise<string> {
  if (!el.src) return ''

  const x = Math.round(mmToDots(el.x * scale, dpi)) + xOffsetDots
  const y = Math.round(mmToDots(el.y * scale, dpi))
  const w = Math.max(1, Math.round(mmToDots(el.w * scale, dpi)))
  const h = Math.max(1, Math.round(mmToDots(el.h * scale, dpi)))
  return dataUrlToZplGfa(x, y, w, h, el.src)
}

function placeholder(x: number, y: number): string {
  return `^FO${x},${y}^A0N,18,10^FD[IMG]^FS`
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image load failed'))
    img.src = src
  })
}
