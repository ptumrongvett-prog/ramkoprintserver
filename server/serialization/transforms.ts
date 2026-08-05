import { SerializationError, type TransformRule } from './types.ts'

/** Apply a named transform. Profiles pick transforms by id — never by label type. */
export function applyTransform(
  raw: string,
  rule: TransformRule | string | null | undefined,
  length: number,
): string {
  const r = (rule || 'NONE').toUpperCase()
  const value = raw ?? ''
  switch (r) {
    case 'NONE':
      return value
    case 'UPPER':
      return value.toUpperCase()
    case 'LOWER':
      return value.toLowerCase()
    case 'TRIM':
      return value.trim()
    case 'LAST_N': {
      const cleaned = value.trim()
      if (cleaned.length < length) {
        throw new SerializationError(
          'TRANSFORM_TOO_SHORT',
          `Transform LAST_N needs at least ${length} character(s); got "${cleaned}" (${cleaned.length})`,
        )
      }
      return cleaned.slice(-length)
    }
    case 'FIRST_N': {
      const cleaned = value.trim()
      if (cleaned.length < length) {
        throw new SerializationError(
          'TRANSFORM_TOO_SHORT',
          `Transform FIRST_N needs at least ${length} character(s); got "${cleaned}" (${cleaned.length})`,
        )
      }
      return cleaned.slice(0, length)
    }
    case 'PART_CODE_LAST4': {
      // Keep alphanumerics, then last 4 — used by many industrial labels, still config-driven.
      const cleaned = value.replace(/[^0-9A-Za-z]/g, '')
      if (cleaned.length < 4) {
        throw new SerializationError(
          'INVALID_PART_TRANSFORM',
          `Part Number "${value}" cannot yield a 4-character part code (need ≥4 alphanumerics)`,
        )
      }
      return cleaned.slice(-4).toUpperCase()
    }
    default:
      throw new SerializationError(
        'UNKNOWN_TRANSFORM',
        `Unknown TransformRule "${rule}"`,
      )
  }
}

export function padSegment(
  value: string,
  length: number,
  padChar: string,
  direction: 'LEFT' | 'RIGHT',
): string {
  const ch = (padChar || '0').slice(0, 1)
  if (value.length === length) return value
  if (value.length > length) {
    throw new SerializationError(
      'SEGMENT_TOO_LONG',
      `Segment value "${value}" length ${value.length} exceeds configured length ${length}`,
    )
  }
  const pad = ch.repeat(length - value.length)
  return direction === 'RIGHT' ? value + pad : pad + value
}
