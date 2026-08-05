/**
 * Client-side helpers for server-generated label codes.
 *
 * Production sequences are allocated ONLY by
 * `server/serialization/allocateAndGenerateLabelCode` (MSSQL / master service).
 * The React app must never invent sequence numbers for profile-driven labels —
 * it only stamps the returned `generatedCode` into the print row so templates
 * can use `{{generatedCode}}`.
 */

import type { DataRow } from '../types/label'

/** Template variable for the fully rendered unique code. */
export const GENERATED_CODE_FIELD = 'generatedCode'

export type ServerGeneratedCode = {
  generatedCode: string
  rowData?: Record<string, string>
  sequenceValue?: number
  scopeKey?: string
  components?: Record<string, unknown>
}

/** Merge server allocation results onto print rows (1:1). */
export function stampGeneratedCodes(
  rows: DataRow[],
  allocations: ServerGeneratedCode[],
): DataRow[] {
  if (allocations.length !== rows.length) {
    throw new Error(
      `stampGeneratedCodes: expected ${rows.length} allocations, got ${allocations.length}`,
    )
  }
  return rows.map((row, i) => {
    const a = allocations[i]!
    return {
      ...row,
      ...(a.rowData ?? {}),
      [GENERATED_CODE_FIELD]: a.generatedCode,
    }
  })
}

/**
 * True when this label document is bound to a configurable Serialization Profile
 * (MSSQL LabelTypes) rather than the legacy integer `doc.serial` counter.
 */
export function usesSerializationProfile(doc: {
  serialization?: { labelTypeCode?: string } | null
}): boolean {
  return Boolean(doc.serialization?.labelTypeCode?.trim())
}
