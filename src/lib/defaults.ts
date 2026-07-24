import type { LabelDocument, LabelElement } from '../types/label'
import { newId } from './id'

export function createDefaultDocument(): LabelDocument {
  return {
    version: 1,
    name: 'Sample 4×2 Label',
    unit: 'mm',
    size: { w: 101.6, h: 50.8 },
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
    elements: [
      {
        id: newId('rect'),
        type: 'rect',
        x: 0,
        y: 0,
        w: 101.6,
        h: 50.8,
        fill: 'transparent',
        stroke: '#0B1F1A',
        strokeWidth: 0.3,
      },
      {
        id: newId('text'),
        type: 'text',
        x: 4,
        y: 4,
        w: 70,
        h: 8,
        value: '{{product_name}}',
        fontSize: 4.2,
        fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
        bold: true,
        color: '#0B1F1A',
      },
      {
        id: newId('text'),
        type: 'text',
        x: 4,
        y: 13,
        w: 50,
        h: 5,
        value: 'SKU: {{sku}}',
        fontSize: 2.8,
        fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
        color: '#1F3D34',
      },
      {
        id: newId('text'),
        type: 'text',
        x: 4,
        y: 19,
        w: 50,
        h: 5,
        value: 'LOT: {{lot}}  SN: {{serial}}',
        fontSize: 2.8,
        fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
        color: '#1F3D34',
      },
      {
        id: newId('barcode'),
        type: 'barcode',
        x: 4,
        y: 28,
        w: 55,
        h: 18,
        value: '{{sku}}-{{serial}}',
        symbology: 'code128',
        humanReadable: true,
      },
      {
        id: newId('barcode'),
        type: 'barcode',
        x: 72,
        y: 10,
        w: 24,
        h: 24,
        value: '{{sku}}',
        symbology: 'qrcode',
        humanReadable: false,
      },
      {
        id: newId('text'),
        type: 'text',
        x: 72,
        y: 36,
        w: 26,
        h: 10,
        value: 'Ramko Track',
        fontSize: 2.4,
        fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
        bold: true,
        color: '#3D8B6E',
        align: 'center',
      },
    ],
  }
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

