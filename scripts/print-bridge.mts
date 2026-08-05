/**
 * Local bridge for the browser build:
 *  - POST /__ramko/print           → raw TCP :9100 to a LAN printer
 *  - POST /__ramko/save            → write files under \\FS01\production\RamkoPrintServer
 *  - GET  /__ramko/templates/list  → list size folders + .ramko.json under templates\
 *  - GET  /__ramko/templates/file  → read one .ramko.json (path query)
 *
 * Mounted as Vite middleware (`vite.config.ts`). Standalone: `npm run print-bridge`.
 */
import { createConnection } from 'node:net'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs/promises'
import path from 'node:path'

export const PRINT_ENDPOINT = '/__ramko/print'
export const SAVE_ENDPOINT = '/__ramko/save'
export const TEMPLATES_LIST_ENDPOINT = '/__ramko/templates/list'
export const TEMPLATES_FILE_ENDPOINT = '/__ramko/templates/file'
export const DEFAULT_FILE_ROOT =
  process.env.RAMKO_FILE_ROOT || '\\\\FS01\\production\\RamkoPrintServer'

const CONNECT_TIMEOUT_MS = 8000
const MAX_BODY_BYTES = 32 * 1024 * 1024
const MAX_TEMPLATE_FILES = 800
const MAX_WALK_DEPTH = 6

export type PrintRequest = {
  host: string
  port: number
  data: string
}

export type SaveRequest = {
  root?: string
  category?: string
  filename: string
  encoding?: 'utf8' | 'base64'
  data: string
}

export type ShareTemplateInfo = {
  /** Relative path under the file root, using `/` (e.g. templates/2x1/foo.ramko.json). */
  path: string
  name: string
  mtimeMs: number
  bytes: number
}

/** LAN and loopback only — stops the bridge being used to reach the internet. */
export function isPrivateHost(host: string): boolean {
  const h = host.trim().toLowerCase()
  if (h === 'localhost') return true
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  if ([a, Number(m[3]), Number(m[4])].some((n) => n > 255) || b > 255) return false
  if (a === 127 || a === 10) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 169 && b === 254) return true
  return false
}

export function sendRawTcp(
  host: string,
  port: number,
  data: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port })
    let settled = false
    const finish = (err?: Error) => {
      if (settled) return
      settled = true
      socket.destroy()
      if (err) reject(err)
      else resolve()
    }

    socket.setTimeout(CONNECT_TIMEOUT_MS)
    socket.on('timeout', () =>
      finish(new Error(`No response from ${host}:${port} within ${CONNECT_TIMEOUT_MS}ms`)),
    )
    socket.on('error', (e) => finish(new Error(`${host}:${port} — ${e.message}`)))
    socket.on('connect', () => {
      socket.write(data, 'binary', (e) => {
        if (e) finish(e)
        else setTimeout(() => finish(), 250)
      })
    })
  })
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function json(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

function safeFilename(name: string): string {
  const base = path.basename(name).replace(/[<>:"|?*\x00-\x1f]/g, '_')
  const cleaned = base.trim() || 'untitled.bin'
  if (cleaned === '.' || cleaned === '..') return 'untitled.bin'
  return cleaned
}

function safeCategory(category: string | undefined): string {
  const raw = (category || 'exports/other').replace(/\\/g, '/')
  const parts = raw.split('/').filter((p) => p && p !== '.' && p !== '..')
  if (!parts.length) return 'exports/other'
  return parts.join(path.sep)
}

/** Only allow writing under the configured RamkoPrintServer root. */
export function resolveSavePath(
  root: string,
  category: string,
  filename: string,
): { dir: string; full: string } {
  const rootResolved = path.resolve(root)
  const dir = path.resolve(rootResolved, safeCategory(category))
  const full = path.resolve(dir, safeFilename(filename))
  const rootLower = rootResolved.toLowerCase()
  if (!dir.toLowerCase().startsWith(rootLower) || !full.toLowerCase().startsWith(rootLower)) {
    throw new Error('Refusing to write outside RamkoPrintServer root')
  }
  return { dir, full }
}

/** Resolve a relative path under the file root for read-only access. */
export function resolveReadPath(root: string, relPath: string): string {
  const rootResolved = path.resolve(root)
  const cleaned = String(relPath || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..')
    .join(path.sep)
  if (!cleaned) throw new Error('path is required')
  const full = path.resolve(rootResolved, cleaned)
  if (!full.toLowerCase().startsWith(rootResolved.toLowerCase())) {
    throw new Error('Refusing to read outside RamkoPrintServer root')
  }
  return full
}

function isRamkoJsonName(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.endsWith('.ramko.json') || lower.endsWith('.json')
}

async function walkTemplates(
  absDir: string,
  rootResolved: string,
  depth: number,
  out: ShareTemplateInfo[],
): Promise<void> {
  if (depth > MAX_WALK_DEPTH || out.length >= MAX_TEMPLATE_FILES) return
  let entries
  try {
    entries = await fs.readdir(absDir, { withFileTypes: true })
  } catch (err) {
    throw new Error(
      `Cannot read ${absDir}: ${(err as Error).message}. Is FS01 reachable from this PC?`,
    )
  }
  for (const ent of entries) {
    if (out.length >= MAX_TEMPLATE_FILES) break
    const full = path.join(absDir, ent.name)
    if (ent.isDirectory()) {
      if (ent.name.startsWith('.')) continue
      await walkTemplates(full, rootResolved, depth + 1, out)
      continue
    }
    if (!ent.isFile() || !isRamkoJsonName(ent.name)) continue
    // Prefer real Ramko exports; skip random .json that isn't .ramko.json when both exist.
    if (
      ent.name.toLowerCase().endsWith('.json') &&
      !ent.name.toLowerCase().endsWith('.ramko.json')
    ) {
      // Still allow plain .json — shop may have saved without the double suffix.
    }
    const st = await fs.stat(full)
    const rel = path.relative(rootResolved, full).replace(/\\/g, '/')
    out.push({
      path: rel,
      name: ent.name,
      mtimeMs: st.mtimeMs,
      bytes: st.size,
    })
  }
}

async function handlePrint(req: IncomingMessage, res: ServerResponse) {
  let body: PrintRequest
  try {
    body = JSON.parse(await readBody(req)) as PrintRequest
  } catch (e) {
    json(res, 400, { ok: false, error: `Bad request: ${(e as Error).message}` })
    return
  }

  const host = String(body.host ?? '').trim()
  const port = Number(body.port)
  const data = String(body.data ?? '')

  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !data) {
    json(res, 400, { ok: false, error: 'host, port and data are required' })
    return
  }
  if (!isPrivateHost(host)) {
    json(res, 403, { ok: false, error: `${host} is not a private/LAN address` })
    return
  }

  try {
    await sendRawTcp(host, port, data)
    json(res, 200, {
      ok: true,
      bytes: Buffer.byteLength(data),
      printer: `${host}:${port}`,
    })
  } catch (e) {
    json(res, 502, { ok: false, error: (e as Error).message })
  }
}

async function handleSave(req: IncomingMessage, res: ServerResponse) {
  let body: SaveRequest
  try {
    body = JSON.parse(await readBody(req)) as SaveRequest
  } catch (e) {
    json(res, 400, { ok: false, error: `Bad request: ${(e as Error).message}` })
    return
  }

  const filename = String(body.filename ?? '').trim()
  const data = String(body.data ?? '')
  if (!filename || !data) {
    json(res, 400, { ok: false, error: 'filename and data are required' })
    return
  }

  const root = String(body.root || DEFAULT_FILE_ROOT).trim() || DEFAULT_FILE_ROOT
  const allowedRoot = path.resolve(DEFAULT_FILE_ROOT)
  const requestedRoot = path.resolve(root)
  if (
    requestedRoot.toLowerCase() !== allowedRoot.toLowerCase() &&
    !process.env.RAMKO_FILE_ROOT
  ) {
    json(res, 403, {
      ok: false,
      error: `root must be ${DEFAULT_FILE_ROOT}`,
    })
    return
  }

  try {
    const { dir, full } = resolveSavePath(requestedRoot, body.category, filename)
    await fs.mkdir(dir, { recursive: true })
    const buf =
      body.encoding === 'base64'
        ? Buffer.from(data, 'base64')
        : Buffer.from(data, 'utf8')
    await fs.writeFile(full, buf)
    json(res, 200, {
      ok: true,
      path: full,
      bytes: buf.length,
      root: requestedRoot,
    })
  } catch (e) {
    json(res, 500, { ok: false, error: (e as Error).message })
  }
}

/** Immediate child folder names under templates\ (e.g. 1x1, 2x1, 4x6). */
async function listTemplateFolders(templatesDir: string): Promise<string[]> {
  let entries
  try {
    entries = await fs.readdir(templatesDir, { withFileTypes: true })
  } catch (err) {
    throw new Error(
      `Cannot read ${templatesDir}: ${(err as Error).message}. Is FS01 reachable from this PC?`,
    )
  }
  return entries
    .filter((ent) => ent.isDirectory() && !ent.name.startsWith('.'))
    .map((ent) => ent.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}

async function handleTemplatesList(_req: IncomingMessage, res: ServerResponse) {
  const rootResolved = path.resolve(DEFAULT_FILE_ROOT)
  const templatesDir = path.resolve(rootResolved, 'templates')
  try {
    const folders = await listTemplateFolders(templatesDir)
    const files: ShareTemplateInfo[] = []
    await walkTemplates(templatesDir, rootResolved, 0, files)
    files.sort((a, b) => a.path.localeCompare(b.path))
    json(res, 200, {
      ok: true,
      root: DEFAULT_FILE_ROOT,
      count: files.length,
      truncated: files.length >= MAX_TEMPLATE_FILES,
      folders,
      files,
    })
  } catch (e) {
    json(res, 502, { ok: false, error: (e as Error).message })
  }
}

async function handleTemplatesFile(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const rel = String(url.searchParams.get('path') || '').trim()
  if (!rel) {
    json(res, 400, { ok: false, error: 'path query is required' })
    return
  }
  // Only allow under templates/
  const norm = rel.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!norm.toLowerCase().startsWith('templates/')) {
    json(res, 403, { ok: false, error: 'path must be under templates/' })
    return
  }
  if (!isRamkoJsonName(path.basename(norm))) {
    json(res, 403, { ok: false, error: 'only .ramko.json / .json templates' })
    return
  }

  try {
    const full = resolveReadPath(DEFAULT_FILE_ROOT, norm)
    const text = await fs.readFile(full, 'utf8')
    const st = await fs.stat(full)
    json(res, 200, {
      ok: true,
      path: norm,
      mtimeMs: st.mtimeMs,
      bytes: st.size,
      text,
    })
  } catch (e) {
    const msg = (e as Error).message
    const status = msg.includes('ENOENT') || msg.includes('no such') ? 404 : 502
    json(res, status, { ok: false, error: msg })
  }
}

const BRIDGE_PATHS = new Set([
  PRINT_ENDPOINT,
  SAVE_ENDPOINT,
  TEMPLATES_LIST_ENDPOINT,
  TEMPLATES_FILE_ENDPOINT,
])

async function handle(req: IncomingMessage, res: ServerResponse, endpoint: string) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    })
    res.end()
    return
  }

  if (endpoint === TEMPLATES_LIST_ENDPOINT) {
    if (req.method !== 'GET') {
      json(res, 405, { ok: false, error: 'Use GET' })
      return
    }
    await handleTemplatesList(req, res)
    return
  }

  if (endpoint === TEMPLATES_FILE_ENDPOINT) {
    if (req.method !== 'GET') {
      json(res, 405, { ok: false, error: 'Use GET' })
      return
    }
    await handleTemplatesFile(req, res)
    return
  }

  if (req.method !== 'POST') {
    json(res, 405, { ok: false, error: 'Use POST' })
    return
  }

  if (endpoint === PRINT_ENDPOINT) {
    await handlePrint(req, res)
    return
  }
  if (endpoint === SAVE_ENDPOINT) {
    await handleSave(req, res)
    return
  }
  json(res, 404, { ok: false, error: 'Unknown endpoint' })
}

/** Connect-style middleware so the Vite dev server can host the endpoints. */
export function printBridgeMiddleware() {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const pathName = (req.url ?? '').split('?')[0]
    if (!pathName || !BRIDGE_PATHS.has(pathName)) {
      next()
      return
    }
    void handle(req, res, pathName)
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(process.argv[1] as string).href === import.meta.url

if (isMain) {
  const port = Number(process.env.RAMKO_BRIDGE_PORT) || 9110
  createServer((req, res) => {
    const pathName = (req.url ?? '').split('?')[0]
    if (!pathName || !BRIDGE_PATHS.has(pathName)) {
      json(res, 404, {
        ok: false,
        error: `GET ${TEMPLATES_LIST_ENDPOINT} | ${TEMPLATES_FILE_ENDPOINT} · POST ${PRINT_ENDPOINT} | ${SAVE_ENDPOINT}`,
      })
      return
    }
    void handle(req, res, pathName)
  }).listen(port, '127.0.0.1', () => {
    console.log(`Ramko bridge: http://127.0.0.1:${port}`)
    console.log(`  print → ${PRINT_ENDPOINT}`)
    console.log(`  save  → ${SAVE_ENDPOINT} → ${DEFAULT_FILE_ROOT}`)
    console.log(`  list  → ${TEMPLATES_LIST_ENDPOINT}`)
    console.log(`  file  → ${TEMPLATES_FILE_ENDPOINT}?path=templates/…`)
  })
}
