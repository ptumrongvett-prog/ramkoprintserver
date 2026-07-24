/**
 * Raw TCP print bridge for the browser build.
 *
 * A browser cannot open a raw socket, so it can never reach a label printer on
 * :9100 by itself. This exposes one HTTP endpoint that forwards a ZPL/TSPL body
 * straight to the printer, which is what lets `npm run dev` print without the
 * Tauri desktop build.
 *
 * Mounted automatically as dev-server middleware by vite.config.ts. Run it
 * standalone (`npm run print-bridge`) to serve a production build.
 *
 * This is an unauthenticated raw-TCP proxy, so it binds to loopback only and
 * refuses destinations outside private address ranges.
 */
import { createConnection } from 'node:net'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { pathToFileURL } from 'node:url'

export const PRINT_ENDPOINT = '/__ramko/print'

const CONNECT_TIMEOUT_MS = 8000
const MAX_BODY_BYTES = 8 * 1024 * 1024

export type PrintRequest = {
  host: string
  port: number
  data: string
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
        // Give the printer a moment to drain before the FIN.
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
        reject(new Error('Print payload too large'))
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
  })
  res.end(payload)
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    })
    res.end()
    return
  }

  if (req.method !== 'POST') {
    json(res, 405, { ok: false, error: 'Use POST' })
    return
  }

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
    json(res, 200, { ok: true, bytes: Buffer.byteLength(data), printer: `${host}:${port}` })
  } catch (e) {
    json(res, 502, { ok: false, error: (e as Error).message })
  }
}

/** Connect-style middleware so the Vite dev server can host the endpoint. */
export function printBridgeMiddleware() {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = (req.url ?? '').split('?')[0]
    if (path !== PRINT_ENDPOINT) {
      next()
      return
    }
    void handle(req, res)
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(process.argv[1] as string).href === import.meta.url

if (isMain) {
  const port = Number(process.env.RAMKO_BRIDGE_PORT) || 9110
  createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0]
    if (path !== PRINT_ENDPOINT) {
      json(res, 404, { ok: false, error: `POST ${PRINT_ENDPOINT}` })
      return
    }
    void handle(req, res)
  }).listen(port, '127.0.0.1', () => {
    console.log(`Ramko print bridge: http://127.0.0.1:${port}${PRINT_ENDPOINT}`)
  })
}
