/**
 * Font sizing helpers.
 *
 * Shop floor: Auto-fit is OFF. Designed `fontSize` always wins — shrinking to
 * fit a tight box was making barcodes/labels look wrong after data expanded.
 */

import type { LabelDocument, LabelElement } from '../types/label'

/** Set true only if a station explicitly needs shrink-to-box again. */
export const TEXT_AUTOFIT_ENABLED = false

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

/** Return a fontSize (mm) that fits within maxW × maxH, down to minSize. */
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
  if (!TEXT_AUTOFIT_ENABLED) {
    return Math.max(opts.minSize ?? 1.2, opts.preferred)
  }
  const min = opts.minSize ?? 1.2
  const lh = opts.lineHeight ?? 1.15
  const measure =
    opts.measure ??
    ((text: string, size: number) =>
      measureTextWidthApprox(text, size, opts.bold))
  let size = Math.max(min, opts.preferred)
  for (let i = 0; i < 40; i++) {
    const w = measure(opts.text, size)
    const h = size * lh
    if (w <= opts.maxW + 0.05 && h <= opts.maxH + 0.05) return size
    size = Math.max(min, size * 0.9)
  }
  return min
}

/**
 * Shop-safe text normalize on open:
 * - clear autoFit (shrink-to-box is disabled)
 * - ensure box height can hold the designed font (short h looks “shrunk”)
 */
export function stripAutoFit(doc: LabelDocument): LabelDocument {
  let changed = false
  const elements = doc.elements.map((el) => {
    if (el.type !== 'text' && el.type !== 'datetime') return el
    let next = el
    if (next.autoFit) {
      changed = true
      next = { ...next, autoFit: false }
    }
    const minH = Math.max(1.2, Number(next.fontSize) * 1.2)
    if (Number(next.h) + 0.05 < minH) {
      changed = true
      next = { ...next, h: Math.round(minH * 10) / 10 }
    }
    return next as LabelElement
  })
  return changed ? { ...doc, elements } : doc
}
