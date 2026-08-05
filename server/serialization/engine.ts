import { datePartsUtc, formatByDateFormat } from './dateParts.ts'
import { applyTransform, padSegment } from './transforms.ts'
import {
  SerializationError,
  type CodeComponents,
  type SerializationProfile,
  type SerializationSegment,
  type SourceFields,
} from './types.ts'

function fieldValue(fields: SourceFields, name: string | null | undefined): string {
  if (!name) {
    throw new SerializationError(
      'MISSING_SOURCE_FIELD',
      'FIELD segment requires SourceField',
    )
  }
  const raw = fields[name]
  if (raw == null || String(raw).trim() === '') {
    throw new SerializationError(
      'MISSING_SOURCE_FIELD',
      `Required source field "${name}" is missing or empty`,
    )
  }
  return String(raw)
}

function maxSequence(sequenceLength: number): number {
  // e.g. length 3 → 001..999 → max 10^3 - 1 = 999 (when starting at 1)
  return 10 ** sequenceLength - 1
}

export function assertSequenceCapacity(
  profile: SerializationProfile,
  nextValue: number,
): void {
  const max = maxSequence(profile.sequenceLength)
  if (nextValue > max) {
    throw new SerializationError(
      'SEQUENCE_OVERFLOW',
      `Sequence capacity exhausted for profile "${profile.profileName}": ` +
        `next value ${nextValue} exceeds max ${String(max).padStart(profile.sequenceLength, '0')} ` +
        `(${profile.sequenceLength}-digit sequence). Printing blocked — do not wrap/reset silently.`,
    )
  }
  if (nextValue < 0) {
    throw new SerializationError(
      'INVALID_SEQUENCE',
      `Sequence value ${nextValue} is invalid`,
    )
  }
}

/**
 * Render one segment. SEQUENCE uses the allocated integer.
 * Sorting by Position is the caller's responsibility (or use renderGeneratedCode).
 */
export function renderSegment(
  segment: SerializationSegment,
  fields: SourceFields,
  sequenceValue: number,
  now: Date,
  components: CodeComponents,
): string {
  const parts = datePartsUtc(now)
  let raw = ''

  switch (segment.segmentType) {
    case 'FIXED_TEXT':
      raw = segment.fixedValue ?? ''
      break
    case 'FIELD': {
      const src = fieldValue(fields, segment.sourceField)
      raw = applyTransform(src, segment.transformRule, segment.length)
      if (segment.sourceField === 'partNumber') {
        components.partNumber = src
        if (
          segment.transformRule === 'PART_CODE_LAST4' ||
          segment.transformRule === 'LAST_N'
        ) {
          components.partCode = raw
        }
      }
      break
    }
    case 'YEAR':
      raw = formatByDateFormat(parts, segment.dateFormat, String(parts.year))
      components.year = parts.year
      break
    case 'MONTH':
      raw = formatByDateFormat(
        parts,
        segment.dateFormat,
        String(parts.month).padStart(2, '0'),
      )
      components.month = parts.month
      break
    case 'DAY':
      raw = formatByDateFormat(
        parts,
        segment.dateFormat,
        String(parts.day).padStart(2, '0'),
      )
      components.day = parts.day
      break
    case 'JULIAN_DAY':
      raw = formatByDateFormat(
        parts,
        segment.dateFormat ?? 'JJJ',
        String(parts.julianDay).padStart(3, '0'),
      )
      components.julianDay = parts.julianDay
      components.julianYear = parts.julianYear
      break
    case 'JULIAN_YEAR':
      raw = formatByDateFormat(
        parts,
        segment.dateFormat,
        String(parts.julianYear),
      )
      components.julianYear = parts.julianYear
      break
    case 'SEQUENCE':
      raw = String(sequenceValue)
      components.sequence = sequenceValue
      break
    default: {
      const _e: never = segment.segmentType
      throw new SerializationError(
        'UNKNOWN_SEGMENT_TYPE',
        `Unsupported SegmentType: ${String(_e)}`,
      )
    }
  }

  const padded = padSegment(
    raw,
    segment.length,
    segment.paddingCharacter || '0',
    segment.paddingDirection || 'LEFT',
  )
  if (segment.segmentType === 'SEQUENCE') {
    components.formattedSequence = padded
  }
  const key = `${segment.position}:${segment.segmentType}`
  components.segments[key] = padded
  return padded
}

export function renderGeneratedCode(
  profile: SerializationProfile,
  segments: SerializationSegment[],
  fields: SourceFields,
  sequenceValue: number,
  scopeKey: string,
  labelTypeCode: string,
  now: Date = new Date(),
): CodeComponents {
  assertSequenceCapacity(profile, sequenceValue)

  const ordered = [...segments].sort((a, b) => a.position - b.position)
  const components: CodeComponents = {
    sequence: sequenceValue,
    formattedSequence: '',
    finalCode: '',
    scopeKey,
    labelTypeCode,
    profileName: profile.profileName,
    segments: {},
  }

  const pieces: string[] = []
  for (const seg of ordered) {
    // SEQUENCE segments use profile.sequenceLength for overflow; segment.length for pad
    if (seg.segmentType === 'SEQUENCE') {
      assertSequenceCapacity(profile, sequenceValue)
    }
    pieces.push(renderSegment(seg, fields, sequenceValue, now, components))
  }

  const finalCode = pieces.join('')
  if (finalCode.length !== profile.totalLength) {
    throw new SerializationError(
      'TOTAL_LENGTH_MISMATCH',
      `Generated code length ${finalCode.length} does not match profile TotalLength ${profile.totalLength} (code="${finalCode}")`,
    )
  }

  components.finalCode = finalCode
  return components
}
