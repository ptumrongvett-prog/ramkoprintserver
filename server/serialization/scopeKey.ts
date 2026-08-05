import { datePartsUtc } from './dateParts.ts'
import {
  SerializationError,
  type ResetPolicy,
  type SerializationProfile,
  type SourceFields,
} from './types.ts'

function reqField(fields: SourceFields, key: string, policy: ResetPolicy): string {
  const raw = fields[key]
  const value = raw == null ? '' : String(raw).trim()
  if (!value) {
    throw new SerializationError(
      'MISSING_SOURCE_FIELD',
      `ResetPolicy ${policy} requires source field "${key}"`,
    )
  }
  return value
}

/**
 * Build counter ScopeKey from ResetPolicy + source fields.
 * Format is stable and parseable; never embeds hard-coded label names.
 */
export function buildScopeKey(
  profile: SerializationProfile,
  labelTypeCode: string,
  fields: SourceFields,
  now: Date = new Date(),
): string {
  const parts = datePartsUtc(now)
  const base = [`LABEL=${labelTypeCode}`, `PROFILE=${profile.serializationProfileId}`]
  const policy = profile.resetPolicy

  switch (policy) {
    case 'NEVER':
      return [...base, 'RESET=NEVER'].join('|')
    case 'DAILY':
      return [
        ...base,
        'RESET=DAILY',
        `YEAR=${parts.year}`,
        `JDAY=${String(parts.julianDay).padStart(3, '0')}`,
      ].join('|')
    case 'YEARLY':
      return [...base, 'RESET=YEARLY', `YEAR=${parts.year}`].join('|')
    case 'PER_PART': {
      const part = reqField(fields, 'partNumber', policy)
      return [...base, 'RESET=PER_PART', `PART=${part}`].join('|')
    }
    case 'PER_PART_PER_DAY': {
      const part = reqField(fields, 'partNumber', policy)
      return [
        ...base,
        'RESET=PER_PART_PER_DAY',
        `PART=${part}`,
        `YEAR=${parts.year}`,
        `JDAY=${String(parts.julianDay).padStart(3, '0')}`,
      ].join('|')
    }
    case 'PER_JOB': {
      const job = reqField(fields, 'jobId', policy)
      return [...base, 'RESET=PER_JOB', `JOB=${job}`].join('|')
    }
    case 'PER_LOT': {
      const lot = reqField(fields, 'lot', policy)
      return [...base, 'RESET=PER_LOT', `LOT=${lot}`].join('|')
    }
    case 'PER_PART_PER_LOT': {
      const part = reqField(fields, 'partNumber', policy)
      const lot = reqField(fields, 'lot', policy)
      return [
        ...base,
        'RESET=PER_PART_PER_LOT',
        `PART=${part}`,
        `LOT=${lot}`,
      ].join('|')
    }
    default: {
      const _exhaustive: never = policy
      throw new SerializationError(
        'UNKNOWN_RESET_POLICY',
        `Unsupported ResetPolicy: ${String(_exhaustive)}`,
      )
    }
  }
}

export type { ResetPolicy }
