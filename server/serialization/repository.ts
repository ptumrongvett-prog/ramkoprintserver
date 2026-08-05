import type {
  AllocateResult,
  CodeComponents,
  LabelType,
  SerializationProfile,
  SerializationSegment,
  UniquenessScope,
} from './types.ts'

export type LoadedSerialization = {
  labelType: LabelType
  profile: SerializationProfile
  segments: SerializationSegment[]
}

export type CounterLockResult = {
  previousValue: number
  /** Value issued to this allocation (after increment). */
  allocatedValue: number
}

/**
 * Persistence port. MSSQL implementation uses UPDLOCK/HOLDLOCK inside a transaction.
 * In-memory implementation uses an async mutex for the same serial semantics in tests.
 */
export interface SerializationRepository {
  loadActiveByLabelTypeCode(labelTypeCode: string): Promise<LoadedSerialization>

  /**
   * Begin unit-of-work. All allocate steps for one code must run inside `fn`.
   */
  withTransaction<T>(fn: (tx: SerializationTransaction) => Promise<T>): Promise<T>
}

export interface SerializationTransaction {
  /**
   * Lock counter row (create if missing at startingValue-1 conceptually,
   * then allocate next = max(startingValue, current+1) semantics:
   * currentValue stores the last issued number; first allocate returns startingValue.
   */
  allocateSequence(
    profileId: number,
    scopeKey: string,
    startingValue: number,
  ): Promise<CounterLockResult>

  codeExists(generatedCode: string, labelTypeId: number, scope: UniquenessScope): Promise<boolean>

  insertPrintArtifacts(input: {
    labelTypeId: number
    profileId: number
    generatedCode: string
    scopeKey: string
    sequenceValue: number
    components: CodeComponents
    requestedBy?: string
  }): Promise<Pick<AllocateResult, 'printJobId' | 'printedLabelId' | 'generatedLabelCodeId'>>
}
