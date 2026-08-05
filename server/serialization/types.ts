/** Configurable serialization-rule engine types (MSSQL-aligned). */

export type ResetPolicy =
  | 'NEVER'
  | 'DAILY'
  | 'YEARLY'
  | 'PER_PART'
  | 'PER_PART_PER_DAY'
  | 'PER_JOB'
  | 'PER_LOT'
  | 'PER_PART_PER_LOT'

export type OverflowPolicy = 'BLOCK'

/** Default: globally unique codes. PER_LABEL_TYPE only when business documents it. */
export type UniquenessScope = 'GLOBAL' | 'PER_LABEL_TYPE'

export type SegmentType =
  | 'FIELD'
  | 'FIXED_TEXT'
  | 'YEAR'
  | 'MONTH'
  | 'DAY'
  | 'JULIAN_DAY'
  | 'JULIAN_YEAR'
  | 'SEQUENCE'

export type PaddingDirection = 'LEFT' | 'RIGHT'

/** Built-in transform ids — profiles reference these by name; no label-type hard-coding. */
export type TransformRule =
  | 'NONE'
  | 'UPPER'
  | 'LOWER'
  | 'TRIM'
  | 'LAST_N' // take last `Length` chars of source
  | 'FIRST_N'
  | 'PART_CODE_LAST4' // common industrial: last 4 of part number digits/alphanumerics

export type LabelType = {
  labelTypeId: number
  labelTypeCode: string
  labelTypeName: string
  templateId?: string | null
  isActive: boolean
}

export type SerializationProfile = {
  serializationProfileId: number
  labelTypeId: number
  profileName: string
  totalLength: number
  resetPolicy: ResetPolicy
  sequenceLength: number
  startingValue: number
  overflowPolicy: OverflowPolicy
  uniquenessScope: UniquenessScope
  isActive: boolean
}

export type SerializationSegment = {
  segmentId: number
  serializationProfileId: number
  position: number
  segmentType: SegmentType
  sourceField?: string | null
  fixedValue?: string | null
  length: number
  paddingCharacter: string
  paddingDirection: PaddingDirection
  dateFormat?: string | null
  transformRule?: TransformRule | string | null
}

export type SerialCounter = {
  serialCounterId: number
  serializationProfileId: number
  scopeKey: string
  currentValue: number
  lastAllocatedAt?: string | null
}

export type SourceFields = Record<string, string | number | undefined | null>

export type AllocateRequest = {
  labelTypeCode: string
  sourceFields: SourceFields
  /** Wall-clock / print instant; injectable for tests. */
  now?: Date
  requestedBy?: string
  jobId?: string
  quantity?: number
}

export type CodeComponents = {
  partNumber?: string
  partCode?: string
  julianYear?: number
  julianDay?: number
  year?: number
  month?: number
  day?: number
  sequence: number
  formattedSequence: string
  finalCode: string
  scopeKey: string
  labelTypeCode: string
  profileName: string
  segments: Record<string, string>
  [key: string]: unknown
}

export type AllocateResult = {
  generatedCode: string
  sequenceValue: number
  scopeKey: string
  components: CodeComponents
  printedLabelId: number
  printJobId: number
  generatedLabelCodeId: number
  /** Data row stamp for templates — includes generatedCode. */
  rowData: Record<string, string>
}

export class SerializationError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'SerializationError'
    this.code = code
  }
}
