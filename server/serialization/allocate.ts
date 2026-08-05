import { renderGeneratedCode } from './engine.ts'
import type { SerializationRepository } from './repository.ts'
import { buildScopeKey } from './scopeKey.ts'
import {
  SerializationError,
  type AllocateRequest,
  type AllocateResult,
} from './types.ts'

/**
 * Server-side allocation + code generation.
 *
 * Never call from React to invent production sequences — the browser may only
 * stamp the returned `rowData` (including {{generatedCode}}) onto a print job.
 */
export async function allocateAndGenerateLabelCode(
  repo: SerializationRepository,
  request: AllocateRequest,
): Promise<AllocateResult> {
  const now = request.now ?? new Date()
  const fields = {
    ...request.sourceFields,
    ...(request.jobId ? { jobId: request.jobId } : {}),
  }

  const loaded = await repo.loadActiveByLabelTypeCode(request.labelTypeCode)
  const { labelType, profile, segments } = loaded

  if (!labelType.isActive || !profile.isActive) {
    throw new SerializationError(
      'INACTIVE_CONFIGURATION',
      `LabelType/Profile inactive for "${request.labelTypeCode}"`,
    )
  }

  // Validate FIELD segments early (clear errors before touching counters).
  for (const seg of segments) {
    if (seg.segmentType === 'FIELD') {
      const name = seg.sourceField
      if (!name || fields[name] == null || String(fields[name]).trim() === '') {
        throw new SerializationError(
          'MISSING_SOURCE_FIELD',
          `Required source field "${name ?? '(unset)'}" is missing or empty`,
        )
      }
    }
  }

  const scopeKey = buildScopeKey(profile, labelType.labelTypeCode, fields, now)

  return repo.withTransaction(async (tx) => {
    const { allocatedValue } = await tx.allocateSequence(
      profile.serializationProfileId,
      scopeKey,
      profile.startingValue,
    )

    const components = renderGeneratedCode(
      profile,
      segments,
      fields,
      allocatedValue,
      scopeKey,
      labelType.labelTypeCode,
      now,
    )

    const exists = await tx.codeExists(
      components.finalCode,
      labelType.labelTypeId,
      profile.uniquenessScope,
    )
    if (exists) {
      throw new SerializationError(
        'DUPLICATE_GENERATED_CODE',
        `GeneratedCode "${components.finalCode}" rejected by uniqueness scope ${profile.uniquenessScope}`,
      )
    }

    const ids = await tx.insertPrintArtifacts({
      labelTypeId: labelType.labelTypeId,
      profileId: profile.serializationProfileId,
      generatedCode: components.finalCode,
      scopeKey,
      sequenceValue: allocatedValue,
      components,
      requestedBy: request.requestedBy,
    })

    const rowData: Record<string, string> = {
      generatedCode: components.finalCode,
      sequence: components.formattedSequence || String(allocatedValue),
    }
    for (const [k, v] of Object.entries(fields)) {
      if (v != null) rowData[k] = String(v)
    }
    if (components.partCode) rowData.partCode = components.partCode
    if (components.julianDay != null) {
      rowData.julianDay = String(components.julianDay).padStart(3, '0')
    }
    if (components.julianYear != null) {
      rowData.julianYear = String(components.julianYear)
    }

    return {
      generatedCode: components.finalCode,
      sequenceValue: allocatedValue,
      scopeKey,
      components,
      printJobId: ids.printJobId,
      printedLabelId: ids.printedLabelId,
      generatedLabelCodeId: ids.generatedLabelCodeId,
      rowData,
    }
  })
}

/** Allocate N codes for a batch (each row may carry its own source fields). */
export async function allocateAndGenerateLabelCodeBatch(
  repo: SerializationRepository,
  labelTypeCode: string,
  rows: AllocateRequest['sourceFields'][],
  opts: { now?: Date; requestedBy?: string; jobId?: string } = {},
): Promise<AllocateResult[]> {
  const out: AllocateResult[] = []
  for (const sourceFields of rows) {
    out.push(
      await allocateAndGenerateLabelCode(repo, {
        labelTypeCode,
        sourceFields,
        now: opts.now,
        requestedBy: opts.requestedBy,
        jobId: opts.jobId ?? (sourceFields.jobId != null ? String(sourceFields.jobId) : undefined),
      }),
    )
  }
  return out
}
