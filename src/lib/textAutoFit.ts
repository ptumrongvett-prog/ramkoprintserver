/**
 * Font sizing helpers.
 *
 * Per-element `autoFit: true` grows/shrinks the font to fill the text box
 * (largest size that still fits after the same word-wrap as the canvas).
 */

import type { LabelDocument, LabelElement } from '../types/label'
import { wrapCanvasText } from './wrapText'

/** @deprecated Prefer per-element `autoFit`. Kept for call-site clarity. */
export const TEXT_AUTOFIT_ENABLED = true

/** Shrink font size so text fits a bounding box (designer + export preview). */
export function measureTextWidthApprox(
  text: string,
  fontSizeMm: number,
  bold = false,
): number {
  // Rough mm width: average glyph ~0.55–0.65 of em
  const factor = bold ? 0.62 : 0.55
  return Math.max(fontSizeMm * 0.3, text.length * fontSizeMm * factor)
}

/**
 * Largest fontSize (mm) that fits within maxW × maxH, up to `preferred`.
 * Uses the same wrap rules as the canvas so mid-word splits are sized for.
 */
export function autoFitFontSize(opts: {
  text: string
  maxW: number
  maxH: number
  preferred: number
  minSize?: number
  bold?: boolean
  lineHeight?: number
  /** Real width (mm) at a given size; falls back to the approximation. */
  measure?: (text: string, fontSizeMm: number) => number
}): number {
  const min = opts.minSize ?? 1.2
  const maxPreferred = Math.max(min, opts.preferred)
  const lh = opts.lineHeight ?? 1.05
  // Leave a little air so glyphs do not clip the box edge.
  const maxW = Math.max(1, opts.maxW * 0.96)
  const maxH = Math.max(1, opts.maxH * 0.96)
  const measure =
    opts.measure ??
    ((text: string, size: number) =>
      measureTextWidthApprox(text, size, opts.bold))

  const fits = (size: number, singleLineOnly: boolean) => {
    const lines = wrapCanvasText(
      (s) => measure(s || ' ', size),
      opts.text || ' ',
      maxW,
    )
    const lineCount = Math.max(1, lines.length)
    if (singleLineOnly && lineCount > 1) return false
    if (lineCount * size * lh > maxH + 0.05) return false
    for (const line of lines) {
      if (measure(line || ' ', size) > maxW + 0.05) return false
    }
    return true
  }

  const search = (singleLineOnly: boolean) => {
    if (fits(maxPreferred, singleLineOnly)) {
      return Math.round(maxPreferred * 10) / 10
    }
    let lo = min
    let hi = maxPreferred
    let best = min
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2
      if (fits(mid, singleLineOnly)) {
        best = mid
        lo = mid
      } else {
        hi = mid
      }
    }
    return Math.max(min, Math.round(best * 10) / 10)
  }

  // Prefer one line (e.g. 18/08) when possible; otherwise wrap + fit height.
  const oneLine = search(true)
  if (fits(oneLine, true)) return oneLine
  return search(false)
}

/**
 * Normalize on open / print:
 * - keep explicit autoFit (INPUT WORDS fill-the-box)
 * - ensure box height can hold the designed font when autoFit is off
 */
export function stripAutoFit(doc: LabelDocument): LabelDocument {
  let changed = false
  const elements = doc.elements.map((el) => {
    if (el.type !== 'text' && el.type !== 'datetime') return el
    let next = el
    if (!next.autoFit) {
      const minH = Math.max(1.2, Number(next.fontSize) * 1.2)
      if (Number(next.h) + 0.05 < minH) {
        changed = true
        next = { ...next, h: Math.round(minH * 10) / 10 }
      }
    }
    return next as LabelElement
  })
  return changed ? { ...doc, elements } : doc
}
