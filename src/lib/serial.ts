import type { DataRow, LabelDocument, SerialConfig } from '../types/label'
import {
  allocateSerials,
  peekNextSerial,
  serialCounterId,
  setNextSerial,
} from './serialCounters'
import {
  allocateRelaySerials,
  isMasterBound,
  loadRelayConfig,
  peekCentralNext,
  setRelaySerial,
  usesControlledSerials,
  type RelayConfig,
} from './relay'

export type SerialJobOptions = {
  /**
   * True when the open label is a Controlled (master-managed) template.
   * Only then do we force server allocate / block offline sequential print.
   * Shared / open / local labels keep local counters even if a master URL is set.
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
      'Controlled template — set the next serial on the master server, not this browser',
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
 * For Controlled templates, prefers the last peek from the central cache (UI only).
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
    ? (peekCentralNext(id) ?? doc.serial.start)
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

export type SerialSource = 'central' | 'local'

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
 * duplicate barcodes). Shared / open labels may allocate locally even when
 * a master URL is configured.
 */
export function allocatePrintSerials(
  doc: LabelDocument,
  rows: DataRow[],
  cfg: RelayConfig = loadRelayConfig(),
  opts: SerialJobOptions = {},
): AllocatePrintResult {
  if (usesControlledSerials(Boolean(opts.controlled), cfg)) {
    throw new Error(
      'Controlled template — local serial allocation is forbidden. Allocate via the master relay only.',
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
 * Controlled + master linked → `/serial/allocate` on the relay (throws if offline).
 * Shared / open / unbound → local durable counter (works offline).
 *
 * Never falls back from Controlled/server to localStorage: a blocked print is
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
      source: usesControlledSerials(controlled, cfg) ? 'central' : 'local',
    }
  }

  if (usesControlledSerials(controlled, cfg)) {
    const id = counterIdForDoc(doc)!
    const allocation = await allocateRelaySerials(
      {
        counterId: id,
        count: rows.length,
        step: doc.serial.step,
        start: doc.serial.start,
      },
      cfg,
    )
    return {
      rows: stampSerialValues(rows, doc.serial, allocation.values),
      values: allocation.values,
      nextAfter: allocation.next,
      source: 'central',
    }
  }

  return allocatePrintSerials(doc, rows, cfg, opts)
}

/**
 * Central next for this doc, from the last server reply. Preview only — the
 * printed number is whatever the server issues at allocation time.
 */
export function peekDocCentralNext(doc: LabelDocument): number | null {
  if (!doc.serial) return null
  return peekCentralNext(counterIdForDoc(doc)!)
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
    await setRelaySerial(counterIdForDoc(doc)!, n)
    return { ...doc.serial, start: n }
  }
  return setDocNextSerial(doc, n, opts)
}

// Re-export for call sites that still check master linkage.
export { isMasterBound }
