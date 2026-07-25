/**
 * Indefinite research audit — append-only JSONL under server/data/audit/.
 *
 * Retention: never truncates, never deletes on read. Soft size alerts only.
 * Encryption: when AUDIT_KEY (or relay token) is set, each event payload is
 * AES-256-GCM. Envelope keeps id + at in clear for dedupe/rotation; user,
 * role, action, detail, station, meta are ciphertext.
 *
 * Yearly rotation: research.jsonl → audit-YYYY.jsonl (keeps all files).
 * Separate from ramko-state.json so growth cannot break serials/parts.
 */

import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

/** Default soft warn threshold (~500 MB). Never auto-deletes. */
export const DEFAULT_LIMIT_BYTES = 500 * 1024 * 1024

export class ResearchLog {
  /**
   * @param {string} dir absolute path to server/data/audit
   * @param {{
   *   secret?: string
   *   limitBytes?: number
   * }} [opts]
   */
  constructor(dir, opts = {}) {
    this.dir = dir
    this.activeFile = path.join(dir, 'research.jsonl')
    this.limitBytes = Math.max(
      1024 * 1024,
      Math.floor(Number(opts.limitBytes) || DEFAULT_LIMIT_BYTES),
    )
    this.secret = String(opts.secret || '').trim()
    /** @type {Buffer | null} */
    this.key = this.secret ? crypto.createHash('sha256').update(this.secret).digest() : null
    /** @type {Promise<unknown>} */
    this.queue = Promise.resolve()
    /** @type {Set<string> | null} */
    this.knownIds = null
  }

  get encrypted() {
    return Boolean(this.key)
  }

  async open() {
    await fs.mkdir(this.dir, { recursive: true })
    await this.#maybeRotate()
  }

  /**
   * Append entries (deduped by id). Serialized so concurrent appends never
   * interleave mid-line.
   * @param {unknown} entries
   */
  append(entries) {
    const list = (Array.isArray(entries) ? entries : [entries]).filter(
      (e) => e && typeof e === 'object',
    )
    if (!list.length) {
      return Promise.resolve({ added: 0, totalKnown: this.knownIds?.size ?? 0 })
    }

    return this.#enqueue(async () => {
      await this.#maybeRotate()
      if (!this.knownIds) this.knownIds = await this.#loadAllIds()

      const lines = []
      let added = 0
      for (const raw of list) {
        const entry = normalizeEntry(raw)
        if (this.knownIds.has(entry.id)) continue
        this.knownIds.add(entry.id)
        lines.push(JSON.stringify(this.#seal(entry)))
        added++
      }
      if (lines.length) {
        await fs.appendFile(this.activeFile, `${lines.join('\n')}\n`, 'utf8')
      }
      return { added, totalKnown: this.knownIds.size }
    })
  }

  /**
   * @param {{
   *   action?: string
   *   user?: string
   *   since?: string
   *   until?: string
   *   q?: string
   *   offset?: number
   *   limit?: number
   * }} [opts]
   */
  async query(opts = {}) {
    const all = await this.readAllNewestFirst()
    const filtered = filterEntries(all, opts)
    const offset = Math.max(0, Math.floor(Number(opts.offset) || 0))
    const limit = Math.min(Math.max(Math.floor(Number(opts.limit) || 100), 1), 2000)
    const status = await this.status()
    return {
      entries: filtered.slice(offset, offset + limit),
      total: filtered.length,
      offset,
      limit,
      ...status,
    }
  }

  /**
   * @param {{
   *   format?: 'jsonl' | 'json' | 'csv'
   *   action?: string
   *   user?: string
   *   since?: string
   *   until?: string
   *   q?: string
   * }} [opts]
   */
  async exportAll(opts = {}) {
    const all = await this.readAllNewestFirst()
    const filtered = filterEntries(all, opts)
    const format = String(opts.format || 'jsonl').toLowerCase()
    const status = await this.status()
    if (format === 'csv') {
      return {
        contentType: 'text/csv; charset=utf-8',
        body: toCsv(filtered),
        filename: 'ramko-research-audit.csv',
        count: filtered.length,
        ...status,
      }
    }
    if (format === 'json') {
      return {
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(
          { ok: true, count: filtered.length, entries: filtered, ...status },
          null,
          2,
        ),
        filename: 'ramko-research-audit.json',
        count: filtered.length,
        ...status,
      }
    }
    return {
      contentType: 'application/x-ndjson; charset=utf-8',
      body: filtered.map((e) => JSON.stringify(e)).join('\n') + (filtered.length ? '\n' : ''),
      filename: 'ramko-research-audit.jsonl',
      count: filtered.length,
      ...status,
    }
  }

  /** Soft-limit status for /health and /audit/status — never auto-deletes. */
  async status() {
    const files = await this.#listJsonlFiles()
    let bytes = 0
    for (const file of files) {
      try {
        const st = await fs.stat(file)
        bytes += st.size
      } catch {
        /* ignore */
      }
    }
    if (!this.knownIds) this.knownIds = await this.#loadAllIds()
    const warn = bytes >= this.limitBytes
    const pct = this.limitBytes > 0 ? Math.round((bytes / this.limitBytes) * 100) : 0
    return {
      dir: this.dir,
      files: files.map((f) => path.basename(f)),
      bytes,
      limitBytes: this.limitBytes,
      entryCount: this.knownIds.size,
      encrypted: this.encrypted,
      warn,
      warnLarge: warn,
      warnBytes: this.limitBytes,
      message: warn
        ? `Research audit is ${formatBytes(bytes)} (${pct}% of ${formatBytes(this.limitBytes)} soft limit). Export/archive manually — nothing is auto-deleted.`
        : `Research audit ${formatBytes(bytes)} / ${formatBytes(this.limitBytes)} soft limit${this.encrypted ? ' · encrypted at rest' : ' · set auditKey for encryption at rest'}.`,
    }
  }

  /** @deprecated use status() */
  async stats() {
    return this.status()
  }

  /** @returns {Promise<object[]>} newest first (decrypted) */
  async readAllNewestFirst() {
    const files = await this.#listJsonlFiles()
    /** @type {object[]} */
    const entries = []
    const seen = new Set()
    for (const file of files) {
      let text = ''
      try {
        text = await fs.readFile(file, 'utf8')
      } catch {
        continue
      }
      for (const line of text.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const entry = this.#openLine(JSON.parse(trimmed))
          if (!entry || seen.has(entry.id)) continue
          seen.add(entry.id)
          entries.push(entry)
        } catch {
          /* skip corrupt / undecryptable line */
        }
      }
    }
    entries.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    return entries
  }

  #enqueue(fn) {
    const run = this.queue.then(fn, fn)
    this.queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  /** Seal plaintext entry → disk line (encrypted envelope or plaintext v0). */
  #seal(entry) {
    if (!this.key) {
      return { v: 0, ...entry }
    }
    const payload = {
      user: entry.user,
      role: entry.role,
      action: entry.action,
      detail: entry.detail,
      station: entry.station,
      meta: entry.meta,
    }
    const iv = crypto.randomBytes(12)
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv)
    const pt = Buffer.from(JSON.stringify(payload), 'utf8')
    const data = Buffer.concat([cipher.update(pt), cipher.final()])
    const tag = cipher.getAuthTag()
    return {
      v: 1,
      id: entry.id,
      at: entry.at,
      alg: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: data.toString('base64'),
    }
  }

  /** Open a disk line → plaintext entry (or null if encrypted and no key). */
  #openLine(raw) {
    if (!raw || typeof raw !== 'object') return null
    if (raw.v === 1 && raw.alg === 'aes-256-gcm') {
      if (!this.key) {
        return {
          id: String(raw.id || ''),
          at: String(raw.at || ''),
          user: '?',
          role: '',
          action: 'encrypted',
          detail: '(encrypted — set auditKey / AUDIT_KEY to decrypt)',
        }
      }
      const iv = Buffer.from(String(raw.iv || ''), 'base64')
      const tag = Buffer.from(String(raw.tag || ''), 'base64')
      const data = Buffer.from(String(raw.data || ''), 'base64')
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, iv)
      decipher.setAuthTag(tag)
      const pt = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
      const payload = JSON.parse(pt)
      return normalizeEntry({
        id: raw.id,
        at: raw.at,
        ...payload,
      })
    }
    return normalizeEntry(raw)
  }

  async #maybeRotate() {
    let text
    try {
      text = await fs.readFile(this.activeFile, 'utf8')
    } catch (err) {
      if (err && err.code === 'ENOENT') return
      throw err
    }
    const firstLine = text.split('\n').find((l) => l.trim())
    if (!firstLine) return
    let year
    try {
      year = new Date(JSON.parse(firstLine).at).getUTCFullYear()
    } catch {
      return
    }
    const nowYear = new Date().getUTCFullYear()
    if (!Number.isFinite(year) || year >= nowYear) return

    const dest = path.join(this.dir, `audit-${year}.jsonl`)
    try {
      await fs.access(dest)
      await fs.appendFile(dest, text.endsWith('\n') ? text : `${text}\n`, 'utf8')
      await fs.writeFile(this.activeFile, '', 'utf8')
    } catch {
      await fs.rename(this.activeFile, dest)
    }
  }

  async #listJsonlFiles() {
    let names = []
    try {
      names = await fs.readdir(this.dir)
    } catch (err) {
      if (err && err.code === 'ENOENT') return []
      throw err
    }
    return names
      .filter((n) => n.endsWith('.jsonl'))
      .sort()
      .map((n) => path.join(this.dir, n))
  }

  async #loadAllIds() {
    const ids = new Set()
    const files = await this.#listJsonlFiles()
    for (const file of files) {
      let text = ''
      try {
        text = await fs.readFile(file, 'utf8')
      } catch {
        continue
      }
      for (const line of text.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const id = String(JSON.parse(trimmed).id || '')
          if (id) ids.add(id)
        } catch {
          /* skip */
        }
      }
    }
    return ids
  }
}

function normalizeEntry(raw) {
  const id =
    String(raw.id || '').trim() ||
    `au_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`
  const meta =
    raw.meta && typeof raw.meta === 'object' && !Array.isArray(raw.meta)
      ? sanitizeMeta(raw.meta)
      : undefined
  return {
    id,
    at: String(raw.at || new Date().toISOString()),
    user: String(raw.user || 'unknown'),
    role: String(raw.role || ''),
    action: String(raw.action || 'settings'),
    detail: String(raw.detail || ''),
    station: raw.station != null ? String(raw.station).slice(0, 128) : undefined,
    meta,
  }
}

function sanitizeMeta(meta) {
  /** @type {Record<string, unknown>} */
  const out = {}
  const copyStr = (key, max = 256) => {
    if (meta[key] == null || meta[key] === '') return
    out[key] = String(meta[key]).slice(0, max)
  }
  const copyNum = (key) => {
    const n = Number(meta[key])
    if (Number.isFinite(n)) out[key] = n
  }
  copyStr('labelName', 200)
  copyStr('method', 64)
  copyStr('printer', 200)
  copyStr('host', 128)
  copyStr('sku', 128)
  copyStr('part', 128)
  copyStr('rowsSummary', 500)
  copyStr('hostname', 128)
  copyNum('copies')
  copyNum('port')
  if (typeof meta.success === 'boolean') out.success = meta.success
  if (Array.isArray(meta.serials)) {
    out.serials = meta.serials.slice(0, 200).map((s) => String(s).slice(0, 64))
  }
  return out
}

function filterEntries(entries, opts) {
  const action = String(opts.action || '')
    .trim()
    .toLowerCase()
  const user = String(opts.user || '')
    .trim()
    .toLowerCase()
  const q = String(opts.q || '')
    .trim()
    .toLowerCase()
  const since = String(opts.since || '').trim()
  const until = String(opts.until || '').trim()

  return entries.filter((e) => {
    if (action) {
      if (action === 'login') {
        if (e.action !== 'login' && e.action !== 'login_failed' && e.action !== 'logout') {
          return false
        }
      } else if (action === 'print') {
        if (e.action !== 'print' && e.action !== 'reprint') return false
      } else if (e.action !== action) {
        return false
      }
    }
    if (user && !String(e.user || '')
      .toLowerCase()
      .includes(user)) {
      return false
    }
    if (since && e.at < since) return false
    if (until && e.at > until) return false
    if (q) {
      const hay =
        `${e.user} ${e.role} ${e.action} ${e.detail} ${e.station || ''} ${JSON.stringify(e.meta || {})}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

function toCsv(entries) {
  const header =
    'at,user,role,action,detail,station,labelName,method,copies,serials,printer,host,port,sku,part,success'
  const rows = entries.map((e) => {
    const m = e.meta || {}
    return [
      e.at,
      e.user,
      e.role,
      e.action,
      csvEscape(e.detail),
      e.station || '',
      m.labelName || '',
      m.method || '',
      m.copies ?? '',
      Array.isArray(m.serials) ? m.serials.join(' ') : '',
      m.printer || '',
      m.host || '',
      m.port ?? '',
      m.sku || '',
      m.part || '',
      typeof m.success === 'boolean' ? String(m.success) : '',
    ].join(',')
  })
  return [header, ...rows].join('\n')
}

function csvEscape(value) {
  const s = String(value ?? '')
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 1024) return `${n || 0} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}
