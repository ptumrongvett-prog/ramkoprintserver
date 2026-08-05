/**
 * Legacy local serial counters — DISABLED.
 *
 * All never-repeat numbers come from the Firestore cloud master
 * (`cloudSerials.ts`). Browser localStorage must never issue barcodes.
 */

const KEY = 'ramko-track-serial-counters-v1'

export type SerialCounterEntry = {
  next: number
}

type CounterStore = Record<string, SerialCounterEntry>

/** Stable id per label name + serial field (shared with cloud). */
export function serialCounterId(labelName: string, field: string): string {
  const name = (labelName || 'label').trim().toLowerCase() || 'label'
  const f = (field || 'serial').trim().toLowerCase() || 'serial'
  return `${name}::${f}`
}

/** Wipe any leftover local counter store (call on boot). */
export function clearSerialCounters(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

// Purge on load so a stale store cannot survive a soft reload.
clearSerialCounters()

/**
 * Display fallback only — does NOT read localStorage.
 * Prefer cloud peek / fetch for real next values.
 */
export function peekNextSerial(
  _counterId: string,
  fallbackStart: number,
): number {
  return Math.max(0, Math.floor(fallbackStart))
}

/** Local set is forbidden — cloud master only. */
export function setNextSerial(_counterId: string, _next: number): void {
  throw new Error(
    'Local serial counters are disabled — set the next number in the cloud master',
  )
}

/** Local allocate is forbidden — cloud master only. */
export function allocateSerials(
  _counterId: string,
  _count: number,
  _step: number,
  _fallbackStart: number,
): number[] {
  throw new Error(
    'Local serial counters are disabled — numbers come from the cloud master only',
  )
}

/** Always empty — local counters no longer exist. */
export function loadAllCounters(): CounterStore {
  return {}
}

export const SERIAL_COUNTERS_STORAGE_KEY = KEY
