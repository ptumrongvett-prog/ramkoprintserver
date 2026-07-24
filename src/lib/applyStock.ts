import type { LabelDocument } from '../types/label'
import { findStockById, stockSizeMm } from './zebraStocks'
import {
  reflowDocumentSize,
  reflowElementsForOrientationSwap,
  reflowElementsForResize,
  fitDocumentLayout,
} from './reflowLabel'

/** Apply a Zebra stock size; reflow objects to fit the new dimensions. */
export function applyStockSize(
  doc: LabelDocument,
  stockId: string,
): LabelDocument {
  const stock = findStockById(stockId)
  if (!stock) {
    return { ...doc, stockId: 'custom' }
  }

  const size = stockSizeMm(stock)
  if (size.w === doc.size.w && size.h === doc.size.h) {
    return { ...doc, stockId: stock.id }
  }

  const elements = reflowElementsForResize(doc.elements, doc.size, size)

  return fitDocumentLayout({
    ...doc,
    stockId: stock.id,
    size,
    elements,
    name: doc.name.startsWith('Sample ') ? stock.name : doc.name,
  })
}

/** Swap width/height (portrait ↔ landscape) and rotate layout to match. */
export function rotateLabelOrientation(doc: LabelDocument): LabelDocument {
  const newSize = { w: doc.size.h, h: doc.size.w }
  const elements = reflowElementsForOrientationSwap(doc.elements, doc.size)
  return fitDocumentLayout({
    ...doc,
    size: newSize,
    stockId: 'custom',
    elements,
  })
}

export { reflowDocumentSize }
