import type {
  SerializationRepository,
  SerializationTransaction,
  LoadedSerialization,
} from './repository.ts'
import {
  SerializationError,
  type CodeComponents,
  type LabelType,
  type SerializationProfile,
  type SerializationSegment,
  type UniquenessScope,
} from './types.ts'

type CounterRow = { currentValue: number; lastAllocatedAt: string | null }

/**
 * In-memory SoT with a process-wide mutex — mirrors MSSQL UPDLOCK/HOLDLOCK
 * serial allocation for unit/concurrency tests without a database.
 */
export class MemorySerializationRepository implements SerializationRepository {
  labelTypes = new Map<string, LabelType>()
  profiles = new Map<number, SerializationProfile>()
  segments = new Map<number, SerializationSegment[]>()
  counters = new Map<string, CounterRow>()
  generatedGlobal = new Set<string>()
  generatedByType = new Map<number, Set<string>>()

  private nextLabelTypeId = 1
  private nextProfileId = 1
  private nextSegmentId = 1
  private nextPrintJobId = 1
  private nextPrintedLabelId = 1
  private nextGeneratedId = 1
  private chain: Promise<unknown> = Promise.resolve()

  seedLabelType(input: Omit<LabelType, 'labelTypeId' | 'isActive'> & { isActive?: boolean }): LabelType {
    const row: LabelType = {
      labelTypeId: this.nextLabelTypeId++,
      labelTypeCode: input.labelTypeCode,
      labelTypeName: input.labelTypeName,
      templateId: input.templateId ?? null,
      isActive: input.isActive ?? true,
    }
    this.labelTypes.set(row.labelTypeCode, row)
    return row
  }

  seedProfile(
    profile: Omit<SerializationProfile, 'serializationProfileId' | 'isActive'> & {
      isActive?: boolean
    },
    segs: Array<Omit<SerializationSegment, 'segmentId' | 'serializationProfileId'>>,
  ): SerializationProfile {
    const id = this.nextProfileId++
    const row: SerializationProfile = {
      ...profile,
      serializationProfileId: id,
      isActive: profile.isActive ?? true,
      overflowPolicy: profile.overflowPolicy ?? 'BLOCK',
      uniquenessScope: profile.uniquenessScope ?? 'GLOBAL',
    }
    this.profiles.set(id, row)
    this.segments.set(
      id,
      segs.map((s, i) => ({
        ...s,
        segmentId: this.nextSegmentId++,
        serializationProfileId: id,
        position: s.position ?? i + 1,
        paddingCharacter: s.paddingCharacter ?? '0',
        paddingDirection: s.paddingDirection ?? 'LEFT',
      })),
    )
    return row
  }

  async loadActiveByLabelTypeCode(labelTypeCode: string): Promise<LoadedSerialization> {
    const labelType = this.labelTypes.get(labelTypeCode)
    if (!labelType || !labelType.isActive) {
      throw new SerializationError(
        'LABEL_TYPE_NOT_FOUND',
        `Active LabelType "${labelTypeCode}" not found`,
      )
    }
    const profile = [...this.profiles.values()].find(
      (p) => p.labelTypeId === labelType.labelTypeId && p.isActive,
    )
    if (!profile) {
      throw new SerializationError(
        'PROFILE_NOT_FOUND',
        `No active SerializationProfile for LabelType "${labelTypeCode}"`,
      )
    }
    const segments = this.segments.get(profile.serializationProfileId) ?? []
    if (segments.length === 0) {
      throw new SerializationError(
        'SEGMENTS_MISSING',
        `SerializationProfile ${profile.serializationProfileId} has no segments`,
      )
    }
    return { labelType, profile, segments }
  }

  async withTransaction<T>(fn: (tx: SerializationTransaction) => Promise<T>): Promise<T> {
    const run = this.chain.then(async () => {
      // Snapshot for rollback (mirrors MSSQL transaction abort).
      const snapCounters = new Map(this.counters)
      const snapGlobal = new Set(this.generatedGlobal)
      const snapByType = new Map(
        [...this.generatedByType.entries()].map(([k, v]) => [k, new Set(v)]),
      )
      const ids = {
        job: this.nextPrintJobId,
        printed: this.nextPrintedLabelId,
        generated: this.nextGeneratedId,
      }
      try {
        return await fn(this.createTx())
      } catch (err) {
        this.counters = snapCounters
        this.generatedGlobal = snapGlobal
        this.generatedByType = snapByType
        this.nextPrintJobId = ids.job
        this.nextPrintedLabelId = ids.printed
        this.nextGeneratedId = ids.generated
        throw err
      }
    })
    this.chain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private counterKey(profileId: number, scopeKey: string): string {
    return `${profileId}||${scopeKey}`
  }

  private createTx(): SerializationTransaction {
    return {
      allocateSequence: async (profileId, scopeKey, startingValue) => {
        const key = this.counterKey(profileId, scopeKey)
        let row = this.counters.get(key)
        if (!row) {
          // currentValue = last issued; none yet → allocate startingValue
          const allocatedValue = startingValue
          this.counters.set(key, {
            currentValue: allocatedValue,
            lastAllocatedAt: new Date().toISOString(),
          })
          return { previousValue: startingValue - 1, allocatedValue }
        }
        const allocatedValue = row.currentValue + 1
        row = {
          currentValue: allocatedValue,
          lastAllocatedAt: new Date().toISOString(),
        }
        this.counters.set(key, row)
        return { previousValue: allocatedValue - 1, allocatedValue }
      },

      codeExists: async (generatedCode, labelTypeId, scope) => {
        if (scope === 'GLOBAL') return this.generatedGlobal.has(generatedCode)
        const set = this.generatedByType.get(labelTypeId)
        return Boolean(set?.has(generatedCode))
      },

      insertPrintArtifacts: async (input) => {
        if (input.components.finalCode !== input.generatedCode) {
          throw new SerializationError(
            'COMPONENT_MISMATCH',
            'components.finalCode must equal generatedCode',
          )
        }
        const scope = this.profiles.get(input.profileId)?.uniquenessScope ?? 'GLOBAL'
        if (scope === 'GLOBAL') {
          if (this.generatedGlobal.has(input.generatedCode)) {
            throw new SerializationError(
              'DUPLICATE_GENERATED_CODE',
              `GeneratedCode "${input.generatedCode}" already exists (GLOBAL uniqueness)`,
            )
          }
          this.generatedGlobal.add(input.generatedCode)
        } else {
          let set = this.generatedByType.get(input.labelTypeId)
          if (!set) {
            set = new Set()
            this.generatedByType.set(input.labelTypeId, set)
          }
          if (set.has(input.generatedCode)) {
            throw new SerializationError(
              'DUPLICATE_GENERATED_CODE',
              `GeneratedCode "${input.generatedCode}" already exists for LabelTypeId ${input.labelTypeId}`,
            )
          }
          set.add(input.generatedCode)
        }

        const printJobId = this.nextPrintJobId++
        const printedLabelId = this.nextPrintedLabelId++
        const generatedLabelCodeId = this.nextGeneratedId++
        void input as CodeComponents
        return { printJobId, printedLabelId, generatedLabelCodeId }
      },
    }
  }
}
