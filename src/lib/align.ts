import type { LabelDocument, LabelElement } from '../types/label'

export type AlignMode =
  | 'left'
  | 'center-h'
  | 'right'
  | 'top'
  | 'middle'
  | 'bottom'

export type ZOrderMode = 'front' | 'back' | 'forward' | 'backward'

export function alignElements(
  doc: LabelDocument,
  ids: string[],
  mode: AlignMode,
): LabelDocument {
  if (!ids.length) return doc
  const selected = doc.elements.filter((e) => ids.includes(e.id))
  if (!selected.length) return doc

  // 2+ selected → align relative to the selection box (BarTender-style).
  // Single select → align to the label edges.
  const bounds =
    selected.length >= 2
      ? {
          left: Math.min(...selected.map((e) => e.x)),
          right: Math.max(...selected.map((e) => e.x + e.w)),
          top: Math.min(...selected.map((e) => e.y)),
          bottom: Math.max(...selected.map((e) => e.y + e.h)),
        }
      : {
          left: 0,
          right: doc.size.w,
          top: 0,
          bottom: doc.size.h,
        }

  const patch = (el: LabelElement): Partial<LabelElement> => {
    switch (mode) {
      case 'left':
        return { x: bounds.left }
      case 'right':
        return { x: Math.max(bounds.left, bounds.right - el.w) }
      case 'center-h':
        return {
          x: Math.max(
            bounds.left,
            bounds.left + (bounds.right - bounds.left - el.w) / 2,
          ),
        }
      case 'top':
        return { y: bounds.top }
      case 'bottom':
        return { y: Math.max(bounds.top, bounds.bottom - el.h) }
      case 'middle':
        return {
          y: Math.max(
            bounds.top,
            bounds.top + (bounds.bottom - bounds.top - el.h) / 2,
          ),
        }
    }
  }

  return {
    ...doc,
    elements: doc.elements.map((el) =>
      ids.includes(el.id) ? ({ ...el, ...patch(el) } as LabelElement) : el,
    ),
  }
}

export function reorderElement(
  doc: LabelDocument,
  id: string,
  mode: ZOrderMode,
): LabelDocument {
  const idx = doc.elements.findIndex((e) => e.id === id)
  if (idx < 0) return doc
  const elements = [...doc.elements]
  const [el] = elements.splice(idx, 1)
  switch (mode) {
    case 'front':
      elements.push(el)
      break
    case 'back':
      elements.unshift(el)
      break
    case 'forward':
      elements.splice(Math.min(elements.length, idx + 1), 0, el)
      break
    case 'backward':
      elements.splice(Math.max(0, idx - 1), 0, el)
      break
  }
  return { ...doc, elements }
}

/** Snap a mm value to the nearest grid step. */
export function snapMm(value: number, stepMm: number): number {
  if (stepMm <= 0) return value
  return Math.round(value / stepMm) * stepMm
}

export function snapPatch<T extends Partial<LabelElement>>(
  patch: T,
  stepMm: number,
): T {
  if (stepMm <= 0) return patch
  const next = { ...patch }
  if (typeof next.x === 'number') next.x = snapMm(next.x, stepMm)
  if (typeof next.y === 'number') next.y = snapMm(next.y, stepMm)
  if (typeof next.w === 'number') next.w = Math.max(stepMm, snapMm(next.w, stepMm))
  if (typeof next.h === 'number') next.h = Math.max(stepMm, snapMm(next.h, stepMm))
  return next
}
