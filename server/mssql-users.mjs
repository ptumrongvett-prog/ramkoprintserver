/**
 * Best-effort MSSQL directory sync from the relay.
 *
 *   dbo.Operators  — print-code roster (mirrors operators.json; CodeHash only)
 *   dbo.AppUsers   — sign-in accounts from action=user_created (mirrors Sheets Users)
 *
 * Uses the same mssqlAudit block / SQL_* env as PrintAudit.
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

function parseDate(value, fallback = new Date()) {
  if (!value) return fallback
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? fallback : d
}

export function createMssqlUserSync(config = {}) {
  const cfg = envFallback(config)
  let pool = null
  let ensured = false
  let busy = false
  const pendingOps = []
  const pendingUsers = []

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
      console.error(`mssql users pool error: ${err.message || err}`)
      pool = null
    })
    return pool
  }

  async function ensureTables() {
    if (ensured) return
    const ddlPath = path.join(HERE, 'serialization', 'schema-users.sql')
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

  async function upsertOperatorRow(row, { by = '' } = {}) {
    if (!row?.id || !row.codeHash) return
    const p = await getPool()
    const req = p.request()
    req.input('OperatorId', sql.NVarChar(80), String(row.id).slice(0, 80))
    req.input('Name', sql.NVarChar(64), String(row.name || '').slice(0, 64))
    req.input('CodeHash', sql.Char(64), String(row.codeHash).slice(0, 64))
    req.input('Active', sql.Bit, row.active !== false)
    req.input('CreatedAt', sql.DateTime2(3), parseDate(row.createdAt))
    req.input('UpdatedAt', sql.DateTime2(3), parseDate(row.updatedAt))
    req.input(
      'LastUsedAt',
      sql.DateTime2(3),
      row.lastUsedAt ? parseDate(row.lastUsedAt) : null,
    )
    req.input(
      'CreatedBy',
      sql.NVarChar(64),
      by ? String(by).slice(0, 64) : null,
    )
    req.input('Source', sql.NVarChar(64), 'relay')
    await req.query(`
      MERGE dbo.Operators AS t
      USING (SELECT @OperatorId AS OperatorId) AS s
        ON t.OperatorId = s.OperatorId
      WHEN MATCHED THEN UPDATE SET
        Name = @Name,
        CodeHash = @CodeHash,
        Active = @Active,
        CreatedAt = @CreatedAt,
        UpdatedAt = @UpdatedAt,
        LastUsedAt = @LastUsedAt,
        CreatedBy = COALESCE(@CreatedBy, t.CreatedBy),
        Source = @Source,
        SyncedAt = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN INSERT (
        OperatorId, Name, CodeHash, Active, CreatedAt, UpdatedAt,
        LastUsedAt, CreatedBy, Source
      ) VALUES (
        @OperatorId, @Name, @CodeHash, @Active, @CreatedAt, @UpdatedAt,
        @LastUsedAt, @CreatedBy, @Source
      );
    `)
  }

  async function upsertAppUserRow(row) {
    if (!row?.username) return
    const p = await getPool()
    const req = p.request()
    req.input('Username', sql.NVarChar(128), String(row.username).slice(0, 128))
    req.input('Role', sql.NVarChar(64), String(row.role || 'operator').slice(0, 64))
    req.input('Active', sql.Bit, row.active !== false)
    req.input('CreatedAt', sql.DateTime2(3), parseDate(row.createdAt))
    req.input(
      'CreatedBy',
      sql.NVarChar(128),
      row.createdBy != null ? String(row.createdBy).slice(0, 128) : null,
    )
    req.input(
      'Source',
      sql.NVarChar(64),
      row.source != null ? String(row.source).slice(0, 64) : 'relay',
    )
    req.input(
      'EventId',
      sql.NVarChar(64),
      row.eventId != null ? String(row.eventId).slice(0, 64) : null,
    )
    await req.query(`
      MERGE dbo.AppUsers AS t
      USING (SELECT @Username AS Username) AS s
        ON t.Username = s.Username
      WHEN MATCHED THEN UPDATE SET
        Role = @Role,
        Active = @Active,
        CreatedBy = COALESCE(@CreatedBy, t.CreatedBy),
        Source = @Source,
        EventId = COALESCE(@EventId, t.EventId),
        SyncedAt = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN INSERT (
        Username, Role, Active, CreatedAt, CreatedBy, Source, EventId
      ) VALUES (
        @Username, @Role, @Active, @CreatedAt, @CreatedBy, @Source, @EventId
      );
    `)
  }

  async function flush() {
    if (!enabled || busy) return
    if (!pendingOps.length && !pendingUsers.length) return
    busy = true
    try {
      await ensureTables()
      while (pendingOps.length) {
        const job = pendingOps.shift()
        try {
          await upsertOperatorRow(job.row, { by: job.by })
        } catch (err) {
          console.error(
            `mssql Operators upsert failed (${job?.row?.id || '?'}): ${err.message || err}`,
          )
        }
      }
      while (pendingUsers.length) {
        const row = pendingUsers.shift()
        try {
          await upsertAppUserRow(row)
        } catch (err) {
          console.error(
            `mssql AppUsers upsert failed (${row?.username || '?'}): ${err.message || err}`,
          )
        }
      }
    } catch (err) {
      console.error(`mssql users sync failed: ${err.message || err}`)
    } finally {
      busy = false
      if (pendingOps.length || pendingUsers.length) void flush()
    }
  }

  function upsertOperator(row, { by = '' } = {}) {
    if (!enabled || !row) return
    pendingOps.push({ row, by })
    void flush()
  }

  function syncOperators(rows, { by = 'seed' } = {}) {
    if (!enabled || !Array.isArray(rows)) return
    for (const row of rows) pendingOps.push({ row, by })
    void flush()
  }

  function enqueueAppUsersFromAudit(entries) {
    if (!enabled) return
    const list = Array.isArray(entries) ? entries : entries ? [entries] : []
    for (const e of list) {
      if (!e || e.action !== 'user_created') continue
      const username = String(e.meta?.createdUsername || '').trim()
      if (!username) continue
      pendingUsers.push({
        username,
        role: String(e.meta?.createdRole || 'operator'),
        active: true,
        createdAt: e.at || new Date().toISOString(),
        createdBy: String(e.meta?.createdBy || e.user || 'system'),
        source: 'relay',
        eventId: e.id || null,
      })
    }
    if (pendingUsers.length) void flush()
  }

  return {
    get enabled() {
      return enabled
    },
    upsertOperator,
    syncOperators,
    enqueueAppUsersFromAudit,
    summary() {
      return {
        enabled,
        server: cfg.server,
        database: cfg.database,
        pendingOperators: pendingOps.length,
        pendingAppUsers: pendingUsers.length,
      }
    },
  }
}
