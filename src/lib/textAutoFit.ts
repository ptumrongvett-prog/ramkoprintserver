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
