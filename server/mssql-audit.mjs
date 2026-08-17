/**
 * Best-effort MSSQL PrintAudit sync from the relay.
 *
 * On every POST /audit (print, login, user_created, …) appends a row to
 * dbo.PrintAudit — same accountability fields as Google Sheet PrintTrace.
 * EventId is unique so retries / double-posts are ignored.
 *
 * Enable in relay.config.json:
 *   "mssqlAudit": {
 *     "enabled": true,
 *     "server": "10.4.10.35",
 *     "port": 1433,
 *     "database": "RamkoPrintDB",
 *     "user": "ramko_print_app",
 *     "password": "…"
 *   }
 *
 * Or set env: SQL_SERVER, SQL_PORT, SQL_DATABASE / RAMKO_DB_NAME,
 * SQL_USER / RAMKO_DB_USER, SQL_PASSWORD / RAMKO_DB_PASSWORD.
 */

import sql from 'mssql'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))

function envFallback(config = {}) {
  return {
    enabled: Boolean(config.enabled),
    server:
      config.server ||
      process.env.SQL_SERVER ||
      process.env.DB_SERVER ||
      '',
    port: Number(
      config.port || process.env.SQL_PORT || process.env.DB_PORT || 1433,
    ),
    database:
      config.database ||
      process.env.SQL_DATABASE ||
      process.env.RAMKO_DB_NAME ||
      'RamkoPrintDB',
    user:
      config.user ||
      process.env.RAMKO_DB_USER ||
      process.env.SQL_USER ||
      process.env.DB_USER ||
      '',
    password:
      config.password ||
      process.env.RAMKO_DB_PASSWORD ||
      process.env.SQL_PASSWORD ||
      process.env.DB_PASSWORD ||
      '',
    encrypt: config.encrypt === true,
    trustServerCertificate: config.trustServerCertificate !== false,
  }
}

function asList(entries) {
  if (!entries) return []
  return (Array.isArray(entries) ? entries : [entries]).filter(
    (e) => e && typeof e === 'object',
  )
}

function normalizeEntry(raw) {
  const m = raw.meta && typeof raw.meta === 'object' ? raw.meta : {}
  const user =
    (typeof m.operator === 'string' && m.operator.trim()) ||
    String(raw.user || 'unknown')
  const serials = Array.isArray(m.serials)
    ? m.serials.map(String).filter(Boolean).join(' ')
    : m.serials != null
      ? String(m.serials)
      : null
  let printedAt = raw.at ? new Date(raw.at) : new Date()
  if (Number.isNaN(printedAt.getTime())) printedAt = new Date()
  return {
    eventId: String(raw.id || '').trim(),
    printedAt,
    user,
    role: raw.role != null ? String(raw.role) : null,
    station: raw.station != null ? String(raw.station) : null,
    action: String(raw.action || 'settings'),
    labelName: m.labelName != null ? String(m.labelName) : null,
    sku: m.sku != null ? String(m.sku) : null,
    part: m.part != null ? String(m.part) : null,
    serials,
    copies: typeof m.copies === 'number' ? m.copies : null,
    printer: m.printer != null ? String(m.printer) : null,
    method: m.method != null ? String(m.method) : null,
    host: m.host != null ? String(m.host) : null,
    port: typeof m.port === 'number' ? m.port : null,
    success: typeof m.success === 'boolean' ? m.success : null,
    detail: raw.detail != null ? String(raw.detail) : null,
    jobId: m.jobId != null ? String(m.jobId) : null,
    batchId: m.batchId != null ? String(m.batchId) : null,
    source: 'relay',
  }
}

export function createMssqlAuditSync(config = {}) {
  const cfg = envFallback(config)
  let pool = null
  let ensured = false
  let busy = false
  const pending = []

  const enabled =
    cfg.enabled && Boolean(cfg.server && cfg.user && cfg.password)

  async function getPool() {
    if (pool) return pool
    const next = new sql.ConnectionPool({
      server: cfg.server,
      port: cfg.port,
      database: cfg.database,
      user: cfg.user,
      password: cfg.password,
      options: {
        encrypt: cfg.encrypt,
        trustServerCertificate: cfg.trustServerCertificate,
        enableArithAbort: true,
        useUTC: true,
      },
      connectionTimeout: 15000,
      requestTimeout: 30000,
      pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
    })
    pool = await next.connect()
    pool.on('error', (err) => {
      console.error(`mssql pool error: ${err.message || err}`)
      pool = null
    })
    return pool
  }

  async function ensureTable() {
    if (ensured) return
    const ddlPath = path.join(
      HERE,
      'serialization',
      'schema-print-audit.sql',
    )
    const script = await fs.readFile(ddlPath, 'utf8')
    const batches = script
      .split(/^\s*GO\s*$/gim)
      .map((s) => s.trim())
      .filter(Boolean)
    const p = await getPool()
    for (const batch of batches) {
      await p.request().query(batch)
    }
    ensured = true
  }

  async function insertOne(row) {
    if (!row.eventId) return false
    const p = await getPool()
    const req = p.request()
    req.input('EventId', sql.NVarChar(64), row.eventId)
    req.input('PrintedAt', sql.DateTime2(3), row.printedAt)
    req.input('User', sql.NVarChar(128), row.user.slice(0, 128))
    req.input('Role', sql.NVarChar(64), row.role)
    req.input('Station', sql.NVarChar(128), row.station)
    req.input('Action', sql.NVarChar(64), row.action.slice(0, 64))
    req.input('LabelName', sql.NVarChar(256), row.labelName)
    req.input('Sku', sql.NVarChar(128), row.sku)
    req.input('Part', sql.NVarChar(128), row.part)
    req.input('Serials', sql.NVarChar(sql.MAX), row.serials)
    req.input('Copies', sql.Int, row.copies)
    req.input('Printer', sql.NVarChar(256), row.printer)
    req.input('Method', sql.NVarChar(64), row.method)
    req.input('Host', sql.NVarChar(128), row.host)
    req.input('Port', sql.Int, row.port)
    req.input('Success', sql.Bit, row.success)
    req.input('Detail', sql.NVarChar(sql.MAX), row.detail)
    req.input('JobId', sql.NVarChar(128), row.jobId)
    req.input('BatchId', sql.NVarChar(128), row.batchId)
    req.input('Source', sql.NVarChar(64), row.source)
    const result = await req.query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.PrintAudit WHERE EventId = @EventId)
      INSERT INTO dbo.PrintAudit (
        EventId, PrintedAt, [User], Role, Station, Action,
        LabelName, Sku, Part, Serials, Copies, Printer, Method,
        Host, Port, Success, Detail, JobId, BatchId, Source
      ) VALUES (
        @EventId, @PrintedAt, @User, @Role, @Station, @Action,
        @LabelName, @Sku, @Part, @Serials, @Copies, @Printer, @Method,
        @Host, @Port, @Success, @Detail, @JobId, @BatchId, @Source
      );
    `)
    return (result.rowsAffected?.[0] ?? 0) > 0
  }

  async function flush() {
    if (!enabled || busy || !pending.length) return
    busy = true
    try {
      await ensureTable()
      while (pending.length) {
        const batch = pending.splice(0, 50)
        for (const entry of batch) {
          try {
            await insertOne(normalizeEntry(entry))
          } catch (err) {
            console.error(
              `mssql PrintAudit insert failed (${entry?.id || '?'}): ${err.message || err}`,
            )
            // Don't re-queue forever on poison rows — drop after log.
          }
        }
      }
    } catch (err) {
      console.error(`mssql PrintAudit sync failed: ${err.message || err}`)
    } finally {
      busy = false
      if (pending.length) void flush()
    }
  }

  function enqueue(entries) {
    if (!enabled) return
    const list = asList(entries)
    if (!list.length) return
    pending.push(...list)
    void flush()
  }

  return {
    get enabled() {
      return enabled
    },
    enqueue,
    summary() {
      return {
        enabled,
        server: cfg.server,
        database: cfg.database,
        pending: pending.length,
      }
    },
  }
}
