/**
 * Central print-operators database — short codes verified before each print.
 * Live file: server/data/operators.json (gitignored). Hashes only, never plaintext.
 */

import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { HttpError } from './store.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_FILE = path.join(HERE, 'data', 'operators.json')
const OPERATORS_VERSION = 1

let queue = Promise.resolve()

function withOpsLock(fn) {
  const result = queue.then(fn, fn)
  queue = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

export function hashPrintCode(code) {
  const normalized = String(code ?? '')
    .trim()
    .toLowerCase()
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex')
}

export function validatePrintCode(code) {
  const c = String(code ?? '').trim()
  if (c.length < 4 || c.length > 8) {
    return 'Print code must be 4–8 characters'
  }
  if (!/^[a-zA-Z0-9]+$/.test(c)) {
    return 'Print code can only use letters and numbers'
  }
  return null
}

function opId() {
  return `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

export function emptyOperatorsState() {
  return {
    version: OPERATORS_VERSION,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    operators: [],
  }
}

/** Public row — never expose codeHash to browsers. */
export function publicOperator(row) {
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    active: row.active !== false,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    lastUsedAt: row.lastUsedAt || null,
  }
}

function normalizeOperator(raw, fallbackId = '') {
  if (!raw || typeof raw !== 'object') return null
  const name = String(raw.name ?? '').trim().slice(0, 64)
  if (!name) return null
  const id = String(raw.id || fallbackId || opId()).slice(0, 80)
  const now = new Date().toISOString()
  return {
    id,
    name,
    codeHash: String(raw.codeHash || ''),
    active: raw.active !== false,
    createdAt: String(raw.createdAt || now),
    updatedAt: String(raw.updatedAt || now),
    lastUsedAt: raw.lastUsedAt ? String(raw.lastUsedAt) : null,
  }
}

function normalizeState(raw) {
  const base = emptyOperatorsState()
  if (!raw || typeof raw !== 'object') return base
  const operators = Array.isArray(raw.operators)
    ? raw.operators.map((o) => normalizeOperator(o)).filter(Boolean)
    : []
  return {
    ...base,
    ...raw,
    version: OPERATORS_VERSION,
    operators,
  }
}

/** Default shop operators (codes only used at seed / merge time). */
const SEED = [
  { name: 'User 1', code: '2001' },
  { name: 'User 2', code: '2002' },
  { name: 'User 3', code: '2003' },
  { name: 'User 4', code: '2004' },
  { name: 'User 5', code: '2005' },
  { name: 'User 6', code: '2006' },
  { name: 'User 7', code: '2007' },
  { name: 'User 8', code: '2008' },
  { name: 'User 9', code: '2009' },
  { name: 'User 10', code: '2010' },
]

export class OperatorsStore {
  /**
   * @param {string} [file]
   */
  constructor(file = DEFAULT_FILE) {
    this.file = file
    this.state = emptyOperatorsState()
    this.writes = 0
  }

  async open() {
    await fs.mkdir(path.dirname(this.file), { recursive: true })
    try {
      const raw = await fs.readFile(this.file, 'utf8')
      this.state = normalizeState(JSON.parse(raw))
    } catch (err) {
      if (err.code !== 'ENOENT') {
        const backup = `${this.file}.corrupt-${Date.now()}`
        await fs.rename(this.file, backup).catch(() => {})
        throw new Error(
          `Operators file at ${this.file} is unreadable (${err.message}). Moved to ${path.basename(backup)}.`,
        )
      }
      this.state = emptyOperatorsState()
    }

    const added = await this.#ensureSeedOperators()
    if (added > 0) {
      console.log(
        `  operators seeded/merged ${added} floor user(s) (print codes 2001–2010)`,
      )
    }
    return this.state
  }

  /** Add missing User 1–10 rows (never overwrites existing names/codes). */
  async #ensureSeedOperators() {
    const now = new Date().toISOString()
    const names = new Set(
      this.state.operators.map((o) => String(o.name || '').trim().toLowerCase()),
    )
    const hashes = new Set(
      this.state.operators.map((o) => String(o.codeHash || '')),
    )
    let added = 0
    for (const s of SEED) {
      const key = s.name.trim().toLowerCase()
      if (names.has(key)) continue
      const codeHash = hashPrintCode(s.code)
      if (hashes.has(codeHash)) continue
      this.state.operators.push({
        id: opId(),
        name: s.name,
        codeHash,
        active: true,
        createdAt: now,
        updatedAt: now,
        lastUsedAt: null,
      })
      names.add(key)
      hashes.add(codeHash)
      added++
    }
    if (added > 0) {
      if (!this.state.createdAt) this.state.createdAt = now
      await this.#persist()
    }
    return added
  }

  async #persist() {
    this.state.updatedAt = new Date().toISOString()
    this.state.version = OPERATORS_VERSION
    const tmp = `${this.file}.${process.pid}.${this.writes}.tmp`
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

  summary() {
    const active = this.state.operators.filter((o) => o.active !== false).length
    return {
      file: this.file,
      count: this.state.operators.length,
      active,
      updatedAt: this.state.updatedAt,
    }
  }

  list() {
    return withOpsLock(async () => ({
      operators: this.state.operators.map(publicOperator),
      count: this.state.operators.length,
      updatedAt: this.state.updatedAt,
    }))
  }

  /** Server-only — includes codeHash. Never send over HTTP. */
  listPrivate() {
    return withOpsLock(async () =>
      this.state.operators.map((o) => ({ ...o })),
    )
  }

  /** Server-only — includes codeHash. Never send over HTTP. */
  getPrivate(id) {
    return withOpsLock(async () => {
      const row = this.state.operators.find((o) => o.id === id)
      return row ? { ...row } : null
    })
  }

  create(input, { by = '' } = {}) {
    return withOpsLock(async () => {
      const name = String(input?.name ?? '').trim().slice(0, 64)
      if (!name) throw new HttpError(400, 'name is required')
      const codeErr = validatePrintCode(input?.code)
      if (codeErr) throw new HttpError(400, codeErr)
      const codeHash = hashPrintCode(input.code)
      if (this.state.operators.some((o) => o.codeHash === codeHash && o.active)) {
        throw new HttpError(409, 'Another active operator already uses this code')
      }
      const now = new Date().toISOString()
      const row = {
        id: opId(),
        name,
        codeHash,
        active: true,
        createdAt: now,
        updatedAt: now,
        lastUsedAt: null,
      }
      this.state.operators.push(row)
      await this.#persist()
      return {
        operator: publicOperator(row),
        updatedAt: this.state.updatedAt,
        by: String(by || '').slice(0, 64),
      }
    })
  }

  update(id, patch, { by = '' } = {}) {
    return withOpsLock(async () => {
      const idx = this.state.operators.findIndex((o) => o.id === id)
      if (idx < 0) throw new HttpError(404, 'Operator not found')
      const cur = this.state.operators[idx]
      const next = { ...cur }
      if (patch.name != null) {
        const name = String(patch.name).trim().slice(0, 64)
        if (!name) throw new HttpError(400, 'name is required')
        next.name = name
      }
      if (patch.active != null) next.active = Boolean(patch.active)
      if (patch.code != null && String(patch.code).trim() !== '') {
        const codeErr = validatePrintCode(patch.code)
        if (codeErr) throw new HttpError(400, codeErr)
        const codeHash = hashPrintCode(patch.code)
        if (
          this.state.operators.some(
            (o) => o.id !== id && o.codeHash === codeHash && o.active,
          )
        ) {
          throw new HttpError(409, 'Another active operator already uses this code')
        }
        next.codeHash = codeHash
      }
      next.updatedAt = new Date().toISOString()
      this.state.operators[idx] = next
      await this.#persist()
      return {
        operator: publicOperator(next),
        updatedAt: this.state.updatedAt,
        by: String(by || '').slice(0, 64),
      }
    })
  }

  remove(id) {
    return withOpsLock(async () => {
      const idx = this.state.operators.findIndex((o) => o.id === id)
      if (idx < 0) throw new HttpError(404, 'Operator not found')
      // Soft-delete: deactivate so historical logs still make sense.
      const cur = this.state.operators[idx]
      this.state.operators[idx] = {
        ...cur,
        active: false,
        updatedAt: new Date().toISOString(),
      }
      await this.#persist()
      return {
        operator: publicOperator(this.state.operators[idx]),
        updatedAt: this.state.updatedAt,
      }
    })
  }

  verify(code) {
    return withOpsLock(async () => {
      const codeErr = validatePrintCode(code)
      if (codeErr) throw new HttpError(400, codeErr)
      const codeHash = hashPrintCode(code)
      const row = this.state.operators.find(
        (o) => o.active !== false && o.codeHash === codeHash,
      )
      if (!row) throw new HttpError(401, 'Invalid print code')
      row.lastUsedAt = new Date().toISOString()
      row.updatedAt = row.lastUsedAt
      await this.#persist()
      return {
        ok: true,
        id: row.id,
        name: row.name,
      }
    })
  }
}
