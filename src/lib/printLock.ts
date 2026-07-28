/**
 * Exclusive per-template print lock with polite handover (Firestore).
 *
 * One computer at a time may print a library template. A blocked station can
 * ask for access; the holder sees a gentle prompt and either hands the
 * template over (losing print until they ask back) or declines.
 *
 * Every doc lives at templatePrintLocks/{templateId}. All ownership changes go
 * through transactions so two stations can never both hold the same template.
 * Successful prints append to the shared printEvents ledger.
 */
import {
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  setDoc,
  deleteDoc,
  collection,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore'
import { getDb } from './firebaseApp'

const LOCKS = 'templatePrintLocks'
const EVENTS = 'printEvents'

/** Stale lock reclaim window — short so a crashed tab frees the template. */
export const PRINT_LOCK_LEASE_MS = 3 * 60 * 1000
/** Heartbeat while the template stays open on this station. */
export const PRINT_LOCK_HEARTBEAT_MS = 25 * 1000
/** A pending request expires unless the asking station refreshes it. */
export const PRINT_REQUEST_TTL_MS = 90 * 1000
/** After a handover the template is reserved for the winner this long. */
export const PRINT_GRANT_TTL_MS = 2 * 60 * 1000

export type PrintLockStatus = 'open' | 'printing'

export type PrintLockRequest = {
  sessionId: string
  requesterName: string
  station: string
  requestedAtMs: number
}

export type TemplatePrintLock = {
  templateId: string
  /** Empty while the template is free or mid-handover. */
  sessionId: string
  holderName: string
  station: string
  status: PrintLockStatus
  heartbeatAtMs: number
  openedAt: string
  request: PrintLockRequest | null
  /** Session the holder handed the template to — reserved until claimed. */
  grantedTo: string
  grantedToName: string
  grantedAtMs: number
  /** Last declined request, so that station can be told. */
  deniedSessionId: string
  deniedByName: string
  deniedAtMs: number
}

export type PrintEventRecord = {
  templateId: string
  templateName: string
  station: string
  user: string
  copies: number
  method: string
  success: boolean
  serials?: string[]
  note?: string
}

/** Thrown when another station holds (or is reserved) the print lock. */
export class PrintLockConflictError extends Error {
  readonly conflict = true
  readonly holderName: string
  readonly station: string
  readonly status: PrintLockStatus
  /** True when blocked by a pending handover to a different station. */
  readonly reserved: boolean

  constructor(info: {
    holderName: string
    station: string
    status?: PrintLockStatus
    reserved?: boolean
  }) {
    const who = info.holderName || info.station || 'another computer'
    const where = info.station && info.station !== who ? ` @ ${info.station}` : ''
    super(
      info.reserved
        ? `Template was just handed to ${who}${where} — only one computer may print this label at a time`
        : `Template in use by ${who}${where} — only one computer may print this label at a time`,
    )
    this.name = 'PrintLockConflictError'
    this.holderName = info.holderName || 'another computer'
    this.station = info.station || ''
    this.status = info.status ?? 'open'
    this.reserved = Boolean(info.reserved)
  }

  get holderLabel(): string {
    if (this.station && this.station !== this.holderName) {
      return `${this.holderName} (${this.station})`
    }
    return this.holderName
  }
}

export function newPrintSessionId(): string {
  return `ps_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

export function printLockHolderLabel(
  lock: Pick<TemplatePrintLock, 'holderName' | 'station'> | null,
): string {
  if (!lock) return 'another computer'
  const who = lock.holderName || 'another computer'
  if (lock.station && lock.station !== who) return `${who} (${lock.station})`
  return who
}

export function printRequesterLabel(req: PrintLockRequest | null): string {
  if (!req) return 'another computer'
  const who = req.requesterName || 'another computer'
  if (req.station && req.station !== who) return `${who} (${req.station})`
  return who
}

function lockRef(templateId: string, db: Firestore) {
  return doc(db, LOCKS, templateId)
}

function isStale(heartbeatAtMs: number, now = Date.now()): boolean {
  if (!Number.isFinite(heartbeatAtMs) || heartbeatAtMs <= 0) return true
  return now - heartbeatAtMs >= PRINT_LOCK_LEASE_MS
}

/** True when someone is actively holding the lock right now. */
export function hasLiveHolder(
  lock: TemplatePrintLock | null,
  now = Date.now(),
): boolean {
  if (!lock?.sessionId) return false
  return !isStale(lock.heartbeatAtMs, now)
}

export function isRequestPending(
  lock: TemplatePrintLock | null,
  now = Date.now(),
): boolean {
  const req = lock?.request
  if (!req?.sessionId) return false
  return now - req.requestedAtMs < PRINT_REQUEST_TTL_MS
}

export function isGrantLive(
  lock: TemplatePrintLock | null,
  now = Date.now(),
): boolean {
  if (!lock?.grantedTo) return false
  return now - lock.grantedAtMs < PRINT_GRANT_TTL_MS
}

function parseRequest(value: unknown): PrintLockRequest | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const sessionId = String(raw.sessionId || '').trim()
  if (!sessionId) return null
  return {
    sessionId,
    requesterName: String(raw.requesterName || 'station').slice(0, 80),
    station: String(raw.station || '').slice(0, 80),
    requestedAtMs: Number(raw.requestedAtMs) || 0,
  }
}

function readLockData(
  templateId: string,
  data: Record<string, unknown> | undefined,
): TemplatePrintLock | null {
  if (!data) return null
  return {
    templateId,
    sessionId: String(data.sessionId || '').trim(),
    holderName: String(data.holderName || '').slice(0, 80),
    station: String(data.station || '').slice(0, 80),
    status: data.status === 'printing' ? 'printing' : 'open',
    heartbeatAtMs: Number(data.heartbeatAtMs) || 0,
    openedAt: String(data.openedAt || ''),
    request: parseRequest(data.request),
    grantedTo: String(data.grantedTo || '').trim(),
    grantedToName: String(data.grantedToName || '').slice(0, 80),
    grantedAtMs: Number(data.grantedAtMs) || 0,
    deniedSessionId: String(data.deniedSessionId || '').trim(),
    deniedByName: String(data.deniedByName || '').slice(0, 80),
    deniedAtMs: Number(data.deniedAtMs) || 0,
  }
}

function lockPayload(lock: TemplatePrintLock) {
  return {
    sessionId: lock.sessionId,
    holderName: lock.holderName,
    station: lock.station,
    status: lock.status,
    heartbeatAtMs: lock.heartbeatAtMs,
    openedAt: lock.openedAt,
    request: lock.request,
    grantedTo: lock.grantedTo,
    grantedToName: lock.grantedToName,
    grantedAtMs: lock.grantedAtMs,
    deniedSessionId: lock.deniedSessionId,
    deniedByName: lock.deniedByName,
    deniedAtMs: lock.deniedAtMs,
    updatedAt: serverTimestamp(),
  }
}

/** Live lock state for the print UI. Returns an unsubscribe function. */
export function watchTemplatePrintLock(
  templateId: string,
  onChange: (lock: TemplatePrintLock | null) => void,
  db: Firestore = getDb(),
): () => void {
  const id = String(templateId || '').trim()
  if (!id) return () => {}
  return onSnapshot(
    lockRef(id, db),
    (snap) => {
      onChange(
        snap.exists()
          ? readLockData(id, snap.data() as Record<string, unknown>)
          : null,
      )
    },
    () => onChange(null),
  )
}

/**
 * Claim exclusive print access for a library template.
 * Same sessionId may reclaim (refresh / reconnect). A live handover to another
 * station reserves the template until that station picks it up.
 */
export async function claimTemplatePrintLock(
  opts: {
    templateId: string
    sessionId: string
    holderName: string
    station: string
  },
  db: Firestore = getDb(),
): Promise<TemplatePrintLock> {
  const templateId = String(opts.templateId || '').trim()
  const sessionId = String(opts.sessionId || '').trim()
  if (!templateId) throw new Error('templateId required')
  if (!sessionId) throw new Error('print sessionId required')

  const holderName = (opts.holderName || 'station').slice(0, 80)
  const station = (opts.station || 'station').slice(0, 80)
  const ref = lockRef(templateId, db)

  return runTransaction(db, async (tx) => {
    const now = Date.now()
    const snap = await tx.get(ref)
    const existing = snap.exists()
      ? readLockData(templateId, snap.data() as Record<string, unknown>)
      : null

    if (
      existing &&
      existing.sessionId &&
      existing.sessionId !== sessionId &&
      hasLiveHolder(existing, now)
    ) {
      throw new PrintLockConflictError({
        holderName: existing.holderName,
        station: existing.station,
        status: existing.status,
      })
    }

    // Mid-handover: only the station it was handed to may take it.
    if (
      existing &&
      !hasLiveHolder(existing, now) &&
      isGrantLive(existing, now) &&
      existing.grantedTo !== sessionId
    ) {
      throw new PrintLockConflictError({
        holderName: existing.grantedToName || 'another computer',
        station: '',
        reserved: true,
      })
    }

    const keepRequest =
      existing?.request && existing.request.sessionId !== sessionId
        ? existing.request
        : null

    const next: TemplatePrintLock = {
      templateId,
      sessionId,
      holderName,
      station,
      status: 'open',
      heartbeatAtMs: now,
      openedAt:
        existing?.sessionId === sessionId && existing.openedAt
          ? existing.openedAt
          : new Date(now).toISOString(),
      request: keepRequest,
      grantedTo: '',
      grantedToName: '',
      grantedAtMs: 0,
      deniedSessionId:
        existing && existing.deniedSessionId !== sessionId
          ? existing.deniedSessionId
          : '',
      deniedByName:
        existing && existing.deniedSessionId !== sessionId
          ? existing.deniedByName
          : '',
      deniedAtMs:
        existing && existing.deniedSessionId !== sessionId
          ? existing.deniedAtMs
          : 0,
    }

    tx.set(ref, lockPayload(next))
    return next
  })
}

/** Keep the lease alive while this station has the template open. */
export async function heartbeatTemplatePrintLock(
  opts: { templateId: string; sessionId: string },
  db: Firestore = getDb(),
): Promise<void> {
  const templateId = String(opts.templateId || '').trim()
  const sessionId = String(opts.sessionId || '').trim()
  if (!templateId || !sessionId) return

  const ref = lockRef(templateId, db)
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) {
      throw new Error('Print lock lost — re-open the template')
    }
    const existing = readLockData(
      templateId,
      snap.data() as Record<string, unknown>,
    )
    if (!existing || existing.sessionId !== sessionId) {
      throw new PrintLockConflictError({
        holderName: existing?.holderName || 'another computer',
        station: existing?.station || '',
        status: existing?.status,
      })
    }
    tx.set(ref, { heartbeatAtMs: Date.now(), updatedAt: serverTimestamp() }, {
      merge: true,
    })
  })
}

export async function setTemplatePrintLockStatus(
  opts: {
    templateId: string
    sessionId: string
    status: PrintLockStatus
  },
  db: Firestore = getDb(),
): Promise<void> {
  const templateId = String(opts.templateId || '').trim()
  const sessionId = String(opts.sessionId || '').trim()
  if (!templateId || !sessionId) return

  const ref = lockRef(templateId, db)
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) {
      throw new Error('Print lock lost — re-open the template')
    }
    const existing = readLockData(
      templateId,
      snap.data() as Record<string, unknown>,
    )
    if (!existing || existing.sessionId !== sessionId) {
      throw new PrintLockConflictError({
        holderName: existing?.holderName || 'another computer',
        station: existing?.station || '',
        status: existing?.status,
      })
    }
    tx.set(
      ref,
      {
        status: opts.status,
        heartbeatAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    )
  })
}

/** Release only if we still own the session (best-effort on unload). */
export async function releaseTemplatePrintLock(
  opts: { templateId: string; sessionId: string },
  db: Firestore = getDb(),
): Promise<void> {
  const templateId = String(opts.templateId || '').trim()
  const sessionId = String(opts.sessionId || '').trim()
  if (!templateId || !sessionId) return

  const ref = lockRef(templateId, db)
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref)
      if (!snap.exists()) return
      const existing = readLockData(
        templateId,
        snap.data() as Record<string, unknown>,
      )
      if (!existing || existing.sessionId !== sessionId) return
      // A waiting station gets first refusal instead of a free-for-all.
      if (existing.request && isRequestPending(existing)) {
        tx.set(ref, {
          sessionId: '',
          holderName: '',
          station: '',
          status: 'open',
          heartbeatAtMs: 0,
          openedAt: '',
          request: null,
          grantedTo: existing.request.sessionId,
          grantedToName: existing.request.requesterName,
          grantedAtMs: Date.now(),
          deniedSessionId: '',
          deniedByName: '',
          deniedAtMs: 0,
          updatedAt: serverTimestamp(),
        })
        return
      }
      tx.delete(ref)
    })
  } catch {
    /* offline / unload — lease expires via heartbeatAtMs */
    try {
      const snap = await getDoc(ref)
      if (snap.exists() && snap.data()?.sessionId === sessionId) {
        await deleteDoc(ref)
      }
    } catch {
      /* ignore */
    }
  }
}

export type PrintAccessRequestResult =
  | { status: 'free' }
  | { status: 'self' }
  | { status: 'sent'; holderLabel: string }
  | { status: 'busy'; otherRequester: string }

/**
 * Ask the holder for the template. Refreshing an existing request of ours just
 * bumps the timestamp so the prompt stays alive while we wait.
 */
export async function requestTemplatePrintAccess(
  opts: {
    templateId: string
    sessionId: string
    requesterName: string
    station: string
  },
  db: Firestore = getDb(),
): Promise<PrintAccessRequestResult> {
  const templateId = String(opts.templateId || '').trim()
  const sessionId = String(opts.sessionId || '').trim()
  if (!templateId || !sessionId) throw new Error('templateId/sessionId required')

  const requesterName = (opts.requesterName || 'station').slice(0, 80)
  const station = (opts.station || 'station').slice(0, 80)
  const ref = lockRef(templateId, db)

  return runTransaction<PrintAccessRequestResult>(db, async (tx) => {
    const now = Date.now()
    const snap = await tx.get(ref)
    const existing = snap.exists()
      ? readLockData(templateId, snap.data() as Record<string, unknown>)
      : null

    if (!existing || !hasLiveHolder(existing, now)) {
      if (!existing || !isGrantLive(existing, now)) return { status: 'free' }
    }
    if (existing && existing.sessionId === sessionId) return { status: 'self' }

    if (
      existing?.request &&
      existing.request.sessionId !== sessionId &&
      isRequestPending(existing, now)
    ) {
      return {
        status: 'busy',
        otherRequester: printRequesterLabel(existing.request),
      }
    }

    tx.set(
      ref,
      {
        request: {
          sessionId,
          requesterName,
          station,
          requestedAtMs: now,
        },
        deniedSessionId: '',
        deniedByName: '',
        deniedAtMs: 0,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    )
    return { status: 'sent', holderLabel: printLockHolderLabel(existing) }
  })
}

/** Withdraw our pending request (close / switch template / give up). */
export async function cancelTemplatePrintRequest(
  opts: { templateId: string; sessionId: string },
  db: Firestore = getDb(),
): Promise<void> {
  const templateId = String(opts.templateId || '').trim()
  const sessionId = String(opts.sessionId || '').trim()
  if (!templateId || !sessionId) return

  const ref = lockRef(templateId, db)
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref)
      if (!snap.exists()) return
      const existing = readLockData(
        templateId,
        snap.data() as Record<string, unknown>,
      )
      if (!existing?.request || existing.request.sessionId !== sessionId) return
      tx.set(ref, { request: null, updatedAt: serverTimestamp() }, { merge: true })
    })
  } catch {
    /* request expires on its own via PRINT_REQUEST_TTL_MS */
  }
}

/**
 * Holder answers a request.
 * Approve hands the template over — the holder loses print immediately and the
 * asking station is the only one allowed to pick it up. Decline keeps the lock.
 */
export async function respondToTemplatePrintRequest(
  opts: {
    templateId: string
    sessionId: string
    holderName: string
    approve: boolean
  },
  db: Firestore = getDb(),
): Promise<{ requesterLabel: string } | null> {
  const templateId = String(opts.templateId || '').trim()
  const sessionId = String(opts.sessionId || '').trim()
  if (!templateId || !sessionId) return null

  const ref = lockRef(templateId, db)
  return runTransaction<{ requesterLabel: string } | null>(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) return null
    const existing = readLockData(
      templateId,
      snap.data() as Record<string, unknown>,
    )
    if (!existing || existing.sessionId !== sessionId) {
      throw new PrintLockConflictError({
        holderName: existing?.holderName || 'another computer',
        station: existing?.station || '',
        status: existing?.status,
      })
    }
    const req = existing.request
    if (!req) return null
    const requesterLabel = printRequesterLabel(req)
    const now = Date.now()

    if (opts.approve) {
      tx.set(ref, {
        sessionId: '',
        holderName: '',
        station: '',
        status: 'open',
        heartbeatAtMs: 0,
        openedAt: '',
        request: null,
        grantedTo: req.sessionId,
        grantedToName: req.requesterName,
        grantedAtMs: now,
        deniedSessionId: '',
        deniedByName: '',
        deniedAtMs: 0,
        updatedAt: serverTimestamp(),
      })
      return { requesterLabel }
    }

    tx.set(
      ref,
      {
        request: null,
        deniedSessionId: req.sessionId,
        deniedByName: (opts.holderName || existing.holderName || 'the holder').slice(
          0,
          80,
        ),
        deniedAtMs: now,
        heartbeatAtMs: now,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    )
    return { requesterLabel }
  })
}

/** Peek without claiming (UI / diagnostics). */
export async function fetchTemplatePrintLock(
  templateId: string,
  db: Firestore = getDb(),
): Promise<TemplatePrintLock | null> {
  const id = String(templateId || '').trim()
  if (!id) return null
  const snap = await getDoc(lockRef(id, db))
  if (!snap.exists()) return null
  return readLockData(id, snap.data() as Record<string, unknown>)
}

/** Append-only shared record of labels printed. */
export async function recordPrintEvent(
  event: PrintEventRecord,
  db: Firestore = getDb(),
): Promise<void> {
  const templateId = String(event.templateId || '').trim()
  if (!templateId) return
  const ref = doc(collection(db, EVENTS))
  await setDoc(ref, {
    templateId,
    templateName: String(event.templateName || '').slice(0, 120),
    station: String(event.station || '').slice(0, 80),
    user: String(event.user || '').slice(0, 80),
    copies: Math.max(0, Math.floor(Number(event.copies) || 0)),
    method: String(event.method || '').slice(0, 40),
    success: Boolean(event.success),
    serials: Array.isArray(event.serials)
      ? event.serials.map(String).slice(0, 500)
      : [],
    note: event.note ? String(event.note).slice(0, 240) : '',
    at: serverTimestamp(),
    atIso: new Date().toISOString(),
  })
}
