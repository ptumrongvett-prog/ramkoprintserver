/**
 * Cloud serial master (Firestore) — Controlled templates never rely on a Mac.
 *
 * Allocate is a Firestore transaction: read next → reserve block → write
 * next+count. Concurrent stations retry; numbers never overlap.
 * Counters persist in project a1-ramko-ai-agent forever (free tier).
 */
import {
  doc,
  getDoc,
  runTransaction,
  setDoc,
  serverTimestamp,
  collection,
  type Firestore,
} from 'firebase/firestore'
import { getDb } from './firebaseApp'

const COUNTERS = 'serialCounters'
const ALLOCATIONS = 'serialAllocations'

/** Last successful peeks — preview UI only; print always re-allocates. */
const peekCache = new Map<string, number>()

export type CloudAllocateRequest = {
  counterId: string
  count: number
  step?: number
  /** Seed used only when the counter doc does not exist yet. */
  start?: number
  by?: string
}

export type CloudAllocateResult = {
  values: number[]
  next: number
  source: 'cloud'
}

function requirePositiveInt(n: number, label: string): number {
  const v = Math.floor(Number(n))
  if (!Number.isFinite(v) || v < 0) {
    throw new Error(`${label} must be a non-negative integer`)
  }
  return v
}

export function peekCloudNext(counterId: string): number | null {
  return peekCache.get(counterId) ?? null
}

export function rememberCloudPeek(counterId: string, next: number): void {
  peekCache.set(counterId, next)
}

/** Read current next without allocating (for UI). */
export async function fetchCloudNext(
  counterId: string,
  fallbackStart = 1,
  db: Firestore = getDb(),
): Promise<number> {
  const ref = doc(db, COUNTERS, counterId)
  const snap = await getDoc(ref)
  if (!snap.exists()) {
    rememberCloudPeek(counterId, fallbackStart)
    return fallbackStart
  }
  const next = requirePositiveInt(snap.data().next ?? fallbackStart, 'next')
  rememberCloudPeek(counterId, next)
  return next
}

/**
 * Reserve a contiguous block of serials in the cloud.
 * Durable before return — other stations cannot receive overlapping values.
 */
export async function allocateCloudSerials(
  req: CloudAllocateRequest,
  db: Firestore = getDb(),
): Promise<CloudAllocateResult> {
  const counterId = String(req.counterId || '').trim()
  if (!counterId) throw new Error('counterId required')
  const count = requirePositiveInt(req.count, 'count')
  if (count < 1) throw new Error('count must be at least 1')
  const step = Math.max(1, requirePositiveInt(req.step ?? 1, 'step') || 1)
  const seed = requirePositiveInt(req.start ?? 1, 'start') || 1
  const by = (req.by || 'station').slice(0, 80)

  const counterRef = doc(db, COUNTERS, counterId)
  const allocRef = doc(collection(db, ALLOCATIONS))

  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(counterRef)
    let from = seed
    if (snap.exists()) {
      from = requirePositiveInt(snap.data().next ?? seed, 'next')
    }
    const values: number[] = []
    let n = from
    for (let i = 0; i < count; i++) {
      values.push(n)
      n += step
    }
    const next = n
    tx.set(
      counterRef,
      {
        next,
        step,
        updatedAt: serverTimestamp(),
        lastBy: by,
        lastCount: count,
        lastFrom: from,
      },
      { merge: true },
    )
    tx.set(allocRef, {
      counterId,
      from,
      count,
      step,
      values,
      next,
      by,
      at: serverTimestamp(),
    })
    return { values, next }
  })

  rememberCloudPeek(counterId, result.next)
  return { values: result.values, next: result.next, source: 'cloud' }
}

/** Admin seed / bump the next number (cloud). */
export async function setCloudSerial(
  counterId: string,
  next: number,
  by = 'admin',
  db: Firestore = getDb(),
): Promise<number> {
  const id = String(counterId || '').trim()
  if (!id) throw new Error('counterId required')
  const n = requirePositiveInt(next, 'next')
  await setDoc(
    doc(db, COUNTERS, id),
    {
      next: n,
      updatedAt: serverTimestamp(),
      lastBy: by,
      seeded: true,
    },
    { merge: true },
  )
  rememberCloudPeek(id, n)
  return n
}

/** True when Firestore is reachable (for status UI). */
export async function checkCloudSerialsHealth(): Promise<{
  ok: boolean
  detail: string
}> {
  try {
    await fetchCloudNext('__health__', 1)
    return { ok: true, detail: 'Cloud serial master online (Firestore)' }
  } catch (err) {
    return {
      ok: false,
      detail:
        err instanceof Error
          ? err.message
          : 'Cloud serial master unreachable',
    }
  }
}
