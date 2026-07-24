import type { LabelDocument, LabelElement } from '../types/label'
import { findStockById, stockSizeMm } from './zebraStocks'

/** Apply a Zebra stock size; resize full-bleed border rect if present. */
export function applyStockSize(
  doc: LabelDocument,
  stockId: string,
): LabelDocument {
  const stock = findStockById(stockId)
  if (!stock) {
    return { ...doc, stockId: 'custom' }
  }

  const size = stockSizeMm(stock)
  const old = doc.size

  const elements = doc.elements.map((el) => {
    if (el.type !== 'rect') return el
    const isFullBleed =
      Math.abs(el.x) < 0.5 &&
      Math.abs(el.y) < 0.5 &&
      Math.abs(el.w - old.w) < 0.5 &&
      Math.abs(el.h - old.h) < 0.5
    if (!isFullBleed) return el
    return { ...el, x: 0, y: 0, w: size.w, h: size.h } as LabelElement
  })

  return {
    ...doc,
    stockId: stock.id,
    size,
    elements,
    name: doc.name.startsWith('Sample ') ? stock.name : doc.name,
  }
}

/** Swap width/height (portrait ↔ landscape). */
export function rotateLabelOrientation(doc: LabelDocument): LabelDocument {
  const size = { w: doc.size.h, h: doc.size.w }
  const elements = doc.elements.map((el) => {
    if (el.type !== 'rect') return el
    const isFullBleed =
      Math.abs(el.x) < 0.5 &&
      Math.abs(el.y) < 0.5 &&
      Math.abs(el.w - doc.size.w) < 0.5 &&
      Math.abs(el.h - doc.size.h) < 0.5
    if (!isFullBleed) return el
    return { ...el, w: size.w, h: size.h } as LabelElement
  })
  return { ...doc, size, stockId: 'custom', elements }
}
