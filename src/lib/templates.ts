import type { LabelDocument } from '../types/label'
import { createDefaultDocument } from './defaults'
import { fitDocumentLayout } from './reflowLabel'
import {
  fullBleedBorder,
  layoutAveryAddressElements,
  layoutGhsElements,
  layoutGs1Elements,
  layoutProductElements,
  layoutShippingElements,
} from './labelLayout'
import { ghsPictogramSvgDataUrl, ghsToSampleData } from './ghs'
import { udiSampleData } from './udi'
import { findStockById, stockSizeMm } from './zebraStocks'

export type LabelTemplate = {
  id: string
  name: string
  blurb: string
  stockId: string
  build: () => LabelDocument
}

function blankOnStock(stockId: string, name: string): LabelDocument {
  const stock = findStockById(stockId)
  const size = stock ? stockSizeMm(stock) : { w: 101.6, h: 50.8 }
  return fitDocumentLayout({
    ...createDefaultDocument(),
    name,
    stockId: stock?.id ?? 'custom',
    size,
    elements: [fullBleedBorder(size)],
  })
}

/** Blank label at any width × height (mm). stockId is always "custom". */
export function buildBlankCustomSize(
  wMm: number,
  hMm: number,
  name?: string,
): LabelDocument {
  const w = Math.max(1, Math.round(wMm * 1000) / 1000)
  const h = Math.max(1, Math.round(hMm * 1000) / 1000)
  const size = { w, h }
  const label =
    name?.trim() ||
    `Custom ${Number((w / 25.4).toFixed(3))}×${Number((h / 25.4).toFixed(3))}″`
  return fitDocumentLayout({
    ...createDefaultDocument(),
    name: label,
    stockId: 'custom',
    size,
    elements: [fullBleedBorder(size)],
  })
}

function productBarcode(): LabelDocument {
  const doc = createDefaultDocument()
  return fitDocumentLayout({
    ...doc,
    elements: layoutProductElements(doc.size),
  })
}

function shipping4x6(): LabelDocument {
  const stock = findStockById('4x6')!
  const size = stockSizeMm(stock)
  return fitDocumentLayout({
    ...blankOnStock('4x6', 'Shipping 4×6'),
    sampleData: {
      product_name: 'Outbound Shipment',
      sku: 'SHIP-10042',
      serial: '000001',
      lot: 'LOT-1',
      gtin: '00012345678905',
    },
    elements: layoutShippingElements(size),
  })
}

function gs1Medical(): LabelDocument {
  const stock = findStockById('4x2')!
  const size = stockSizeMm(stock)
  return fitDocumentLayout({
    ...blankOnStock('4x2', 'UDI / GS1 DataMatrix'),
    sampleData: udiSampleData(),
    elements: layoutGs1Elements(size),
  })
}

function ghsChemical(): LabelDocument {
  const stock = findStockById('4x2')!
  const size = stockSizeMm(stock)
  const sample = ghsToSampleData({
    productName: 'Isopropanol 70%',
    signal: 'Danger',
    pictogramIds: ['GHS02', 'GHS07'],
    hCodes: ['H225', 'H319'],
    pCodes: ['P210', 'P280', 'P305+P351+P338'],
    supplier: 'Ramko Chemicals',
    cas: '67-63-0',
  })
  const elements = layoutGhsElements(size).map((el) => {
    if (el.type === 'image' && el.name === 'GHS pictogram') {
      return { ...el, src: ghsPictogramSvgDataUrl('GHS02') }
    }
    return el
  })
  return fitDocumentLayout({
    ...blankOnStock('4x2', 'GHS Chemical'),
    sampleData: sample,
    elements,
  })
}

function averyAddress(): LabelDocument {
  const stock = findStockById('avery-5160')!
  const size = stockSizeMm(stock)
  return fitDocumentLayout({
    ...blankOnStock('avery-5160', 'Avery 5160 Address'),
    sampleData: {
      product_name: 'Jane Receiver',
      sku: '123 Warehouse Rd',
      lot: 'City, ST 00000',
      gtin: '',
      serial: '',
    },
    elements: layoutAveryAddressElements(size),
  })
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
    name: 'UDI / GS1 DataMatrix',
    blurb: 'FDA/EU DI+PI (01)(17)(10)(21)',
    stockId: '4x2',
    build: gs1Medical,
  },
  {
    id: 'ghs-chemical',
    name: 'GHS Chemical',
    blurb: 'Signal word, H/P codes, pictogram',
    stockId: '4x2',
    build: ghsChemical,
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
    blurb: 'Empty shipping size (portrait)',
    stockId: '4x6',
    build: () => blankOnStock('4x6', 'Blank 4×6'),
  },
  {
    id: 'blank-6x4',
    name: 'Blank 6×4',
    blurb: 'Empty shipping size (landscape)',
    stockId: '6x4',
    build: () => blankOnStock('6x4', 'Blank 6×4'),
  },
]
