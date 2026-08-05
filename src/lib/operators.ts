/**
 * Central print-operators client — codes verified on the relay before print.
 * Never stores plaintext codes in the browser.
 */

import {
  isMasterBound,
  loadRelayConfig,
  localRelayUrl,
  LOCAL_RELAY_DIRECT_URL,
  type RelayConfig,
} from './relay'

export type PrintOperator = {
  id: string
  name: string
  active: boolean
  createdAt?: string
  updatedAt?: string
  lastUsedAt?: string | null
}

export type OperatorsListResult = {
  operators: PrintOperator[]
  count: number
  updatedAt: string
}

export type VerifiedOperator = {
  id: string
  name: string
}

const CACHE_KEY = 'ramko-print-operator-cache-v1'
const CACHE_TTL_MS = 5 * 60 * 1000

type CachedOperator = VerifiedOperator & { at: number }

/** Bases to try — same-origin Vite proxy first when on :1420 (avoids Chrome blocking 127.0.0.1). */
function operatorBaseUrls(cfg: RelayConfig): string[] {
  const urls: string[] = []
  const push = (u: string) => {
    const n = u.trim().replace(/\/+$/, '')
    if (n && !urls.includes(n)) urls.push(n)
  }
  // Prefer same-origin proxy when the UI is served from Vite — browser → :17777
  // from http://10.x:1420 is often blocked as a private-network request.
  try {
    push(localRelayUrl())
  } catch {
    /* non-browser */
  }
  push(cfg.url)
  push(LOCAL_RELAY_DIRECT_URL)
  return urls
}

async function operatorsFetch<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
  cfg: RelayConfig = loadRelayConfig(),
): Promise<T> {
  if (!isMasterBound(cfg) && !localRelayUrl()) {
    throw new Error(
      'Master server required for print operators — set Master server URL in Data & Print.',
    )
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Cache-Control': 'no-store',
  }
  if (init.body) headers['Content-Type'] = 'application/json'
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`

  const bases = operatorBaseUrls(cfg)
  if (!bases.length) {
    throw new Error(
      'Master server required for print operators — set Master server URL in Data & Print.',
    )
  }

  let lastNetErr: Error | null = null
  for (const base of bases) {
    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(),
      init.timeoutMs ?? 12000,
    )
    try {
      const res = await fetch(`${base}${path}`, {
        ...init,
        cache: 'no-store',
        headers: {
          ...headers,
          ...(init.headers as Record<string, string> | undefined),
        },
        signal: controller.signal,
      })
      const json = (await res.json().catch(() => null)) as
        | ({ error?: string; ok?: boolean } & T)
        | null
      if (!res.ok) {
        const detail = json?.error ?? `HTTP ${res.status}`
        if (res.status === 401) {
          throw new Error(
            path.includes('/verify')
              ? 'Invalid print code'
              : `Master server rejected the token (${detail})`,
          )
        }
        // Wrong/down base — try next candidate. Client errors (400) are final.
        if (res.status === 404 || res.status >= 500) {
          lastNetErr = new Error(detail)
          continue
        }
        throw new Error(detail)
      }
      if (!json) throw new Error('Master server sent an unreadable response')
      return json
    } catch (err) {
      if (err instanceof Error && err.message === 'Invalid print code') throw err
      if (
        err instanceof Error &&
        err.message.startsWith('Master server rejected')
      ) {
        throw err
      }
      lastNetErr =
        err instanceof Error && err.name === 'AbortError'
          ? new Error('timed out')
          : err instanceof Error
            ? err
            : new Error('unreachable')
      continue
    } finally {
      clearTimeout(timer)
    }
  }

  const why =
    lastNetErr?.message === 'timed out' ? 'timed out' : 'is unreachable'
  throw new Error(
    `Master server ${why} — print operators unavailable. Printing is blocked until the relay answers.`,
  )
}

export async function fetchOperators(
  cfg: RelayConfig = loadRelayConfig(),
): Promise<OperatorsListResult> {
  const res = await operatorsFetch<OperatorsListResult>(
    '/operators',
    { timeoutMs: 15000 },
    cfg,
  )
  return {
    operators: Array.isArray(res.operators) ? res.operators : [],
    count: res.count ?? res.operators?.length ?? 0,
    updatedAt: res.updatedAt ?? '',
  }
}

export async function createOperator(
  row: { name: string; code: string },
  cfg: RelayConfig = loadRelayConfig(),
): Promise<PrintOperator> {
  const res = await operatorsFetch<{ operator: PrintOperator }>(
    '/operators',
    { method: 'POST', body: JSON.stringify(row) },
    cfg,
  )
  return res.operator
}

export async function updateOperator(
  id: string,
  patch: { name?: string; code?: string; active?: boolean },
  cfg: RelayConfig = loadRelayConfig(),
): Promise<PrintOperator> {
  const res = await operatorsFetch<{ operator: PrintOperator }>(
    `/operators/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
    cfg,
  )
  return res.operator
}

export async function deactivateOperator(
  id: string,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<PrintOperator> {
  const res = await operatorsFetch<{ operator: PrintOperator }>(
    `/operators/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    cfg,
  )
  return res.operator
}

/** Verify a short print code against the central operators DB. */
export async function verifyPrintCode(
  code: string,
  cfg: RelayConfig = loadRelayConfig(),
): Promise<VerifiedOperator> {
  const res = await operatorsFetch<{ ok: boolean; id: string; name: string }>(
    '/operators/verify',
    { method: 'POST', body: JSON.stringify({ code }), timeoutMs: 10000 },
    cfg,
  )
  return { id: res.id, name: res.name }
}

export function getCachedPrintOperator(): VerifiedOperator | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CachedOperator
    if (!parsed?.id || !parsed?.name || !parsed?.at) return null
    if (Date.now() - parsed.at > CACHE_TTL_MS) {
      sessionStorage.removeItem(CACHE_KEY)
      return null
    }
    return { id: parsed.id, name: parsed.name }
  } catch {
    return null
  }
}

export function setCachedPrintOperator(op: VerifiedOperator) {
  const payload: CachedOperator = { ...op, at: Date.now() }
  sessionStorage.setItem(CACHE_KEY, JSON.stringify(payload))
}

export function clearCachedPrintOperator() {
  sessionStorage.removeItem(CACHE_KEY)
}
