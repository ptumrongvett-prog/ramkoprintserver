import type { LabelElement } from '../types/label'
import { newId } from './id'
import { clampElementToLabel, type LabelSize } from './reflowLabel'

export const LABEL_MARGIN = 4

export function contentBox(size: LabelSize, margin = LABEL_MARGIN) {
  return {
    x: margin,
    y: margin,
    w: Math.max(2, size.w - margin * 2),
    h: Math.max(2, size.h - margin * 2),
  }
}

export function fullBleedBorder(size: LabelSize): LabelElement {
  return {
    id: newId('rect'),
    type: 'rect',
    x: 0,
    y: 0,
    w: size.w,
    h: size.h,
    fill: 'transparent',
    stroke: '#0B1F1A',
    strokeWidth: 0.3,
  }
}

function hScale(size: LabelSize, mmAt4x2: number): number {
  return Math.max(1.5, (size.h / 50.8) * mmAt4x2)
}

/** Product label: title, SKU lines, Code128 + QR. */
export function layoutProductElements(size: LabelSize): LabelElement[] {
  const m = LABEL_MARGIN
  const box = contentBox(size, m)
  const qrSize = Math.min(
    26,
    box.h * 0.52,
    box.w * 0.32,
    Math.max(12, size.h * 0.42),
  )
  const qrX = size.w - m - qrSize
  const qrY = m + hScale(size, 6)
  const textW = Math.max(12, qrX - m - 3)

  const titleH = Math.min(hScale(size, 8), box.h * 0.22)
  const lineH = Math.min(hScale(size, 5), box.h * 0.14)
  const barcodeH = Math.min(hScale(size, 18), box.h * 0.38)
  const barcodeY = Math.max(
    m + titleH + lineH * 2 + 2,
    size.h - m - barcodeH,
  )

  const elements: LabelElement[] = [
    fullBleedBorder(size),
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m,
      w: textW,
      h: titleH,
      value: '{{product_name}}',
      fontSize: Math.min(4.2, titleH * 0.55),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      bold: true,
      color: '#0B1F1A',
    },
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m + titleH + 1,
      w: textW,
      h: lineH,
      value: 'SKU: {{sku}}',
      fontSize: Math.min(2.8, lineH * 0.58),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      color: '#1F3D34',
    },
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m + titleH + lineH + 2,
      w: textW,
      h: lineH,
      value: 'LOT: {{lot}}  SN: {{serial}}',
      fontSize: Math.min(2.8, lineH * 0.58),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      color: '#1F3D34',
    },
    {
      id: newId('barcode'),
      type: 'barcode',
      x: m,
      y: barcodeY,
      w: Math.max(20, size.w - m * 2 - qrSize - 3),
      h: barcodeH,
      value: '{{sku}}-{{serial}}',
      symbology: 'code128',
      humanReadable: true,
    },
    {
      id: newId('barcode'),
      type: 'barcode',
      x: qrX,
      y: qrY,
      w: qrSize,
      h: qrSize,
      value: '{{sku}}',
      symbology: 'qrcode',
      humanReadable: false,
    },
    {
      id: newId('text'),
      type: 'text',
      x: qrX,
      y: Math.min(size.h - m - hScale(size, 8), qrY + qrSize + 1),
      w: qrSize,
      h: Math.min(hScale(size, 8), box.h * 0.2),
      value: 'Ramko Track',
      fontSize: Math.min(2.4, qrSize * 0.12),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      bold: true,
      color: '#3D8B6E',
      align: 'center',
    },
  ]

  return elements.map((el) => clampElementToLabel(el, size))
}

/** Shipping / outbound: title, SKU, barcode + QR (side-by-side or stacked). */
export function layoutShippingElements(size: LabelSize): LabelElement[] {
  const m = 6
  const box = contentBox(size, m)
  const titleH = Math.min(hScale(size, 10), box.h * 0.12)
  const skuH = Math.min(hScale(size, 6), box.h * 0.08)
  const titleY = m
  const skuY = titleY + titleH + 2
  const rowY = skuY + skuH + 4

  const qrSize = Math.min(28, box.w * 0.22, box.h * 0.2)
  const barcodeH = Math.min(22, box.h * 0.16)
  const sideBySide = box.w >= qrSize + 36 + m

  let barcodeW: number
  const barcodeX = m
  let qrX: number
  let qrY: number
  let barcodeY = rowY

  if (sideBySide) {
    qrX = size.w - m - qrSize
    qrY = rowY
    barcodeW = Math.max(24, qrX - m - 4 - m)
  } else {
    barcodeW = box.w
    qrX = size.w - m - qrSize
    qrY = rowY + barcodeH + 4
    barcodeY = rowY
  }

  const elements: LabelElement[] = [
    fullBleedBorder(size),
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: titleY,
      w: box.w,
      h: titleH,
      value: '{{product_name}}',
      fontSize: Math.min(5, titleH * 0.5),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      bold: true,
      color: '#0B1F1A',
    },
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: skuY,
      w: box.w,
      h: skuH,
      value: 'SKU {{sku}}',
      fontSize: Math.min(3.2, skuH * 0.55),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      color: '#1F3D34',
    },
    {
      id: newId('barcode'),
      type: 'barcode',
      x: barcodeX,
      y: barcodeY,
      w: barcodeW,
      h: barcodeH,
      value: '{{sku}}-{{serial}}',
      symbology: 'code128',
      humanReadable: true,
    },
    {
      id: newId('barcode'),
      type: 'barcode',
      x: qrX,
      y: qrY,
      w: qrSize,
      h: qrSize,
      value: '{{sku}}',
      symbology: 'qrcode',
      humanReadable: false,
    },
  ]

  return elements.map((el) => clampElementToLabel(el, size))
}

/** GS1 / UDI style: text + DataMatrix anchored top-right. */
export function layoutGs1Elements(size: LabelSize): LabelElement[] {
  const m = 4
  const box = contentBox(size, m)
  const dmSize = Math.min(28, box.w * 0.3, box.h * 0.48)
  const dmX = size.w - m - dmSize
  const textW = Math.max(12, dmX - m - 2)
  const titleH = Math.min(hScale(size, 6), box.h * 0.14)
  const lotH = Math.min(hScale(size, 5), box.h * 0.12)
  const hrH = Math.min(hScale(size, 10), box.h * 0.22)
  const hrY = Math.max(m + titleH + lotH + 4, size.h - m - hrH)

  const elements: LabelElement[] = [
    fullBleedBorder(size),
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m,
      w: textW,
      h: titleH,
      value: '{{product_name}}',
      fontSize: Math.min(3.5, titleH * 0.58),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      bold: true,
      color: '#0B1F1A',
    },
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m + titleH + 1,
      w: textW,
      h: lotH,
      value: 'LOT {{lot}}  EXP {{expiry}}',
      fontSize: Math.min(2.6, lotH * 0.55),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      color: '#1F3D34',
    },
    {
      id: newId('barcode'),
      type: 'barcode',
      x: dmX,
      y: m,
      w: dmSize,
      h: dmSize,
      value: '(01){{gtin}}(17){{expiry}}(10){{lot}}(21){{serial}}',
      symbology: 'gs1datamatrix',
      humanReadable: false,
    },
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: hrY,
      w: box.w,
      h: hrH,
      value: '(01){{gtin}}(17){{expiry}}(10){{lot}}(21){{serial}}',
      fontSize: Math.min(2.2, hrH * 0.24),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      color: '#1F3D34',
    },
  ]

  return elements.map((el) => clampElementToLabel(el, size))
}

/** GHS workplace chemical label: product, signal, H/P codes, pictogram image. */
export function layoutGhsElements(size: LabelSize): LabelElement[] {
  const m = 4
  const box = contentBox(size, m)
  const pic = Math.min(22, box.h * 0.42, box.w * 0.28)
  const textW = Math.max(20, box.w - pic - 4)

  const elements: LabelElement[] = [
    fullBleedBorder(size),
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m,
      w: textW,
      h: Math.min(7, box.h * 0.16),
      value: '{{product_name}}',
      fontSize: 3.2,
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      bold: true,
      color: '#0B1F1A',
    },
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m + 8,
      w: textW,
      h: 5,
      value: '{{signal_word}}',
      fontSize: 3.5,
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      bold: true,
      color: '#8B0000',
    },
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m + 14,
      w: textW,
      h: Math.min(12, box.h * 0.28),
      value: '{{h_statements}}',
      fontSize: 2.2,
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      color: '#1F3D34',
    },
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: size.h - m - 10,
      w: box.w,
      h: 8,
      value: 'P: {{p_statements}} · {{supplier}} · CAS {{cas}}',
      fontSize: 1.8,
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      color: '#1F3D34',
    },
    {
      id: newId('image'),
      type: 'image',
      x: size.w - m - pic,
      y: m,
      w: pic,
      h: pic,
      src: '',
      name: 'GHS pictogram',
    },
  ]

  return elements.map((el) => clampElementToLabel(el, size))
}

/** Avery / small address block — stacked lines. */
export function layoutAveryAddressElements(size: LabelSize): LabelElement[] {
  const m = 3
  const box = contentBox(size, m)
  const lineH = Math.min(5, box.h / 3.2)
  const gap = Math.max(0.5, box.h * 0.04)
  const fontSize = Math.min(3, lineH * 0.62)

  const elements: LabelElement[] = [
    fullBleedBorder(size),
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m,
      w: box.w,
      h: lineH,
      value: '{{product_name}}',
      fontSize,
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      bold: true,
      color: '#0B1F1A',
    },
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m + lineH + gap,
      w: box.w,
      h: lineH,
      value: '{{sku}}',
      fontSize: Math.min(2.6, fontSize * 0.9),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      color: '#1F3D34',
    },
    {
      id: newId('text'),
      type: 'text',
      x: m,
      y: m + (lineH + gap) * 2,
      w: box.w,
      h: lineH,
      value: 'Lot {{lot}}',
      fontSize: Math.min(2.6, fontSize * 0.9),
      fontFamily: 'Inter, SF Pro Text, system-ui, sans-serif',
      color: '#1F3D34',
    },
  ]

  return elements.map((el) => clampElementToLabel(el, size))
}
