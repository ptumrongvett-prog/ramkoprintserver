#!/usr/bin/env node
/**
 * Ramko Track relay — LAN print + central shared state. Zero dependencies.
 *
 *   npm run relay
 *
 * Gives every browser on the network the two things it cannot do alone:
 *   • raw TCP printing to port 9100 (no desktop app, no Browser Print agent)
 *   • one shared serial counter / template / audit store that stays consistent
 *     when several operators print at the same time
 *
 * Flags: --port --host --config --state --token --force
 */

import http from 'node:http'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { CentralStore, HttpError } from './store.mjs'
import { PartsStore, parsePartsTable } from './parts-store.mjs'
import { OperatorsStore } from './operators-store.mjs'
import * as employeesRoster from './employees-roster.mjs'
import { ResearchLog } from './research-log.mjs'
import { createSheetsSync } from './sheets-sync.mjs'
import { createMssqlAuditSync } from './mssql-audit.mjs'
import { createMssqlUserSync } from './mssql-users.mjs'
import { sendRawTcp } from './tcp.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const VERSION = '1.0.0'
const MAX_BODY = 8 * 1024 * 1024

const argv = parseArgs(process.argv.slice(2))
const config = await loadConfig(argv)
const researchSecret = config.auditKey || config.token || ''
const researchLog = new ResearchLog(config.auditDir, {
  secret: researchSecret,
  limitBytes: config.auditLimitBytes,
})
await researchLog.open().catch((err) => {
  console.error(`\n  ✗ research log: ${err.message}\n`)
  process.exit(1)
})
const store = new CentralStore(config.stateFile, { researchLog })
const partsStore = new PartsStore(config.partsFile)
const operatorsStore = new OperatorsStore(config.operatorsFile)
const sheetsSync = createSheetsSync(config.sheetsSync || {})
const mssqlAudit = createMssqlAuditSync(config.mssqlAudit || {})
const mssqlUsers = createMssqlUserSync(config.mssqlAudit || {})

await store.open({ force: argv.force }).catch((err) => {
  console.error(`\n  ✗ ${err.message}\n`)
  process.exit(1)
})
await partsStore.open().catch((err) => {
  console.error(`\n  ✗ parts: ${err.message}\n`)
  process.exit(1)
})
await operatorsStore.open().catch((err) => {
  console.error(`\n  ✗ operators: ${err.message}\n`)
  process.exit(1)
})
if (mssqlUsers.enabled) {
  const rows = await operatorsStore.listPrivate()
  mssqlUsers.syncOperators(rows, { by: 'relay-start' })
}

if (!config.token) {
  console.warn(
    '  ! auth off — research read/export is open on the LAN. Set token (+ auditKey) before any internet tunnel.',
  )
}
if (!researchSecret) {
  console.warn(
    '  ! research audit is plaintext on disk — set auditKey (or token) in relay.config.json for AES-GCM at rest.',
  )
}

const startedAt = Date.now()

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    send(res, err instanceof HttpError ? err.status : 500, {
      ok: false,
      error: err.message || 'Relay error',
    })
  })
})

server.listen(config.port, config.host, () => {
  const s = store.summary()
  const p = partsStore.summary()
  const o = operatorsStore.summary()
  console.log(`\nRamko Track relay ${VERSION}`)
  for (const url of listenUrls(config)) console.log(`  ${url}`)
  console.log(`  state    ${s.file}`)
  console.log(
    `  loaded   ${s.counters} counter(s), ${s.templates} template(s), ${s.audit} recent audit entr(ies)`,
  )
  void researchLog.status().then((rs) => {
    console.log(
      `  research ${rs.dir} (${rs.entryCount} entr(ies), ${rs.files.length} file(s), ${formatBytes(rs.bytes)} / ${formatBytes(rs.limitBytes)}${rs.encrypted ? ', AES-GCM' : ', plaintext'})`,
    )
    if (rs.warn) console.warn(`  ! ${rs.message}`)
  })
  console.log(`  parts    ${p.file} (${p.count} row(s))`)
  console.log(
    `  operators ${o.file} (${o.active} active / ${o.count} total)`,
  )
  console.log(`  printers ${config.printers.length} configured (${config.configFile})`)
  if (sheetsSync.enabled) {
    console.log(
      `  sheets   sync on → ${sheetsSync.spreadsheetId} (gcloud token; PrintTrace/Users)`,
    )
  } else {
    console.log('  sheets   sync off — set sheetsSync.enabled in relay.config.json')
  }
  if (mssqlAudit.enabled || mssqlUsers.enabled) {
    const m = (mssqlAudit.enabled ? mssqlAudit : mssqlUsers).summary()
    const parts = []
    if (mssqlAudit.enabled) parts.push('PrintAudit')
    if (mssqlUsers.enabled) parts.push('Operators', 'AppUsers')
    console.log(
      `  mssql    ${parts.join('+')} on → ${m.server}/${m.database}`,
    )
  } else {
    console.log(
      '  mssql    off — set mssqlAudit.enabled (+ SQL creds) in relay.config.json',
    )
  }
  if (!config.token) {
    console.log('  auth     off — LAN only; set token before any internet tunnel')
  } else {
    console.log('  auth     on — Bearer / X-Ramko-Token required (except /health)')
  }
  console.log('\nPoint the app at the URL above: Data & Print → Central server.\n')
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close()
    store.close().finally(() => process.exit(0))
  })
}

async function handle(req, res) {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  const route = `${req.method} ${url.pathname.replace(/\/+$/, '') || '/'}`

  res.setHeader('Access-Control-Allow-Origin', config.allowOrigin)
  res.setHeader('Vary', 'Origin')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Ramko-Token')
  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  )
  res.setHeader('Access-Control-Max-Age', '86400')

  if (req.method === 'OPTIONS') {
    res.writeHead(204).end()
    return
  }

  // /health stays open so the app can show "unreachable" vs "wrong token".
  if (route !== 'GET /health') requireAuth(req)

  switch (route) {
    case 'GET /':
    case 'GET /health': {
      // Size/alert metadata only — never entry payloads on the open health route.
      const research = await researchLog.status()
      return send(res, 200, {
        ok: true,
        service: 'ramko-relay',
        version: VERSION,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        authRequired: Boolean(config.token),
        printers: config.printers.length,
        state: store.summary(),
        parts: partsStore.summary(),
        operators: operatorsStore.summary(),
        research: {
          bytes: research.bytes,
          limitBytes: research.limitBytes,
          entryCount: research.entryCount,
          files: research.files?.length ?? 0,
          encrypted: research.encrypted,
          warn: research.warn,
          warnLarge: research.warnLarge,
          message: research.message,
        },
        time: new Date().toISOString(),
      })
    }

    case 'GET /printers':
      return send(res, 200, {
        ok: true,
        printers: config.printers.map(
          ({ id, name, host, port, language, dpi, default: isDefault }) => ({
            id,
            name,
            host,
            port,
            language,
            dpi: normalizePrinterDpi(dpi),
            default: Boolean(isDefault),
          }),
        ),
      })

    /** Kick plant-always-on watchdog (safe to call when healthy — checks only). */
    case 'GET /watchdog/kick':
    case 'POST /watchdog/kick': {
      const result = kickPlantWatchdog(config.watchdogScript)
      return send(res, result.ok ? 200 : 500, {
        ok: result.ok,
        kicked: result.ok,
        script: result.script,
        error: result.error || undefined,
        time: new Date().toISOString(),
      })
    }

    case 'POST /print': {
      const body = await readJson(req)
      const payload = typeof body.payload === 'string' ? body.payload : body.zpl
      if (typeof payload !== 'string' || !payload.trim()) {
        throw new HttpError(400, 'payload (ZPL/TSPL text) is required')
      }
      const target = resolveTarget(body)
      const result = await sendRawTcp({
        host: target.host,
        port: target.port,
        payload,
        timeoutMs: clampTimeout(body.timeoutMs ?? config.printTimeoutMs),
      })
      console.log(
        `print → ${result.target} ${result.bytes}B ${result.ms}ms${target.name ? ` (${target.name})` : ''}`,
      )
      return send(res, 200, { ok: true, ...result, printer: target.name ?? null })
    }

    case 'GET /state':
      return send(res, 200, { ok: true, state: store.state })

    case 'GET /serial':
      return send(res, 200, { ok: true, counters: store.state.counters })

    case 'POST /serial/allocate': {
      const body = await readJson(req)
      const result = await store.allocateSerials({
        counterId: body.counterId,
        count: body.count,
        step: body.step,
        start: body.start,
        by: body.by,
      })
      return send(res, 200, { ok: true, server: serverId(), ...result })
    }

    case 'POST /serial/set': {
      const body = await readJson(req)
      const result = await store.setSerial({
        counterId: body.counterId,
        next: body.next,
        by: body.by,
      })
      return send(res, 200, { ok: true, ...result })
    }

    case 'GET /templates': {
      const templates = await store.listTemplates()
      return send(res, 200, {
        ok: true,
        templates: templates.map(publicTemplate),
      })
    }

    case 'POST /templates': {
      const body = await readJson(req)
      const saved = await store.saveTemplate({
        id: body.id,
        name: body.name,
        doc: body.doc,
        folderId: body.folderId,
        folderName: body.folderName,
        masterSource: body.masterSource,
        by: body.by,
      })
      return send(res, 200, {
        ok: true,
        template: {
          id: saved.id,
          revision: saved.revision,
          controlled: Boolean(saved.masterSource?.enabled),
        },
      })
    }

    case 'DELETE /templates': {
      const result = await store.deleteTemplate(url.searchParams.get('id') ?? '')
      return send(res, 200, { ok: true, ...result })
    }

    case 'GET /audit': {
      requireResearchReadAuth(req)
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 200, 1), 5000)
      return send(res, 200, { ok: true, entries: store.state.audit.slice(0, limit) })
    }

    case 'POST /audit': {
      const body = await readJson(req)
      const entries = body.entries ?? body
      const result = await store.appendAudit(entries)
      sheetsSync.enqueue(entries)
      mssqlAudit.enqueue(entries)
      mssqlUsers.enqueueAppUsersFromAudit(entries)
      const research = await researchLog.status()
      return send(res, 200, {
        ok: true,
        ...result,
        research: {
          entryCount: research.entryCount,
          bytes: research.bytes,
          limitBytes: research.limitBytes,
          warn: research.warn,
          warnLarge: research.warnLarge,
          message: research.message,
          encrypted: research.encrypted,
        },
      })
    }

    case 'GET /audit/status': {
      requireResearchReadAuth(req)
      const research = await researchLog.status()
      return send(res, 200, { ok: true, ...research })
    }

    case 'GET /audit/research': {
      requireResearchReadAuth(req)
      const result = await researchLog.query({
        action: url.searchParams.get('action') ?? '',
        user: url.searchParams.get('user') ?? '',
        since: url.searchParams.get('since') ?? '',
        until: url.searchParams.get('until') ?? '',
        q: url.searchParams.get('q') ?? '',
        offset: url.searchParams.get('offset') ?? 0,
        limit: url.searchParams.get('limit') ?? 100,
      })
      return send(res, 200, { ok: true, ...result })
    }

    case 'GET /audit/research/export': {
      requireResearchReadAuth(req)
      const exported = await researchLog.exportAll({
        format: url.searchParams.get('format') ?? 'jsonl',
        action: url.searchParams.get('action') ?? '',
        user: url.searchParams.get('user') ?? '',
        since: url.searchParams.get('since') ?? '',
        until: url.searchParams.get('until') ?? '',
        q: url.searchParams.get('q') ?? '',
      })
      const body = exported.body
      res.writeHead(200, {
        'Content-Type': exported.contentType,
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="${exported.filename}"`,
        'X-Ramko-Research-Count': String(exported.count),
        'X-Ramko-Research-Bytes': String(exported.bytes),
        'X-Ramko-Research-Warn-Large': exported.warn ? '1' : '0',
      })
      res.end(body)
      return
    }

    case 'GET /operators': {
      const result = await operatorsStore.list()
      return send(res, 200, { ok: true, ...result })
    }

    case 'POST /operators': {
      const body = await readJson(req)
      const row =
        body.operator && typeof body.operator === 'object' ? body.operator : body
      const result = await operatorsStore.create(row, { by: body.by })
      const priv = await operatorsStore.getPrivate(result.operator.id)
      mssqlUsers.upsertOperator(priv, { by: result.by })
      return send(res, 200, { ok: true, ...result })
    }

    case 'POST /operators/verify': {
      const body = await readJson(req)
      const result = await operatorsStore.verify(body.code)
      const priv = await operatorsStore.getPrivate(result.id)
      mssqlUsers.upsertOperator(priv)
      return send(res, 200, { ok: true, ...result })
    }

    case 'GET /employees': {
      const force = url.searchParams.get('force') === '1'
      const result = await employeesRoster.listEmployees({ force })
      return send(res, 200, { ok: true, ...result })
    }

    case 'POST /employees/lookup': {
      const body = await readJson(req)
      const emp = await employeesRoster.lookupEmployee(body.id ?? body.code ?? '')
      return send(res, 200, {
        ok: true,
        id: emp.employeeNumber,
        name: emp.displayName,
        employee: emp,
      })
    }

    case 'GET /parts': {
      const result = await partsStore.list()
      return send(res, 200, { ok: true, ...result })
    }

    case 'PUT /parts': {
      const body = await readJson(req)
      const rows = Array.isArray(body.parts) ? body.parts : body.rows
      if (!Array.isArray(rows)) {
        throw new HttpError(400, 'parts[] (or rows[]) is required for full replace')
      }
      const result = await partsStore.replaceAll(rows, { by: body.by })
      return send(res, 200, { ok: true, ...result })
    }

    case 'POST /parts': {
      const body = await readJson(req)
      const row =
        body.part && typeof body.part === 'object' ? body.part : body
      const result = await partsStore.create(row, { by: body.by })
      return send(res, 200, { ok: true, ...result })
    }

    case 'POST /parts/import': {
      const body = await readJson(req)
      let rows = Array.isArray(body.parts)
        ? body.parts
        : Array.isArray(body.rows)
          ? body.rows
          : null
      if (!rows && typeof body.csv === 'string') rows = parsePartsTable(body.csv)
      if (!rows && typeof body.text === 'string') rows = parsePartsTable(body.text)
      if (!Array.isArray(rows)) {
        throw new HttpError(400, 'csv/text string or parts[]/rows[] is required')
      }
      const result = await partsStore.importRows(rows, {
        replace: body.replace === true,
        by: body.by,
      })
      return send(res, 200, { ok: true, ...result })
    }

    case 'GET /parts/export': {
      const result = await partsStore.exportCsv()
      const text = result.csv
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Length': Buffer.byteLength(text),
        'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="parts-master.csv"',
      })
      res.end(text)
      return
    }

    default: {
      // /operators/:id
      const opMatch = url.pathname
        .replace(/\/+$/, '')
        .match(/^\/operators\/([^/]+)$/)
      if (opMatch) {
        const id = decodeURIComponent(opMatch[1])
        if (req.method === 'PATCH' || req.method === 'PUT') {
          const body = await readJson(req)
          const patch =
            body.operator && typeof body.operator === 'object'
              ? body.operator
              : body
          const result = await operatorsStore.update(id, patch, {
            by: body.by,
          })
          const priv = await operatorsStore.getPrivate(id)
          mssqlUsers.upsertOperator(priv, { by: result.by })
          return send(res, 200, { ok: true, ...result })
        }
        if (req.method === 'DELETE') {
          const result = await operatorsStore.remove(id)
          const priv = await operatorsStore.getPrivate(id)
          mssqlUsers.upsertOperator(priv)
          return send(res, 200, { ok: true, ...result })
        }
      }

      // /parts/:id
      const partMatch = url.pathname
        .replace(/\/+$/, '')
        .match(/^\/parts\/([^/]+)$/)
      if (partMatch) {
        const id = decodeURIComponent(partMatch[1])
        if (req.method === 'PATCH' || req.method === 'PUT') {
          const body = await readJson(req)
          const patch =
            body.part && typeof body.part === 'object' ? body.part : body
          const result = await partsStore.update(id, patch, {
            by: body.by,
          })
          return send(res, 200, { ok: true, ...result })
        }
        if (req.method === 'DELETE') {
          const result = await partsStore.remove(id)
          return send(res, 200, { ok: true, ...result })
        }
      }

      // /templates/:id[/checkout|checkin|heartbeat]
      const tplMatch = url.pathname
        .replace(/\/+$/, '')
        .match(/^\/templates\/([^/]+)(?:\/(checkout|checkin|heartbeat))?$/)
      if (tplMatch) {
        const id = decodeURIComponent(tplMatch[1])
        const action = tplMatch[2] || ''

        if (req.method === 'GET' && !action) {
          const t = await store.getTemplate(id)
          return send(res, 200, { ok: true, template: publicTemplate(t) })
        }

        if (req.method === 'POST' && action === 'checkout') {
          const body = await readJson(req)
          try {
            const t = await store.checkoutTemplate({
              id,
              by: body.by,
              sessionId: body.sessionId ?? body.checkoutSessionId,
              force: body.force === true,
            })
            return send(res, 200, { ok: true, template: publicTemplate(t) })
          } catch (err) {
            if (err instanceof HttpError && err.status === 409) {
              return send(res, 409, {
                ok: false,
                error: err.message,
                conflict: true,
                checkedOutBy: err.checkedOutBy ?? null,
                checkedOutAt: err.checkedOutAt ?? null,
                checkoutSessionId: err.checkoutSessionId ?? null,
              })
            }
            throw err
          }
        }

        if (req.method === 'POST' && action === 'checkin') {
          const body = await readJson(req)
          try {
            const t = await store.checkinTemplate({
              id,
              by: body.by,
              sessionId: body.sessionId ?? body.checkoutSessionId,
              doc: body.doc,
              name: body.name,
              force: body.force === true,
            })
            return send(res, 200, { ok: true, template: publicTemplate(t) })
          } catch (err) {
            if (err instanceof HttpError && err.status === 409) {
              return send(res, 409, {
                ok: false,
                error: err.message,
                conflict: true,
                checkedOutBy: err.checkedOutBy ?? null,
                checkedOutAt: err.checkedOutAt ?? null,
              })
            }
            throw err
          }
        }

        if (req.method === 'POST' && action === 'heartbeat') {
          const body = await readJson(req)
          try {
            const beat = await store.heartbeatTemplate({
              id,
              sessionId: body.sessionId ?? body.checkoutSessionId,
              by: body.by,
            })
            return send(res, 200, { ok: true, ...beat })
          } catch (err) {
            if (err instanceof HttpError && err.status === 409) {
              return send(res, 409, {
                ok: false,
                error: err.message,
                conflict: true,
                checkedOutBy: err.checkedOutBy ?? null,
                checkedOutAt: err.checkedOutAt ?? null,
              })
            }
            throw err
          }
        }
      }
      throw new HttpError(404, `No route for ${route}`)
    }
  }
}

/** Shape returned to clients — always live; never encourage caching. */
function publicTemplate(t) {
  return {
    id: t.id,
    name: t.name,
    folderId: t.folderId || undefined,
    folderName: t.folderName || undefined,
    revision: t.revision,
    savedAt: t.savedAt,
    savedBy: t.savedBy,
    masterSource: t.masterSource || undefined,
    controlled: Boolean(t.masterSource?.enabled),
    checkedOutBy: t.checkedOutBy || undefined,
    checkedOutAt: t.checkedOutAt || undefined,
    checkoutSessionId: t.checkoutSessionId || undefined,
    checkoutHeartbeatAt: t.checkoutHeartbeatAt || undefined,
    doc: t.doc,
  }
}

function requireAuth(req) {
  if (!config.token) return
  const header = req.headers.authorization ?? ''
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  const supplied = bearer || String(req.headers['x-ramko-token'] ?? '').trim()
  if (supplied !== config.token) throw new HttpError(401, 'Bad or missing relay token')
}

/**
 * Fire-and-forget plant watchdog. Safe when ports are already up (checks only).
 * @param {string} [scriptPath]
 */
function kickPlantWatchdog(scriptPath) {
  const candidates = [
    String(scriptPath || '').trim(),
    path.resolve(HERE, '..', '..', 'plant-always-on', 'plant-watchdog.ps1'),
    'C:\\Users\\rtumrongvett\\Documents\\Workspace\\plant-always-on\\plant-watchdog.ps1',
  ].filter(Boolean)

  const found = candidates.find((p) => {
    try {
      return fsSync.existsSync(p)
    } catch {
      return false
    }
  })
  if (!found) {
    return {
      ok: false,
      script: candidates[0] || '',
      error: 'plant-watchdog.ps1 not found',
    }
  }
  try {
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-WindowStyle',
        'Hidden',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        found,
      ],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      },
    )
    child.unref()
    console.log(`watchdog kick → ${found}`)
    return { ok: true, script: found }
  } catch (err) {
    return {
      ok: false,
      script: found,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * Research archive read/export — same Bearer gate as the rest of the API
 * when `token` is set (required before any internet tunnel). With no token,
 * LAN-only mode still serves research; boot prints a warning. Encryption at
 * rest (auditKey) protects the JSONL files on disk either way.
 */
function requireResearchReadAuth(req) {
  requireAuth(req)
}

function resolveTarget(body) {
  const named = String(body.printer ?? '').trim()
  if (named) {
    const match = config.printers.find(
      (p) => p.id === named || p.name?.toLowerCase() === named.toLowerCase(),
    )
    if (!match) {
      throw new HttpError(
        404,
        `Unknown printer "${named}". Configured: ${config.printers.map((p) => p.id).join(', ') || 'none'}`,
      )
    }
    return { host: match.host, port: match.port ?? 9100, name: match.name ?? match.id }
  }

  const host = String(body.host ?? '').trim()
  if (host) return { host, port: Number(body.port) || 9100, name: null }

  const fallback = config.printers.find((p) => p.default) ?? config.printers[0]
  if (fallback) {
    return { host: fallback.host, port: fallback.port ?? 9100, name: fallback.name ?? fallback.id }
  }
  throw new HttpError(400, 'No printer: send host (+port), or name one from /printers')
}

function clampTimeout(ms) {
  const n = Number(ms)
  if (!Number.isFinite(n)) return 8000
  return Math.min(Math.max(n, 500), 60000)
}

/** Shop printers are almost always 203 or 300 (rarely 600). */
function normalizePrinterDpi(dpi) {
  const n = Number(dpi)
  if (n === 300 || n === 600 || n === 203) return n
  return undefined
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new HttpError(413, `Body over ${MAX_BODY / 1024 / 1024}MB`))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('error', (err) => reject(new HttpError(400, err.message)))
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(text)
        resolve(parsed && typeof parsed === 'object' ? parsed : {})
      } catch (err) {
        reject(new HttpError(400, `Invalid JSON body: ${err.message}`))
      }
    })
  })
}

function send(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  })
  res.end(text)
}

function serverId() {
  return `${os.hostname()}:${config.port}`
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 1024) return `${n || 0} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function parseArgs(args) {
  const out = { force: false }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--force') out.force = true
    else if (arg.startsWith('--')) {
      const [key, inline] = arg.slice(2).split('=')
      out[key] = inline ?? args[++i]
    }
  }
  return out
}

async function loadConfig(args) {
  const configFile = path.resolve(
    HERE,
    args.config ?? process.env.RAMKO_RELAY_CONFIG ?? 'relay.config.json',
  )
  const examplePath = path.join(HERE, 'relay.config.example.json')

  let raw = await fs.readFile(configFile, 'utf8').catch(() => null)
  if (raw === null) {
    // First run: seed an editable config from the example.
    raw = await fs.readFile(examplePath, 'utf8')
    await fs.writeFile(configFile, raw)
    console.log(`Created ${configFile} — edit it to list your printers.`)
  }

  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    console.error(`\n  ✗ ${configFile} is not valid JSON: ${err.message}\n`)
    process.exit(1)
  }

  const stateFile = path.resolve(
    HERE,
    args.state ?? process.env.RAMKO_RELAY_STATE ?? parsed.stateFile ?? './data/ramko-state.json',
  )
  const partsFile = path.resolve(
    HERE,
    args.parts ??
      process.env.RAMKO_RELAY_PARTS ??
      parsed.partsFile ??
      path.join(path.dirname(stateFile), 'parts-master.json'),
  )
  const operatorsFile = path.resolve(
    HERE,
    args.operators ??
      process.env.RAMKO_RELAY_OPERATORS ??
      parsed.operatorsFile ??
      path.join(path.dirname(stateFile), 'operators.json'),
  )
  const auditDir = path.resolve(
    HERE,
    args.audit ??
      process.env.RAMKO_RELAY_AUDIT ??
      parsed.auditDir ??
      path.join(path.dirname(stateFile), 'audit'),
  )
  const auditKey = String(
    args['audit-key'] ??
      process.env.RAMKO_AUDIT_KEY ??
      process.env.AUDIT_KEY ??
      parsed.auditKey ??
      '',
  ).trim()
  const auditLimitBytes = Math.max(
    1024 * 1024,
    Math.floor(
      Number(
        args['audit-limit-bytes'] ??
          process.env.RAMKO_AUDIT_LIMIT_BYTES ??
          parsed.auditLimitBytes ??
          500 * 1024 * 1024,
      ) || 500 * 1024 * 1024,
    ),
  )

  const sheetsSync =
    parsed.sheetsSync && typeof parsed.sheetsSync === 'object'
      ? parsed.sheetsSync
      : {}

  return {
    configFile,
    stateFile,
    partsFile,
    operatorsFile,
    auditDir,
    auditKey,
    auditLimitBytes,
    sheetsSync,
    port: Number(args.port ?? process.env.RAMKO_RELAY_PORT ?? parsed.port ?? 17777),
    host: String(args.host ?? process.env.RAMKO_RELAY_HOST ?? parsed.host ?? '0.0.0.0'),
    allowOrigin: String(parsed.allowOrigin ?? '*'),
    token: String(args.token ?? process.env.RAMKO_RELAY_TOKEN ?? parsed.token ?? ''),
    printTimeoutMs: clampTimeout(parsed.printTimeoutMs ?? 8000),
    printers: Array.isArray(parsed.printers) ? parsed.printers.filter((p) => p?.host) : [],
    watchdogScript: String(
      args['watchdog-script'] ??
        process.env.RAMKO_WATCHDOG_SCRIPT ??
        parsed.watchdogScript ??
        '',
    ),
  }
}

function listenUrls(cfg) {
  if (cfg.host !== '0.0.0.0' && cfg.host !== '::') return [`  http://${cfg.host}:${cfg.port}`]
  const urls = [`  http://localhost:${cfg.port}`]
  for (const nics of Object.values(os.networkInterfaces())) {
    for (const nic of nics ?? []) {
      if (nic.family === 'IPv4' && !nic.internal) urls.push(`  http://${nic.address}:${cfg.port}`)
    }
  }
  return urls
}
