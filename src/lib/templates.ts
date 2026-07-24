import type { LabelDocument } from '../types/label'
import { createDefaultDocument, createElement } from './defaults'
import { applyStockSize } from './applyStock'
import { newId } from './id'

export type LabelTemplate = {
  id: string
  name: string
  blurb: string
  stockId: string
  build: () => LabelDocument
}

function blankOnStock(stockId: string, name: string): LabelDocument {
  let doc = createDefaultDocument()
  doc = applyStockSize(doc, stockId)
  return {
    ...doc,
    name,
    elements: [
      {
        id: newId('rect'),
        type: 'rect',
        x: 0,
        y: 0,
        w: doc.size.w,
        h: doc.size.h,
        fill: 'transparent',
        stroke: '#0B1F1A',
        strokeWidth: 0.3,
      },
    ],
  }
}

function productBarcode(): LabelDocument {
  return createDefaultDocument()
}

function shipping4x6(): LabelDocument {
  let doc = blankOnStock('4x6', 'Shipping 4×6')
  const title = createElement('text', doc.size)
  if (title.type === 'text') {
    title.x = 6
    title.y = 8
    title.w = 90
    title.h = 10
    title.value = '{{product_name}}'
    title.fontSize = 5
    title.bold = true
  }
  const sku = createElement('text', doc.size)
  if (sku.type === 'text') {
    sku.x = 6
    sku.y = 22
    sku.w = 70
    sku.h = 6
    sku.value = 'SKU {{sku}}'
    sku.fontSize = 3.2
  }
  const barcode = createElement('barcode', doc.size)
  if (barcode.type === 'barcode') {
    barcode.x = 6
    barcode.y = 40
    barcode.w = 70
    barcode.h = 22
    barcode.value = '{{sku}}-{{serial}}'
    barcode.symbology = 'code128'
    barcode.humanReadable = true
  }
  const qr = createElement('barcode', doc.size)
  if (qr.type === 'barcode') {
    qr.x = 82
    qr.y = 40
    qr.w = 28
    qr.h = 28
    qr.value = '{{sku}}'
    qr.symbology = 'qrcode'
    qr.humanReadable = false
  }
  return {
    ...doc,
    sampleData: {
      product_name: 'Outbound Shipment',
      sku: 'SHIP-10042',
      serial: '000001',
      lot: 'LOT-1',
      gtin: '00012345678905',
    },
    elements: [...doc.elements, title, sku, barcode, qr],
  }
}

function gs1Medical(): LabelDocument {
  let doc = blankOnStock('4x2', 'GS1 / UDI style')
  const title = createElement('text', doc.size)
  if (title.type === 'text') {
    title.x = 4
    title.y = 3
    title.w = 60
    title.h = 6
    title.value = '{{product_name}}'
    title.fontSize = 3.5
    title.bold = true
  }
  const lot = createElement('text', doc.size)
  if (lot.type === 'text') {
    lot.x = 4
    lot.y = 11
    lot.w = 55
    lot.h = 5
    lot.value = 'LOT {{lot}}  EXP {{expiry}}'
    lot.fontSize = 2.6
  }
  const dm = createElement('barcode', doc.size)
  if (dm.type === 'barcode') {
    dm.x = 70
    dm.y = 4
    dm.w = 28
    dm.h = 28
    dm.value = '(01){{gtin}}(17){{expiry}}(10){{lot}}(21){{serial}}'
    dm.symbology = 'gs1datamatrix'
    dm.humanReadable = false
  }
  const hr = createElement('text', doc.size)
  if (hr.type === 'text') {
    hr.x = 4
    hr.y = 36
    hr.w = 92
    hr.h = 10
    hr.value = '(01){{gtin}}(17){{expiry}}(10){{lot}}(21){{serial}}'
    hr.fontSize = 2.2
  }
  return {
    ...doc,
    sampleData: {
      product_name: 'Sterile Device',
      sku: 'SD-200',
      lot: 'L77821',
      expiry: '280101',
      gtin: '00012345678905',
      serial: '000001',
    },
    elements: [...doc.elements, title, lot, dm, hr],
  }
}

function averyAddress(): LabelDocument {
  let doc = blankOnStock('avery-5160', 'Avery 5160 Address')
  const line1 = createElement('text', doc.size)
  if (line1.type === 'text') {
    line1.x = 3
    line1.y = 4
    line1.w = 60
    line1.h = 5
    line1.value = '{{product_name}}'
    line1.fontSize = 3
    line1.bold = true
  }
  const line2 = createElement('text', doc.size)
  if (line2.type === 'text') {
    line2.x = 3
    line2.y = 10
    line2.w = 60
    line2.h = 5
    line2.value = '{{sku}}'
    line2.fontSize = 2.6
  }
  const line3 = createElement('text', doc.size)
  if (line3.type === 'text') {
    line3.x = 3
    line3.y = 16
    line3.w = 60
    line3.h = 5
    line3.value = 'Lot {{lot}}'
    line3.fontSize = 2.6
  }
  return {
    ...doc,
    sampleData: {
      product_name: 'Jane Receiver',
      sku: '123 Warehouse Rd',
      lot: 'City, ST 00000',
      gtin: '',
      serial: '',
    },
    elements: [...doc.elements, line1, line2, line3],
  }
}

export const LABEL_TEMPLATES: LabelTemplate[] = [
  {
    id: 'product-4x2',
    name: 'Product 4×2',
    blurb: 'Name, SKU, Code128 + QR',
    stockId: '4x2',
    build: productBarcode,
  },
  {
    id: 'shipping-4x6',
    name: 'Shipping 4×6',
    blurb: 'Carrier-style outbound',
    stockId: '4x6',
    build: shipping4x6,
  },
  {
    id: 'gs1-udi',
    name: 'GS1 DataMatrix',
    blurb: 'UDI-style (01)(17)(10)(21)',
    stockId: '4x2',
    build: gs1Medical,
  },
  {
    id: 'avery-5160',
    name: 'Avery 5160',
    blurb: 'Sheet address label',
    stockId: 'avery-5160',
    build: averyAddress,
  },
  {
    id: 'blank-4x2',
    name: 'Blank 4×2',
    blurb: 'Empty thermal label',
    stockId: '4x2',
    build: () => blankOnStock('4x2', 'Blank 4×2'),
  },
  {
    id: 'blank-4x6',
    name: 'Blank 4×6',
    blurb: 'Empty shipping size',
    stockId: '4x6',
    build: () => blankOnStock('4x6', 'Blank 4×6'),
  },
]
