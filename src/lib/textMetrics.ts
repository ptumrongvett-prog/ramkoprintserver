/** Real glyph measurement so selection chrome hugs the text that is painted. */

import { measureTextWidthApprox } from './textAutoFit'
import { SCREEN_PX_PER_MM } from './units'

/** Konva Text default lineHeight — our box has to agree with what it paints. */
const LINE_HEIGHT = 1
const CACHE_LIMIT = 4000

export type TextStyle = {
  fontFamily?: string
  bold?: boolean
  italic?: boolean
}

export type TextBox = {
  /** mm */
  w: number
  /** mm */
  h: number
}

let sharedCtx: CanvasRenderingContext2D | null | undefined
const widthCache = new Map<string, number>()

function context(): CanvasRenderingContext2D | null {
  if (sharedCtx === undefined) {
    try {
      sharedCtx = document.createElement('canvas').getContext('2d')
    } catch {
      sharedCtx = null
    }
  }
  return sharedCtx
}

/**
 * Konva quotes any family that contains a space; match it or the two
 * contexts can resolve different fonts for the same element.
 */
export function normalizeFontFamily(family: string): string {
  return family
    .split(',')
    .map((part) => {
      const name = part.trim()
      const quoted = name.includes('"') || name.includes("'")
      return name.includes(' ') && !quoted ? `"${name}"` : name
    })
    .join(', ')
}

function konvaFontStyle(style: TextStyle): string {
  if (style.bold && style.italic) return 'italic bold'
  if (style.bold) return 'bold'
  if (style.italic) return 'italic'
  return 'normal'
}

/** Byte-for-byte the string Konva Text feeds its own measuring context. */
function fontSpec(sizePx: number, style: TextStyle): string {
  const family = normalizeFontFamily(style.fontFamily || 'Arial')
  return `${konvaFontStyle(style)} normal ${sizePx}px ${family}`
}

/**
 * Width of one line in mm, measured at the size it will actually be painted.
 *
 * Measuring once at a reference size and scaling the ratio looks tempting but
 * is wrong: glyph advances are rounded per glyph, so a run measured at 100px
 * and scaled down lands several percent narrower than the same run measured
 * at 14px. Konva then treats that undersized width as a hard limit and drops
 * the trailing characters, so the measurement has to happen at render size.
 */
function lineWidthMm(
  line: string,
  fontSizeMm: number,
  style: TextStyle,
): number {
  const sizePx = fontSizeMm * SCREEN_PX_PER_MM
  const font = fontSpec(sizePx, style)
  const key = `${font}\u0000${line}`
  const hit = widthCache.get(key)
  if (hit !== undefined) return hit

  const ctx = context()
  // No canvas (headless smoke tests) — the approximation is close enough.
  const mm = ctx
    ? ((ctx.font = font), ctx.measureText(line).width / SCREEN_PX_PER_MM)
    : measureTextWidthApprox(line, fontSizeMm, style.bold)

  if (widthCache.size > CACHE_LIMIT) widthCache.clear()
  widthCache.set(key, mm)
  return mm
}

/**
 * Natural, unwrapped glyph box in mm: widest hard line by line count.
 * `fontSize` is in mm to match the document model.
 */
export function measureTextBox(
  text: string,
  fontSize: number,
  style: TextStyle = {},
): TextBox {
  const lines = (text ?? '').split('\n')
  let widest = 0
  for (const line of lines) {
    widest = Math.max(widest, lineWidthMm(line, fontSize, style))
  }
  return {
    w: widest,
    h: Math.max(1, lines.length) * fontSize * LINE_HEIGHT,
  }
}
