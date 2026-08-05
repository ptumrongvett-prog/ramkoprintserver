import type { LabelElement, LabelDocument } from '../types/label'

export type LabelSize = { w: number; h: number }

const TOL = 0.5

export function isFullBleedBorder(
  el: LabelElement,
  size: LabelSize,
): boolean {
  if (el.type !== 'rect') return false
  return (
    Math.abs(el.x) <= TOL &&
    Math.abs(el.y) <= TOL &&
    Math.abs(el.w - size.w) <= TOL &&
    Math.abs(el.h - size.h) <= TOL
  )
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

export type ClampElementOpts = {
  /**
   * Size used only to limit x/y (mm). Text often stores a wide wrap box while
   * the glyphs are small — using that dead box trapped fields so they could
   * not move until the user shrunk them first.
   */
  positionFootprint?: { w: number; h: number }
}

/** Keep element box inside the label (mm). */
export function clampElementToLabel(
  el: LabelElement,
  size: LabelSize,
  margin = 2,
  opts?: ClampElementOpts,
): LabelElement {
  if (isFullBleedBorder(el, size)) {
    return { ...el, x: 0, y: 0, w: size.w, h: size.h }
  }

  const innerW = Math.max(2, size.w - margin * 2)
  const innerH = Math.max(2, size.h - margin * 2)
  let w = clamp(el.w, 2, innerW)
  let h = clamp(el.h, 2, innerH)
  const footW = clamp(opts?.positionFootprint?.w ?? w, 2, innerW)
  const footH = clamp(opts?.positionFootprint?.h ?? h, 2, innerH)
  const x = clamp(el.x, margin, size.w - margin - footW)
  const y = clamp(el.y, margin, size.h - margin - footH)

  // Do not shrink fontSize from box width — narrow fields (Julian, codes)
  // are valid and must keep the designed size across save/reopen.
  return { ...el, x, y, w, h }
}

function scaleFont(
  el: LabelElement,
  factor: number,
): LabelElement {
  if (factor === 1) return el
  if (el.type === 'text' || el.type === 'datetime') {
    return {
      ...el,
      fontSize: Math.max(1.5, el.fontSize * factor),
    }
  }
  return el
}

/** Proportional resize when label width/height change. */
export function reflowElementsForResize(
  elements: LabelElement[],
  oldSize: LabelSize,
  newSize: LabelSize,
): LabelElement[] {
  if (oldSize.w <= 0 || oldSize.h <= 0) return elements

  const sx = newSize.w / oldSize.w
  const sy = newSize.h / oldSize.h
  const fontFactor = Math.min(sx, sy)

  const scaled = elements.map((el) => {
    if (isFullBleedBorder(el, oldSize)) {
      return { ...el, x: 0, y: 0, w: newSize.w, h: newSize.h }
    }

    let next: LabelElement = {
      ...el,
      x: el.x * sx,
      y: el.y * sy,
      w: Math.max(2, el.w * sx),
      h: Math.max(2, el.h * sy),
    }
    next = scaleFont(next, fontFactor)
    return clampElementToLabel(next, newSize)
  })
  return ensureElementsFitLabel(scaled, newSize)
}

/** Rotate every object 90° clockwise when swapping W↔H. */
export function reflowElementsForOrientationSwap(
  elements: LabelElement[],
  oldSize: LabelSize,
): LabelElement[] {
  const newSize: LabelSize = { w: oldSize.h, h: oldSize.w }
  const W = oldSize.w

  const rotated = elements.map((el) => {
    if (isFullBleedBorder(el, oldSize)) {
      return { ...el, x: 0, y: 0, w: newSize.w, h: newSize.h }
    }

    const newX = el.y
    const newY = W - el.x - el.w
    const newW = Math.max(2, el.h)
    const newH = Math.max(2, el.w)
    const rotation = ((el.rotation ?? 0) + 90) % 360

    let next: LabelElement = {
      ...el,
      x: newX,
      y: newY,
      w: newW,
      h: newH,
      rotation,
    }
    return clampElementToLabel(next, newSize)
  })
  return ensureElementsFitLabel(rotated, newSize)
}

export function reflowDocumentSize(
  doc: LabelDocument,
  newSize: LabelSize,
): LabelDocument {
  if (newSize.w === doc.size.w && newSize.h === doc.size.h) return doc
  return fitDocumentLayout({
    ...doc,
    size: newSize,
    stockId: 'custom',
    elements: reflowElementsForResize(doc.elements, doc.size, newSize),
  })
}

/** If content bounding box exceeds the label, scale everything down uniformly. */
export function ensureElementsFitLabel(
  elements: LabelElement[],
  size: LabelSize,
  margin = 2,
): LabelElement[] {
  let next = elements.map((el) =>
    isFullBleedBorder(el, size)
      ? ({ ...el, x: 0, y: 0, w: size.w, h: size.h } as LabelElement)
      : clampElementToLabel(el, size, margin),
  )

  const content = next.filter((el) => !isFullBleedBorder(el, size))
  if (content.length === 0) return next

  let minX = Infinity
  let minY = Infinity
  let maxX = 0
  let maxY = 0
  for (const el of content) {
    minX = Math.min(minX, el.x)
    minY = Math.min(minY, el.y)
    maxX = Math.max(maxX, el.x + el.w)
    maxY = Math.max(maxY, el.y + el.h)
  }

  const availW = size.w - margin * 2
  const availH = size.h - margin * 2
  const boxW = maxX - minX
  const boxH = maxY - minY

  if (boxW <= availW && boxH <= availH) {
    return next.every((el) => elementFitsLabel(el, size, margin))
      ? next
      : next.map((el) =>
          isFullBleedBorder(el, size)
            ? el
            : clampElementToLabel(el, size, margin),
        )
  }

  const scale = Math.min(availW / boxW, availH / boxH, 1) * 0.98
  if (scale >= 0.999) return next

  next = next.map((el) => {
    if (isFullBleedBorder(el, size)) return el
    const nx = margin + (el.x - minX) * scale + (availW - boxW * scale) / 2
    const ny = margin + (el.y - minY) * scale + (availH - boxH * scale) / 2
    let scaled: LabelElement = {
      ...el,
      x: nx,
      y: ny,
      w: Math.max(2, el.w * scale),
      h: Math.max(2, el.h * scale),
    }
    if (scaled.type === 'text' || scaled.type === 'datetime') {
      scaled = {
        ...scaled,
        fontSize: Math.max(1.5, scaled.fontSize * scale),
      }
    }
    return clampElementToLabel(scaled, size, margin)
  })

  return next
}

function elementFitsLabel(
  el: LabelElement,
  size: LabelSize,
  margin: number,
): boolean {
  if (isFullBleedBorder(el, size)) return true
  return (
    el.x >= margin - 0.01 &&
    el.y >= margin - 0.01 &&
    el.x + el.w <= size.w - margin + 0.01 &&
    el.y + el.h <= size.h - margin + 0.01
  )
}

export function fitDocumentLayout(doc: LabelDocument): LabelDocument {
  return {
    ...doc,
    elements: ensureElementsFitLabel(doc.elements, doc.size),
  }
}

export function documentElementsFit(
  doc: LabelDocument,
  margin = 2,
): boolean {
  return doc.elements.every((el) => elementFitsLabel(el, doc.size, margin))
}
