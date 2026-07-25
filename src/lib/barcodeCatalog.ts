import type { BarcodeSymbology } from '../types/label'

export type BarcodeCategoryId =
  | 'common'
  | 'gs1-app'
  | 'gs1-sym'
  | 'healthcare'
  | 'postal'

export type BarcodeOption = {
  id: BarcodeSymbology
  label: string
  /** Sample text that usually renders in bwip-js for preview */
  sample: string
  humanReadable?: boolean
}

export type BarcodeCategory = {
  id: BarcodeCategoryId
  label: string
  options: BarcodeOption[]
}

export const BARCODE_CATEGORIES: BarcodeCategory[] = [
  {
    id: 'common',
    label: 'Common Bar Codes',
    options: [
      { id: 'code128', label: 'Code 128', sample: 'RAMKO-0042' },
      { id: 'code39', label: 'Code 39', sample: 'RAMKO42' },
      { id: 'code93', label: 'Code 93', sample: 'RAMKO42' },
      { id: 'codabar', label: 'Codabar', sample: 'A123456B' },
      { id: 'interleaved2of5', label: 'Interleaved 2 of 5', sample: '1234567890' },
      { id: 'msi', label: 'MSI Plessey', sample: '1234567' },
      { id: 'qrcode', label: 'QR Code', sample: 'https://ramko.track/sku', humanReadable: false },
      { id: 'datamatrix', label: 'Data Matrix', sample: 'RW-A1-0042', humanReadable: false },
      { id: 'pdf417', label: 'PDF417', sample: 'Ramko Track PDF417', humanReadable: false },
      { id: 'azteccode', label: 'Aztec', sample: 'RAMKO-AZTEC', humanReadable: false },
      { id: 'maxicode', label: 'MaxiCode', sample: '[)>\x1e01\x1d96123456789\x1dUPSN\x1e\x04', humanReadable: false },
    ],
  },
  {
    id: 'gs1-app',
    label: 'GS1 (by Application)',
    options: [
      { id: 'gs1-128', label: 'GS1-128', sample: '(01)00012345678905' },
      { id: 'gs1datamatrix', label: 'GS1 DataMatrix', sample: '(01)00012345678905', humanReadable: false },
      { id: 'gs1qrcode', label: 'GS1 QR Code', sample: '(01)00012345678905', humanReadable: false },
      { id: 'itf14', label: 'ITF-14', sample: '00012345678905' },
      { id: 'ean13', label: 'EAN-13', sample: '5901234123457' },
      { id: 'upca', label: 'UPC-A', sample: '012345678905' },
    ],
  },
  {
    id: 'gs1-sym',
    label: 'GS1 (by Symbology)',
    options: [
      { id: 'gs1-128', label: 'GS1-128', sample: '(01)00012345678905' },
      { id: 'gs1datamatrix', label: 'GS1 DataMatrix', sample: '(01)00012345678905', humanReadable: false },
      { id: 'gs1qrcode', label: 'GS1 QR Code', sample: '(01)00012345678905', humanReadable: false },
      { id: 'databaromni', label: 'GS1 DataBar Omnidirectional', sample: '(01)00012345678905' },
      { id: 'databarstacked', label: 'GS1 DataBar Stacked', sample: '(01)00012345678905' },
      { id: 'databartruncated', label: 'GS1 DataBar Truncated', sample: '(01)00012345678905' },
      { id: 'databarexpanded', label: 'GS1 DataBar Expanded', sample: '(01)00012345678905(10)LOT42' },
      { id: 'databarlimited', label: 'GS1 DataBar Limited', sample: '(01)15012345678907' },
      { id: 'itf14', label: 'ITF-14', sample: '00012345678905' },
      { id: 'ean13', label: 'EAN-13', sample: '5901234123457' },
      { id: 'ean8', label: 'EAN-8', sample: '96385074' },
      { id: 'upca', label: 'UPC-A', sample: '012345678905' },
      { id: 'upce', label: 'UPC-E', sample: '01234565' },
    ],
  },
  {
    id: 'healthcare',
    label: 'Health Care',
    options: [
      { id: 'hibccode128', label: 'HIBC Code 128', sample: '+A123BJC5D6E71' },
      { id: 'hibcdatamatrix', label: 'HIBC Data Matrix', sample: '+A123BJC5D6E71', humanReadable: false },
      { id: 'pharmacode', label: 'Pharmacode', sample: '117480' },
      { id: 'code32', label: 'Code 32 (Italian Pharma)', sample: '01234567' },
      { id: 'gs1datamatrix', label: 'GS1 DataMatrix (UDI)', sample: '(01)00012345678905(17)280101(10)LOT', humanReadable: false },
    ],
  },
  {
    id: 'postal',
    label: 'Postal / Shipping',
    options: [
      { id: 'postnet', label: 'POSTNET', sample: '12345' },
      { id: 'planet', label: 'PLANET', sample: '12345678901' },
      { id: 'onecode', label: 'USPS Intelligent Mail', sample: '0123456709498765432101234567891' },
      { id: 'royalmail', label: 'Royal Mail 4-State', sample: 'LE28HS9Z' },
      { id: 'auspost', label: 'Australia Post', sample: '5956439111aba 9' },
      { id: 'kix', label: 'KIX (Dutch)', sample: '1231FZ13XHS' },
      { id: 'japanpost', label: 'Japan Post', sample: '6549878' },
      { id: 'maxicode', label: 'MaxiCode (UPS)', sample: '[)>\x1e01\x1d96123456789\x1dUPSN\x1e\x04', humanReadable: false },
    ],
  },
]

export function labelForSymbology(id: BarcodeSymbology): string {
  for (const cat of BARCODE_CATEGORIES) {
    const hit = cat.options.find((o) => o.id === id)
    if (hit) return hit.label
  }
  return id
}

/** Default for new text / datetime — keep in sync with defaults.ts & templates. */
export const DEFAULT_LABEL_FONT_FAMILY =
  'Inter, SF Pro Text, system-ui, sans-serif' as const

/**
 * The one catalog every font picker reads from. Groups are the source of
 * truth; the flat list and the label map are derived so a family can never
 * appear in one and be missing from the other.
 *
 * Every stack is web-safe / system-installed on purpose — the designer has to
 * keep working offline and a downloaded webfont that fails to arrive would
 * silently reflow a label that was already approved for print.
 */
const FONT_GROUP_DEFS = [
  {
    label: 'Sans',
    fonts: [
      DEFAULT_LABEL_FONT_FAMILY,
      'Helvetica, Arial, sans-serif',
      'Arial, Helvetica, sans-serif',
      'Verdana, Geneva, sans-serif',
      'Tahoma, Geneva, sans-serif',
      'Trebuchet MS, Helvetica, sans-serif',
      'Gill Sans, Gill Sans MT, Calibri, sans-serif',
      'Segoe UI, system-ui, sans-serif',
      'SF Pro Text, system-ui, sans-serif',
      'Avenir Next, Avenir, Segoe UI, sans-serif',
      'Futura, Trebuchet MS, Century Gothic, sans-serif',
      'Optima, Candara, Calibri, sans-serif',
      'Calibri, Candara, Segoe UI, sans-serif',
      'Franklin Gothic Medium, Arial Narrow, Arial, sans-serif',
      'Arial Narrow, Helvetica Condensed, sans-serif',
    ],
  },
  {
    label: 'Serif',
    fonts: [
      'Times New Roman, Times, serif',
      'Georgia, Times, serif',
      'Cambria, Georgia, serif',
      'Palatino Linotype, Book Antiqua, Palatino, serif',
      'Baskerville, Palatino, Georgia, serif',
      'Garamond, Baskerville, Times New Roman, serif',
    ],
  },
  {
    label: 'Mono',
    fonts: [
      'Courier New, Courier, monospace',
      'Consolas, Menlo, Liberation Mono, monospace',
      'Menlo, Monaco, Consolas, Liberation Mono, monospace',
      'Lucida Console, Monaco, monospace',
    ],
  },
  {
    label: 'Display',
    fonts: [
      'Impact, Haettenschweiler, Arial Black, sans-serif',
      'Arial Black, Gadget, sans-serif',
      'Rockwell, Rockwell Nova, Courier Bold, Georgia, serif',
      'Copperplate, Copperplate Gothic Light, Optima, sans-serif',
    ],
  },
] as const

export type FontFamilyOption =
  (typeof FONT_GROUP_DEFS)[number]['fonts'][number]

export type FontFamilyGroup = {
  label: string
  fonts: readonly FontFamilyOption[]
}

/** Grouped for the font picker's section headers. */
export const FONT_FAMILY_GROUPS: readonly FontFamilyGroup[] = FONT_GROUP_DEFS

/** Flat catalog in group order. */
export const FONT_FAMILIES: readonly FontFamilyOption[] =
  FONT_GROUP_DEFS.flatMap((g) => g.fonts as readonly FontFamilyOption[])

export const FONT_FAMILY_LABELS: Record<FontFamilyOption, string> = {
  [DEFAULT_LABEL_FONT_FAMILY]: 'Inter (default)',
  'Helvetica, Arial, sans-serif': 'Helvetica',
  'Arial, Helvetica, sans-serif': 'Arial',
  'Verdana, Geneva, sans-serif': 'Verdana',
  'Tahoma, Geneva, sans-serif': 'Tahoma',
  'Trebuchet MS, Helvetica, sans-serif': 'Trebuchet MS',
  'Gill Sans, Gill Sans MT, Calibri, sans-serif': 'Gill Sans',
  'Segoe UI, system-ui, sans-serif': 'Segoe UI',
  'SF Pro Text, system-ui, sans-serif': 'SF Pro Text',
  'Avenir Next, Avenir, Segoe UI, sans-serif': 'Avenir Next',
  'Futura, Trebuchet MS, Century Gothic, sans-serif': 'Futura',
  'Optima, Candara, Calibri, sans-serif': 'Optima',
  'Calibri, Candara, Segoe UI, sans-serif': 'Calibri',
  'Franklin Gothic Medium, Arial Narrow, Arial, sans-serif': 'Franklin Gothic',
  'Arial Narrow, Helvetica Condensed, sans-serif': 'Arial Narrow',
  'Times New Roman, Times, serif': 'Times New Roman',
  'Georgia, Times, serif': 'Georgia',
  'Cambria, Georgia, serif': 'Cambria',
  'Palatino Linotype, Book Antiqua, Palatino, serif': 'Palatino',
  'Baskerville, Palatino, Georgia, serif': 'Baskerville',
  'Garamond, Baskerville, Times New Roman, serif': 'Garamond',
  'Courier New, Courier, monospace': 'Courier New',
  'Consolas, Menlo, Liberation Mono, monospace': 'Consolas',
  'Menlo, Monaco, Consolas, Liberation Mono, monospace': 'Menlo / Monaco',
  'Lucida Console, Monaco, monospace': 'Lucida Console',
  'Impact, Haettenschweiler, Arial Black, sans-serif': 'Impact',
  'Arial Black, Gadget, sans-serif': 'Arial Black',
  'Rockwell, Rockwell Nova, Courier Bold, Georgia, serif': 'Rockwell Slab',
  'Copperplate, Copperplate Gothic Light, Optima, sans-serif': 'Copperplate',
}

/** Catalog label for a family, or the primary family name if it is imported. */
export function labelForFontFamily(family: string): string {
  const known = FONT_FAMILY_LABELS[family as FontFamilyOption]
  if (known) return known
  const first = family.split(',')[0]?.trim().replace(/^["']|["']$/g, '')
  return first || family
}

export function isCatalogFontFamily(family: string): boolean {
  return Boolean(FONT_FAMILY_LABELS[family as FontFamilyOption])
}
