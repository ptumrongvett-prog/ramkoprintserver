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

/** Intelligent Templates lite — show/hide object from row data. */
export type VisibilityRule = {
  field: string
  op: 'eq' | 'neq' | 'contains' | 'empty' | 'notEmpty'
  value?: string
}

export type LabelElementBase = {
  id: string
  x: number
  y: number
  w: number
  h: number
  rotation?: number
  /**
   * Designer name for compose formulas (e.g. TEXT1).
   * QR/barcode values may reference it as `[TEXT1]`.
   * With promptReq, also used as the print-form field key (e.g. lot → {{lot}}).
   */
  refName?: string
  /**
   * Ask viewer/operator to fill this before print (Inspector → Object name → Req).
   * Field key = first {{token}} in value, else slug of Object name.
   */
  promptReq?: boolean
  /** When set, object is printed/exported only if the rule matches the data row. */
  visibleWhen?: VisibilityRule
  /**
   * Keep on the design canvas (dimmed) but skip when printing / PDF / ZPL / TSPL.
   * Use for guides, notes, or layout helpers that must not leave the plant.
   */
  hideOnPrint?: boolean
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
  /**
   * Word-wrap inside the text box width (default on).
   * Off = single line that hugs the glyphs (short labels like “DESC :”).
   */
  wrap?: boolean
  /** Shrink font to fit box width/height at preview & print. */
  autoFit?: boolean
  /** Floor font size (mm) when autoFit is on. */
  minFontSize?: number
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
  /** Font for human-readable text under linear barcodes. */
  fontFamily?: string
}

export type ImageElement = LabelElementBase & {
  type: 'image'
  src: string
  name?: string
}

/** Live or data-driven date/time stamp on the label. */
export type DateTimeElement = LabelElementBase & {
  type: 'datetime'
  /**
   * Tokens: YYYY YY MM DD DDD HH mm ss, or YYDDD / JULIAN (5-digit YY + day-of-year).
   * Julian formats use a 06:00 local day boundary (not midnight).
   */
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
  autoFit?: boolean
  minFontSize?: number
}

/** Simple data table (columns + row templates from {{fields}} / CSV). */
export type TableElement = LabelElementBase & {
  type: 'table'
  /** Comma-separated header labels */
  columns: string
  /** Comma-separated field keys (or literals) per column */
  columnFields: string
  rows: number
  fontSize: number
  headerFontSize?: number
  stroke?: string
  strokeWidth?: number
  showHeader?: boolean
}

/** RFID encode block (ZPL ^RF / ^RS) — requires RFID-capable printer. */
export type RfidElement = LabelElementBase & {
  type: 'rfid'
  /** EPC / data payload — may use {{fields}} */
  value: string
  /** Memory bank: E = EPC, U = user, etc. */
  bank?: 'E' | 'U' | 'T' | 'K'
  format?: 'H' | 'A'
}

export type LabelElement =
  | TextElement
  | RectElement
  | LineElement
  | BarcodeElement
  | ImageElement
  | DateTimeElement
  | TableElement
  | RfidElement

export type SerialConfig = {
  field: string
  kind: 'numeric' | 'alpha'
  start: number
  step: number
  pad: number
  prefix?: string
}

/**
 * Optional binding to a server-side Serialization Profile (MSSQL LabelTypes).
 * When set, production unique codes are allocated by
 * `allocateAndGenerateLabelCode` — not by local `doc.serial` counters.
 * Templates should reference `{{generatedCode}}` for the composed value.
 * Legacy `serial` / `{{serial}}` remains for labels that do not use profiles.
 */
export type SerializationBinding = {
  /** Matches dbo.LabelTypes.LabelTypeCode */
  labelTypeCode: string
}

/** Print-time prompt field — keys must match {{tokens}} on the label. */
export type PrintFormFieldType =
  | 'text'
  | 'number'
  | 'select'
  | 'checkbox'
  | 'date'
  | 'textarea'

export type PrintFormField = {
  id: string
  key: string
  label: string
  type: PrintFormFieldType
  required?: boolean
  placeholder?: string
  /** Comma-separated options for select */
  options?: string
  defaultValue?: string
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
  /** Configurable multi-segment codes (MSSQL serialization engine). */
  serialization?: SerializationBinding
  /**
   * Viewer/operator prompts before print (saved with the template).
   * Keys match {{field}} tokens on elements.
   */
  printForm?: PrintFormField[]
  /** Photos cut/copied from the canvas, kept with this template for reuse. */
  photos?: TemplatePhoto[]
}

/** Photo saved as a reusable asset with this template (Cut/Copy photo). */
export type TemplatePhoto = {
  id: string
  src: string
  name?: string
  /** Original placed size in mm, so re-placing keeps the same size. */
  w?: number
  h?: number
  addedAt: number
}

export type ElementType = LabelElement['type']

export type DataRow = Record<string, string>
