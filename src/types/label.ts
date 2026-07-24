export type LabelUnit = 'mm'

/** bwip-js bcid values we support in the designer + ZPL map. */
export type BarcodeSymbology =
  | 'code128'
  | 'gs1-128'
  | 'qrcode'
  | 'gs1qrcode'
  | 'datamatrix'
  | 'gs1datamatrix'
  | 'pdf417'
  | 'ean13'
  | 'ean8'
  | 'upca'
  | 'upce'
  | 'itf14'
  | 'interleaved2of5'
  | 'code39'
  | 'code93'
  | 'codabar'
  | 'msi'
  | 'databaromni'
  | 'databarstacked'
  | 'databartruncated'
  | 'databarexpanded'
  | 'databarlimited'
  | 'azteccode'
  | 'maxicode'
  | 'postnet'
  | 'planet'
  | 'royalmail'
  | 'auspost'
  | 'kix'
  | 'japanpost'
  | 'onecode'
  | 'pharmacode'
  | 'code32'
  | 'hibccode128'
  | 'hibcdatamatrix'

export type LabelElementBase = {
  id: string
  x: number
  y: number
  w: number
  h: number
  rotation?: number
}

export type TextElement = LabelElementBase & {
  type: 'text'
  value: string
  fontSize: number
  fontFamily: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  color?: string
  align?: 'left' | 'center' | 'right'
}

export type RectElement = LabelElementBase & {
  type: 'rect'
  fill?: string
  stroke?: string
  strokeWidth?: number
}

export type LineElement = LabelElementBase & {
  type: 'line'
  stroke?: string
  strokeWidth?: number
}

export type BarcodeElement = LabelElementBase & {
  type: 'barcode'
  value: string
  symbology: BarcodeSymbology
  humanReadable?: boolean
}

export type ImageElement = LabelElementBase & {
  type: 'image'
  src: string
  name?: string
}

/** Live or data-driven date/time stamp on the label. */
export type DateTimeElement = LabelElementBase & {
  type: 'datetime'
  /** Tokens: YYYY YY MM DD HH mm ss — e.g. "YYYY-MM-DD" or "MM/DD/YYYY HH:mm" */
  format: string
  fontSize: number
  fontFamily: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  color?: string
  align?: 'left' | 'center' | 'right'
  /** If set, parse this data field as a date; otherwise use wall clock at print/preview. */
  sourceField?: string
}

export type LabelElement =
  | TextElement
  | RectElement
  | LineElement
  | BarcodeElement
  | ImageElement
  | DateTimeElement

export type SerialConfig = {
  field: string
  kind: 'numeric' | 'alpha'
  start: number
  step: number
  pad: number
  prefix?: string
}

export type LabelDocument = {
  version: 1
  name: string
  unit: LabelUnit
  size: { w: number; h: number }
  dpi: number
  /** Zebra stock preset id from zebraStocks, or "custom" */
  stockId?: string
  elements: LabelElement[]
  sampleData: Record<string, string>
  serial?: SerialConfig
}

export type ElementType = LabelElement['type']

export type DataRow = Record<string, string>
