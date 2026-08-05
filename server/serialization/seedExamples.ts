import type { MemorySerializationRepository } from './storeMemory.ts'

/**
 * Example profiles for tests/docs ONLY.
 * Production shops configure rows in MSSQL — the engine never hard-codes these.
 */

/** Label Type A: PPPPJJJSSS, PER_PART_PER_DAY, 10 chars */
export function seedLabelTypeA(repo: MemorySerializationRepository) {
  const lt = repo.seedLabelType({
    labelTypeCode: 'LABEL_A',
    labelTypeName: 'Example Part+Julian+Seq (10)',
    templateId: 'tmpl_label_a',
  })
  repo.seedProfile(
    {
      labelTypeId: lt.labelTypeId,
      profileName: 'A-10-PER_PART_PER_DAY',
      totalLength: 10,
      resetPolicy: 'PER_PART_PER_DAY',
      sequenceLength: 3,
      startingValue: 1,
      overflowPolicy: 'BLOCK',
      uniquenessScope: 'GLOBAL',
    },
    [
      {
        position: 1,
        segmentType: 'FIELD',
        sourceField: 'partNumber',
        length: 4,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
        transformRule: 'PART_CODE_LAST4',
      },
      {
        position: 2,
        segmentType: 'JULIAN_DAY',
        length: 3,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
        dateFormat: 'JJJ',
      },
      {
        position: 3,
        segmentType: 'SEQUENCE',
        length: 3,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
      },
    ],
  )
  return lt
}

/**
 * Label Type B: different rules — YY + Julian + SEQ, DAILY reset.
 * Julian day is included so GLOBAL unique GeneratedCode stays valid across days.
 */
export function seedLabelTypeB(repo: MemorySerializationRepository) {
  const lt = repo.seedLabelType({
    labelTypeCode: 'LABEL_B',
    labelTypeName: 'Example Year+Julian+Seq (8)',
    templateId: 'tmpl_label_b',
  })
  repo.seedProfile(
    {
      labelTypeId: lt.labelTypeId,
      profileName: 'B-8-DAILY',
      totalLength: 8,
      resetPolicy: 'DAILY',
      sequenceLength: 3,
      startingValue: 1,
      overflowPolicy: 'BLOCK',
      uniquenessScope: 'GLOBAL',
    },
    [
      {
        position: 1,
        segmentType: 'YEAR',
        length: 2,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
        dateFormat: 'YY',
      },
      {
        position: 2,
        segmentType: 'JULIAN_DAY',
        length: 3,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
        dateFormat: 'JJJ',
      },
      {
        position: 3,
        segmentType: 'SEQUENCE',
        length: 3,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
      },
    ],
  )
  return lt
}

/** Per-part reset — part code is part of the printed code (GLOBAL uniqueness). */
export function seedLabelTypePerPart(repo: MemorySerializationRepository) {
  const lt = repo.seedLabelType({
    labelTypeCode: 'LABEL_PER_PART',
    labelTypeName: 'Per-part sequence',
  })
  repo.seedProfile(
    {
      labelTypeId: lt.labelTypeId,
      profileName: 'PER_PART-8',
      totalLength: 8,
      resetPolicy: 'PER_PART',
      sequenceLength: 4,
      startingValue: 1,
      overflowPolicy: 'BLOCK',
      uniquenessScope: 'GLOBAL',
    },
    [
      {
        position: 1,
        segmentType: 'FIELD',
        sourceField: 'partNumber',
        length: 4,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
        transformRule: 'LAST_N',
      },
      {
        position: 2,
        segmentType: 'SEQUENCE',
        length: 4,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
      },
    ],
  )
  return lt
}

/** Per-lot reset — lot is part of the printed code (GLOBAL uniqueness). */
export function seedLabelTypePerLot(repo: MemorySerializationRepository) {
  const lt = repo.seedLabelType({
    labelTypeCode: 'LABEL_PER_LOT',
    labelTypeName: 'Per-lot sequence',
  })
  repo.seedProfile(
    {
      labelTypeId: lt.labelTypeId,
      profileName: 'PER_LOT-8',
      totalLength: 8,
      resetPolicy: 'PER_LOT',
      sequenceLength: 4,
      startingValue: 1,
      overflowPolicy: 'BLOCK',
      uniquenessScope: 'GLOBAL',
    },
    [
      {
        position: 1,
        segmentType: 'FIELD',
        sourceField: 'lot',
        length: 4,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
        transformRule: 'LAST_N',
      },
      {
        position: 2,
        segmentType: 'SEQUENCE',
        length: 4,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
      },
    ],
  )
  return lt
}

/** Tiny capacity for overflow tests: 1-digit sequence → max 9 */
export function seedLabelTypeOverflow(repo: MemorySerializationRepository) {
  const lt = repo.seedLabelType({
    labelTypeCode: 'LABEL_OVERFLOW',
    labelTypeName: '1-digit overflow',
  })
  repo.seedProfile(
    {
      labelTypeId: lt.labelTypeId,
      profileName: 'OVERFLOW-1',
      totalLength: 1,
      resetPolicy: 'NEVER',
      sequenceLength: 1,
      startingValue: 1,
      overflowPolicy: 'BLOCK',
      uniquenessScope: 'GLOBAL',
    },
    [
      {
        position: 1,
        segmentType: 'SEQUENCE',
        length: 1,
        paddingCharacter: '0',
        paddingDirection: 'LEFT',
      },
    ],
  )
  return lt
}
