/** Real glyph measurement so selection chrome hugs the text that is painted. */

import { measureTextWidthApprox } from './textAutoFit'

/** Konva Text default lineHeight — our box has to agree with what it paints. */
const LINE_HEIGHT = 1
/** Measure once at a large size and keep the ratio, so the cache is size-free. */
const REF_PX = 100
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
const emCache = new Map<string, number>()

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

function fontSpec(style: TextStyle): string {
  const italic = style.italic ? 'italic ' : ''
  const bold = style.bold ? 'bold ' : ''
  return `${italic}${bold}${REF_PX}px ${style.fontFamily || 'Arial'}`
}

/** Width of one line expressed in ems, so it scales with any font size. */
function lineWidthEm(line: string, style: TextStyle): number {
  const font = fontSpec(style)
  const key = `${font}\u0000${line}`
  const hit = emCache.get(key)
  if (hit !== undefined) return hit

  const ctx = context()
  // No canvas (headless smoke tests) — the approximation is close enough.
  const em = ctx
    ? ((ctx.font = font), ctx.measureText(line).width / REF_PX)
    : measureTextWidthApprox(line, 1, style.bold)

  if (emCache.size > CACHE_LIMIT) emCache.clear()
  emCache.set(key, em)
  return em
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
  let widestEm = 0
  for (const line of lines) {
    widestEm = Math.max(widestEm, lineWidthEm(line, style))
  }
  return {
    w: widestEm * fontSize,
    h: Math.max(1, lines.length) * fontSize * LINE_HEIGHT,
  }
}
