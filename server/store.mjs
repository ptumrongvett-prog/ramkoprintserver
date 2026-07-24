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
const MAX_AUDIT = 5000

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
  /** @param {string} file absolute path to the central JSON file */
  constructor(file) {
    this.file = file
    this.lockFile = `${file}.lock`
    this.state = emptyState()
    this.holdsLock = false
    this.writes = 0
  }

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
      this.state.audit.unshift({
        id: auditId(),
        at: new Date().toISOString(),
        user: String(by || 'relay'),
        role: 'admin',
        action: 'settings',
        detail: `serial ${id}: next ${prev ?? '—'} → ${value}`,
      })
      this.state.audit.length = Math.min(this.state.audit.length, MAX_AUDIT)
      await this.#persist()
      return { counterId: id, next: value, previous: prev }
    })
  }

  saveTemplate({ id, name, doc, by = '' }) {
    const key = String(id || name || '').trim()
    if (!key) throw new HttpError(400, 'id or name is required')
    if (!doc || typeof doc !== 'object') throw new HttpError(400, 'doc is required')

    return withLock(async () => {
      const prev = this.state.templates[key]
      this.state.templates[key] = {
        id: key,
        name: String(name || prev?.name || key),
        doc,
        revision: (prev?.revision ?? 0) + 1,
        savedAt: new Date().toISOString(),
        savedBy: String(by || '').slice(0, 64),
      }
      await this.#persist()
      return this.state.templates[key]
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
        this.state.audit.unshift({
          id,
          at: String(entry.at || new Date().toISOString()),
          user: String(entry.user || 'unknown'),
          role: String(entry.role || ''),
          action: String(entry.action || 'settings'),
          detail: String(entry.detail || ''),
        })
        added++
      }
      this.state.audit.sort((a, b) => (a.at < b.at ? 1 : -1))
      this.state.audit.length = Math.min(this.state.audit.length, MAX_AUDIT)
      if (added) await this.#persist()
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
