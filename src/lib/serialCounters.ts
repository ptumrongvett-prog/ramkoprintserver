/**
 * Durable sequential barcode/serial counters.
 * Persists in localStorage so reloads never re-issue a printed number.
 *
 * Allocate-on-dispatch: numbers are reserved (and persisted) when a print/export
 * job is prepared. Failed sends may leave gaps, but never reuse a number.
 */

const KEY = 'ramko-track-serial-counters-v1'

export type SerialCounterEntry = {
  /** Next integer to issue (before pad/prefix formatting). */
  next: number
}

type CounterStore = Record<string, SerialCounterEntry>

/** In-memory fallback for Node smoke tests / private mode. */
let memoryStore: CounterStore = {}

function readStore(): CounterStore {
  try {
    if (typeof localStorage === 'undefined') return { ...memoryStore }
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...memoryStore }
    const parsed = JSON.parse(raw) as CounterStore
    return parsed && typeof parsed === 'object' ? parsed : { ...memoryStore }
  } catch {
    return { ...memoryStore }
  }
}

function writeStore(store: CounterStore) {
  memoryStore = store
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(KEY, JSON.stringify(store))
    }
  } catch {
    // Quota / private mode — memory still holds for this session.
  }
}

/** Stable id per label name + serial field. */
export function serialCounterId(labelName: string, field: string): string {
  const name = (labelName || 'label').trim().toLowerCase() || 'label'
  const f = (field || 'serial').trim().toLowerCase() || 'serial'
  return `${name}::${f}`
}

export function peekNextSerial(
  counterId: string,
  fallbackStart: number,
): number {
  const store = readStore()
  const entry = store[counterId]
  if (entry && Number.isFinite(entry.next)) return Math.max(0, Math.floor(entry.next))
  return Math.max(0, Math.floor(fallbackStart))
}

/** Set the next number that will be printed (seed / continue-from). */
export function setNextSerial(counterId: string, next: number): void {
  const store = readStore()
  store[counterId] = { next: Math.max(0, Math.floor(next)) }
  writeStore(store)
}

/**
 * Reserve `count` sequential values (step apart), persist immediately, return them.
 * Never re-issues a previously allocated number for this counter.
 */
export function allocateSerials(
  counterId: string,
  count: number,
  step: number,
  fallbackStart: number,
): number[] {
  const n = Math.max(0, Math.floor(count))
  if (n === 0) return []
  const stepN = Number.isFinite(step) && step !== 0 ? Math.floor(step) : 1
  const store = readStore()
  let cursor =
    store[counterId] && Number.isFinite(store[counterId]!.next)
      ? Math.max(0, Math.floor(store[counterId]!.next))
      : Math.max(0, Math.floor(fallbackStart))
  const values: number[] = []
  for (let i = 0; i < n; i++) {
    values.push(cursor)
    cursor += stepN
  }
  store[counterId] = { next: cursor }
  writeStore(store)
  return values
}

/** Snapshot of all counters (for protected backup / diagnostics). */
export function loadAllCounters(): CounterStore {
  return { ...readStore() }
}

/** Test helper — clear all counters (memory + localStorage). */
export function clearSerialCounters(): void {
  memoryStore = {}
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

export const SERIAL_COUNTERS_STORAGE_KEY = KEY
