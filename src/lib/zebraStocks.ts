/**
 * Common Zebra thermal label stock sizes (width × height).
 * Sources: Zebra / reseller media catalogs (Z-Perform, Z-Select, etc.),
 * shipping 4×6 standard, retail barcode sizes.
 * Dimensions stored in inches; convert with inchToMm for the label model.
 */

export type StockCategory =
  | 'shipping'
  | 'warehouse'
  | 'product'
  | 'shelf'
  | 'barcode'
  | 'narrow'
  | 'square'
  | 'sheet'
  | 'custom'

export type ZebraStock = {
  id: string
  /** Display name, e.g. 4×6″ Shipping */
  name: string
  /** Width in inches (across printhead) */
  wIn: number
  /** Height in inches (along feed) */
  hIn: number
  category: StockCategory
  note?: string
}

export const INCH_TO_MM = 25.4

export function inchToMm(inches: number): number {
  return Math.round(inches * INCH_TO_MM * 1000) / 1000
}

export function mmToInch(mm: number): number {
  return Math.round((mm / INCH_TO_MM) * 1000) / 1000
}

/** Deduped catalog of widely used Zebra roll / die-cut sizes. */
export const ZEBRA_STOCKS: ZebraStock[] = [
  // —— Shipping / carrier ——
  {
    id: '4x6',
    name: '4×6″ Shipping',
    wIn: 4,
    hIn: 6,
    category: 'shipping',
    note: 'USPS / UPS / FedEx standard',
  },
  {
    id: '4x6.5',
    name: '4×6.5″ Extended shipping',
    wIn: 4,
    hIn: 6.5,
    category: 'shipping',
  },
  {
    id: '4x6.75',
    name: '4×6.75″ Extended shipping',
    wIn: 4,
    hIn: 6.75,
    category: 'shipping',
  },
  {
    id: '4x8',
    name: '4×8″ Large shipping',
    wIn: 4,
    hIn: 8,
    category: 'shipping',
  },
  {
    id: '6x4',
    name: '6×4″ Landscape shipping',
    wIn: 6,
    hIn: 4,
    category: 'shipping',
    note: 'Wide-head / landscape',
  },

  // —— Warehouse / logistics ——
  {
    id: '4x2',
    name: '4×2″ Warehouse / pallet',
    wIn: 4,
    hIn: 2,
    category: 'warehouse',
  },
  {
    id: '4x2.5',
    name: '4×2.5″ Warehouse',
    wIn: 4,
    hIn: 2.5,
    category: 'warehouse',
  },
  {
    id: '4x3',
    name: '4×3″ Logistics',
    wIn: 4,
    hIn: 3,
    category: 'warehouse',
  },
  {
    id: '4x4',
    name: '4×4″ Square shipping',
    wIn: 4,
    hIn: 4,
    category: 'warehouse',
  },
  {
    id: '4x5',
    name: '4×5″ Large logistics',
    wIn: 4,
    hIn: 5,
    category: 'warehouse',
  },
  {
    id: '3x5',
    name: '3×5″ Large product',
    wIn: 3,
    hIn: 5,
    category: 'warehouse',
  },
  {
    id: '2x4',
    name: '2×4″ Narrow shipping',
    wIn: 2,
    hIn: 4,
    category: 'warehouse',
  },
  {
    id: '2.25x4',
    name: '2.25×4″ Narrow shipping',
    wIn: 2.25,
    hIn: 4,
    category: 'warehouse',
  },

  // —— Product / general ——
  {
    id: '3x2',
    name: '3×2″ Product',
    wIn: 3,
    hIn: 2,
    category: 'product',
  },
  {
    id: '3x1.5',
    name: '3×1.5″ Product / shelf',
    wIn: 3,
    hIn: 1.5,
    category: 'product',
  },
  {
    id: '2x3',
    name: '2×3″ General',
    wIn: 2,
    hIn: 3,
    category: 'product',
  },
  {
    id: '2.25x2',
    name: '2.25×2″ Retail',
    wIn: 2.25,
    hIn: 2,
    category: 'product',
  },
  {
    id: '1.25x1',
    name: '1.25×1″ Product',
    wIn: 1.25,
    hIn: 1,
    category: 'product',
  },

  // —— Shelf / location ——
  {
    id: '4x1',
    name: '4×1″ Wide shelf',
    wIn: 4,
    hIn: 1,
    category: 'shelf',
  },
  {
    id: '4x1.375',
    name: '4×1.375″ Shelf',
    wIn: 4,
    hIn: 1.375,
    category: 'shelf',
  },
  {
    id: '4x1.5',
    name: '4×1.5″ Shelf',
    wIn: 4,
    hIn: 1.5,
    category: 'shelf',
  },
  {
    id: '3x1',
    name: '3×1″ Shelf tag',
    wIn: 3,
    hIn: 1,
    category: 'shelf',
  },

  // —— Barcode / inventory ——
  {
    id: '2.25x1.25',
    name: '2.25×1.25″ Retail barcode',
    wIn: 2.25,
    hIn: 1.25,
    category: 'barcode',
    note: 'Common UPC / EAN retail',
  },
  {
    id: '2x1',
    name: '2×1″ Inventory',
    wIn: 2,
    hIn: 1,
    category: 'barcode',
  },
  {
    id: '1.25x0.75',
    name: '1.25×0.75″ Compact barcode',
    wIn: 1.25,
    hIn: 0.75,
    category: 'barcode',
  },
  {
    id: '1x0.5',
    name: '1×0.5″ Tiny barcode',
    wIn: 1,
    hIn: 0.5,
    category: 'barcode',
  },

  // —— Narrow / cable / pharmacy ——
  {
    id: '1x3',
    name: '1×3″ Cable / rack',
    wIn: 1,
    hIn: 3,
    category: 'narrow',
  },
  {
    id: '1x2',
    name: '1×2″ Pharmacy / narrow',
    wIn: 1,
    hIn: 2,
    category: 'narrow',
  },

  // —— Squares ——
  {
    id: '1x1',
    name: '1×1″ Small square',
    wIn: 1,
    hIn: 1,
    category: 'square',
  },
  {
    id: '2x2',
    name: '2×2″ Square',
    wIn: 2,
    hIn: 2,
    category: 'square',
  },
  {
    id: '3x3',
    name: '3×3″ Square',
    wIn: 3,
    hIn: 3,
    category: 'square',
  },

  // —— Avery-style sheet labels (single-label size) ——
  {
    id: 'avery-5160',
    name: 'Avery 5160 (1×2⅝″)',
    wIn: 2.625,
    hIn: 1,
    category: 'sheet',
    note: '30/sheet address',
  },
  {
    id: 'avery-5163',
    name: 'Avery 5163 (2×4″)',
    wIn: 4,
    hIn: 2,
    category: 'sheet',
    note: '10/sheet shipping',
  },
  {
    id: 'avery-5164',
    name: 'Avery 5164 (3⅓×4″)',
    wIn: 4,
    hIn: 3.333,
    category: 'sheet',
    note: '6/sheet',
  },
  {
    id: 'avery-5167',
    name: 'Avery 5167 (½×1¾″)',
    wIn: 1.75,
    hIn: 0.5,
    category: 'sheet',
    note: '80/sheet return',
  },
  {
    id: 'avery-5168',
    name: 'Avery 5168 (3½×5″)',
    wIn: 5,
    hIn: 3.5,
    category: 'sheet',
    note: '4/sheet',
  },
  {
    id: 'avery-8255',
    name: 'Avery 8255 (1⅝×3⅞″)',
    wIn: 3.875,
    hIn: 1.625,
    category: 'sheet',
    note: '12/sheet shipping',
  },
  {
    id: 'avery-94200',
    name: 'Avery 94200 (½×1¾″)',
    wIn: 1.75,
    hIn: 0.5,
    category: 'sheet',
    note: '80/sheet',
  },
  {
    id: 'letter-8.5x11',
    name: 'Letter sheet 8.5×11″',
    wIn: 8.5,
    hIn: 11,
    category: 'sheet',
    note: 'Full US Letter (laser/inkjet)',
  },
  {
    id: 'a4-210x297',
    name: 'A4 sheet 210×297 mm',
    wIn: 210 / 25.4,
    hIn: 297 / 25.4,
    category: 'sheet',
    note: 'Full A4',
  },
]

const CATEGORY_LABEL: Record<StockCategory, string> = {
  shipping: 'Shipping',
  warehouse: 'Warehouse / logistics',
  product: 'Product',
  shelf: 'Shelf / location',
  barcode: 'Barcode / inventory',
  narrow: 'Narrow / cable',
  square: 'Square',
  sheet: 'Avery / sheet labels',
  custom: 'Custom',
}

export function stockSizeMm(stock: ZebraStock): { w: number; h: number } {
  return { w: inchToMm(stock.wIn), h: inchToMm(stock.hIn) }
}

export function findStockById(id: string | undefined): ZebraStock | undefined {
  if (!id || id === 'custom') return undefined
  return ZEBRA_STOCKS.find((s) => s.id === id)
}

/** Match a mm size to a known stock (tolerance ~0.15 mm). */
export function matchStockId(wMm: number, hMm: number): string {
  const tol = 0.2
  for (const s of ZEBRA_STOCKS) {
    const { w, h } = stockSizeMm(s)
    if (Math.abs(w - wMm) <= tol && Math.abs(h - hMm) <= tol) return s.id
    // Also accept swapped orientation
    if (Math.abs(w - hMm) <= tol && Math.abs(h - wMm) <= tol) return s.id
  }
  return 'custom'
}

export function stocksGrouped(): { category: StockCategory; label: string; stocks: ZebraStock[] }[] {
  const order: StockCategory[] = [
    'shipping',
    'warehouse',
    'product',
    'shelf',
    'barcode',
    'narrow',
    'square',
    'sheet',
  ]
  return order.map((category) => ({
    category,
    label: CATEGORY_LABEL[category],
    stocks: ZEBRA_STOCKS.filter((s) => s.category === category),
  }))
}

export function formatStockOption(s: ZebraStock): string {
  const mm = stockSizeMm(s)
  return `${s.name}  (${mm.w} × ${mm.h} mm)`
}
