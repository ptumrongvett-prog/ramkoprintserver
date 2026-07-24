import type { LabelDocument, LabelElement } from '../types/label'
import { layoutProductElements } from './labelLayout'
import { fitDocumentLayout } from './reflowLabel'
import { newId } from './id'

export function createDefaultDocument(): LabelDocument {
  const size = { w: 101.6, h: 50.8 }
  return fitDocumentLayout({
    version: 1,
    name: 'Sample 4×2 Label',
    unit: 'mm',
    size,
    stockId: '4x2',
    dpi: 203,
    sampleData: {
      product_name: 'Ramko Widget A1',
      sku: 'RW-A1-0042',
      lot: 'LOT-2026-07',
      gtin: '00012345678905',
      serial: '000001',
    },
    serial: {
      field: 'serial',
      kind: 'numeric',
      start: 1,
      step: 1,
      pad: 6,
    },
    elements: layoutProductElements(size),
  })
}

export function createElement(
  type: LabelElement['type'],
  size: { w: number; h: number },
): LabelElement {
  const id = newId(type)
  switch (type) {
    case 'text':
      return {
        id,
        type: 'text',
        x: 5,
        y: 5,
        w: Math.min(40, size.w - 10),
        h: 8,
        value: 'New text',
        fontSize: 3.5,
        fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
        color: '#0B1F1A',
      }
    case 'rect':
      return {
        id,
        type: 'rect',
        x: 10,
        y: 10,
        w: 20,
        h: 12,
        fill: 'transparent',
        stroke: '#0B1F1A',
        strokeWidth: 0.35,
      }
    case 'line':
      return {
        id,
        type: 'line',
        x: 5,
        y: size.h / 2,
        w: size.w - 10,
        h: 0.5,
        stroke: '#0B1F1A',
        strokeWidth: 0.4,
      }
    case 'barcode':
      return {
        id,
        type: 'barcode',
        x: 8,
        y: size.h / 2 - 8,
        w: 40,
        h: 16,
        value: '{{sku}}',
        symbology: 'code128',
        humanReadable: true,
      }
    case 'image':
      return {
        id,
        type: 'image',
        x: 10,
        y: 10,
        w: 20,
        h: 20,
        src: '',
        name: 'logo',
      }
    case 'datetime':
      return {
        id,
        type: 'datetime',
        x: 5,
        y: size.h - 10,
        w: Math.min(45, size.w - 10),
        h: 6,
        format: 'YYYY-MM-DD HH:mm',
        fontSize: 2.8,
        fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
        color: '#0B1F1A',
      }
    case 'table':
      return {
        id,
        type: 'table',
        x: 4,
        y: 4,
        w: Math.min(90, size.w - 8),
        h: Math.min(28, size.h - 8),
        columns: 'SKU,Lot,Qty',
        columnFields: '{{sku}},{{lot}},1',
        rows: 3,
        fontSize: 2.2,
        headerFontSize: 2.4,
        stroke: '#0B1F1A',
        strokeWidth: 0.25,
        showHeader: true,
      }
    case 'rfid':
      return {
        id,
        type: 'rfid',
        x: 4,
        y: 4,
        w: 24,
        h: 10,
        value: '{{gtin}}{{serial}}',
        bank: 'E',
        format: 'H',
      }
  }
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
}

/**
 * Cabinet-studio style create: spawn with defaults, then place at a point
 * (centered) or at ~42% / 42% of the label when `at` is omitted.
 */
export function createElementAt(
  type: LabelElement['type'],
  labelSize: { w: number; h: number },
  at?: { x: number; y: number },
): LabelElement {
  const el = createElement(type, labelSize)
  const cx = at?.x ?? labelSize.w * 0.42
  const cy = at?.y ?? labelSize.h * 0.42
  const x = clamp(cx - el.w / 2, 0, Math.max(0, labelSize.w - el.w))
  const y = clamp(cy - el.h / 2, 0, Math.max(0, labelSize.h - el.h))
  return { ...el, x, y }
}

/** Duplicate an element with a small offset (cabinet paste/duplicate pattern). */
export function duplicateElement(
  el: LabelElement,
  labelSize: { w: number; h: number },
  offsetMm = 4,
): LabelElement {
  const copy = {
    ...structuredClone(el),
    id: newId(el.type),
    x: clamp(el.x + offsetMm, 0, Math.max(0, labelSize.w - el.w)),
    y: clamp(el.y + offsetMm, 0, Math.max(0, labelSize.h - el.h)),
  } as LabelElement
  return copy
}

