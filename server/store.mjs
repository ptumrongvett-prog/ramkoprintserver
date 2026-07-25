/**
 * Central shared state for Ramko Track — one JSON file, one writer.
 *
 * Concurrency contract (why serials can never repeat):
 *  1. Node runs our handlers on a single thread, so a read-modify-write of the
 *     in-memory counter cannot be interleaved by another request.
 *  2. Every mutation still goes through `withLock` so the *persist* half of that
 *     read-modify-write is also serialized — two allocations can never race to
 *     write the file out of order.
 *  3. Persist = write temp file → fsync → rename over the real file. Rename is
 *     atomic on POSIX and Windows, so a crash mid-write leaves the previous
 *     good state, never a truncated file.
 *  4. Allocation awaits the persist before the HTTP response is sent. A caller
 *     that holds numbers therefore knows those numbers are durable on disk.
 *  5. A lock file keeps a second relay process off the same state file, since
 *     rules 1–3 only hold inside one process.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

const STATE_VERSION = 1
/** Recent in-memory / state.json audit ring (UI convenience). Research JSONL is uncapped. */
const MAX_AUDIT = 5000
/** Exclusive edit lease: reclaim if no heartbeat within this window. */
export const CHECKOUT_LEASE_MS = 45 * 60 * 1000

/** Promise chain that serializes every mutation. */
let queue = Promise.resolve()
let tmpSeq = 0

/**
 * Run `fn` after every previously queued mutation has settled.
 * Rejections do not break the chain for later callers.
 */
export function withLock(fn) {
  const result = queue.then(fn, fn)
  queue = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

export function emptyState() {
  return {
    version: STATE_VERSION,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    counters: {},
    templates: {},
    audit: [],
  }
}

function normalizeState(raw) {
  const base = emptyState()
  if (!raw || typeof raw !== 'object') return base
  return {
    ...base,
    ...raw,
    version: STATE_VERSION,
    counters:
      raw.counters && typeof raw.counters === 'object' ? raw.counters : {},
    templates:
      raw.templates && typeof raw.templates === 'object' ? raw.templates : {},
    audit: Array.isArray(raw.audit) ? raw.audit : [],
  }
}

export class CentralStore {
  /**
   * @param {string} file absolute path to the central JSON file
   * @param {{ researchLog?: { append: (entries: unknown) => Promise<unknown> } }} [opts]
   */
  constructor(file, opts = {}) {
    this.file = file
    this.lockFile = `${file}.lock`
    this.state = emptyState()
    this.holdsLock = false
    this.writes = 0
    /** @type {{ append: (entries: unknown) => Promise<unknown> } | null} */
    this.researchLog = opts.researchLog ?? null
  }

  /** @type {object[]} pending research rows flushed after persist */
  #researchPending = []

  /** Load (or create) the state file and take the single-writer lock. */
  async open({ force = false } = {}) {
    await fs.mkdir(path.dirname(this.file), { recursive: true })
    await this.#acquireLock(force)
    try {
      const raw = await fs.readFile(this.file, 'utf8')
      this.state = normalizeState(JSON.parse(raw))
    } catch (err) {
      if (err.code !== 'ENOENT') {
        // Corrupt file: keep it for forensics rather than silently overwriting.
        const backup = `${this.file}.corrupt-${Date.now()}`
        await fs.rename(this.file, backup).catch(() => {})
        throw new Error(
          `Central state at ${this.file} is unreadable (${err.message}). Moved to ${path.basename(backup)} — restore a backup or delete it to start fresh.`,
        )
      }
      this.state = emptyState()
      await this.#persist()
    }
    return this.state
  }

  async close() {
    if (!this.holdsLock) return
    this.holdsLock = false
    await fs.unlink(this.lockFile).catch(() => {})
  }

  async #acquireLock(force) {
    const info = JSON.stringify({
      pid: process.pid,
      host: os.hostname(),
      startedAt: new Date().toISOString(),
    })
    try {
      await fs.writeFile(this.lockFile, info, { flag: 'wx' })
      this.holdsLock = true
      return
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
    }

    const holder = await fs
      .readFile(this.lockFile, 'utf8')
      .then((t) => JSON.parse(t))
      .catch(() => null)

    if (!force && !isStaleLock(holder)) {
      throw new Error(
        `Another relay already owns ${path.basename(this.file)} (pid ${holder?.pid ?? '?'} on ${holder?.host ?? '?'}). ` +
          'Two relays on one state file would break serial safety. Stop it, or start with --force if it crashed.',
      )
    }
    await fs.writeFile(this.lockFile, info)
    this.holdsLock = true
  }

  /** Temp file + fsync + atomic rename. Never leaves a half-written state. */
  async #persist() {
    this.state.updatedAt = new Date().toISOString()
    const tmp = `${this.file}.${process.pid}.${tmpSeq++}.tmp`
    const body = JSON.stringify(this.state, null, 2)
    const handle = await fs.open(tmp, 'w')
    try {
      await handle.writeFile(body, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    await fs.rename(tmp, this.file)
    this.writes++
  }

  /**
   * Reserve `count` values on `counterId` and persist before returning.
   * The returned block is contiguous and is never handed out again.
   */
  allocateSerials({ counterId, count, step = 1, start = 0, by = '' }) {
    const id = String(counterId || '').trim()
    if (!id) throw new HttpError(400, 'counterId is required')
    const n = Math.floor(Number(count))
    if (!Number.isFinite(n) || n < 0) throw new HttpError(400, 'count must be >= 0')
    if (n > 100000) throw new HttpError(400, 'count above 100000 — split the job')

    return withLock(async () => {
      const stepN =
        Number.isFinite(Number(step)) && Number(step) !== 0
          ? Math.floor(Number(step))
          : 1
      const existing = this.state.counters[id]
      let cursor =
        existing && Number.isFinite(existing.next)
          ? Math.max(0, Math.floor(existing.next))
          : Math.max(0, Math.floor(Number(start) || 0))

      const values = []
      for (let i = 0; i < n; i++) {
        values.push(cursor)
        cursor += stepN
      }

      this.state.counters[id] = {
        next: cursor,
        step: stepN,
        updatedAt: new Date().toISOString(),
        lastBy: String(by || '').slice(0, 64),
      }
      await this.#persist()

      return {
        counterId: id,
        values,
        first: values[0] ?? null,
        last: values[values.length - 1] ?? null,
        next: cursor,
        step: stepN,
      }
    })
  }

  /** Seed / rewind a counter (admin action — logged in the audit trail). */
  setSerial({ counterId, next, by = '' }) {
    const id = String(counterId || '').trim()
    if (!id) throw new HttpError(400, 'counterId is required')
    const value = Math.max(0, Math.floor(Number(next)))
    if (!Number.isFinite(value)) throw new HttpError(400, 'next must be a number')

    return withLock(async () => {
      const prev = this.state.counters[id]?.next ?? null
      this.state.counters[id] = {
        ...(this.state.counters[id] ?? {}),
        next: value,
        updatedAt: new Date().toISOString(),
        lastBy: String(by || '').slice(0, 64),
      }
      this.#appendAuditLocked({
        user: String(by || 'relay'),
        role: 'admin',
        action: 'settings',
        detail: `serial ${id}: next ${prev ?? '—'} → ${value}`,
      })
      await this.#persist()
      await this.#flushResearch()
      return { counterId: id, next: value, previous: prev }
    })
  }

  saveTemplate({
    id,
    name,
    doc,
    folderId = '',
    folderName = '',
    masterSource,
    by = '',
  }) {
    const key = String(id || name || '').trim()
    if (!key) throw new HttpError(400, 'id or name is required')
    if (!doc || typeof doc !== 'object') throw new HttpError(400, 'doc is required')

    return withLock(async () => {
      const prev = this.state.templates[key]
      // Explicit mode at upload: only `enabled: true` creates a Controlled
      // template. `enabled: false` / omitted clears control (Shared / open).
      let nextMaster = prev?.masterSource
      if (masterSource && typeof masterSource === 'object') {
        nextMaster =
          masterSource.enabled === true
            ? {
                enabled: true,
                counterId:
                  String(masterSource.counterId || '').slice(0, 160) || undefined,
                serialField:
                  String(masterSource.serialField || '').slice(0, 160) ||
                  undefined,
                createdAt: String(
                  masterSource.createdAt ||
                    prev?.masterSource?.createdAt ||
                    new Date().toISOString(),
                ),
                createdBy: String(
                  masterSource.createdBy || by || prev?.masterSource?.createdBy || '',
                ).slice(0, 64),
              }
            : undefined
      }
      const clearingControl = prev?.masterSource?.enabled && !nextMaster?.enabled
      this.state.templates[key] = {
        id: key,
        name: String(name || prev?.name || key),
        folderId: String(folderId || prev?.folderId || ''),
        folderName: String(folderName || prev?.folderName || ''),
        masterSource: nextMaster,
        // Drop exclusive lock when demoting Controlled → Shared.
        checkedOutBy: clearingControl ? undefined : prev?.checkedOutBy,
        checkedOutAt: clearingControl ? undefined : prev?.checkedOutAt,
        checkoutSessionId: clearingControl ? undefined : prev?.checkoutSessionId,
        checkoutHeartbeatAt: clearingControl
          ? undefined
          : prev?.checkoutHeartbeatAt,
        doc,
        revision: (prev?.revision ?? 0) + 1,
        savedAt: new Date().toISOString(),
        savedBy: String(by || '').slice(0, 64),
      }
      this.#appendAuditLocked({
        user: String(by || 'relay'),
        role: 'designer',
        action: nextMaster?.enabled ? 'library_checkin' : 'library_checkin',
        detail: nextMaster?.enabled
          ? `check-in Controlled template ${key} v${this.state.templates[key].revision}`
          : `check-in Shared template ${key} v${this.state.templates[key].revision}`,
      })
      await this.#persist()
      await this.#flushResearch()
      return this.state.templates[key]
    })
  }

  getTemplate(id, { reclaimStale = true } = {}) {
    const key = String(id || '').trim()
    if (!key) throw new HttpError(400, 'id is required')
    return withLock(async () => {
      if (reclaimStale) {
        const changed = this.#reclaimStaleLocked()
        if (changed) {
          await this.#persist()
          await this.#flushResearch()
        }
      }
      const t = this.state.templates[key]
      if (!t) throw new HttpError(404, `Template "${key}" not found`)
      return t
    })
  }

  listTemplates({ reclaimStale = true } = {}) {
    return withLock(async () => {
      if (reclaimStale) {
        const changed = this.#reclaimStaleLocked()
        if (changed) {
          await this.#persist()
          await this.#flushResearch()
        }
      }
      return Object.values(this.state.templates)
    })
  }

  /**
   * Exclusive edit lock — Controlled templates only.
   * Shared / open templates reject checkout (no lock required).
   */
  checkoutTemplate({ id, by = '', sessionId = '', force = false }) {
    const key = String(id || '').trim()
    if (!key) throw new HttpError(400, 'id is required')
    const who = String(by || '').trim().slice(0, 64) || 'station'
    const sid = String(sessionId || '').trim().slice(0, 80)
    if (!sid) throw new HttpError(400, 'checkoutSessionId is required')

    return withLock(async () => {
      this.#reclaimStaleLocked()
      const t = this.state.templates[key]
      if (!t) throw new HttpError(404, `Template "${key}" not found`)
      if (!t.masterSource?.enabled) {
        throw new HttpError(
          400,
          'Checkout only applies to Controlled (master-managed) templates — this one is Shared / open',
        )
      }

      const holder = t.checkedOutBy
      const holderSid = t.checkoutSessionId
      if (holder && holderSid && holderSid !== sid && !force) {
        this.#appendAuditLocked({
          user: who,
          role: 'designer',
          action: 'library_checkout',
          detail: `checkout conflict ${key} — held by ${holder}`,
        })
        await this.#persist()
        await this.#flushResearch()
        const err = new HttpError(
          409,
          `Checked out by ${holder} — exclusive edit until they check in or the lease expires`,
        )
        err.checkedOutBy = holder
        err.checkedOutAt = t.checkedOutAt
        err.checkoutSessionId = holderSid
        throw err
      }

      const now = new Date().toISOString()
      t.checkedOutBy = who
      t.checkedOutAt = now
      t.checkoutSessionId = sid
      t.checkoutHeartbeatAt = now
      this.#appendAuditLocked({
        user: who,
        role: 'designer',
        action: 'library_checkout',
        detail: `checkout Controlled ${key} session ${sid}`,
      })
      await this.#persist()
      await this.#flushResearch()
      return t
    })
  }

  /**
   * Release exclusive lock. Optionally save a new revision (check-in).
   * Same session (or force) required.
   */
  checkinTemplate({
    id,
    by = '',
    sessionId = '',
    doc,
    name,
    force = false,
  }) {
    const key = String(id || '').trim()
    if (!key) throw new HttpError(400, 'id is required')
    const who = String(by || '').trim().slice(0, 64) || 'station'
    const sid = String(sessionId || '').trim().slice(0, 80)

    return withLock(async () => {
      this.#reclaimStaleLocked()
      const t = this.state.templates[key]
      if (!t) throw new HttpError(404, `Template "${key}" not found`)

      if (t.checkoutSessionId && sid && t.checkoutSessionId !== sid && !force) {
        const err = new HttpError(
          409,
          `Cannot check in — held by ${t.checkedOutBy || 'another session'}`,
        )
        err.checkedOutBy = t.checkedOutBy
        err.checkedOutAt = t.checkedOutAt
        err.checkoutSessionId = t.checkoutSessionId
        throw err
      }

      if (doc && typeof doc === 'object') {
        t.doc = doc
        if (name) t.name = String(name)
        t.revision = (t.revision ?? 0) + 1
        t.savedAt = new Date().toISOString()
        t.savedBy = who
      }

      t.checkedOutBy = undefined
      t.checkedOutAt = undefined
      t.checkoutSessionId = undefined
      t.checkoutHeartbeatAt = undefined
      this.#appendAuditLocked({
        user: who,
        role: 'designer',
        action: 'library_checkin',
        detail: doc
          ? `check-in Controlled ${key} v${t.revision} (saved + released)`
          : `released checkout ${key}`,
      })
      await this.#persist()
      await this.#flushResearch()
      return t
    })
  }

  heartbeatTemplate({ id, sessionId = '', by = '' }) {
    const key = String(id || '').trim()
    if (!key) throw new HttpError(400, 'id is required')
    const sid = String(sessionId || '').trim().slice(0, 80)
    if (!sid) throw new HttpError(400, 'checkoutSessionId is required')

    return withLock(async () => {
      this.#reclaimStaleLocked()
      const t = this.state.templates[key]
      if (!t) throw new HttpError(404, `Template "${key}" not found`)
      if (!t.masterSource?.enabled) {
        throw new HttpError(400, 'Heartbeat only applies to Controlled templates')
      }
      if (!t.checkoutSessionId || t.checkoutSessionId !== sid) {
        const err = new HttpError(
          409,
          t.checkedOutBy
            ? `Checkout lost — now held by ${t.checkedOutBy}`
            : 'No active checkout for this session',
        )
        err.checkedOutBy = t.checkedOutBy
        err.checkedOutAt = t.checkedOutAt
        throw err
      }
      t.checkoutHeartbeatAt = new Date().toISOString()
      if (by) t.checkedOutBy = String(by).slice(0, 64)
      await this.#persist()
      return {
        id: t.id,
        checkedOutBy: t.checkedOutBy,
        checkoutHeartbeatAt: t.checkoutHeartbeatAt,
      }
    })
  }

  deleteTemplate(id) {
    const key = String(id || '').trim()
    return withLock(async () => {
      const existed = Boolean(this.state.templates[key])
      delete this.state.templates[key]
      if (existed) await this.#persist()
      return { id: key, deleted: existed }
    })
  }

  /** @returns {boolean} whether any checkout was cleared */
  #reclaimStaleLocked() {
    const now = Date.now()
    let changed = false
    for (const t of Object.values(this.state.templates)) {
      if (!t.checkoutSessionId) continue
      const beat = Date.parse(t.checkoutHeartbeatAt || t.checkedOutAt || '')
      if (!Number.isFinite(beat) || now - beat >= CHECKOUT_LEASE_MS) {
        const who = t.checkedOutBy || 'unknown'
        t.checkedOutBy = undefined
        t.checkedOutAt = undefined
        t.checkoutSessionId = undefined
        t.checkoutHeartbeatAt = undefined
        this.#appendAuditLocked({
          user: 'relay',
          role: 'system',
          action: 'library_checkout',
          detail: `stale checkout reclaimed on ${t.id} (was ${who})`,
        })
        changed = true
      }
    }
    return changed
  }

  #appendAuditLocked(entry) {
    const full = {
      id: String(entry.id || auditId()),
      at: String(entry.at || new Date().toISOString()),
      user: String(entry.user || 'unknown'),
      role: String(entry.role || ''),
      action: String(entry.action || 'settings'),
      detail: String(entry.detail || ''),
      ...(entry.station != null ? { station: String(entry.station) } : {}),
      ...(entry.meta && typeof entry.meta === 'object' ? { meta: entry.meta } : {}),
    }
    this.state.audit.unshift({
      id: full.id,
      at: full.at,
      user: full.user,
      role: full.role,
      action: full.action,
      detail: full.detail,
    })
    this.state.audit.length = Math.min(this.state.audit.length, MAX_AUDIT)
    this.#researchPending.push(full)
  }

  async #flushResearch() {
    if (!this.researchLog || !this.#researchPending.length) {
      this.#researchPending = []
      return
    }
    const batch = this.#researchPending
    this.#researchPending = []
    try {
      await this.researchLog.append(batch)
    } catch (err) {
      // Put back so a later flush can retry — never silently drop research rows.
      this.#researchPending = batch.concat(this.#researchPending)
      console.error(`research log append failed: ${err.message || err}`)
    }
  }

  appendAudit(entries) {
    const list = (Array.isArray(entries) ? entries : [entries]).filter(
      (e) => e && typeof e === 'object',
    )
    if (!list.length) throw new HttpError(400, 'entries[] is required')

    return withLock(async () => {
      const known = new Set(this.state.audit.map((e) => e.id))
      let added = 0
      for (const entry of list) {
        const id = String(entry.id || auditId())
        if (known.has(id)) continue
        known.add(id)
        this.#appendAuditLocked({ ...entry, id })
        // #appendAuditLocked always pushes; undo double-count in ring by not re-adding
        added++
      }
      this.state.audit.sort((a, b) => (a.at < b.at ? 1 : -1))
      this.state.audit.length = Math.min(this.state.audit.length, MAX_AUDIT)
      if (added) {
        await this.#persist()
        await this.#flushResearch()
      }
      return { added, total: this.state.audit.length }
    })
  }

  summary() {
    return {
      file: this.file,
      version: this.state.version,
      updatedAt: this.state.updatedAt,
      counters: Object.keys(this.state.counters).length,
      templates: Object.keys(this.state.templates).length,
      audit: this.state.audit.length,
      writes: this.writes,
    }
  }
}

/** A lock from a dead process on this machine is safe to take over. */
function isStaleLock(holder) {
  if (!holder || typeof holder.pid !== 'number') return true
  if (holder.host && holder.host !== os.hostname()) return false
  try {
    process.kill(holder.pid, 0)
    return false
  } catch (err) {
    return err.code === 'ESRCH'
  }
}

function auditId() {
  return `au_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
