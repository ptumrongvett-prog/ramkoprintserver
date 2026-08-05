import type { DataRow, LabelDocument, SerialConfig } from '../types/label'
import { currentJulianYyDdd } from './datetime'

/** Never-repeat running number width — e.g. 1 → `0000001`. */
export const DEFAULT_SERIAL_PAD = 7

export function defaultSerialConfig(
  partial?: Partial<SerialConfig>,
): SerialConfig {
  return {
    field: 'serial',
    kind: 'numeric',
    start: 1,
    step: 1,
    pad: DEFAULT_SERIAL_PAD,
    ...partial,
  }
}
import { serialCounterId } from './serialCounters'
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
   * True when the open label is a Controlled template (print lock / twin pull).
   * Serial numbers themselves always come from the cloud master.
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

/** Keep sampleData[serial.field] aligned with the next number (all size thumbs). */
export function withSerialSampleData(doc: LabelDocument): LabelDocument {
  if (!doc.serial) return doc
  const start = peekCloudNext(counterIdForDoc(doc)!) ?? doc.serial.start
  const formatted = formatSerialValue(doc.serial, start)
  if (doc.sampleData?.[doc.serial.field] === formatted) return doc
  return {
    ...doc,
    sampleData: { ...doc.sampleData, [doc.serial.field]: formatted },
  }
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

/**
 * Peek next for UI — cloud cache only (never localStorage).
 * Falls back to doc.serial.start until a cloud peek lands.
 */
export function peekDocNextSerial(doc: LabelDocument): number | null {
  if (!doc.serial) return null
  const id = counterIdForDoc(doc)!
  return peekCloudNext(id) ?? doc.serial.start
}

/** Local set is forbidden — use setJobNextSerial (cloud). */
export function setDocNextSerial(
  _doc: LabelDocument,
  _next: number,
  _opts: SerialJobOptions = {},
): SerialConfig | undefined {
  throw new Error(
    'Local serial counters are disabled — set the next number in the cloud master',
  )
}

/**
 * Merge sample defaults + CSV row + serial for label index.
 * Preview uses the last cloud peek (or doc.serial.start until refreshed).
 */
export function buildRowData(
  doc: LabelDocument,
  row: DataRow | undefined,
  index: number,
  _opts: SerialJobOptions = {},
): DataRow {
  // Live Julian YYDDD (06:00 day rollover) — always fresh for preview/print.
  const base: DataRow = {
    ...doc.sampleData,
    ...(row ?? {}),
    julian: currentJulianYyDdd(),
  }
  if (!doc.serial) return base
  const id = counterIdForDoc(doc)!
  const start = peekCloudNext(id) ?? doc.serial.start
  return applySerial(base, { ...doc.serial, start }, index)
}

/**
 * Stamp absolute serial numbers onto rows (one value per row).
 * Used after cloud allocate for print jobs.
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
  /** Raw integers allocated (before pad/prefix formatting). */
  values: number[]
  /** Durable next after this allocation. */
  nextAfter: number
  /** Which counter issued the numbers. */
  source: SerialSource
}

/**
 * @deprecated Local allocate removed — always throws.
 */
export function allocatePrintSerials(
  _doc: LabelDocument,
  _rows: DataRow[],
  _cfg: RelayConfig = loadRelayConfig(),
  _opts: SerialJobOptions = {},
): AllocatePrintResult {
  throw new Error(
    'Local serial counters are disabled — numbers come from the cloud master only',
  )
}

/**
 * Allocate serials for a confirmed job — cloud master only.
 * Never uses browser localStorage. Throws if cloud unreachable.
 */
export async function allocateJobSerials(
  doc: LabelDocument,
  rows: DataRow[],
  _opts: SerialJobOptions = {},
): Promise<AllocatePrintResult> {
  if (!doc.serial || rows.length === 0) {
    return {
      rows: rows.map((r) => ({ ...r })),
      values: [],
      nextAfter: doc.serial?.start ?? 0,
      source: 'cloud',
    }
  }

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
      `Cloud serials unavailable. Nothing printed — retry when online. ${msg}`,
    )
  }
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

/** Seed the next number on the cloud master. */
export async function setJobNextSerial(
  doc: LabelDocument,
  next: number,
  _opts: SerialJobOptions = {},
): Promise<SerialConfig | undefined> {
  if (!doc.serial) return undefined
  const n = Math.max(0, Math.floor(next))
  await setCloudSerial(counterIdForDoc(doc)!, n)
  return { ...doc.serial, start: n }
}

// Re-export for call sites that still check master linkage (printer relay).
export { isMasterBound, usesControlledSerials }
