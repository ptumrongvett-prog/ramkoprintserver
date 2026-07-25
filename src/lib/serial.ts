import type { DataRow, LabelDocument, SerialConfig } from '../types/label'
import {
  allocateSerials,
  peekNextSerial,
  serialCounterId,
  setNextSerial,
} from './serialCounters'
import {
  allocateCloudSerials,
  fetchCloudNext,
  peekCloudNext,
  setCloudSerial,
} from './cloudSerials'
import {
  isMasterBound,
  loadRelayConfig,
  usesControlledSerials,
  type RelayConfig,
} from './relay'

export type SerialJobOptions = {
  /**
   * True when the open label is a Controlled template.
   * Controlled → cloud serial master (Firestore). Never Mac-dependent.
   * Shared / open / local labels keep local counters.
   */
  controlled?: boolean
}

export function formatSerialValue(
  serial: SerialConfig,
  n: number,
): string {
  let value: string
  if (serial.kind === 'alpha') {
    value = toAlpha(n).padStart(serial.pad, 'A')
  } else {
    value = String(Math.max(0, n)).padStart(serial.pad, '0')
  }
  if (serial.prefix) value = `${serial.prefix}${value}`
  return value
}

export function applySerial(
  base: DataRow,
  serial: SerialConfig | undefined,
  index: number,
): DataRow {
  if (!serial) return { ...base }
  const n = serial.start + index * serial.step
  return { ...base, [serial.field]: formatSerialValue(serial, n) }
}

function toAlpha(n: number): string {
  // 1 -> A, 26 -> Z, 27 -> AA …
  let x = Math.max(1, n)
  let out = ''
  while (x > 0) {
    x--
    out = String.fromCharCode(65 + (x % 26)) + out
    x = Math.floor(x / 26)
  }
  return out
}

export function counterIdForDoc(doc: LabelDocument): string | null {
  if (!doc.serial) return null
  return serialCounterId(doc.name, doc.serial.field)
}

/** Peek durable next without advancing (for preview / UI). */
export function peekDocNextSerial(doc: LabelDocument): number | null {
  if (!doc.serial) return null
  return peekNextSerial(counterIdForDoc(doc)!, doc.serial.start)
}

/** Set durable next number (and mirror onto doc.serial.start). */
export function setDocNextSerial(
  doc: LabelDocument,
  next: number,
  opts: SerialJobOptions = {},
): SerialConfig | undefined {
  if (!doc.serial) return undefined
  if (usesControlledSerials(Boolean(opts.controlled))) {
    throw new Error(
      'Controlled template — set the next serial in the cloud master (use Set next), not a local browser counter',
    )
  }
  const id = counterIdForDoc(doc)!
  const n = Math.max(0, Math.floor(next))
  setNextSerial(id, n)
  return { ...doc.serial, start: n }
}

/**
 * Merge sample defaults + CSV row + serial for label index.
 * Uses the durable counter as the sequence base so preview matches the next print.
 * For Controlled templates, prefers the last cloud peek (UI only).
 */
export function buildRowData(
  doc: LabelDocument,
  row: DataRow | undefined,
  index: number,
  opts: SerialJobOptions = {},
): DataRow {
  const base = { ...doc.sampleData, ...(row ?? {}) }
  if (!doc.serial) return base
  const id = counterIdForDoc(doc)!
  const start = usesControlledSerials(Boolean(opts.controlled))
    ? (peekCloudNext(id) ?? doc.serial.start)
    : peekNextSerial(id, doc.serial.start)
  return applySerial(base, { ...doc.serial, start }, index)
}

/**
 * Stamp absolute serial numbers onto rows (one value per row).
 * Used after allocateSerials for print jobs.
 */
export function stampSerialValues(
  rows: DataRow[],
  serial: SerialConfig,
  values: number[],
): DataRow[] {
  return rows.map((row, i) => {
    const n = values[i]
    if (n === undefined) return { ...row }
    return { ...row, [serial.field]: formatSerialValue(serial, n) }
  })
}

export type SerialSource = 'cloud' | 'central' | 'local'

export type AllocatePrintResult = {
  rows: DataRow[]
  /** Raw integers allocated (before pad/prefix). */
  values: number[]
  /** Durable next after this allocation. */
  nextAfter: number
  /** Which counter issued the numbers. */
  source: SerialSource
}

/**
 * Local-only allocate. Forbidden for Controlled templates (would risk
 * duplicate barcodes). Shared / open labels may allocate locally.
 */
export function allocatePrintSerials(
  doc: LabelDocument,
  rows: DataRow[],
  cfg: RelayConfig = loadRelayConfig(),
  opts: SerialJobOptions = {},
): AllocatePrintResult {
  if (usesControlledSerials(Boolean(opts.controlled), cfg)) {
    throw new Error(
      'Controlled template — local serial allocation is forbidden. Numbers come from the cloud master only.',
    )
  }
  if (!doc.serial || rows.length === 0) {
    return {
      rows: rows.map((r) => ({ ...r })),
      values: [],
      nextAfter: doc.serial?.start ?? 0,
      source: 'local',
    }
  }
  const id = counterIdForDoc(doc)!
  const values = allocateSerials(
    id,
    rows.length,
    doc.serial.step,
    doc.serial.start,
  )
  const nextAfter = peekNextSerial(id, doc.serial.start)
  return {
    rows: stampSerialValues(rows, doc.serial, values),
    values,
    nextAfter,
    source: 'local',
  }
}

/**
 * Allocate serials for a confirmed job.
 *
 * Controlled → Firestore cloud master (no Mac). Throws if cloud unreachable.
 * Shared / open → local durable counter (works offline).
 *
 * Never falls back from Controlled/cloud to localStorage: a blocked print is
 * recoverable; two stations printing the same barcode is not.
 */
export async function allocateJobSerials(
  doc: LabelDocument,
  rows: DataRow[],
  opts: SerialJobOptions = {},
): Promise<AllocatePrintResult> {
  const cfg = loadRelayConfig()
  const controlled = Boolean(opts.controlled)
  if (!doc.serial || rows.length === 0) {
    return {
      rows: rows.map((r) => ({ ...r })),
      values: [],
      nextAfter: doc.serial?.start ?? 0,
      source: usesControlledSerials(controlled, cfg) ? 'cloud' : 'local',
    }
  }

  if (usesControlledSerials(controlled, cfg)) {
    const id = counterIdForDoc(doc)!
    try {
      const allocation = await allocateCloudSerials({
        counterId: id,
        count: rows.length,
        step: doc.serial.step,
        start: doc.serial.start,
      })
      return {
        rows: stampSerialValues(rows, doc.serial, allocation.values),
        values: allocation.values,
        nextAfter: allocation.next,
        source: 'cloud',
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(
        `Controlled serials unavailable (cloud). Nothing printed — retry when online. ${msg}`,
      )
    }
  }

  return allocatePrintSerials(doc, rows, cfg, opts)
}

/**
 * Cloud next for this doc, from the last allocate/peek. Preview only —
 * the printed number is whatever the cloud issues at allocation time.
 */
export function peekDocCentralNext(doc: LabelDocument): number | null {
  if (!doc.serial) return null
  return peekCloudNext(counterIdForDoc(doc)!)
}

/** Refresh cloud peek into the preview cache. */
export async function refreshCloudPeek(
  doc: LabelDocument,
): Promise<number | null> {
  if (!doc.serial) return null
  const id = counterIdForDoc(doc)!
  return fetchCloudNext(id, doc.serial.start)
}

/** Seed the next number on whichever counter is currently authoritative. */
export async function setJobNextSerial(
  doc: LabelDocument,
  next: number,
  opts: SerialJobOptions = {},
): Promise<SerialConfig | undefined> {
  if (!doc.serial) return undefined
  const n = Math.max(0, Math.floor(next))
  if (usesControlledSerials(Boolean(opts.controlled))) {
    await setCloudSerial(counterIdForDoc(doc)!, n)
    return { ...doc.serial, start: n }
  }
  return setDocNextSerial(doc, n, opts)
}

// Re-export for call sites that still check master linkage (printer relay).
export { isMasterBound }
