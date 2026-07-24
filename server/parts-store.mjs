/**
 * Master parts database — live file on the relay host.
 *
 * Same durability rules as CentralStore (mutex + temp/fsync/rename), but a
 * separate JSON file so the parts catalog does not inflate ramko-state.json
 * and is not subject to Controlled-template checkout rules.
 *
 * Seed: server/seed/parts-master.csv (committed). Live edits land in
 * server/data/parts-master.json (gitignored).
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { HttpError } from './store.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_SEED = path.join(HERE, 'seed', 'parts-master.csv')
const PARTS_VERSION = 1

/** Serialize all parts mutations (independent of serial/template queue). */
let queue = Promise.resolve()

function withPartsLock(fn) {
  const result = queue.then(fn, fn)
  queue = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

export function emptyPartsState() {
  return {
    version: PARTS_VERSION,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    parts: [],
  }
}

function normalizePart(raw, fallbackId = '') {
  if (!raw || typeof raw !== 'object') return null
  const part = String(raw.part ?? raw['Part#'] ?? raw['Part#1'] ?? '').trim()
  const description = String(
    raw.description ?? raw.desc ?? raw['DESC#'] ?? raw['DESC#1'] ?? '',
  ).trim()
  const customer = String(raw.customer ?? raw.CUSTOMER ?? '').trim()
  const id = String(raw.id || fallbackId || partId()).slice(0, 80)
  if (!part && !description && !customer) return null
  return {
    id,
    part,
    description,
    customer,
    updatedAt: String(raw.updatedAt || new Date().toISOString()),
  }
}

function partId() {
  return `pt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function normalizeState(raw) {
  const base = emptyPartsState()
  if (!raw || typeof raw !== 'object') return base
  const parts = Array.isArray(raw.parts)
    ? raw.parts.map((p) => normalizePart(p)).filter(Boolean)
    : []
  return {
    ...base,
    ...raw,
    version: PARTS_VERSION,
    parts,
  }
}

/** Parse CSV or TSV (tab-separated paste). First row may be headers. */
export function parsePartsTable(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '')
  if (!raw.trim()) return []
  const lines = raw.split(/\r?\n/)
  const delim = lines[0]?.includes('\t') ? '\t' : ','
  const rows = []
  let start = 0
  const headerCells = splitRow(lines[0] ?? '', delim).map((c) => c.trim().toLowerCase())
  const looksLikeHeader =
    headerCells.some((h) => /part/.test(h)) &&
    headerCells.some((h) => /desc|description/.test(h))
  let partIdx = 0
  let descIdx = 1
  let custIdx = 2
  if (looksLikeHeader) {
    start = 1
    partIdx = headerCells.findIndex((h) => /^part/.test(h) || h === 'part#' || h === 'part#1')
    descIdx = headerCells.findIndex((h) => /desc|description/.test(h))
    custIdx = headerCells.findIndex((h) => /customer|cust/.test(h))
    if (partIdx < 0) partIdx = 0
    if (descIdx < 0) descIdx = 1
    if (custIdx < 0) custIdx = 2
  }
  const seen = new Set()
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue
    const cells = splitRow(line, delim)
    const part = String(cells[partIdx] ?? '').trim()
    const description = String(cells[descIdx] ?? '').trim()
    const customer = String(cells[custIdx] ?? '').trim()
    if (!part && !description && !customer) continue
    if (/^_+$/.test(part) && !description) continue
    const key = `${part}\0${description}\0${customer}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({ part, description, customer })
  }
  return rows
}

function splitRow(line, delim) {
  if (delim === '\t') return line.split('\t')
  const cells = []
  let cell = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    const next = line[i + 1]
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') inQuotes = true
    else if (ch === ',') {
      cells.push(cell)
      cell = ''
    } else cell += ch
  }
  cells.push(cell)
  return cells
}

export function partsToCsv(parts) {
  const esc = (v) => {
    const s = String(v ?? '')
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
    return s
  }
  const lines = ['part,description,customer']
  for (const p of parts) {
    lines.push([esc(p.part), esc(p.description), esc(p.customer)].join(','))
  }
  return lines.join('\n') + '\n'
}

export class PartsStore {
  /**
   * @param {string} file absolute path to parts-master.json
   * @param {{ seedFile?: string }} [opts]
   */
  constructor(file, opts = {}) {
    this.file = file
    this.seedFile = opts.seedFile || DEFAULT_SEED
    this.state = emptyPartsState()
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
          `Parts file at ${this.file} is unreadable (${err.message}). Moved to ${path.basename(backup)}.`,
        )
      }
      this.state = emptyPartsState()
    }

    if (this.state.parts.length === 0) {
      const seeded = await this.#loadSeed()
      if (seeded.length) {
        const now = new Date().toISOString()
        this.state.parts = seeded.map((r) => ({
          id: partId(),
          part: r.part,
          description: r.description,
          customer: r.customer,
          updatedAt: now,
        }))
        this.state.createdAt = now
        await this.#persist()
        console.log(`  parts    seeded ${this.state.parts.length} row(s) from ${path.basename(this.seedFile)}`)
      } else {
        await this.#persist()
      }
    }
    return this.state
  }

  async #loadSeed() {
    try {
      const text = await fs.readFile(this.seedFile, 'utf8')
      return parsePartsTable(text)
    } catch (err) {
      if (err.code === 'ENOENT') return []
      console.warn(`  parts    seed read failed: ${err.message}`)
      return []
    }
  }

  async #persist() {
    this.state.updatedAt = new Date().toISOString()
    this.state.version = PARTS_VERSION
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

  list() {
    return withPartsLock(async () => ({
      parts: this.state.parts.slice(),
      updatedAt: this.state.updatedAt,
      count: this.state.parts.length,
    }))
  }

  /** Full replace (admin import / restore). */
  replaceAll(rows, { by = '' } = {}) {
    return withPartsLock(async () => {
      const list = (Array.isArray(rows) ? rows : [])
        .map((r) => normalizePart(r, partId()))
        .filter(Boolean)
      const now = new Date().toISOString()
      this.state.parts = list.map((p) => ({ ...p, updatedAt: now }))
      await this.#persist()
      return {
        count: this.state.parts.length,
        updatedAt: this.state.updatedAt,
        by: String(by || '').slice(0, 64),
      }
    })
  }

  create(input, { by = '' } = {}) {
    return withPartsLock(async () => {
      const row = normalizePart({ ...input, id: partId() })
      if (!row) throw new HttpError(400, 'part, description, or customer is required')
      if (!row.part) throw new HttpError(400, 'part number is required')
      this.state.parts.push(row)
      await this.#persist()
      return { part: row, by: String(by || '').slice(0, 64) }
    })
  }

  update(id, patch, { by = '' } = {}) {
    const key = String(id || '').trim()
    if (!key) throw new HttpError(400, 'id is required')
    return withPartsLock(async () => {
      const idx = this.state.parts.findIndex((p) => p.id === key)
      if (idx < 0) throw new HttpError(404, `Part "${key}" not found`)
      const prev = this.state.parts[idx]
      const next = normalizePart({
        ...prev,
        ...patch,
        id: prev.id,
        updatedAt: new Date().toISOString(),
      })
      if (!next) throw new HttpError(400, 'invalid part row')
      if (!next.part) throw new HttpError(400, 'part number is required')
      this.state.parts[idx] = next
      await this.#persist()
      return { part: next, by: String(by || '').slice(0, 64) }
    })
  }

  remove(id) {
    const key = String(id || '').trim()
    if (!key) throw new HttpError(400, 'id is required')
    return withPartsLock(async () => {
      const before = this.state.parts.length
      this.state.parts = this.state.parts.filter((p) => p.id !== key)
      const deleted = before !== this.state.parts.length
      if (deleted) await this.#persist()
      return { id: key, deleted }
    })
  }

  /**
   * Merge import: exact part+description+customer triples are skipped;
   * new rows are appended. Optional replace=true clears first.
   */
  importRows(rows, { replace = false, by = '' } = {}) {
    return withPartsLock(async () => {
      const incoming = (Array.isArray(rows) ? rows : [])
        .map((r) => normalizePart(r, partId()))
        .filter(Boolean)
      if (replace) {
        const now = new Date().toISOString()
        this.state.parts = incoming.map((p) => ({ ...p, id: partId(), updatedAt: now }))
        await this.#persist()
        return {
          added: this.state.parts.length,
          skipped: 0,
          count: this.state.parts.length,
          replaced: true,
          by: String(by || '').slice(0, 64),
        }
      }
      const seen = new Set(
        this.state.parts.map((p) => `${p.part}\0${p.description}\0${p.customer}`),
      )
      let added = 0
      let skipped = 0
      const now = new Date().toISOString()
      for (const row of incoming) {
        const key = `${row.part}\0${row.description}\0${row.customer}`
        if (seen.has(key)) {
          skipped++
          continue
        }
        seen.add(key)
        this.state.parts.push({ ...row, id: partId(), updatedAt: now })
        added++
      }
      if (added) await this.#persist()
      return {
        added,
        skipped,
        count: this.state.parts.length,
        replaced: false,
        by: String(by || '').slice(0, 64),
      }
    })
  }

  exportCsv() {
    return withPartsLock(async () => ({
      csv: partsToCsv(this.state.parts),
      count: this.state.parts.length,
      updatedAt: this.state.updatedAt,
    }))
  }

  summary() {
    return {
      file: this.file,
      count: this.state.parts.length,
      updatedAt: this.state.updatedAt,
      writes: this.writes,
    }
  }
}
